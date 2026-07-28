// Shared BullMQ/ioredis connection options. Without this, ioredis's own default
// retryStrategy (Math.max(Math.min(Math.exp(times), 20000), 1000)) retries forever with
// no attempt cap - confirmed via node_modules/bullmq/dist/cjs/classes/redis-connection.js.
// Combined with intermittent Upstash DNS failures and the dev server being left running
// for days at a time, that silently burns reconnect cycles indefinitely. This caps it:
// give up after a bounded number of attempts instead of retrying every 20s forever.
const MAX_REDIS_RETRY_ATTEMPTS = 20;
const MAX_REDIS_RETRY_DELAY_MS = 20000;

export function boundedRedisRetryStrategy(times: number): number | null {
  if (times > MAX_REDIS_RETRY_ATTEMPTS) {
    return null; // stop retrying - connection gives up instead of retrying forever
  }
  return Math.min(times * 1000, MAX_REDIS_RETRY_DELAY_MS);
}

// Worker's stalled-job check runs on this interval *forever*, regardless of real job
// volume - confirmed default is 30000ms via node_modules/bullmq/dist/cjs/classes/worker.js.
// Configurable via env so it can be tightened once there's real job traffic to protect;
// defaults to 5 minutes while this is still a low-volume dev project.
export const STALLED_INTERVAL_MS = Number(process.env.BULLMQ_STALLED_INTERVAL_MS) || 300000;

// Reproduced directly against the real Upstash instance: once a plan's request quota is
// exhausted, every command comes back as a Redis-level ReplyError ("max requests limit
// exceeded"), not a connection error. BullMQ's retryIfFailed() treats that as a
// non-connection error and rethrows immediately with no backoff, so the Worker's fetch
// loop hammers Upstash again right away - observed ~400-500ms between attempts, bounded
// only by round-trip time. boundedRedisRetryStrategy above doesn't help here since the
// connection itself never drops. This is matched on message text and used to pause() the
// worker for a cooldown instead, since BullMQ has no built-in backoff for this error class.
export const QUOTA_EXCEEDED_PATTERN = /max requests limit exceeded/i;
export const QUOTA_EXCEEDED_COOLDOWN_MS = Number(process.env.BULLMQ_QUOTA_COOLDOWN_MS) || 60000;
