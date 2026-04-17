'use strict';

const { applyFilter, execute } = require('../../src/adapters/knex');

// ─── Mock factories ───────────────────────────────────────────────────────────

// Standalone QB for applyFilter/applySimple unit tests.
// All methods chain (return `this`) and invoke function arguments so that
// Knex's `where(function() { ... })` grouped-condition pattern works.
function makeFilterQB() {
  const qb = {};
  [
    'where', 'andWhere', 'orWhere', 'whereNot', 'whereIn', 'whereNotIn',
    'whereNull', 'whereNotNull', 'whereBetween', 'whereILike', 'orWhereILike',
    'whereNotILike', 'whereRaw', 'orWhereRaw', 'select', 'orderBy', 'limit', 'offset',
  ].forEach(m => {
    qb[m] = jest.fn().mockImplementation((...args) => {
      const fn = args.find(a => typeof a === 'function');
      if (fn) fn.call(qb);
      return qb;
    });
  });
  return qb;
}

// Two-level mock for execute() tests.
// execute() calls:  outer.clone()   → baseQB  (full QB for filtering/paging)
//                   baseQB.clone()  → countQB (stripped down for COUNT)
function makeExecMock(rows = [], count = 0) {
  // Count QB — only needs clearSelect / count / first
  const countQB = {
    clearSelect: jest.fn().mockReturnThis(),
    count:       jest.fn().mockReturnThis(),
    first:       jest.fn().mockResolvedValue({ _count: count }),
  };

  // Base QB — the real query builder that execute() mutates
  const baseQB = makeFilterQB();
  baseQB.clone = jest.fn().mockReturnValue(countQB);
  baseQB.then  = (res, rej) => Promise.resolve(rows).then(res, rej);

  // Outer — the object passed into execute() as first arg
  const outer = { clone: jest.fn().mockReturnValue(baseQB) };

  return { outer, baseQB, countQB };
}

// ─── applyFilter — compound ───────────────────────────────────────────────────

describe('applyFilter', () => {
  test('returns query unchanged for null node', () => {
    const qb = makeFilterQB();
    expect(applyFilter(qb, null)).toBe(qb);
    expect(qb.where).not.toHaveBeenCalled();
  });

  test('simple = node calls where(field, value)', () => {
    const qb = makeFilterQB();
    applyFilter(qb, { type: 'simple', field: 'name', operator: '=', value: 'Alice' });
    expect(qb.where).toHaveBeenCalledWith('name', 'Alice');
  });

  test('compound AND: first cond uses where(fn), second uses andWhere(fn)', () => {
    const qb   = makeFilterQB();
    const node = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
        { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
      ],
    };
    applyFilter(qb, node);
    // outer wrapper for cond[0] → where(fn), inner simple also calls where
    expect(qb.where).toHaveBeenCalled();
    // outer wrapper for cond[1] → andWhere(fn)
    expect(qb.andWhere).toHaveBeenCalled();
  });

  test('compound OR uses orWhere for second condition', () => {
    const qb   = makeFilterQB();
    const node = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
        { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'or'  },
      ],
    };
    applyFilter(qb, node);
    expect(qb.orWhere).toHaveBeenCalled();
  });
});

// ─── applySimple — each operator ─────────────────────────────────────────────

describe('applySimple (via applyFilter simple nodes)', () => {
  function apply(operator, value) {
    const qb   = makeFilterQB();
    applyFilter(qb, { type: 'simple', field: 'col', operator, value });
    return qb;
  }

  test('= calls where(field, value)', () => {
    expect(apply('=', 'test').where).toHaveBeenCalledWith('col', 'test');
  });

  test('!= calls whereNot(field, value)', () => {
    expect(apply('!=', 'test').whereNot).toHaveBeenCalledWith('col', 'test');
  });

  test('> calls where(field, >, value)', () => {
    expect(apply('>', 10).where).toHaveBeenCalledWith('col', '>', 10);
  });

  test('< calls where(field, <, value)', () => {
    expect(apply('<', 10).where).toHaveBeenCalledWith('col', '<', 10);
  });

  test('>= calls where(field, >=, value)', () => {
    expect(apply('>=', 10).where).toHaveBeenCalledWith('col', '>=', 10);
  });

  test('<= calls where(field, <=, value)', () => {
    expect(apply('<=', 10).where).toHaveBeenCalledWith('col', '<=', 10);
  });

  test('like calls whereILike when available', () => {
    const qb = apply('like', 'test');
    expect(qb.whereILike).toHaveBeenCalledWith('col', '%test%');
  });

  test('like falls back to whereRaw when whereILike missing', () => {
    const qb = makeFilterQB();
    delete qb.whereILike;
    qb.whereRaw = jest.fn().mockReturnValue(qb);
    applyFilter(qb, { type: 'simple', field: 'col', operator: 'like', value: 'test' });
    expect(qb.whereRaw).toHaveBeenCalledWith('LOWER(??) LIKE ?', ['col', '%test%']);
  });

  test('not like calls whereNotILike when available', () => {
    const qb = makeFilterQB();
    qb.whereNotILike = jest.fn().mockReturnValue(qb);
    applyFilter(qb, { type: 'simple', field: 'col', operator: 'not like', value: 'bad' });
    expect(qb.whereNotILike).toHaveBeenCalledWith('col', '%bad%');
  });

  test('not like falls back to whereRaw when whereNotILike missing', () => {
    const qb = makeFilterQB();
    delete qb.whereNotILike;
    applyFilter(qb, { type: 'simple', field: 'col', operator: 'not like', value: 'bad' });
    expect(qb.whereRaw).toHaveBeenCalledWith('LOWER(??) NOT LIKE ?', ['col', '%bad%']);
  });

  test('between calls whereBetween', () => {
    expect(apply('between', [10, 20]).whereBetween).toHaveBeenCalledWith('col', [10, 20]);
  });

  test('between with non-array skips call', () => {
    expect(apply('between', 10).whereBetween).not.toHaveBeenCalled();
  });

  test('in calls whereIn', () => {
    expect(apply('in', ['a', 'b']).whereIn).toHaveBeenCalledWith('col', ['a', 'b']);
  });

  test('not in calls whereNotIn', () => {
    expect(apply('not in', ['x']).whereNotIn).toHaveBeenCalledWith('col', ['x']);
  });

  test('is null calls whereNull', () => {
    expect(apply('is', null).whereNull).toHaveBeenCalledWith('col');
  });

  test('is non-null calls where(field, value)', () => {
    expect(apply('is', 'active').where).toHaveBeenCalledWith('col', 'active');
  });

  test('is not null calls whereNotNull', () => {
    expect(apply('is not', null).whereNotNull).toHaveBeenCalledWith('col');
  });

  test('is not non-null calls whereNot', () => {
    expect(apply('is not', 'active').whereNot).toHaveBeenCalledWith('col', 'active');
  });

  test('multi-column field wraps in where(fn) with orWhere for subsequent cols', () => {
    const qb = makeFilterQB();
    applyFilter(qb, { type: 'simple', field: 'name,email', operator: '=', value: 'q' });
    expect(qb.where).toHaveBeenCalled();
    expect(qb.orWhere).toHaveBeenCalled();
  });
});

// ─── execute ─────────────────────────────────────────────────────────────────

describe('execute', () => {
  const baseReq = { page: 0, size: 10, sort: [], filters: null, search: null, fields: null };

  test('clones query builder and returns items + total', async () => {
    const rows = [{ id: 1 }];
    const { outer, baseQB } = makeExecMock(rows, 1);
    const result = await execute(outer, baseReq, {});
    expect(outer.clone).toHaveBeenCalled();
    expect(result.items).toEqual(rows);
    expect(result.total).toBe(1);
  });

  test('applies limit and offset', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, { ...baseReq, page: 2, size: 5 }, {});
    expect(baseQB.limit).toHaveBeenCalledWith(5);
    expect(baseQB.offset).toHaveBeenCalledWith(10);
  });

  test('applies sort via orderBy', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, { ...baseReq, sort: [{ field: 'name', direction: 'ASC' }] }, {});
    expect(baseQB.orderBy).toHaveBeenCalledWith('name', 'asc');
  });

  test('applies select when fields present', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, { ...baseReq, fields: ['id', 'name'] }, {});
    expect(baseQB.select).toHaveBeenCalledWith(['id', 'name']);
  });

  test('applies options.columns when no fields param', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, baseReq, { columns: ['id', 'email'] });
    expect(baseQB.select).toHaveBeenCalledWith(['id', 'email']);
  });

  test('applies softDelete whereNull', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, baseReq, { softDelete: true });
    expect(baseQB.whereNull).toHaveBeenCalledWith('deletedAt');
  });

  test('applies custom softDelete field', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, baseReq, { softDelete: 'removed_at' });
    expect(baseQB.whereNull).toHaveBeenCalledWith('removed_at');
  });

  test('applies options.where', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, baseReq, { where: { orgId: 1 } });
    expect(baseQB.where).toHaveBeenCalledWith({ orgId: 1 });
  });

  test('skipCount skips clone/count and returns total=null', async () => {
    const rows = [{ id: 1 }];
    const { outer, baseQB } = makeExecMock(rows, 5);
    const result = await execute(outer, baseReq, { skipCount: true });
    expect(baseQB.clone).not.toHaveBeenCalled();
    expect(result.total).toBe(null);
    expect(result.items).toEqual(rows);
  });

  test('uses options.table to build query (knex callable form)', async () => {
    const { outer: tableQB } = makeExecMock([{ id: 1 }], 1);
    const knexFn = jest.fn().mockReturnValue(tableQB.clone());
    // knexFn is callable but has no clone → table path
    const result = await execute(knexFn, baseReq, { table: 'users' });
    expect(knexFn).toHaveBeenCalledWith('users');
  });

  test('applies search across searchableColumns', async () => {
    const { outer, baseQB } = makeExecMock();
    await execute(outer, { ...baseReq, search: 'hello' }, { searchableColumns: ['name', 'email'] });
    expect(baseQB.where).toHaveBeenCalled();
    expect(baseQB.whereILike).toHaveBeenCalled();
  });

  test('throws if neither table nor clone available', async () => {
    await expect(execute({}, baseReq, {})).rejects.toThrow('Knex');
  });
});
