// The formatters and collators of `Intl` are slow to build, so they are kept by locale or time zone.
// Those names come from a document or a host, so what is kept has a bound: a server that reads many
// documents must not grow with every name it has seen.

/** The most entries of one cache. A page uses one or two; the rest is room for a server. */
export const CACHE_MAX = 50;

/** Keep `value` under `key`, and let go of the entry kept first when the cache is full. */
export function remember<K, V>(cache: Map<K, V>, key: K, value: V): V {
  if (cache.size >= CACHE_MAX && !cache.has(key)) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, value);
  return value;
}
