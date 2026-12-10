
import 'dotenv/config';
import { createClient } from 'redis';

// Local development uses local Redis.
// Vercel will provide the managed Redis URL through REDIS_URL.
const redisUrl =
  process.env.REDIS_URL || 'redis://127.0.0.1:6379';

export const redisClient = createClient({
  url: redisUrl,
});

// Reuse the connection attempt within the same running instance.
let redisConnectionPromise: Promise<void> | null = null;

redisClient.on('error', (error) => {
  console.error('[Redis] Connection error:', error.message);
});

redisClient.on('ready', () => {
  console.log('[Redis] Connected and ready.');
});

redisClient.on('reconnecting', () => {
  console.log('[Redis] Reconnecting...');
});

export async function connectRedis(): Promise<void> {
  // An established connection is already available.
  if (redisClient.isReady) {
    return;
  }

  // If the client is already connecting or reconnecting, do not start another connection.
  if (redisClient.isOpen) {
    if (redisConnectionPromise) {
      return redisConnectionPromise;
    }

    return;
  }

  // The client is closed, so a new attempt can be made.
  redisConnectionPromise = null;

  // Start one connection attempt and share its promise.
  redisConnectionPromise = redisClient
    .connect()
    .then(() => {
      console.log('[Redis] Initial connection established.');
    })
    .catch((error) => {
      // Allow a future explicit connection attempt after failure.
      redisConnectionPromise = null;

      console.error('[Redis] Initial connection failed:', error);

      throw error;
    });

  return redisConnectionPromise;
}

// Attempt reconnection in the background when Redis is fully closed.
function reconnectRedisInBackground(): void {
  if (!redisClient.isReady && !redisClient.isOpen) {
    void connectRedis().catch((error) => {
      console.error('[Redis] Reconnection attempt failed:', error);
    });
  }
}

export async function getCached<T>(
  key: string,
): Promise<T | null> {
  try {
    if (!redisClient.isReady) {
      reconnectRedisInBackground();
      return null;
    }

    console.log('[Redis Cache] Reading:', {
      key,
      isReady: redisClient.isReady,
    });

    const value = await redisClient.get(key);

    if (value === null) {
      return null;
    }

    return JSON.parse(value) as T;
  } catch (error) {
    console.error('[Redis] Cache read failed:', error);
    return null;
  }
}

export async function setCached(
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  console.log('[Redis Cache] Attempting write:', {
    key,
    isOpen: redisClient.isOpen,
    isReady: redisClient.isReady,
  });

  try {
    if (!redisClient.isReady) {
      reconnectRedisInBackground();

      console.error(
        '[Redis Cache] Write skipped: Redis is not ready.',
      );

      return;
    }

    const result = await redisClient.set(
      key,
      JSON.stringify(value),
      { EX: ttlSeconds },
    );

    console.log('[Redis Cache] Write result:', result, 'Key:', key);
  } catch (error) {
    console.error('[Redis] Write failed:', key, error);
  }
}

export async function deleteCached(
  ...keys: string[]
): Promise<void> {
  try {
    if (keys.length === 0) {
      return;
    }

    if (!redisClient.isReady) {
      reconnectRedisInBackground();
      return;
    }

    await redisClient.del(keys);
  } catch (error) {
    console.error('[Redis] Cache invalidation failed:', error);
  }
}
