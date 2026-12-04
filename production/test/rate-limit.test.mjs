import test from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucketRateLimiter } from '../lib/rate-limit.mjs';

test('limita al superar la capacidad', () => {
  let now = 0;
  const limiter = new TokenBucketRateLimiter({ capacity: 2, refillPerSecond: 1, now: () => now });
  assert.equal(limiter.consume('ip').allowed, true);
  assert.equal(limiter.consume('ip').allowed, true);
  const blocked = limiter.consume('ip');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 1);
});

test('repone tokens con el tiempo', () => {
  let now = 0;
  const limiter = new TokenBucketRateLimiter({ capacity: 1, refillPerSecond: 1, now: () => now });
  assert.equal(limiter.consume('ip').allowed, true);
  assert.equal(limiter.consume('ip').allowed, false);
  now = 1000;
  assert.equal(limiter.consume('ip').allowed, true);
});
