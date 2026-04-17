'use strict';

const crypto = require('crypto');

const { parseRequest, parseFilters, parseSort }     = require('./parser');
const { buildResponse, buildErrorResponse }         = require('./response');
const { sanitizeFilters, sanitizeSort }             = require('./utils/validate');

// ─── PaginateValidationError ──────────────────────────────────────────────────

class PaginateValidationError extends Error {
  constructor(errors) {
    super(errors[0]?.message || 'Validation failed');
    this.name       = 'PaginateValidationError';
    this.statusCode = 400;
    this.errors     = errors;
  }
}

// ─── Dev Warning ──────────────────────────────────────────────────────────────

function devWarn(msg) {
  console.warn(`\x1b[33m[paginate-express]\x1b[0m ${msg}`);
}

// ─── Whitelist ────────────────────────────────────────────────────────────────

function applyFilterWhitelist(node, allowed) {
  if (!node || !allowed) return node;
  if (node.type === 'compound') {
    const conditions = node.conditions
      .map(c => ({ ...c, node: applyFilterWhitelist(c.node, allowed) }))
      .filter(c => c.node !== null);
    return conditions.length ? { ...node, conditions } : null;
  }
  if (node.type === 'simple') {
    const fields = node.field.split(',').map(f => f.trim());
    return fields.every(f => allowed.includes(f)) ? node : null;
  }
  return null;
}

// ─── Cache Key ────────────────────────────────────────────────────────────────

function getModelId(model, options) {
  if (options.cachePrefix)         return options.cachePrefix;
  if (model.tableName)             return model.tableName;
  if (model.metadata?.tableName)   return model.metadata.tableName;
  if (model.modelName)             return model.modelName;
  if (options.table)               return options.table;
  return 'default';
}

function buildCacheKey(modelId, parsed) {
  const payload = JSON.stringify({ modelId, ...parsed });
  return crypto.createHash('md5').update(payload).digest('hex');
}

// ─── ORM Auto-Detection ───────────────────────────────────────────────────────

function detectAdapter(model) {
  if (typeof model.findAndCountAll === 'function')                                           return 'sequelize';
  if (typeof model.createQueryBuilder === 'function')                                       return 'typeorm';
  if (typeof model.findMany === 'function' && typeof model.findUnique === 'function'
    && typeof model.count === 'function' && !model.schema)                                  return 'prisma';
  if (model.schema && typeof model.find === 'function'
    && typeof model.countDocuments === 'function')                                          return 'mongoose';
  if (typeof model.toSQL === 'function' && typeof model.clone === 'function')               return 'knex';
  throw new Error(
    '[paginate-express] Cannot detect ORM. Pass adapter explicitly:\n' +
    '  pg.with(Model, "sequelize" | "typeorm" | "prisma" | "mongoose" | "knex")',
  );
}

function loadAdapter(name) {
  switch (name) {
    case 'sequelize': return require('./adapters/sequelize');
    case 'typeorm':   return require('./adapters/typeorm');
    case 'prisma':    return require('./adapters/prisma');
    case 'mongoose':  return require('./adapters/mongoose');
    case 'knex':      return require('./adapters/knex');
    default: throw new Error(`[paginate-express] Unknown adapter "${name}".`);
  }
}

// ─── Strict Mode Validation ───────────────────────────────────────────────────

function collectStrictErrors(query) {
  const errors = [];
  const q = query || {};

  if (q.page !== undefined && (isNaN(Number(q.page)) || Number(q.page) < 0)) {
    errors.push({ field: 'page', message: '?page must be a non-negative integer' });
  }
  if (q.size !== undefined && (isNaN(Number(q.size)) || Number(q.size) < 1)) {
    errors.push({ field: 'size', message: '?size must be a positive integer' });
  }
  if (q.filters !== undefined && q.filters !== '') {
    try { JSON.parse(q.filters); } catch {
      errors.push({ field: 'filters', message: '?filters must be valid JSON' });
    }
  }

  return errors;
}

// ─── Builder (fluent chain) ───────────────────────────────────────────────────

class PaginateBuilder {
  constructor(model, adapter, config) {
    this._model       = model;
    this._adapter     = adapter;
    this._config      = config;
    this._req         = null;
    this._opts        = {};
    this._transformFn = null;
  }

  request(req)  { this._req  = req;                         return this; }
  options(opts) { this._opts = { ...this._opts, ...opts };  return this; }
  transform(fn) { this._transformFn = fn;                   return this; }

  // ── Shared setup (used by both response() and exportAll()) ─────────────────
  _setup() {
    const parsed = parseRequest(this._req, this._config);
    const q      = this._req.query || {};
    const dev    = this._config.devMode;

    // 1. Strict mode input validation
    if (this._config.strictMode) {
      const errors = collectStrictErrors(q);
      if (errors.length) throw new PaginateValidationError(errors);
    }

    // 2. Size cap warning
    if (dev && q.size && parseInt(q.size) > this._config.maxSize) {
      devWarn(`?size=${q.size} exceeds maxSize (${this._config.maxSize}), capped to ${this._config.maxSize}`);
    }

    // 3. Sanitize (SQL injection protection)
    const preFilters = parsed.filters;
    const preSort    = [...parsed.sort];
    parsed.filters   = sanitizeFilters(parsed.filters);
    parsed.sort      = sanitizeSort(parsed.sort);

    if (dev) {
      if (JSON.stringify(preFilters) !== JSON.stringify(parsed.filters)) {
        devWarn('Some filter fields were removed — unsafe field names detected');
      }
      if (preSort.length !== parsed.sort.length) {
        const removed = preSort.filter(r => !parsed.sort.find(s => s.field === r.field)).map(s => s.field);
        devWarn(`Sort fields removed (unsafe): ${removed.join(', ')}`);
      }
    }

    // 4. Whitelist
    const allowedFilters = this._opts.allowedFilters ?? this._config.allowedFilters ?? null;
    const allowedSorts   = this._opts.allowedSorts   ?? this._config.allowedSorts   ?? null;

    if (allowedFilters) {
      const before   = JSON.stringify(parsed.filters);
      parsed.filters = applyFilterWhitelist(parsed.filters, allowedFilters);
      if (dev && before !== JSON.stringify(parsed.filters)) {
        devWarn('Some filters were blocked by allowedFilters whitelist');
      }
    }
    if (allowedSorts) {
      const beforeLen = parsed.sort.length;
      parsed.sort     = parsed.sort.filter(s => allowedSorts.includes(s.field));
      if (dev && beforeLen !== parsed.sort.length) {
        devWarn('Some sort fields were blocked by allowedSorts whitelist');
      }
    }

    // 5. Field selector whitelist
    const allowedFields = this._opts.allowedFields ?? this._config.allowedFields ?? null;
    if (allowedFields && parsed.fields) {
      const beforeLen  = parsed.fields.length;
      parsed.fields    = parsed.fields.filter(f => allowedFields.includes(f));
      if (dev && beforeLen !== parsed.fields.length) {
        devWarn('Some ?fields= values were blocked by allowedFields whitelist');
      }
      if (parsed.fields.length === 0) parsed.fields = null;
    }

    // 6. Default sort fallback
    if (parsed.sort.length === 0 && this._config.defaultSort) {
      const ds    = this._config.defaultSort;
      parsed.sort = Array.isArray(ds) ? ds : parseSort(ds);
    }

    // 7. Multi-tenant injection
    if (this._config.tenantField && this._config.tenantResolver) {
      const tenantValue = this._config.tenantResolver(this._req);
      if (tenantValue != null) {
        this._opts = {
          ...this._opts,
          where: { ...(this._opts.where || {}), [this._config.tenantField]: tenantValue },
        };
        if (dev) devWarn(`Multi-tenant: injected ${this._config.tenantField} = ${tenantValue}`);
      }
    }

    return parsed;
  }

  async response() {
    if (!this._req) throw new Error('[paginate-express] Call .request(req) before .response()');

    let parsed;
    try { parsed = this._setup(); }
    catch (err) {
      if (this._config.errorEnabled) return buildErrorResponse(err.message, {});
      throw err;
    }

    // beforeQuery hook
    const beforeQuery = this._opts.beforeQuery ?? this._config.beforeQuery ?? null;
    if (beforeQuery) await beforeQuery(parsed);

    // Cache read
    const cache    = this._opts.cacheAdapter ?? this._config.cacheAdapter ?? null;
    const cacheTTL = this._opts.cacheTTL     ?? this._config.cacheTTL     ?? null;
    let cacheKey   = null;

    if (cache) {
      const modelId = getModelId(this._model, this._opts);
      cacheKey      = buildCacheKey(modelId, parsed);
      const hit     = await cache.get(cacheKey);
      if (hit) {
        this._config.onCacheHit?.(cacheKey, modelId);
        return hit;
      }
      this._config.onCacheMiss?.(cacheKey, modelId);
    }

    const start = Date.now();
    try {
      const adapterName           = this._adapter || detectAdapter(this._model);
      const adapter               = loadAdapter(adapterName);
      const { items: raw, total } = await adapter.execute(this._model, parsed, this._opts);

      this._config.onQuery?.(parsed, Date.now() - start, adapterName);

      const afterQuery = this._opts.afterQuery ?? this._config.afterQuery ?? null;
      let items = raw;
      if (afterQuery) {
        const returned = await afterQuery(items, total, parsed);
        if (Array.isArray(returned)) items = returned;
      }

      if (this._transformFn) items = items.map(this._transformFn);

      const result = buildResponse(items, total, parsed, {
        links: this._config.links,
        req:   this._req,
      });

      if (cache && cacheKey) await cache.set(cacheKey, result, cacheTTL);
      return result;
    } catch (err) {
      this._config.onError?.(err, parsed);
      if (this._config.errorEnabled) return buildErrorResponse(err.message, parsed);
      throw err;
    }
  }

  /**
   * Fetch ALL matching records (no pagination) — for CSV/Excel export.
   * Skips COUNT, respects same filters/sort/sanitization/whitelist as response().
   * @returns {Promise<Array>} flat array of items
   */
  async exportAll() {
    if (!this._req) throw new Error('[paginate-express] Call .request(req) before .exportAll()');

    let parsed;
    try { parsed = this._setup(); }
    catch (err) { throw err; }

    const maxExportSize = this._opts.maxExportSize ?? this._config.maxExportSize ?? 10000;
    const exportParsed  = { ...parsed, page: 0, size: maxExportSize };

    if (this._config.devMode) {
      devWarn(`exportAll() — fetching up to ${maxExportSize} records (set maxExportSize to override)`);
    }

    const adapterName = this._adapter || detectAdapter(this._model);
    const adapter     = loadAdapter(adapterName);
    const { items: raw } = await adapter.execute(this._model, exportParsed, {
      ...this._opts,
      skipCount: true,
    });

    let items = raw;
    const afterQuery = this._opts.afterQuery ?? this._config.afterQuery ?? null;
    if (afterQuery) {
      const returned = await afterQuery(items, null, exportParsed);
      if (Array.isArray(returned)) items = returned;
    }

    return this._transformFn ? items.map(this._transformFn) : items;
  }
}

// ─── Paginate Class ───────────────────────────────────────────────────────────

class Paginate {
  /**
   * @param {object}   config
   * @param {number}   config.defaultSize          - default page size (default: 10)
   * @param {number}   config.maxSize              - max allowed page size (default: 1000)
   * @param {number}   config.maxExportSize        - max records for exportAll() (default: 10000)
   * @param {number}   config.pageBase             - 0 or 1 (default: 0)
   * @param {boolean}  config.fieldSelectorEnabled - enable ?fields= param (default: false)
   * @param {boolean}  config.errorEnabled         - catch errors → return in response (default: false)
   * @param {boolean}  config.strictMode           - throw 400 on invalid ?page/?size/?filters (default: false)
   * @param {boolean}  config.devMode              - log warnings for sanitized/capped params (default: false)
   * @param {boolean}  config.links                - include HATEOAS links in response (default: false)
   * @param {string[]} config.allowedFilters        - whitelist of filterable fields
   * @param {string[]} config.allowedSorts          - whitelist of sortable fields
   * @param {string[]} config.allowedFields         - whitelist of selectable fields via ?fields=
   * @param {Array|string} config.defaultSort       - fallback sort when ?sort is absent
   * @param {string}   config.tenantField           - auto-inject tenant condition (column name)
   * @param {Function} config.tenantResolver        - (req) => tenantValue
   * @param {object}   config.cacheAdapter          - RedisCache | MemoryCache | DiskCache | custom
   * @param {number}   config.cacheTTL              - global cache TTL in seconds (default: 60)
   * @param {Function} config.beforeQuery           - async (parsed) => void
   * @param {Function} config.afterQuery            - async (items, total, parsed) => items | void
   * @param {Function} config.onError               - (err, parsed) => void — called before errorEnabled swallows
   * @param {Function} config.onCacheHit            - (key, modelId) => void
   * @param {Function} config.onCacheMiss           - (key, modelId) => void
   * @param {Function} config.onQuery               - (parsed, durationMs, adapterName) => void
   */
  constructor(config = {}) {
    this.config = {
      defaultSize:          10,
      maxSize:              1000,
      maxExportSize:        10000,
      pageBase:             0,
      fieldSelectorEnabled: false,
      errorEnabled:         false,
      strictMode:           false,
      devMode:              false,
      links:                false,
      allowedFilters:       null,
      allowedSorts:         null,
      allowedFields:        null,
      defaultSort:          null,
      tenantField:          null,
      tenantResolver:       null,
      cacheAdapter:         null,
      cacheTTL:             60,
      beforeQuery:          null,
      afterQuery:           null,
      onError:              null,
      onCacheHit:           null,
      onCacheMiss:          null,
      onQuery:              null,
      ...config,
    };
  }

  with(model, adapter = null) {
    return new PaginateBuilder(model, adapter, this.config);
  }
}

// ─── Express Middleware ───────────────────────────────────────────────────────

function middleware(config = {}) {
  const pg = new Paginate(config);
  return (req, _res, next) => {
    req.paginate = (model, adapter = null, opts = {}) =>
      pg.with(model, adapter).options(opts).request(req).response();
    req.paginateExport = (model, adapter = null, opts = {}) =>
      pg.with(model, adapter).options(opts).request(req).exportAll();
    next();
  };
}

// ─── Factory ──────────────────────────────────────────────────────────────────

function New(config = {}) { return new Paginate(config); }

// ─── Exports ──────────────────────────────────────────────────────────────────

const { RedisCache }  = require('./cache/redis');
const { MemoryCache } = require('./cache/memory');
const { DiskCache }   = require('./cache/disk');

module.exports = { New, Paginate, middleware, RedisCache, MemoryCache, DiskCache, PaginateValidationError };
