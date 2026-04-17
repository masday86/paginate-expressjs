'use strict';

const fs   = require('fs');
const fsp  = fs.promises;
const path = require('path');

/**
 * Disk cache adapter — async I/O, no blocking.
 * Stores each cache entry as a JSON file.
 */
class DiskCache {
  /**
   * @param {object} options
   * @param {string}  options.dir             - directory to store cache files (default: './.paginate-cache')
   * @param {number}  options.ttl             - default TTL in seconds (default: 300)
   * @param {boolean} options.fallbackOnError - swallow errors silently (default: false)
   */
  constructor({ dir = './.paginate-cache', ttl = 300, fallbackOnError = false } = {}) {
    this.dir      = path.resolve(dir);
    this.ttl      = ttl;
    this._fallback = fallbackOnError;
    fs.mkdirSync(this.dir, { recursive: true }); // sync only at construction, not during requests
  }

  _filepath(key) {
    return path.join(this.dir, key + '.json');
  }

  async get(key) {
    try {
      const raw  = await fsp.readFile(this._filepath(key), 'utf8');
      const data = JSON.parse(raw);
      if (Date.now() > data.expiresAt) {
        await fsp.unlink(this._filepath(key)).catch(() => {});
        return null;
      }
      return data.value;
    } catch (err) {
      if (err.code === 'ENOENT') return null;  // normal cache miss — file doesn't exist yet
      if (this._fallback) return null;
      throw err;
    }
  }

  async set(key, value, ttl) {
    try {
      const expiresAt = Date.now() + (ttl ?? this.ttl) * 1000;
      await fsp.writeFile(
        this._filepath(key),
        JSON.stringify({ value, expiresAt }),
        'utf8',
      );
    } catch (err) {
      if (this._fallback) return;
      throw err;
    }
  }

  /** Remove all expired files. Call periodically (e.g. on startup or via cron). */
  async purgeExpired() {
    try {
      const files = await fsp.readdir(this.dir);
      await Promise.all(files.map(async file => {
        const fp = path.join(this.dir, file);
        try {
          const data = JSON.parse(await fsp.readFile(fp, 'utf8'));
          if (Date.now() > data.expiresAt) await fsp.unlink(fp);
        } catch {
          await fsp.unlink(fp).catch(() => {}); // corrupt file — remove
        }
      }));
    } catch { /* dir might not exist */ }
  }

  /** Flush all files or those matching a glob-style pattern (only * supported). */
  async flush(pattern = '*') {
    try {
      const files = await fsp.readdir(this.dir);
      const regex = pattern === '*'
        ? null
        : new RegExp('^' + pattern.replace(/\*/g, '.*') + '\\.json$');
      await Promise.all(
        files
          .filter(f => !regex || regex.test(f))
          .map(f => fsp.unlink(path.join(this.dir, f)).catch(() => {})),
      );
    } catch { /* dir might not exist */ }
  }
}

module.exports = { DiskCache };
