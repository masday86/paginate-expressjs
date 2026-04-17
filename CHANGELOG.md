# Changelog

All notable changes to `paginate-express` will be documented in this file.

This project follows [Semantic Versioning](https://semver.org/).

---

## [1.1.0] — 2026-04-17

### Fixed
- **B1 Sort `:asc`/`:desc` syntax** — `?sort=field:desc,other:asc` now works alongside the existing `-field` prefix syntax
- **B2 `PaginateValidationError` is now a real class** — properly extends `Error`, supports `instanceof` checks, exported from the package
- **I2 `DiskCache.get()` error handling** — `ENOENT` (file not found) is a normal cache miss and returns `null`; other errors (permissions, corrupt JSON) now respect the `fallbackOnError` flag instead of always being swallowed

### Added
- **`allowedFields` whitelist** — prevents users from requesting sensitive columns via `?fields=password,token`. Applies both globally and per-route.
- **`defaultSort` config** — fallback sort (`SortEntry[]` or string like `"-createdAt,title"`) applied when no `?sort` is in the request
- **`onError(err, parsed)` hook** — called on query errors before `errorEnabled` swallows them; use for logging/monitoring without re-throwing
- **`"exports"` field in `package.json`** — correct CJS resolution for modern bundlers (Vite, esbuild, Next.js)

---

## [1.0.0] — 2026-04-17

### Added

**Core pagination**
- Fluent builder API: `.with(model).request(req).options(opts).response()`
- Query param parsing: `?page`, `?size`, `?sort`, `?filters`, `?fields`, `?search`
- `pageBase` option (0 or 1) — normalize user-facing page numbers
- `defaultSize` and `maxSize` config — cap page size safely
- `fieldSelectorEnabled` — allow `?fields=col1,col2` field projection
- HATEOAS links (`links: true`) — `first`, `last`, `prev`, `next` URLs
- `errorEnabled` — embed parse errors in response instead of throwing

**ORM adapters**
- Sequelize — `findAll` / `findAndCountAll`, multi-field OR, AND/OR compound filters
- TypeORM — QueryBuilder with `getMany` / `getManyAndCount`, alias support
- Prisma — `findMany` / `count`, nested `include`, `select`
- Mongoose — `find` / `countDocuments`, `populate`, `lean`, `projection`
- Knex — raw query builder, `whereILike` with `whereRaw` fallback for older versions
- Auto-detection via duck typing — no need to pass adapter name for most ORMs

**Filtering**
- JSON filter AST: `?filters=[["field","op","value"],...]`
- Supported operators: `=`, `!=`, `>`, `<`, `>=`, `<=`, `like`, `not like`, `between`, `in`, `not in`, `is`, `is not`
- Multi-field OR: `"field1,field2"` comma syntax
- Compound AND/OR: nested filter arrays

**Sorting**
- `?sort=field:asc,other:desc` — multiple sort fields
- Whitelist via `allowedSorts`

**Search**
- `?search=term` — full-text OR across `searchableColumns`
- Case-insensitive ILIKE / `$regex` across adapters

**Security**
- SQL injection protection — field name regex `/^[a-zA-Z_][a-zA-Z0-9_.]*$/` validated in all adapters
- `allowedFilters` whitelist — silently removes disallowed filter fields
- `allowedSorts` whitelist — silently removes disallowed sort fields

**Soft delete**
- `softDelete: true` — adds `WHERE deletedAt IS NULL` (or MongoDB equivalent)
- `softDelete: 'myDeletedField'` — custom field name

**Caching**
- `MemoryCache` — LRU eviction, TTL, `cleanupInterval` auto-sweep, `destroy()`
- `RedisCache` — compatible with ioredis and redis@4+, key prefix
- `DiskCache` — async `fs.promises` I/O, per-file TTL, `purgeExpired()`
- All cache adapters accept `fallbackOnError: true` — cache errors treated as misses instead of throwing
- `onCacheHit` / `onCacheMiss` monitoring hooks
- Per-request `cacheTTL` override

**Lifecycle hooks**
- `beforeQuery(parsed)` — mutate parsed params before query
- `afterQuery(items, total, parsed)` — transform result set
- `onQuery(parsed, durationMs, adapterName)` — query timing/monitoring

**Skip COUNT**
- `skipCount: true` (adapter option) — omits `COUNT(*)` query, returns `total: null`
- Useful for large tables where exact count is not needed

**Export all**
- `.exportAll()` — returns flat `T[]` with no pagination, `skipCount` automatically enabled
- `maxExportSize` config — hard cap to prevent memory exhaustion (default: 10 000)

**Strict mode**
- `strictMode: true` — throws `PaginateValidationError` (statusCode: 400) on invalid `?page`, `?size`, or `?filters`
- `PaginateValidationError.errors` — array of human-readable messages

**Dev mode**
- `devMode: true` — yellow console warnings when params are sanitized, capped, or filtered
- Helps catch misconfigured clients during development without breaking production

**Multi-tenant**
- `tenantField` + `tenantResolver(req)` — auto-injects tenant `WHERE` condition on every query
- Works across all adapters transparently

**Middleware**
- `middleware(config)` — Express middleware adding `req.paginate()` and `req.paginateExport()`
- Shares one `Paginate` instance across all routes

**TypeScript**
- Full `index.d.ts` declarations
- Generic `PaginatedResponse<T>`, `PaginateBuilder<T>`
- Augments `express-serve-static-core` Request with `req.paginate` and `req.paginateExport`

**Package**
- `"engines": { "node": ">=16.0.0" }`
- All ORM dependencies listed as `peerDependenciesMeta` optional
- `"types": "index.d.ts"` for TypeScript consumers
