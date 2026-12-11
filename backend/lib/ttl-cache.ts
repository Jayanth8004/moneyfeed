type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

type CacheStore = {
  values: Map<string, CacheEntry<unknown>>;
  inFlight: Map<string, Promise<unknown>>;
};

const globalForCache = globalThis as unknown as {
  __moneyfeedTtlCache?: CacheStore;
};

function getStore(): CacheStore {
  if (!globalForCache.__moneyfeedTtlCache) {
    globalForCache.__moneyfeedTtlCache = {
      values: new Map(),
      inFlight: new Map(),
    };
  }
  return globalForCache.__moneyfeedTtlCache;
}

/**
 * Process-level TTL cache with in-flight promise deduplication for live feeds.
 */
export async function withTtlCache<T>(
  key: string,
  ttlMs: number,
  enabled: boolean,
  loader: () => Promise<T>,
): Promise<T> {
  if (!enabled || ttlMs <= 0) {
    return loader();
  }

  const store = getStore();
  const now = Date.now();
  const cached = store.values.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const existing = store.inFlight.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const promise = loader()
    .then((result) => {
      if (store.values.size > 250) {
        // Evict oldest entry cleanly without scanning everything.
        const oldestKey = store.values.keys().next().value;
        if (oldestKey) store.values.delete(oldestKey);
      }
      store.values.set(key, { value: result, expiresAt: Date.now() + ttlMs });
      return result;
    })
    .finally(() => {
      store.inFlight.delete(key);
    });

  store.inFlight.set(key, promise);
  return promise;
}
