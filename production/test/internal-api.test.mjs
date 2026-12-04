import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const port = 3199;
let child;
async function waitFor(url) {
  for (let i = 0; i < 50; i += 1) {
    try { const response = await fetch(url); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('La API no arrancó a tiempo');
}

test.before(async () => {
  child = spawn(process.execPath, ['internal-api.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, INTERNAL_PORT: String(port), LUCIAN_INTERNAL_TOKEN: 'test-token', DATABASE_URL: 'postgresql://invalid:invalid@127.0.0.1:1/invalid' },
    stdio: 'ignore',
  });
  await waitFor(`<scrubbed-url-domain>);
});
test.after(() => child?.kill('SIGTERM'));

test('health/live contesta sin exponer secretos', async () => {
  const response = await fetch(`<scrubbed-url-domain>);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test('los endpoints internos rechazan peticiones sin Bearer', async () => {
  const response = await fetch(`<scrubbed-url-domain>, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'unauthorized' });
});

test('los endpoints internos rechazan un Bearer incorrecto', async () => {
  const response = await fetch(`<scrubbed-url-domain>, { method: 'POST', headers: { authorization: 'Bearer wrong' } });
  assert.equal(response.status, 401);
});
