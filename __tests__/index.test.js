'use strict';

jest.mock('sequelize', () => ({
  Op: {
    eq: Symbol('eq'), ne: Symbol('ne'), gt: Symbol('gt'), lt: Symbol('lt'),
    gte: Symbol('gte'), lte: Symbol('lte'), iLike: Symbol('iLike'),
    notILike: Symbol('notILike'), between: Symbol('between'),
    in: Symbol('in'), notIn: Symbol('notIn'), is: Symbol('is'),
    not: Symbol('not'), or: Symbol('or'), and: Symbol('and'),
  },
}), { virtual: true });

const { New, Paginate, middleware, MemoryCache, PaginateValidationError } = require('../src/index');

// ── Helpers ───────────────────────────────────────────────────────────────────

function mockSeqModel(rows = [], total = 0) {
  return {
    tableName:       'test_table',
    findAndCountAll: jest.fn(async () => ({ count: total, rows })),
    findAll:         jest.fn(async () => rows),
  };
}

function mockReq(query = {}) {
  return { query, path: '/test' };
}

// ─── Paginate class ───────────────────────────────────────────────────────────

describe('New() / Paginate', () => {
  test('New() returns a Paginate instance', () => {
    expect(New()).toBeInstanceOf(Paginate);
  });

  test('applies default config values', () => {
    const pg = New();
    expect(pg.config.defaultSize).toBe(10);
    expect(pg.config.maxSize).toBe(1000);
    expect(pg.config.pageBase).toBe(0);
    expect(pg.config.errorEnabled).toBe(false);
    expect(pg.config.strictMode).toBe(false);
  });

  test('merges user config over defaults', () => {
    const pg = New({ defaultSize: 20, strictMode: true, links: true });
    expect(pg.config.defaultSize).toBe(20);
    expect(pg.config.strictMode).toBe(true);
    expect(pg.config.links).toBe(true);
  });

  test('with() returns a builder with fluent API', () => {
    const builder = New().with(mockSeqModel(), 'sequelize');
    expect(typeof builder.request).toBe('function');
    expect(typeof builder.options).toBe('function');
    expect(typeof builder.transform).toBe('function');
    expect(typeof builder.response).toBe('function');
    expect(typeof builder.exportAll).toBe('function');
  });
});

// ─── PaginateBuilder.response() ───────────────────────────────────────────────

describe('PaginateBuilder.response()', () => {
  test('throws if .request() was not called', async () => {
    const pg = New();
    await expect(pg.with(mockSeqModel(), 'sequelize').response()).rejects.toThrow(
      '[paginate-express] Call .request(req) before .response()',
    );
  });

  test('returns paginated response with correct shape', async () => {
    const rows   = [{ id: 1, name: 'Alice' }];
    const model  = mockSeqModel(rows, 1);
    const result = await New().with(model, 'sequelize').request(mockReq()).response();
    expect(result.items).toEqual(rows);
    expect(result.total).toBe(1);
    expect(result.page).toBe(0);
    expect(result.size).toBe(10);
    expect(result.error).toBe(false);
  });

  test('applies transform function to each item', async () => {
    const model  = mockSeqModel([{ id: 1 }], 1);
    const result = await New()
      .with(model, 'sequelize')
      .request(mockReq())
      .transform(item => ({ ...item, extra: true }))
      .response();
    expect(result.items[0].extra).toBe(true);
  });

  test('passes ?page and ?size to adapter', async () => {
    const model = mockSeqModel([], 0);
    await New().with(model, 'sequelize').request(mockReq({ page: '2', size: '5' })).response();
    const opts = model.findAndCountAll.mock.calls[0][0];
    expect(opts.limit).toBe(5);
    expect(opts.offset).toBe(10);  // page 2 * size 5
  });

  test('passes parsed sort to adapter', async () => {
    const model = mockSeqModel([], 0);
    await New().with(model, 'sequelize').request(mockReq({ sort: '-name' })).response();
    const opts = model.findAndCountAll.mock.calls[0][0];
    expect(opts.order).toEqual([['name', 'DESC']]);
  });

  test('defaultSort used when no ?sort param', async () => {
    const model = mockSeqModel([], 0);
    await New({ defaultSort: '-createdAt' })
      .with(model, 'sequelize')
      .request(mockReq())
      .response();
    const opts = model.findAndCountAll.mock.calls[0][0];
    expect(opts.order).toEqual([['createdAt', 'DESC']]);
  });

  test('allowedFilters blocks disallowed field from reaching adapter', async () => {
    const model = mockSeqModel([], 0);
    const req   = mockReq({ filters: JSON.stringify(['secret', '=', 'val']) });
    await New({ allowedFilters: ['name'] }).with(model, 'sequelize').request(req).response();
    const opts  = model.findAndCountAll.mock.calls[0][0];
    // secret field should not be in where
    expect(JSON.stringify(opts.where)).not.toContain('secret');
  });

  test('allowedSorts blocks disallowed sort fields', async () => {
    const model = mockSeqModel([], 0);
    const req   = mockReq({ sort: 'name,secret_field' });
    await New({ allowedSorts: ['name'] }).with(model, 'sequelize').request(req).response();
    const opts  = model.findAndCountAll.mock.calls[0][0];
    expect(opts.order).not.toContainEqual(['secret_field', 'ASC']);
    expect(opts.order).toContainEqual(['name', 'ASC']);
  });

  // ── strictMode ────────────────────────────────────────────────────────────

  test('strictMode throws PaginateValidationError on invalid ?page', async () => {
    const model = mockSeqModel();
    await expect(
      New({ strictMode: true })
        .with(model, 'sequelize')
        .request(mockReq({ page: 'abc' }))
        .response(),
    ).rejects.toBeInstanceOf(PaginateValidationError);
  });

  test('strictMode throws PaginateValidationError on invalid ?size', async () => {
    const model = mockSeqModel();
    await expect(
      New({ strictMode: true })
        .with(model, 'sequelize')
        .request(mockReq({ size: '0' }))
        .response(),
    ).rejects.toBeInstanceOf(PaginateValidationError);
  });

  test('strictMode throws PaginateValidationError on invalid ?filters JSON', async () => {
    const model = mockSeqModel();
    await expect(
      New({ strictMode: true })
        .with(model, 'sequelize')
        .request(mockReq({ filters: 'not-json' }))
        .response(),
    ).rejects.toBeInstanceOf(PaginateValidationError);
  });

  test('PaginateValidationError has statusCode=400 and errors array', async () => {
    const model = mockSeqModel();
    try {
      await New({ strictMode: true })
        .with(model, 'sequelize')
        .request(mockReq({ page: '-5' }))
        .response();
    } catch (err) {
      expect(err.statusCode).toBe(400);
      expect(Array.isArray(err.errors)).toBe(true);
      expect(err.errors[0].field).toBe('page');
    }
  });

  // ── errorEnabled ─────────────────────────────────────────────────────────

  test('errorEnabled=true catches adapter errors → returns error response', async () => {
    const model = {
      tableName:       'test',
      findAndCountAll: jest.fn(async () => { throw new Error('DB down'); }),
    };
    const result = await New({ errorEnabled: true })
      .with(model, 'sequelize')
      .request(mockReq())
      .response();
    expect(result.error).toBe(true);
    expect(result.error_message).toBe('DB down');
    expect(result.items).toEqual([]);
  });

  test('errorEnabled=false re-throws adapter errors', async () => {
    const model = {
      tableName:       'test',
      findAndCountAll: jest.fn(async () => { throw new Error('DB down'); }),
    };
    await expect(
      New({ errorEnabled: false }).with(model, 'sequelize').request(mockReq()).response(),
    ).rejects.toThrow('DB down');
  });

  // ── hooks ─────────────────────────────────────────────────────────────────

  test('beforeQuery hook is called before adapter', async () => {
    const order    = [];
    const model    = mockSeqModel([], 0);
    model.findAndCountAll = jest.fn(async () => { order.push('query'); return { count: 0, rows: [] }; });
    const beforeQuery = jest.fn(async () => { order.push('before'); });
    await New({ beforeQuery }).with(model, 'sequelize').request(mockReq()).response();
    expect(order).toEqual(['before', 'query']);
  });

  test('afterQuery hook can transform items', async () => {
    const model      = mockSeqModel([{ id: 1 }], 1);
    const afterQuery = jest.fn(async (items) => items.map(i => ({ ...i, patched: true })));
    const result     = await New({ afterQuery }).with(model, 'sequelize').request(mockReq()).response();
    expect(result.items[0].patched).toBe(true);
  });

  // ── multi-tenant ──────────────────────────────────────────────────────────

  test('tenantField + tenantResolver inject where condition', async () => {
    const model = mockSeqModel([], 0);
    const pg    = New({
      tenantField:    'orgId',
      tenantResolver: (req) => req.user?.orgId,
    });
    const req   = { ...mockReq(), user: { orgId: 42 } };
    await pg.with(model, 'sequelize').request(req).response();
    const opts = model.findAndCountAll.mock.calls[0][0];
    // orgId=42 should appear in where
    expect(JSON.stringify(opts.where)).toContain('42');
  });
});

// ─── PaginateBuilder.exportAll() ─────────────────────────────────────────────

describe('PaginateBuilder.exportAll()', () => {
  test('throws if .request() was not called', async () => {
    const model = mockSeqModel();
    await expect(New().with(model, 'sequelize').exportAll()).rejects.toThrow(
      '[paginate-express] Call .request(req) before .exportAll()',
    );
  });

  test('returns flat array of items', async () => {
    const rows  = [{ id: 1 }, { id: 2 }];
    const model = { tableName: 'test', findAll: jest.fn(async () => rows) };
    const items = await New().with(model, 'sequelize').request(mockReq()).exportAll();
    expect(Array.isArray(items)).toBe(true);
    expect(items).toEqual(rows);
  });

  test('applies transform to exported items', async () => {
    const model = { tableName: 'test', findAll: jest.fn(async () => [{ id: 1, secret: 'x' }]) };
    const items = await New()
      .with(model, 'sequelize')
      .request(mockReq())
      .transform(({ id }) => ({ id }))
      .exportAll();
    expect(items[0].secret).toBeUndefined();
    expect(items[0].id).toBe(1);
  });

  test('respects maxExportSize option', async () => {
    const model = { tableName: 'test', findAll: jest.fn(async () => []) };
    await New({ maxExportSize: 500 }).with(model, 'sequelize').request(mockReq()).exportAll();
    const opts = model.findAll.mock.calls[0][0];
    expect(opts.limit).toBe(500);
  });
});

// ─── middleware() ─────────────────────────────────────────────────────────────

describe('middleware()', () => {
  test('attaches req.paginate and req.paginateExport', () => {
    const mw   = middleware({ defaultSize: 5 });
    const req  = mockReq();
    const next = jest.fn();
    mw(req, {}, next);
    expect(typeof req.paginate).toBe('function');
    expect(typeof req.paginateExport).toBe('function');
    expect(next).toHaveBeenCalled();
  });

  test('req.paginate(model, adapter) returns response', async () => {
    const rows  = [{ id: 1 }];
    const model = mockSeqModel(rows, 1);
    const mw    = middleware({ defaultSize: 10 });
    const req   = mockReq();
    mw(req, {}, () => {});
    const result = await req.paginate(model, 'sequelize');
    expect(result.items).toEqual(rows);
  });
});

// ─── Caching (MemoryCache) ────────────────────────────────────────────────────

describe('MemoryCache integration', () => {
  test('second identical request hits cache (adapter called only once)', async () => {
    const cache = new MemoryCache({ ttl: 60 });
    const model = mockSeqModel([{ id: 1 }], 1);
    const pg    = New({ cacheAdapter: cache });
    const req   = mockReq({ page: '0', size: '10' });

    await pg.with(model, 'sequelize').request(req).response();
    await pg.with(model, 'sequelize').request(req).response();

    expect(model.findAndCountAll).toHaveBeenCalledTimes(1);
  });

  test('different queries produce separate cache entries', async () => {
    const cache  = new MemoryCache({ ttl: 60 });
    const model  = mockSeqModel([{ id: 1 }], 1);
    const pg     = New({ cacheAdapter: cache });

    await pg.with(model, 'sequelize').request(mockReq({ page: '0' })).response();
    await pg.with(model, 'sequelize').request(mockReq({ page: '1' })).response();

    expect(model.findAndCountAll).toHaveBeenCalledTimes(2);
  });
});

// ─── detectAdapter ────────────────────────────────────────────────────────────

describe('detectAdapter (via index)', () => {
  test('throws for unrecognized model', async () => {
    const model = { someRandomMethod: () => {} };
    await expect(
      New().with(model).request(mockReq()).response(),
    ).rejects.toThrow('Cannot detect ORM');
  });

  test('detects sequelize by findAndCountAll', async () => {
    const Op    = require('sequelize').Op;
    const model = {
      tableName:       'users',
      findAndCountAll: jest.fn(async () => ({ count: 0, rows: [] })),
    };
    const result = await New().with(model).request(mockReq()).response();
    expect(result.error).toBe(false);
  });
});
