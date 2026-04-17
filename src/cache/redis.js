'use strict';

/**
 * Redis cache adapter.
 * Compatible with ioredis and redis@4+.
 */
class RedisCache {
  /**
   * @param {object} client   - ioredis or redis@4 client instance
   * @param {object} options
   * @param {number}  options.ttl             - default TTL in seconds (default: 60)
   * @param {string}  options.prefix          - key prefix (default: 'paginate:')
   * @param {boolean} options.fallbackOnError - if true, swallow Redis errors instead of throwing (default: false)
   */
  constructor(client, { ttl = 60, prefix = 'paginate:', fallbackOnError = false } = {}) {
    this.client   = client;
    this.ttl      = ttl;
    this.prefix   = prefix;
    this._fallback = fallbackOnError;
  }

  _key(key) { return this.prefix + key; }

  async get(key) {
    try {
      const raw = await this.client.get(this._key(key));
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      if (this._fallback) return null;   // Redis down → treat as cache miss
      throw err;
    }
  }

  async set(key, value, ttl) {
    try {
      const t   = ttl ?? this.ttl;
      const val = JSON.stringify(value);
      const k   = this._key(key);
      if (typeof this.client.setEx === 'function') {
        await this.client.setEx(k, t, val);      // redis@4+
      } else {
        await this.client.set(k, val, 'EX', t);  // ioredis
      }
    } catch (err) {
      if (this._fallback) return;                // Redis down → skip write silently
      throw err;
    }
  }

  async flush(pattern = '*') {
    try {
      const keys = await this.client.keys(this.prefix + pattern);
      if (keys.length) await this.client.del(keys);
    } catch (err) {
      if (this._fallback) return;
      throw err;
    }
  }
}

module.exports = { RedisCache };
