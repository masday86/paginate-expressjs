'use strict';

const { buildWhere } = require('../../src/adapters/prisma');

describe('buildWhere', () => {
  test('returns empty object for null', () => expect(buildWhere(null)).toEqual({}));

  // ── Simple operators ───────────────────────────────────────────────────────

  test('equality (=)', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: '=', value: 'Alice' }))
      .toEqual({ name: { equals: 'Alice' } });
  });

  test('not equal (!=)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '!=', value: 18 }))
      .toEqual({ age: { not: 18 } });
  });

  test('greater than (>)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '>', value: 18 }))
      .toEqual({ age: { gt: 18 } });
  });

  test('less than (<)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '<', value: 65 }))
      .toEqual({ age: { lt: 65 } });
  });

  test('gte (>=)', () => {
    expect(buildWhere({ type: 'simple', field: 'score', operator: '>=', value: 80 }))
      .toEqual({ score: { gte: 80 } });
  });

  test('lte (<=)', () => {
    expect(buildWhere({ type: 'simple', field: 'score', operator: '<=', value: 100 }))
      .toEqual({ score: { lte: 100 } });
  });

  test('like (case-insensitive contains)', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: 'like', value: 'test' }))
      .toEqual({ name: { contains: 'test', mode: 'insensitive' } });
  });

  test('not like', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: 'not like', value: 'test' }))
      .toEqual({ NOT: { name: { contains: 'test', mode: 'insensitive' } } });
  });

  test('between', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: 'between', value: [10, 20] }))
      .toEqual({ age: { gte: 10, lte: 20 } });
  });

  test('between with invalid value returns empty', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: 'between', value: [10] }))
      .toEqual({});
  });

  test('in', () => {
    expect(buildWhere({ type: 'simple', field: 'role', operator: 'in', value: ['admin', 'user'] }))
      .toEqual({ role: { in: ['admin', 'user'] } });
  });

  test('not in', () => {
    expect(buildWhere({ type: 'simple', field: 'role', operator: 'not in', value: ['banned'] }))
      .toEqual({ role: { notIn: ['banned'] } });
  });

  test('is null', () => {
    expect(buildWhere({ type: 'simple', field: 'deletedAt', operator: 'is', value: null }))
      .toEqual({ deletedAt: null });
  });

  test('is not null', () => {
    expect(buildWhere({ type: 'simple', field: 'deletedAt', operator: 'is not', value: null }))
      .toEqual({ NOT: { deletedAt: null } });
  });

  // ── Multi-column field ─────────────────────────────────────────────────────

  test('multi-column field expands to OR', () => {
    const result = buildWhere({ type: 'simple', field: 'name,email', operator: '=', value: 'q' });
    expect(result.OR).toHaveLength(2);
    expect(result.OR[0]).toEqual({ name: { equals: 'q' } });
    expect(result.OR[1]).toEqual({ email: { equals: 'q' } });
  });

  // ── Compound ──────────────────────────────────────────────────────────────

  describe('compound', () => {
    test('pure AND gives flat AND array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
        ],
      };
      expect(buildWhere(node)).toEqual({
        AND: [{ a: { equals: 1 } }, { b: { equals: 2 } }],
      });
    });

    test('pure OR gives flat OR array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'or'  },
        ],
      };
      expect(buildWhere(node)).toEqual({
        OR: [{ a: { equals: 1 } }, { b: { equals: 2 } }],
      });
    });

    test('mixed AND/OR folds correctly: A AND B OR C → { OR: [{ AND: [A, B] }, C] }', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
          { node: { type: 'simple', field: 'c', operator: '=', value: 3 }, logical: 'or'  },
        ],
      };
      const result = buildWhere(node);
      expect(result.OR).toBeDefined();
      expect(result.OR[0].AND).toHaveLength(2);
      expect(result.OR[1]).toEqual({ c: { equals: 3 } });
    });

    test('empty compound returns empty object', () => {
      expect(buildWhere({ type: 'compound', conditions: [] })).toEqual({});
    });
  });
});
