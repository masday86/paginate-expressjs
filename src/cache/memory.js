'use strict';

/**
 * In-memory LRU cache with optional auto-cleanup.
 */
class MemoryCache {
  /**
   * @param {object} options
   * @param {number}  options.ttl             - default TTL in seconds (default: 60)
   * @param {number}  options.maxSize         - max entries before LRU eviction (default: 100)
   * @param {number}  options.cleanupInterval - sweep interval in seconds, 0 = disabled (default: 0)
   * @param {boolean} options.fallbackOnError - swallow errors silently (default: false)
   */
  constructor({ ttl = 60, maxSize = 100, cleanupInterval = 0, fallbackOnError = false } = {}) {
    this.ttl      = ttl;
    this.maxSize  = maxSize;
    this._store   = new Map();
    this._timer   = null;
    this._fallback = fallbackOnError;

    if (cleanupInterval > 0) {
      this._timer = setInterval(() => this._sweep(), cleanupInterval * 1000);
      if (this._timer.unref) this._timer.unref();
    }
  }

  get(key) {
    try {
      const entry = this._store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) { this._store.delete(key); return null; }
      // Move to end (LRU)
      this._store.delete(key);
      this._store.set(key, entry);
      return entry.value;
    } catch (err) {
      if (this._fallback) return null;
      throw err;
    }
  }

  set(key, value, ttl) {
    try {
      if (this._store.size >= this.maxSize && !this._store.has(key)) {
        this._store.delete(this._store.keys().next().value);
      }
      this._store.set(key, { value, expiresAt: Date.now() + (ttl ?? this.ttl) * 1000 });
    } catch (err) {
      if (this._fallback) return;
      throw err;
    }
  }

  flush(pattern = '*') {
    if (pattern === '*') { this._store.clear(); return; }
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
    for (const key of this._store.keys()) {
      if (regex.test(key)) this._store.delete(key);
    }
  }

  destroy() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this._store.clear();
  }

  get size() { return this._store.size; }

  _sweep() {
    const now = Date.now();
    for (const [key, entry] of this._store) {
      if (now > entry.expiresAt) this._store.delete(key);
    }
  }
}

module.exports = { MemoryCache };
