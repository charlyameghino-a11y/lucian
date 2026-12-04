import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { verifyResendWebhook, normalizeResendEvent } from './lib/resend-webhook.mjs';
import { query, transaction, closeDb } from './lib/db.mjs';

const HOST = process.env.WEBHOOK_HOST || '0.0.0.0';
const PORT = Number(process.env.WEBHOOK_PORT || 3200);
const MAX_BODY = Number(process.env.WEBHOOK_MAX_BODY || 1_048_576);

async function secret(name, fileName) {
  if (process.env[name]) return process.env[name].trim();
  if (process.env[fileName]) return (await readFile(process.env[fileName], 'utf8')).trim();
  return '';
}
const RESEND_WEBHOOK_SECRET = await secret('RESEND_WEBHOOK_SECRET', 'RESEND_WEBHOOK_SECRET_FILE');
if (!RESEND_WEBHOOK_SECRET) throw new Error('Falta RESEND_WEBHOOK_SECRET o RESEND_WEBHOOK_SECRET_FILE');

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'cache-control': 'no-store' });
  res.end(payload);
}
async function rawBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Payload demasiado grande'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
async function persistEvent(payload) {
  return transaction(async (client) => {
    const message = await client.query('select id from lucian.messages where provider=$1 and provider_message_id=$2', [payload.provider, payload.providerMessageId]);
    const result = await client.query(`insert into lucian.message_events(message_id,provider,provider_event_id,type,occurred_at,payload,signature_valid)
      values($1,$2,$3,$4,$5,$6::jsonb,true) on conflict(provider,provider_event_id) do nothing returning id`,
      [message.rows[0]?.id || null, payload.provider, payload.providerEventId, payload.type, payload.occurredAt, JSON.stringify(payload.raw)]);
    if (payload.type === 'bounced_hard' || payload.type === 'complained' || payload.type === 'unsubscribed') {
      const address = payload.raw?.data?.to?.[0] || payload.raw?.data?.to || null;
      if (address) await client.query(`insert into lucian.suppression_list(email,reason,source) values($1,$2,'resend') on conflict do nothing`, [address, payload.type]);
    }
    return { inserted: result.rowCount === 1 };
  });
}

export function createResendWebhookServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `<scrubbed-url-domain> || 'localhost'}`);
      if (req.method === 'GET' && url.pathname === '/health/live') return send(res, 200, { ok: true });
      if (req.method !== 'POST' || url.pathname !== '/webhooks/resend') return send(res, 404, { error: 'not_found' });
      const raw = await rawBody(req);
      const verified = verifyResendWebhook({ rawBody: raw, headers: req.headers, secret: RESEND_WEBHOOK_SECRET });
      const event = normalizeResendEvent(verified.payload, verified.messageId);
      if (!event.providerMessageId) return send(res, 400, { error: 'missing_provider_message_id' });
      const result = await persistEvent(event);
      return send(res, 200, { ok: true, inserted: result.inserted });
    } catch (error) {
      console.error('[resend-webhook]', error.message);
      return send(res, error.status || 400, { error: error.message || 'invalid_webhook' });
    }
  });
}

if (process.env.NODE_ENV !== 'test') {
  const server = createResendWebhookServer();
  server.listen(PORT, HOST, () => console.log(`Resend webhook listening on ${HOST}:${PORT}`));
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, async () => { server.close(); await closeDb(); process.exit(0); });
}
