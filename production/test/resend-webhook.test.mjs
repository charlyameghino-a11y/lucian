import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyResendWebhook, normalizeResendEvent } from '../lib/resend-webhook.mjs';

const secretBytes = Buffer.from('lucian-resend-webhook-test-secret-32');
const secret = `whsec_${secretBytes.toString('base64')}`;
function signed(rawBody, timestamp = 1_800_000_000, id = 'msg_test_123') {
  const signature = crypto.createHmac('sha256', secretBytes).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  return { headers: { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${signature}` }, now: timestamp * 1000 };
}

test('acepta una firma Resend válida usando el cuerpo crudo', () => {
  const rawBody = JSON.stringify({ type: 'email.delivered', created_at: '2027-01-15T10:00:00Z', data: { email_id: 'email_1' } });
  const input = signed(rawBody);
  const result = verifyResendWebhook({ rawBody, headers: input.headers, secret, now: input.now });
  assert.equal(result.valid, true);
  assert.equal(result.payload.data.email_id, 'email_1');
});

test('rechaza cuerpo alterado', () => {
  const original = JSON.stringify({ type: 'email.delivered', data: { email_id: 'email_1' } });
  const input = signed(original);
  assert.throws(() => verifyResendWebhook({ rawBody: `${original} `, headers: input.headers, secret, now: input.now }), /inválida/);
});

test('rechaza firmas fuera de la ventana de cinco minutos', () => {
  const rawBody = JSON.stringify({ type: 'email.sent', data: { email_id: 'email_2' } });
  const input = signed(rawBody);
  assert.throws(() => verifyResendWebhook({ rawBody, headers: input.headers, secret, now: input.now + 301_000 }), /ventana temporal/);
});

test('acepta cualquiera de varias firmas v1', () => {
  const rawBody = JSON.stringify({ type: 'email.bounced', data: { email_id: 'email_3' } });
  const input = signed(rawBody);
  input.headers['svix-signature'] = `v1,${Buffer.alloc(32).toString('base64')} ${input.headers['svix-signature']}`;
  assert.equal(verifyResendWebhook({ rawBody, headers: input.headers, secret, now: input.now }).valid, true);
});

test('normaliza eventos conocidos y conserva desconocidos', () => {
  assert.equal(normalizeResendEvent({ type: 'email.complained', data: { email_id: 'e1' } }, 's1').type, 'complained');
  assert.equal(normalizeResendEvent({ type: 'future.event', data: { email_id: 'e2' } }, 's2').type, 'unknown');
});
