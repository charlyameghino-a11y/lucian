export class TokenBucketRateLimiter {
  constructor({ capacity = 60, refillPerSecond = 1, maxEntries = 10_000, now = () => Date.now() } = {}) {
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.maxEntries = maxEntries;
    this.now = now;
    this.buckets = new Map();
  }
  consume(key, cost = 1) {
    const timestamp = this.now();
    const current = this.buckets.get(key) || { tokens: this.capacity, at: timestamp };
    const elapsed = Math.max(0, timestamp - current.at) / 1000;
    current.tokens = Math.min(this.capacity, current.tokens + elapsed * this.refillPerSecond);
    current.at = timestamp;
    const allowed = current.tokens >= cost;
    if (allowed) current.tokens -= cost;
    this.buckets.delete(key);
    this.buckets.set(key, current);
    while (this.buckets.size > this.maxEntries) this.buckets.delete(this.buckets.keys().next().value);
    return { allowed, remaining: Math.max(0, Math.floor(current.tokens)), retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((cost - current.tokens) / this.refillPerSecond)) };
  }
}

export function clientKey(req) {
  return String(req.socket?.remoteAddress || 'unknown');
}
