'use strict';

// Op symbols must be defined inside the mock factory (jest.mock hoisting rule).
// We retrieve them via require() after mocking so assertions can reference them.
jest.mock('sequelize', () => ({
  Op: {
    eq: Symbol('eq'), ne:       Symbol('ne'),
    gt: Symbol('gt'), lt:       Symbol('lt'),
    gte: Symbol('gte'), lte:    Symbol('lte'),
    iLike: Symbol('iLike'), notILike: Symbol('notILike'),
    between: Symbol('between'), in: Symbol('in'),
    notIn: Symbol('notIn'), is: Symbol('is'),
    not: Symbol('not'), or: Symbol('or'), and: Symbol('and'),
  },
}), { virtual: true });

const { Op } = require('sequelize');
const { buildWhere } = require('../../src/adapters/sequelize');

describe('buildWhere', () => {
  test('returns empty object for null', () => expect(buildWhere(null)).toEqual({}));

  // ── Simple operators ───────────────────────────────────────────────────────

  test('equality (=)', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: '=', value: 'Alice' }))
      .toEqual({ name: { [Op.eq]: 'Alice' } });
  });

  test('not equal (!=)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '!=', value: 18 }))
      .toEqual({ age: { [Op.ne]: 18 } });
  });

  test('greater than (>)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '>', value: 18 }))
      .toEqual({ age: { [Op.gt]: 18 } });
  });

  test('less than (<)', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: '<', value: 65 }))
      .toEqual({ age: { [Op.lt]: 65 } });
  });

  test('gte (>=)', () => {
    expect(buildWhere({ type: 'simple', field: 'score', operator: '>=', value: 80 }))
      .toEqual({ score: { [Op.gte]: 80 } });
  });

  test('lte (<=)', () => {
    expect(buildWhere({ type: 'simple', field: 'score', operator: '<=', value: 100 }))
      .toEqual({ score: { [Op.lte]: 100 } });
  });

  test('like wraps value with % %', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: 'like', value: 'test' }))
      .toEqual({ name: { [Op.iLike]: '%test%' } });
  });

  test('not like wraps value with % %', () => {
    expect(buildWhere({ type: 'simple', field: 'name', operator: 'not like', value: 'test' }))
      .toEqual({ name: { [Op.notILike]: '%test%' } });
  });

  test('between', () => {
    expect(buildWhere({ type: 'simple', field: 'age', operator: 'between', value: [10, 20] }))
      .toEqual({ age: { [Op.between]: [10, 20] } });
  });

  test('in', () => {
    expect(buildWhere({ type: 'simple', field: 'role', operator: 'in', value: ['admin', 'user'] }))
      .toEqual({ role: { [Op.in]: ['admin', 'user'] } });
  });

  test('not in', () => {
    expect(buildWhere({ type: 'simple', field: 'role', operator: 'not in', value: ['banned'] }))
      .toEqual({ role: { [Op.notIn]: ['banned'] } });
  });

  test('is null', () => {
    expect(buildWhere({ type: 'simple', field: 'deletedAt', operator: 'is', value: null }))
      .toEqual({ deletedAt: { [Op.is]: null } });
  });

  // ── Multi-column field ─────────────────────────────────────────────────────

  test('multi-column field expands to Op.or', () => {
    const result = buildWhere({ type: 'simple', field: 'name,email', operator: '=', value: 'q' });
    expect(result[Op.or]).toHaveLength(2);
    expect(result[Op.or][0]).toEqual({ name: { [Op.eq]: 'q' } });
    expect(result[Op.or][1]).toEqual({ email: { [Op.eq]: 'q' } });
  });

  // ── Compound ──────────────────────────────────────────────────────────────

  describe('compound', () => {
    test('pure AND gives flat Op.and array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
        ],
      };
      const r = buildWhere(node);
      expect(r[Op.and]).toHaveLength(2);
    });

    test('pure OR gives flat Op.or array', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'or'  },
        ],
      };
      const r = buildWhere(node);
      expect(r[Op.or]).toHaveLength(2);
    });

    test('mixed AND/OR folds correctly: A AND B OR C', () => {
      const node = {
        type: 'compound',
        conditions: [
          { node: { type: 'simple', field: 'a', operator: '=', value: 1 }, logical: 'and' },
          { node: { type: 'simple', field: 'b', operator: '=', value: 2 }, logical: 'and' },
          { node: { type: 'simple', field: 'c', operator: '=', value: 3 }, logical: 'or'  },
        ],
      };
      const r = buildWhere(node);
      // { [Op.or]: [{ [Op.and]: [A, B] }, C] }
      expect(r[Op.or]).toBeDefined();
      expect(r[Op.or][0][Op.and]).toHaveLength(2);
      expect(r[Op.or][1]).toEqual({ c: { [Op.eq]: 3 } });
    });

    test('empty compound returns empty object', () => {
      expect(buildWhere({ type: 'compound', conditions: [] })).toEqual({});
    });
  });
});
