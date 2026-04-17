# paginate-express

> Simple way to paginate ORM results in Express.js — inspired by [morkid/paginate](https://github.com/morkid/paginate) for Golang/GORM.

Supports **Sequelize**, **TypeORM**, **Prisma**, **Mongoose**, and **Knex** with a unified fluent API, automatic filter/sort/search parsing from query string, security whitelisting, response transformer, lifecycle hooks, monitoring, and optional **Redis**, **Memory**, or **Disk** caching.

---

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Query Parameters](#query-parameters)
- [Filter Operators](#filter-operators)
- [Filter Examples](#filter-examples)
- [Response Format](#response-format)
- [ORM Adapters](#orm-adapters)
  - [Sequelize](#sequelize)
  - [TypeORM](#typeorm)
  - [Prisma](#prisma)
  - [Mongoose](#mongoose)
  - [Knex](#knex)
- [Configuration](#configuration)
- [Security — Field & Sort Whitelisting](#security--field--sort-whitelisting)
- [Multi-Column Search](#multi-column-search)
- [Response Transformer](#response-transformer)
- [Lifecycle Hooks](#lifecycle-hooks)
- [Monitoring Hooks](#monitoring-hooks)
- [Caching](#caching)
  - [Redis Cache](#redis-cache)
  - [Memory Cache](#memory-cache)
  - [Disk Cache](#disk-cache)
  - [Custom Cache Adapter](#custom-cache-adapter)
- [Field Selection](#field-selection)
- [Strict Mode](#strict-mode)
- [Dev Mode](#dev-mode)
- [Skip COUNT Query](#skip-count-query)
- [Export All](#export-all)
- [Multi-Tenant](#multi-tenant)
- [Cache Fallback (Resilience)](#cache-fallback-resilience)
- [Express Middleware](#express-middleware)
- [Per-Route Options](#per-route-options)
- [Database Support Matrix](#database-support-matrix)

---

## Installation

```bash
npm install paginate-express
```

Install the ORM of your choice (all are optional peer dependencies):

```bash
# Sequelize
npm install sequelize

# TypeORM
npm install typeorm

# Prisma
npm install @prisma/client

# Mongoose
npm install mongoose

# Knex
npm install knex
```

For Redis caching:

```bash
npm install ioredis
# or
npm install redis
```

---

## Quick Start

```js
const express  = require('express')
const paginate = require('paginate-express')

const app = express()
const pg  = paginate.New({ defaultSize: 20 })

app.get('/articles', async (req, res) => {
  const page = await pg.with(Article).request(req).response()
  res.json(page)
})
```

That's it. The library reads `page`, `size`, `sort`, and `filters` directly from the HTTP query string — no extra code needed.

---

## Query Parameters

| Parameter | Type   | Default | Description |
|-----------|--------|---------|-------------|
| `page`    | number | `0`     | Page index, **starts from 0** |
| `size`    | number | `10`    | Items per page |
| `sort`    | string | —       | Comma-separated fields. Prefix `-` or suffix `:desc` for descending |
| `filters` | JSON   | —       | JSON-encoded filter array |
| `search`  | string | —       | Keyword search across `searchableColumns` |
| `fields`  | string | —       | Comma-separated field names _(requires `fieldSelectorEnabled: true`)_ |

### Examples

```
GET /articles?page=0&size=10
GET /articles?page=2&size=25&sort=-createdAt,title
GET /articles?page=2&size=25&sort=createdAt:desc,title:asc
GET /articles?filters=["title","like","express"]
GET /articles?filters=[["status","active"],["views",">=",100]]
GET /articles?fields=id,title,author&sort=-createdAt
```

---

## Filter Operators

| Operator   | SQL / DB Equivalent        |
|------------|----------------------------|
| `=`        | `field = value`            |
| `!=`       | `field != value`           |
| `>`        | `field > value`            |
| `<`        | `field < value`            |
| `>=`       | `field >= value`           |
| `<=`       | `field <= value`           |
| `like`     | `LOWER(field) LIKE '%v%'`  |
| `not like` | `LOWER(field) NOT LIKE '%v%'` |
| `between`  | `field BETWEEN a AND b`    |
| `in`       | `field IN (...)`           |
| `not in`   | `field NOT IN (...)`       |
| `is`       | `field IS value`           |
| `is not`   | `field IS NOT value`       |

Logical operators: **`and`**, **`or`**

---

## Filter Examples

```
# Exact match (short form)
?filters=["status","active"]

# Explicit operator
?filters=["title","like","express"]

# Numeric comparison
?filters=["price",">=",50]

# Range
?filters=["age","between",[18,65]]

# In list
?filters=["role","in",["admin","editor"]]

# NULL check
?filters=["deletedAt","is",null]

# Multiple conditions (implicit AND)
?filters=[["status","active"],["views",">=",1000]]

# Explicit OR
?filters=[["status","active"],"or",["featured",true]]

# Mixed AND/OR with nesting
?filters=[[["status","active"],["type","article"]],"or",[["status","draft"],["authorId","=",5]]]

# Multi-column match (OR across columns)
?filters=["price,discount",">=",10]
```

---

## Response Format

Every endpoint returns the same consistent structure (identical to morkid/paginate):

```json
{
  "items":         [],
  "total":         100,
  "page":          0,
  "size":          10,
  "total_pages":   10,
  "max_page":      9,
  "visible":       10,
  "first":         true,
  "last":          false,
  "error":         false,
  "error_message": ""
}
```

| Field           | Description |
|-----------------|-------------|
| `items`         | Array of results for the current page |
| `total`         | Total matching records |
| `page`          | Current page (0-based) |
| `size`          | Requested page size |
| `total_pages`   | Total number of pages |
| `max_page`      | Highest valid page index |
| `visible`       | Number of items on the current page |
| `first`         | `true` if this is the first page |
| `last`          | `true` if this is the last page |
| `error`         | `true` if an error occurred |
| `error_message` | Error detail (only when `errorEnabled: true`) |

---

## ORM Adapters

### Sequelize

```js
const { Sequelize, DataTypes } = require('sequelize')
const sequelize = new Sequelize('sqlite::memory:')

const Article = sequelize.define('Article', {
  title:  DataTypes.STRING,
  status: DataTypes.STRING,
  views:  DataTypes.INTEGER,
})

const pg = paginate.New({ defaultSize: 15 })

app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      where:   { deletedAt: null },   // static conditions
      include: [{ model: Author }],   // eager load
      order:   [['createdAt', 'DESC']], // default sort
    })
    .request(req)
    .response()
  res.json(page)
})
```

**Supported databases:** MySQL · MariaDB · PostgreSQL · SQLite · MSSQL · Oracle

---

### TypeORM

```js
const { AppDataSource } = require('./data-source')
const articleRepo = AppDataSource.getRepository(Article)

app.get('/articles', async (req, res) => {
  const page = await pg.with(articleRepo)
    .options({
      alias:     'article',           // query builder alias (default: 'entity')
      relations: ['author', 'tags'],  // left join relations
      where:     { isPublished: true },
    })
    .request(req)
    .response()
  res.json(page)
})
```

**Supported databases:** MySQL · MariaDB · PostgreSQL · SQLite · MSSQL · Oracle · CockroachDB · MongoDB

---

### Prisma

```js
const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

app.get('/articles', async (req, res) => {
  const page = await pg.with(prisma.article)
    .options({
      where:   { isPublished: true },
      include: { author: true },
    })
    .request(req)
    .response()
  res.json(page)
})
```

**Supported databases:** MySQL · PostgreSQL · SQLite · MSSQL · MongoDB · CockroachDB

---

### Mongoose

```js
const mongoose = require('mongoose')
const Article  = mongoose.model('Article', articleSchema)

app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      where:    { isDeleted: false },   // static match
      populate: 'author',               // populate refs
      sort:     { createdAt: -1 },      // default sort
      lean:     true,                   // lean() for performance (default: true)
    })
    .request(req)
    .response()
  res.json(page)
})
```

**Supported databases:** MongoDB

---

### Knex

```js
const knex = require('knex')({
  client: 'pg',
  connection: process.env.DATABASE_URL,
})

// Option A — pass a query builder
app.get('/articles', async (req, res) => {
  const page = await pg.with(knex('articles'), 'knex')
    .options({ where: { is_published: true } })
    .request(req)
    .response()
  res.json(page)
})

// Option B — pass knex instance + table name
app.get('/articles', async (req, res) => {
  const page = await pg.with(knex, 'knex')
    .options({ table: 'articles', columns: ['id', 'title', 'views'] })
    .request(req)
    .response()
  res.json(page)
})
```

> **Note:** Knex cannot be auto-detected. Always pass `'knex'` as the second argument.

**Supported databases:** MySQL · MariaDB · PostgreSQL · SQLite3 · MSSQL · CockroachDB

---

## Configuration

```js
const pg = paginate.New({
  // Pagination
  defaultSize:          10,     // default page size
  maxSize:              1000,   // max allowed size (prevents abuse)
  fieldSelectorEnabled: false,  // enable ?fields= query param
  errorEnabled:         false,  // catch errors → return in response instead of throwing

  // Security
  allowedFilters: ['title', 'status', 'views'],  // whitelist filterable fields (null = all allowed)
  allowedSorts:   ['createdAt', 'title'],         // whitelist sortable fields   (null = all allowed)
  allowedFields:  ['id', 'title', 'status'],      // whitelist selectable fields via ?fields= (null = all allowed)

  // Defaults
  defaultSort: '-createdAt',        // fallback sort when ?sort is absent (string or SortEntry[])
  // defaultSort: [{ field: 'createdAt', direction: 'DESC' }],  // array form also accepted

  // Cache
  cacheAdapter: null,  // RedisCache | MemoryCache | DiskCache | custom
  cacheTTL:     60,    // global TTL in seconds

  // Lifecycle hooks
  beforeQuery: async (parsed) => { /* mutate parsed before execution */ },
  afterQuery:  async (items, total, parsed) => items,  // return modified array or void

  // Error hook
  onError: (err, parsed) => logger.error({ err, parsed }),  // fires before errorEnabled swallows

  // Monitoring
  onCacheHit:  (key, modelId)              => {},
  onCacheMiss: (key, modelId)              => {},
  onQuery:     (parsed, durationMs, adapter) => {},
})
```

---

## Security — Field & Sort Whitelisting

Prevents users from filtering or sorting on sensitive fields like `password`, `token`, etc.

```js
// Global whitelist
const pg = paginate.New({
  allowedFilters: ['title', 'status', 'category', 'views'],
  allowedSorts:   ['createdAt', 'title', 'views'],
})

// Per-route override
app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      allowedFilters: ['title', 'status'],
      allowedSorts:   ['createdAt'],
    })
    .request(req).response()
  res.json(page)
})
```

Disallowed fields are **silently removed** from the query — no error thrown, no data leaked.

```js
// Also whitelist which fields users can select via ?fields=
const pg = paginate.New({
  fieldSelectorEnabled: true,
  allowedFields: ['id', 'title', 'status', 'createdAt'],
  // password, token, etc. blocked even if requested
})
```

---

## Multi-Column Search

Search a keyword across multiple columns with a single `?search=` param.

```js
app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      searchableColumns: ['title', 'body', 'author'],
    })
    .request(req).response()
  res.json(page)
})
```

```
GET /articles?search=express+pagination
→ WHERE (title ILIKE '%express pagination%'
      OR body  ILIKE '%express pagination%'
      OR author ILIKE '%express pagination%')
```

Works in all adapters: Sequelize, TypeORM, Prisma, Mongoose, and Knex.

---

## Response Transformer

Map each item before it's returned — ideal for stripping sensitive fields or shaping DTOs.

```js
app.get('/users', async (req, res) => {
  const page = await pg.with(User)
    .transform(user => ({
      id:    user.id,
      name:  user.name,
      email: user.email,
      // password, token, etc. are excluded
    }))
    .request(req).response()
  res.json(page)
})
```

`.transform()` runs **after** `afterQuery` and the result is reflected in `items` and `visible`.

---

## Lifecycle Hooks

```js
app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      // Runs before query — mutate parsed to inject tenant or other constraints
      beforeQuery: async (parsed) => {
        parsed.filters = injectTenantFilter(parsed.filters, req.user.tenantId)
      },

      // Runs after query — can return a modified items array or just log/audit
      afterQuery: async (items, total, parsed) => {
        auditLog.record({ route: '/articles', total, user: req.user.id })
        // return modified array, or nothing (items unchanged)
      },
    })
    .request(req).response()
  res.json(page)
})
```

---

## Monitoring Hooks

Wire up metrics or logging at the `paginate.New()` level — applies globally to all routes.

```js
const pg = paginate.New({
  onCacheHit: (key, modelId) => {
    metrics.increment('paginate.cache.hit', { model: modelId })
  },
  onCacheMiss: (key, modelId) => {
    metrics.increment('paginate.cache.miss', { model: modelId })
  },
  onQuery: (parsed, durationMs, adapterName) => {
    logger.debug({ adapter: adapterName, duration: durationMs, page: parsed.page })
    metrics.histogram('paginate.query.duration', durationMs)
  },
})
```

---

## Caching

Cache is keyed by **MD5 hash** of `{ modelName, page, size, sort, filters, search, fields }` — every unique query combination has its own cache entry.

### Redis Cache

Compatible with **ioredis** and **redis@4+**.

```js
const { New, RedisCache } = require('paginate-express')
const Redis = require('ioredis')

const redis = new Redis({ host: 'localhost', port: 6379 })

const pg = New({
  defaultSize:  20,
  cacheAdapter: new RedisCache(redis, {
    ttl:    60,           // seconds (default: 60)
    prefix: 'paginate:', // Redis key prefix (default: 'paginate:')
  }),
})
```

#### Cache invalidation

```js
const cache = new RedisCache(redis, { prefix: 'paginate:' })

// Flush all paginate keys
await cache.flush()

// Flush keys matching a pattern
await cache.flush('articles*')
```

---

### Memory Cache

Good for single-instance apps or local development. Does **not** share state across multiple Node.js processes.

```js
const { New, MemoryCache } = require('paginate-express')

const pg = New({
  cacheAdapter: new MemoryCache({
    ttl:     60,   // seconds (default: 60)
    maxSize: 200,  // max entries before LRU eviction (default: 100)
  }),
})
```

---

### Disk Cache

Stores cache as JSON files on the filesystem. No external service needed.

```js
const { New, DiskCache } = require('paginate-express')

const pg = New({
  cacheAdapter: new DiskCache({
    dir: './cache',  // directory to store cache files (default: './.paginate-cache')
    ttl: 300,        // seconds (default: 300)
  }),
})
```

#### Cleanup expired files

```js
const cache = new DiskCache({ dir: './cache' })

// Call periodically (e.g. on app startup or via cron)
cache.purgeExpired()

// Flush all
cache.flush()
```

---

### Custom Cache Adapter

Implement any two methods to plug in your own cache backend (Memcached, Elasticsearch, disk, etc.):

```js
class MyCustomCache {
  async get(key) {
    // return cached value or null
  }
  async set(key, value, ttlSeconds) {
    // store value with TTL
  }
}

const pg = paginate.New({ cacheAdapter: new MyCustomCache() })
```

---

### Per-Route Cache Override

```js
// Global TTL is 60s — override to 300s for this route
app.get('/products', async (req, res) => {
  const page = await pg.with(Product)
    .options({ cacheTTL: 300 })
    .request(req)
    .response()
  res.json(page)
})

// Disable cache for a specific route
app.get('/live-feed', async (req, res) => {
  const page = await pg.with(Feed)
    .options({ cacheAdapter: null })
    .request(req)
    .response()
  res.json(page)
})
```

---

## Field Selection

Enable partial responses with `?fields=`.

```js
const pg = paginate.New({
  defaultSize:          20,
  fieldSelectorEnabled: true,  // must be enabled explicitly
})
```

```
GET /articles?fields=id,title,author.name
```

Response `items` will only contain the requested fields.

---

## Strict Mode

By default, invalid `?page`, `?size`, or `?filters` values are silently sanitized (clamped or ignored). Enable `strictMode` to reject bad requests with HTTP 400 instead.

```js
const pg = paginate.New({ strictMode: true })
```

When a request has invalid params, `.response()` throws a `PaginateValidationError`:

```js
const { New, PaginateValidationError } = require('paginate-express')

app.get('/articles', async (req, res) => {
  try {
    const page = await pg.with(Article).request(req).response()
    res.json(page)
  } catch (err) {
    if (err instanceof PaginateValidationError) {
      return res.status(err.statusCode).json({ errors: err.errors })
    }
    throw err
  }
})
```

```json
{
  "errors": [
    "page must be a non-negative integer",
    "size must be a positive integer"
  ]
}
```

---

## Dev Mode

Enable `devMode` to get yellow console warnings whenever params are sanitized, capped, or removed. Useful during development to catch misconfigured clients.

```js
const pg = paginate.New({ devMode: true })
```

Example warnings:

```
[paginate-express] size capped to maxSize (1000)
[paginate-express] field "password" removed by allowedFilters whitelist
[paginate-express] sort field "token" sanitized (unsafe characters)
```

No warnings appear in production — just set `devMode: false` (the default).

---

## Skip COUNT Query

For large tables, the `COUNT(*)` query can be expensive. Disable it when an exact total is not needed:

```js
app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({ skipCount: true })
    .request(req).response()
  res.json(page)
})
```

When `skipCount: true`, the response includes `total: null`, `total_pages: null`, `max_page: null`, and `last: false`:

```json
{
  "items":         [...],
  "total":         null,
  "total_pages":   null,
  "max_page":      null,
  "last":          false
}
```

---

## Export All

Fetch all matching records without pagination — useful for CSV exports or background jobs.

```js
app.get('/articles/export', async (req, res) => {
  const items = await pg.with(Article)
    .options({ searchableColumns: ['title', 'body'] })
    .request(req)
    .exportAll()

  res.json(items)  // flat array, no pagination wrapper
})
```

- Ignores `?page` and `?size` — returns all matching items
- `COUNT(*)` is skipped automatically
- Hard cap via `maxExportSize` (default: `10000`) to prevent memory exhaustion

```js
const pg = paginate.New({
  maxExportSize: 50000,  // override the default 10 000 cap
})
```

---

## Multi-Tenant

Automatically inject a tenant constraint on every query based on the authenticated user.

```js
const pg = paginate.New({
  tenantField:    'organizationId',
  tenantResolver: (req) => req.user.orgId,
})
```

This adds `WHERE organizationId = <value>` to every query, transparently, across all adapters. The value from `tenantResolver` is merged into `options.where` before the query runs — no route-level code needed.

---

## Cache Fallback (Resilience)

By default, cache errors (e.g. Redis connection failure) propagate and crash the request. Set `fallbackOnError: true` to treat errors as cache misses instead — the query runs normally and the app stays up.

```js
const cache = new RedisCache(redis, {
  ttl:            60,
  fallbackOnError: true,  // Redis down → treat as cache miss, don't throw
})

// Works the same for MemoryCache and DiskCache
const memCache = new MemoryCache({ fallbackOnError: true })
const diskCache = new DiskCache({ dir: './cache', fallbackOnError: true })
```

---

## Express Middleware

Mount once and use `req.paginate()` on every route — no need to create a `Paginate` instance per route.

```js
const { middleware } = require('paginate-express')

app.use(middleware({
  defaultSize:  20,
  maxSize:      200,
  strictMode:   true,
  cacheAdapter: new MemoryCache({ ttl: 60 }),
}))

app.get('/articles', async (req, res) => {
  const page = await req.paginate(Article)
  res.json(page)
})

// Export all via middleware
app.get('/articles/export', async (req, res) => {
  const items = await req.paginateExport(Article)
  res.json(items)
})
```

---

## Per-Route Options

Any option can be overridden per route by passing it to `.options()`:

```js
app.get('/articles', async (req, res) => {
  const page = await pg.with(Article)
    .options({
      // static WHERE conditions
      where: { isPublished: true },

      // soft delete
      softDelete: true,          // WHERE deletedAt IS NULL
      // softDelete: 'removedAt', // custom field name

      // column whitelist for this route only
      allowedFilters: ['title', 'status'],
      allowedSorts:   ['createdAt', 'views'],

      // cache override
      cacheTTL: 300,

      // skip COUNT for this route
      skipCount: false,
    })
    .request(req)
    .response()
  res.json(page)
})
```

---

## Database Support Matrix

| Adapter    | MySQL | MariaDB | PostgreSQL | SQLite | MSSQL | Oracle | MongoDB | CockroachDB |
|------------|:-----:|:-------:|:----------:|:------:|:-----:|:------:|:-------:|:-----------:|
| Sequelize  | ✓     | ✓       | ✓          | ✓      | ✓     | ✓      |         |             |
| TypeORM    | ✓     | ✓       | ✓          | ✓      | ✓     | ✓      | ✓       | ✓           |
| Prisma     | ✓     |         | ✓          | ✓      | ✓     |        | ✓       | ✓           |
| Mongoose   |       |         |            |        |       |        | ✓       |             |
| Knex       | ✓     | ✓       | ✓          | ✓      | ✓     |        |         | ✓           |

---

## Inspiration

This library is heavily inspired by [morkid/paginate](https://github.com/morkid/paginate) — a Golang pagination library for GORM. Key concepts ported to Node.js:

- **Fluent API**: `.with(model).request(req).response()`
- **Query string driven**: `?page`, `?size`, `?sort`, `?filters` — no manual parsing
- **Identical response format**: `items`, `total`, `page`, `size`, `total_pages`, `max_page`, `visible`, `first`, `last`
- **Filter syntax**: JSON array with operators — `["field","operator","value"]`
- **Multi-column filter**: `["price,discount",">=",10]`
- **Cache adapter pattern**: pluggable cache backend with Redis, Memory, or custom

---

## License

MIT
