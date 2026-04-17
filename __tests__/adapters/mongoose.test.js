'use strict';

const { buildQuery } = require('../../src/adapters/mongoose');

describe('buildQuery', () => {
  test('returns empty object for null', () => expect(buildQuery(null)).toEqual({}));

  // ── Simple operators ───────────────────────────────────────────────────────

  test('equality (=)', () => {
    expect(buildQuery({ type: 'simple', field: 'name', operator: '=', value: 'Alice' }))
      .toEqual({ name: 'Alice' });
  });

  test('not equal (!=)', () => {
    expect(buildQuery({ type: 'simple', field: 'age', operator: '!=', value: 18 }))
      .toEqual({ age: { $ne: 18 } });
  });

  test('greater than (>)', () => {
    expect(buildQuery({ type: 'simple', field: 'age', operator: '>', value: 18 }))
      .toEqual({ age: { $gt: 18 } });
  });

  test('less than (<)', () => {
    expect(buildQuery({ type: 'simple', field: 'age', operator: '<', value: 65 }))
      .toEqual({ age: { $lt: 65 } });
  });

  test('gte (>=)', () => {
    expect(buildQuery({ type: 'simple', field: 'score', operator: '>=', value: 80 }))
      .toEqual({ score: { $gte: 80 } });
  });

  test('lte (<=)', () => {
    expect(buildQuery({ type: 'simple', field: 'score', operator: '<=', value: 100 }))
      .toEqual({ score: { $lte: 100 } });
  });

  test('between', () => {
    expect(buildQuery({ type: 'simple', field: 'age', operator: 'between', value: [10, 20] }))
      .toEqual({ age: { $gte: 10, $lte: 20 } });
  });

  test('between with invalid value returns null', () => {
    expect(buildQuery({ type: 'simple', field: 'age', operator: 'between', value: [10] }))
      .toEqual({});
  });

  test('in', () => {
    expect(buildQuery({ type: 'simple', field: 'role', operator: 'in', value: ['admin', 'user'] }))
      .toEqual({ role: { $in: ['admin', 'user'] } });
  });

  test('not in', () => {
    expect(buildQuery({ type: 'simple', field: 'role', operator: 'not in', value: ['banned'] }))
      .toEqual({ role: { $nin: ['banned'] } });
  });

  test('is null', () => {
    expect(buildQuery({ type: 'simple', field: 'deletedAt', operator: 'is', value: null }))
      .toEqual({ deletedAt: null });
  });

  test('is not null', () => {
    expect(buildQuery({ type: 'simple', field: 'deletedAt', operator: 'is not', value: null }))
      .toEqual({ deletedAt: { $ne: null } });
  });

  // ── like / not like — escape regex special chars ───────────────────────────

  test('like uses $regex with escaped value', () => {
    const result = buildQuery({ type: 'simple', field: 'name', operator: 'like', value: 'a.b' });
    expect(result.name.$regex).toBe('a\\.b');
    expect(result.name.$options).toBe('i');
  });

  test('like does not allow regex injection (star)', () => {
    const result = buildQuery({ type: 'simple', field: 'name', operator: 'like', value: 'a.*b' });
    expect(result.name.$regex).toBe('a\\.\\*b');
  });

  test('not like uses escaped RegExp', () => {
    const result = buildQuery({ type: 'simple', field: 'name', operator: 'not like', value: 'a+b' });
    expect(result.name.$not.source).toBe('a\\+b');
  });

  // ── Multi-column field ─────────────────────────────────────────────────────

  test('multi-column field expands to $or', () => {
    const result = buildQuery({ type: 'simple', field: 'name,email', operator: '=', value: 'test' });
    expect(result.$or).toHaveLength(2);
    expect(result.$or[0]).toEqual({ name: 'test' });
    expect(result.$or[1]).toEqual({ email: 'test' });
  });

  // ── Compound ──────────────────────────────────────────────────────────────

  describe('compound', () => {
    test('pure AND gives $and flat array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'name', operator: '=', value: 'Alice' }, logical: 'and' },
          { node: { type: 'simple', field: 'age',  operator: '>',  value: 18     }, logical: 'and' },
        ],
      };
      const r = buildQuery(node);
      expect(r.$and).toHaveLength(2);
    });

    test('pure OR gives $or flat array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'name', operator: '=', value: 'Alice' }, logical: 'and' },
          { node: { type: 'simple', field: 'name', operator: '=', value: 'Bob'   }, logical: 'or'  },
        ],
      };
      const r = buildQuery(node);
      expect(r.$or).toHaveLength(2);
    });

    test('mixed AND/OR folds left-to-right: A AND B OR C', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
          { node: { type: 'simple', field: 'c', operator: '=', value: 3 }, logical: 'or'  },
        ],
      };
      const r = buildQuery(node);
      // Should be { $or: [{ $and: [A, B] }, C] }
      expect(r.$or).toBeDefined();
      expect(r.$or[0].$and).toHaveLength(2);
      expect(r.$or[1]).toEqual({ c: 3 });
    });

    test('empty compound returns empty object', () => {
      expect(buildQuery({ type: 'compound', conditions: [] })).toEqual({});
    });
  });
});
