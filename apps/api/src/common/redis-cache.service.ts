import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { boundedRedisRetryStrategy } from './redis-connection.constants';

/**
 * Milestone 5: thin, generic key-value wrapper over the same Upstash Redis
 * instance already used for CSV import's BullMQ queue (see
 * products.service.ts) - reused rather than provisioning new caching
 * infrastructure. Not BullMQ-specific: plain get/set/incr for the AI
 * Dashboard's response caching and per-tenant rate limiting. Same bounded
 * retry strategy as the existing BullMQ connection, for the same reason
 * (an unbounded default retryStrategy silently retries forever against
 * intermittent Upstash DNS failures on a long-running dev server).
 */
@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL!, {
      retryStrategy: boundedRedisRetryStrategy,
      maxRetriesPerRequest: 3,
    });
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  /**
   * Atomic per-key counter for rate limiting - INCR always returns the
   * post-increment count, and the TTL is only (re)armed on the very first
   * increment (count === 1) so it expires `ttlSeconds` after the *first*
   * call in the window, not extended on every subsequent call.
   */
  async incrWithTtl(key: string, ttlSeconds: number): Promise<number> {
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return count;
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
