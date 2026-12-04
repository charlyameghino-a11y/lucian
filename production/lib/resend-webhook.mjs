import crypto from 'node:crypto';

const DEFAULT_TOLERANCE_SECONDS = 300;

function header(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  const value = key ? headers[key] : '';
  return Array.isArray(value) ? value[0] : String(value || '');
}

function safeEqualBase64(expected, provided) {
  try {
    const a = Buffer.from(expected, 'base64');
    const b = Buffer.from(provided, 'base64');
    return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyResendWebhook({ rawBody, headers, secret, now = Date.now(), toleranceSeconds = DEFAULT_TOLERANCE_SECONDS }) {
  if (typeof rawBody !== 'string' && !Buffer.isBuffer(rawBody)) throw new Error('El cuerpo debe conservarse sin modificar.');
  if (!secret || !String(secret).startsWith('whsec_')) throw new Error('RESEND_WEBHOOK_SECRET no es válido.');

  const messageId = header(headers, 'svix-id') || header(headers, 'webhook-id');
  const timestampText = header(headers, 'svix-timestamp') || header(headers, 'webhook-timestamp');
  const signatureHeader = header(headers, 'svix-signature') || header(headers, 'webhook-signature');
  const timestamp = Number(timestampText);
  if (!messageId || !Number.isFinite(timestamp) || !signatureHeader) throw new Error('Faltan cabeceras de firma de Resend.');

  const age = Math.abs(Math.floor(now / 1000) - timestamp);
  if (age > toleranceSeconds) throw new Error('La firma está fuera de la ventana temporal permitida.');

  const keyPart = String(secret).slice('whsec_'.length);
  let key;
  try { key = Buffer.from(keyPart, 'base64'); } catch { throw new Error('El secreto de firma no tiene formato base64 válido.'); }
  if (!key.length) throw new Error('El secreto de firma está vacío.');

  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const signedContent = `${messageId}.${timestampText}.${payload}`;
  const expected = crypto.createHmac('sha256', key).update(signedContent).digest('base64');
  const valid = signatureHeader.split(/\s+/).some((entry) => {
    const [version, signature] = entry.split(',', 2);
    return version === 'v1' && signature && safeEqualBase64(expected, signature);
  });
  if (!valid) throw new Error('Firma de Resend inválida.');
  return { valid: true, messageId, timestamp, payload: JSON.parse(payload) };
}

export function normalizeResendEvent(event, svixId) {
  const types = {
    'email.sent': 'submitted',
    'email.delivered': 'delivered',
    'email.delivery_delayed': 'deferred',
    'email.bounced': 'bounced_hard',
    'email.complained': 'complained',
    'email.suppressed': 'unsubscribed',
    'email.opened': 'opened',
    'email.clicked': 'clicked',
  };
  return {
    provider: 'resend',
    providerEventId: svixId,
    providerMessageId: event?.data?.email_id || event?.data?.id || null,
    type: types[event?.type] || 'unknown',
    occurredAt: event?.created_at || new Date().toISOString(),
    signatureValid: true,
    raw: event,
  };
}
