import http from 'node:http';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { query, health, transaction, closeDb, newToken } from './lib/db.mjs';

const HOST = process.env.INTERNAL_HOST || '0.0.0.0';
const PORT = Number(process.env.INTERNAL_PORT || 3100);
const MAX_BODY = Number(process.env.INTERNAL_MAX_BODY || 1_048_576);

async function secret(name, fileName) {
  if (process.env[name]) return process.env[name].trim();
  if (process.env[fileName]) return (await readFile(process.env[fileName], 'utf8')).trim();
  return '';
}
const INTERNAL_TOKEN = await secret('LUCIAN_INTERNAL_TOKEN', 'LUCIAN_INTERNAL_TOKEN_FILE');
if (!INTERNAL_TOKEN) throw new Error('Falta LUCIAN_INTERNAL_TOKEN o LUCIAN_INTERNAL_TOKEN_FILE');

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'cache-control': 'no-store' });
  res.end(payload);
}
function bearer(req) { return String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''); }
function authorized(req) {
  const a = Buffer.from(bearer(req));
  const b = Buffer.from(INTERNAL_TOKEN);
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}
async function body(req) {
  const parts = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw Object.assign(new Error('Payload demasiado grande'), { status: 413 }); parts.push(chunk); }
  if (!parts.length) return {};
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
}
function id(path, prefix, suffix = '') { return path.startsWith(prefix) && path.endsWith(suffix) ? path.slice(prefix.length, suffix ? -suffix.length : undefined) : null; }

async function claimResearch(payload) {
  const limit = Math.max(1, Math.min(20, Number(payload.limit || 5)));
  return transaction(async (c) => {
    const token = newToken();
    const r = await c.query(`with picked as (
      select id from lucian.research_jobs where status='pending' order by created_at for update skip locked limit $1
    ) update lucian.research_jobs j set status='claimed', claim_token=$2, claimed_at=now(), attempts=attempts+1
      from picked where j.id=picked.id returning j.*`, [limit, token]);
    return { claimToken: token, jobs: r.rows };
  });
}
async function completeResearch(jobId, payload) {
  const r = await query(`update lucian.research_jobs set status=$2, evidence=$3::jsonb, error=$4 where id=$1 returning *`,
    [jobId, payload.error ? 'failed' : 'completed', JSON.stringify(payload.evidence || {}), payload.error || null]);
  if (!r.rowCount) throw Object.assign(new Error('Trabajo no encontrado'), { status: 404 });
  return r.rows[0];
}
async function claimMessage() {
  const token = newToken();
  const r = await query('select * from lucian.claim_next_message($1)', [token]);
  return { claimToken: token, message: r.rows[0] || null };
}
async function preflight(messageId) {
  const r = await query(`select m.*, c.status as contact_status,
    exists(select 1 from lucian.suppression_list s where s.email=m.to_address or s.domain=split_part(m.to_address,'@',2)) as suppressed,
    cp.status as permission_status
    from lucian.messages m join lucian.contacts c on c.id=m.contact_id
    left join lateral (select status from lucian.contact_permissions where contact_id=c.id order by created_at desc limit 1) cp on true
    where m.id=$1`, [messageId]);
  if (!r.rowCount) throw Object.assign(new Error('Mensaje no encontrado'), { status: 404 });
  const m = r.rows[0];
  const reasons = [];
  if (m.status !== 'claimed') reasons.push('message_not_claimed');
  if (m.contact_status !== 'verified') reasons.push('contact_not_verified');
  if (m.suppressed) reasons.push('suppressed');
  if (m.permission_status === 'opted_out') reasons.push('opted_out');
  return { allowed: reasons.length === 0, reasons, message: m };
}
async function submitted(messageId, payload) {
  const r = await query(`update lucian.messages set status='submitted', provider_message_id=$2, submitted_at=now(), metadata=metadata || $3::jsonb where id=$1 returning *`,
    [messageId, payload.providerMessageId, JSON.stringify(payload.providerResponse || {})]);
  if (!r.rowCount) throw Object.assign(new Error('Mensaje no encontrado'), { status: 404 });
  return r.rows[0];
}
async function failed(messageId, payload) {
  const r = await query(`update lucian.messages set status='failed', failure_code=$2, failure_detail=$3 where id=$1 returning *`, [messageId, payload.code || 'unknown', payload.detail || '']);
  if (!r.rowCount) throw Object.assign(new Error('Mensaje no encontrado'), { status: 404 });
  return r.rows[0];
}
async function persistEvent(payload) {
  return transaction(async (c) => {
    const msg = await c.query(`select id from lucian.messages where provider=$1 and provider_message_id=$2`, [payload.provider, payload.providerMessageId]);
    const r = await c.query(`insert into lucian.message_events(message_id,provider,provider_event_id,type,occurred_at,payload,signature_valid)
      values($1,$2,$3,$4,$5,$6::jsonb,$7) on conflict(provider,provider_event_id) do nothing returning *`,
      [msg.rows[0]?.id || null, payload.provider, payload.providerEventId, payload.type, payload.occurredAt || new Date().toISOString(), JSON.stringify(payload.raw || payload), Boolean(payload.signatureValid)]);
    return { inserted: r.rowCount === 1, event: r.rows[0] || null };
  });
}
async function inbound(payload) {
  return transaction(async (c) => {
    const root = payload.inReplyTo ? await c.query('select id,contact_id from lucian.messages where provider_message_id=$1', [payload.inReplyTo]) : { rows: [] };
    const info = root.rows[0] || {};
    let conversationId = null;
    if (info.contact_id) {
      const conv = await c.query(`insert into lucian.conversations(contact_id,root_message_id,subject) values($1,$2,$3) returning id`, [info.contact_id, info.id, payload.subject || null]);
      conversationId = conv.rows[0].id;
    }
    const r = await c.query(`insert into lucian.inbound_messages(conversation_id,contact_id,provider,provider_message_id,in_reply_to,from_address,to_address,subject,body_text,body_html,received_at,raw_payload)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) on conflict(provider,provider_message_id) do nothing returning *`,
      [conversationId, info.contact_id || null, payload.provider, payload.providerMessageId, payload.inReplyTo || null, payload.from, payload.to || null, payload.subject || null, payload.text || null, payload.html || null, payload.receivedAt || new Date().toISOString(), JSON.stringify(payload.raw || payload)]);
    return { inserted: r.rowCount === 1, inbound: r.rows[0] || null, conversationId };
  });
}
async function dueFollowups(limit = 10) {
  const r = await query(`select cc.*, c.full_name, c.email, co.trading_name, co.legal_name
    from lucian.campaign_contacts cc join lucian.contacts c on c.id=cc.contact_id join lucian.companies co on co.id=c.company_id
    where cc.status='contacted' and cc.next_action_at<=now() and c.status='verified'
      and not exists(select 1 from lucian.suppression_list s where s.email=c.email)
      and not exists(select 1 from lucian.messages m where m.contact_id=c.id and m.status in ('replied','bounced','complained','unsubscribed'))
    order by cc.next_action_at limit $1`, [Math.max(1, Math.min(50, Number(limit))) ]);
  return r.rows;
}
async function saveAutomationError(payload) {
  await query(`insert into lucian.audit_log(actor_type,actor_id,action,entity_type,entity_id,request_id,after_data)
    values('n8n',$1,'workflow_error','workflow',$2,$3,$4::jsonb)`, [payload.executionId || 'unknown', payload.workflowId || 'unknown', payload.executionId || null, JSON.stringify(payload)]);
  return { stored: true };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `<scrubbed-url-domain> || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/health/live') return send(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/health/ready') { const db = await health(); return send(res, 200, { ok: true, db }); }
    if (!url.pathname.startsWith('/internal/') || !authorized(req)) return send(res, 401, { error: 'unauthorized' });
    const data = ['POST','PUT','PATCH'].includes(req.method) ? await body(req) : {};
    if (req.method === 'POST' && url.pathname === '/internal/research/jobs/claim') return send(res, 200, await claimResearch(data));
    const researchId = id(url.pathname, '/internal/research/jobs/', '/complete');
    if (req.method === 'POST' && researchId) return send(res, 200, await completeResearch(researchId, data));
    if (req.method === 'POST' && url.pathname === '/internal/messages/claim') return send(res, 200, await claimMessage());
    for (const action of ['preflight','submitted','failed']) {
      const messageId = id(url.pathname, '/internal/messages/', `/${action}`);
      if (req.method === 'POST' && messageId) return send(res, 200, await ({ preflight, submitted, failed }[action])(messageId, data));
    }
    if (req.method === 'POST' && url.pathname === '/internal/email-events') return send(res, 200, await persistEvent(data));
    if (req.method === 'POST' && url.pathname === '/internal/inbound-replies') return send(res, 200, await inbound(data));
    if (req.method === 'GET' && url.pathname === '/internal/followups/due') return send(res, 200, { items: await dueFollowups(url.searchParams.get('limit')) });
    if (req.method === 'POST' && url.pathname === '/internal/automation-errors') return send(res, 200, await saveAutomationError(data));
    return send(res, 404, { error: 'not_found' });
  } catch (error) {
    console.error(error);
    return send(res, error.status || 500, { error: error.message || 'internal_error' });
  }
});
server.listen(PORT, HOST, () => console.log(`Lucian internal API listening on ${HOST}:${PORT}`));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, async () => { server.close(); await closeDb(); process.exit(0); });
