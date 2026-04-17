import { Request, RequestHandler } from 'express';

// ─── Parsed Request ───────────────────────────────────────────────────────────

export interface SortEntry {
  field: string;
  direction: 'ASC' | 'DESC';
}

export interface SimpleFilter {
  type: 'simple';
  field: string;
  operator: string;
  value: unknown;
}

export interface CompoundFilter {
  type: 'compound';
  conditions: Array<{ node: FilterNode; logical: 'and' | 'or' }>;
}

export type FilterNode = SimpleFilter | CompoundFilter;

export interface ParsedRequest {
  page:     number;
  size:     number;
  sort:     SortEntry[];
  filters:  FilterNode | null;
  fields:   string[] | null;
  search:   string | null;
  pageBase: number;
}

// ─── Response ─────────────────────────────────────────────────────────────────

export interface HATEOASLinks {
  first: string;
  last:  string;
  prev:  string | null;
  next:  string | null;
}

export interface PaginatedResponse<T = unknown> {
  items:         T[];
  total:         number | null;
  page:          number;
  size:          number;
  total_pages:   number | null;
  max_page:      number | null;
  visible:       number;
  first:         boolean;
  last:          boolean;
  error:         boolean;
  error_message: string;
  links?:        HATEOASLinks;
}

// ─── Errors ───────────────────────────────────────────────────────────────────

export interface ValidationError {
  field: string;
  message: string;
}

export declare class PaginateValidationError extends Error {
  readonly name: 'PaginateValidationError';
  readonly statusCode: 400;
  readonly errors: ValidationError[];
  constructor(errors: ValidationError[]);
}

// ─── Cache Adapters ───────────────────────────────────────────────────────────

export interface CacheAdapter {
  get(key: string): Promise<unknown> | unknown;
  set(key: string, value: unknown, ttl?: number | null): Promise<void> | void;
  flush?(pattern?: string): Promise<void> | void;
}

export declare class RedisCache implements CacheAdapter {
  constructor(client: unknown, options?: { ttl?: number; prefix?: string; fallbackOnError?: boolean });
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttl?: number | null): Promise<void>;
  flush(pattern?: string): Promise<void>;
}

export declare class MemoryCache implements CacheAdapter {
  constructor(options?: { ttl?: number; maxSize?: number; cleanupInterval?: number; fallbackOnError?: boolean });
  get(key: string): unknown;
  set(key: string, value: unknown, ttl?: number | null): void;
  flush(pattern?: string): void;
  destroy(): void;
  readonly size: number;
}

export declare class DiskCache implements CacheAdapter {
  constructor(options?: { dir?: string; ttl?: number; fallbackOnError?: boolean });
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttl?: number | null): Promise<void>;
  flush(pattern?: string): Promise<void>;
  purgeExpired(): Promise<void>;
}

// ─── Adapter Options ──────────────────────────────────────────────────────────

export interface AdapterOptions {
  // ORM-specific
  where?:            Record<string, unknown>;
  include?:          unknown;
  relations?:        string[];
  order?:            unknown[];
  orderBy?:          unknown[];
  attributes?:       string[];
  columns?:          string[];
  table?:            string;
  alias?:            string;
  sort?:             Record<string, unknown>;
  populate?:         unknown;
  projection?:       Record<string, unknown>;
  select?:           unknown;
  lean?:             boolean;
  transaction?:      unknown;
  queryOptions?:     Record<string, unknown>;

  // Feature options
  searchableColumns?: string[];
  softDelete?:        boolean | string;
  allowedFilters?:    string[];
  allowedSorts?:      string[];
  allowedFields?:     string[];
  skipCount?:         boolean;
  cacheAdapter?:      CacheAdapter | null;
  cacheTTL?:          number;
  cachePrefix?:       string;
  beforeQuery?:       (parsed: ParsedRequest) => void | Promise<void>;
  afterQuery?:        <T>(items: T[], total: number | null, parsed: ParsedRequest) => T[] | void | Promise<T[] | void>;
}

// ─── Paginate Config ──────────────────────────────────────────────────────────

export interface PaginateConfig {
  defaultSize?:          number;
  maxSize?:              number;
  pageBase?:             0 | 1;
  fieldSelectorEnabled?: boolean;
  errorEnabled?:         boolean;
  links?:                boolean;
  strictMode?:           boolean;
  devMode?:              boolean;
  maxExportSize?:        number;
  tenantField?:          string | null;
  tenantResolver?:       ((req: Request) => unknown) | null;
  allowedFilters?:       string[];
  allowedSorts?:         string[];
  allowedFields?:        string[];
  defaultSort?:          SortEntry[] | string | null;
  cacheAdapter?:         CacheAdapter | null;
  cacheTTL?:             number;
  beforeQuery?:          (parsed: ParsedRequest) => void | Promise<void>;
  afterQuery?:           <T>(items: T[], total: number | null, parsed: ParsedRequest) => T[] | void | Promise<T[] | void>;
  onError?:              (err: Error, parsed: ParsedRequest | null) => void;
  onCacheHit?:           (key: string, modelId: string) => void;
  onCacheMiss?:          (key: string, modelId: string) => void;
  onQuery?:              (parsed: ParsedRequest, durationMs: number, adapterName: string) => void;
}

// ─── Builder ──────────────────────────────────────────────────────────────────

export declare class PaginateBuilder<T = unknown> {
  request(req: Request): this;
  options(opts: AdapterOptions): this;
  transform<R>(fn: (item: T) => R): PaginateBuilder<R>;
  response(): Promise<PaginatedResponse<T>>;
  exportAll(): Promise<T[]>;
}

// ─── Paginate Class ───────────────────────────────────────────────────────────

export declare class Paginate {
  constructor(config?: PaginateConfig);
  with<T = unknown>(model: unknown, adapter?: 'sequelize' | 'typeorm' | 'prisma' | 'mongoose' | 'knex' | null): PaginateBuilder<T>;
}

// ─── Middleware ───────────────────────────────────────────────────────────────

declare module 'express-serve-static-core' {
  interface Request {
    paginate?: <T = unknown>(
      model:    unknown,
      adapter?: string | null,
      opts?:    AdapterOptions,
    ) => Promise<PaginatedResponse<T>>;

    paginateExport?: <T = unknown>(
      model:    unknown,
      adapter?: string | null,
      opts?:    AdapterOptions,
    ) => Promise<T[]>;
  }
}

export declare function middleware(config?: PaginateConfig): RequestHandler;

// ─── Factory ──────────────────────────────────────────────────────────────────

export declare function New(config?: PaginateConfig): Paginate;
