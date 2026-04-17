'use strict';

const { parseFilters, parseSort, parseFields, parseRequest } = require('../src/parser');

// ─── parseFilters ─────────────────────────────────────────────────────────────

describe('parseFilters', () => {
  test('returns null for null', () => expect(parseFilters(null)).toBe(null));
  test('returns null for empty string', () => expect(parseFilters('')).toBe(null));
  test('returns null for invalid JSON', () => expect(parseFilters('not json')).toBe(null));
  test('returns null for empty array', () => expect(parseFilters('[]')).toBe(null));
  test('returns null for non-array JSON', () => expect(parseFilters('"string"')).toBe(null));

  test('parses simple 3-element filter', () => {
    const result = parseFilters(JSON.stringify(['name', '=', 'Alice']));
    expect(result).toEqual({ type: 'simple', field: 'name', operator: '=', value: 'Alice' });
  });

  test('parses 2-element shorthand as equality', () => {
    const result = parseFilters(JSON.stringify(['name', 'Alice']));
    expect(result).toEqual({ type: 'simple', field: 'name', operator: '=', value: 'Alice' });
  });

  test('returns null for invalid operator', () => {
    expect(parseFilters(JSON.stringify(['name', 'INVALID', 'Alice']))).toBe(null);
  });

  test('parses all valid operators', () => {
    const ops = ['=', '!=', '>', '<', '>=', '<=', 'like', 'not like', 'between', 'in', 'not in', 'is', 'is not'];
    ops.forEach(op => {
      const result = parseFilters(JSON.stringify(['field', op, 'value']));
      expect(result).not.toBe(null);
      expect(result.operator).toBe(op);
    });
  });

  test('parses compound AND filter', () => {
    const raw    = [['name', '=', 'Alice'], 'and', ['age', '>', 18]];
    const result = parseFilters(JSON.stringify(raw));
    expect(result.type).toBe('compound');
    expect(result.conditions).toHaveLength(2);
    expect(result.conditions[0].logical).toBe('and');
    expect(result.conditions[1].logical).toBe('and');
  });

  test('parses compound OR filter', () => {
    const raw    = [['name', '=', 'Alice'], 'or', ['name', '=', 'Bob']];
    const result = parseFilters(JSON.stringify(raw));
    expect(result.type).toBe('compound');
    expect(result.conditions[1].logical).toBe('or');
  });

  test('parses nested compound filters', () => {
    const raw = [
      [['name', '=', 'Alice'], 'or', ['name', '=', 'Bob']],
      'and',
      ['age', '>', 18],
    ];
    const result = parseFilters(JSON.stringify(raw));
    expect(result.type).toBe('compound');
    const first = result.conditions[0].node;
    expect(first.type).toBe('compound');
  });

  test('accepts pre-parsed object (not string)', () => {
    const result = parseFilters(['name', '=', 'Alice']);
    expect(result).toEqual({ type: 'simple', field: 'name', operator: '=', value: 'Alice' });
  });

  test('parses implicit AND from array-of-arrays', () => {
    const raw    = [['name', '=', 'Alice'], ['age', '>', 18]];
    const result = parseFilters(JSON.stringify(raw));
    expect(result.type).toBe('compound');
    expect(result.conditions).toHaveLength(2);
  });
});

// ─── parseSort ────────────────────────────────────────────────────────────────

describe('parseSort', () => {
  test('returns empty array for null', () => expect(parseSort(null)).toEqual([]));
  test('returns empty array for empty string', () => expect(parseSort('')).toEqual([]));

  test('parses ascending field (no prefix)', () => {
    expect(parseSort('name')).toEqual([{ field: 'name', direction: 'ASC' }]);
  });

  test('parses descending with dash prefix', () => {
    expect(parseSort('-name')).toEqual([{ field: 'name', direction: 'DESC' }]);
  });

  test('parses field:ASC syntax', () => {
    expect(parseSort('name:ASC')).toEqual([{ field: 'name', direction: 'ASC' }]);
  });

  test('parses field:DESC syntax', () => {
    expect(parseSort('name:DESC')).toEqual([{ field: 'name', direction: 'DESC' }]);
  });

  test('parses multiple comma-separated fields', () => {
    const result = parseSort('name,-age,createdAt:DESC');
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ field: 'name',      direction: 'ASC'  });
    expect(result[1]).toEqual({ field: 'age',       direction: 'DESC' });
    expect(result[2]).toEqual({ field: 'createdAt', direction: 'DESC' });
  });

  test('ignores empty segments', () => {
    expect(parseSort('name,,age')).toHaveLength(2);
  });
});

// ─── parseFields ──────────────────────────────────────────────────────────────

describe('parseFields', () => {
  test('returns null for null', () => expect(parseFields(null)).toBe(null));
  test('returns null for undefined', () => expect(parseFields(undefined)).toBe(null));

  test('parses comma-separated fields', () => {
    expect(parseFields('id,name,email')).toEqual(['id', 'name', 'email']);
  });

  test('trims whitespace from each field', () => {
    expect(parseFields('id, name , email')).toEqual(['id', 'name', 'email']);
  });

  test('filters empty entries', () => {
    expect(parseFields('id,,name')).toEqual(['id', 'name']);
  });

  test('single field', () => {
    expect(parseFields('id')).toEqual(['id']);
  });
});

// ─── parseRequest ─────────────────────────────────────────────────────────────

describe('parseRequest', () => {
  const config = {
    defaultSize:          10,
    maxSize:              100,
    pageBase:             0,
    fieldSelectorEnabled: false,
  };

  test('applies defaults when query is empty', () => {
    const result = parseRequest({ query: {} }, config);
    expect(result.page).toBe(0);
    expect(result.size).toBe(10);
    expect(result.sort).toEqual([]);
    expect(result.filters).toBe(null);
    expect(result.fields).toBe(null);
    expect(result.search).toBe(null);
  });

  test('parses ?page and ?size', () => {
    const result = parseRequest({ query: { page: '2', size: '25' } }, config);
    expect(result.page).toBe(2);
    expect(result.size).toBe(25);
  });

  test('caps size to maxSize', () => {
    const result = parseRequest({ query: { size: '999' } }, config);
    expect(result.size).toBe(100);
  });

  test('enforces minimum size of 1', () => {
    const result = parseRequest({ query: { size: '0' } }, config);
    expect(result.size).toBe(1);
  });

  test('normalizes page to 0-based when pageBase=1', () => {
    const cfg    = { ...config, pageBase: 1 };
    const result = parseRequest({ query: { page: '1' } }, cfg);
    expect(result.page).toBe(0);   // internal 0-based
    expect(result.pageBase).toBe(1);
  });

  test('does NOT parse ?fields when fieldSelectorEnabled=false', () => {
    const result = parseRequest({ query: { fields: 'id,name' } }, config);
    expect(result.fields).toBe(null);
  });

  test('parses ?fields when fieldSelectorEnabled=true', () => {
    const cfg    = { ...config, fieldSelectorEnabled: true };
    const result = parseRequest({ query: { fields: 'id,name' } }, cfg);
    expect(result.fields).toEqual(['id', 'name']);
  });

  test('parses ?search and trims whitespace', () => {
    const result = parseRequest({ query: { search: '  hello  ' } }, config);
    expect(result.search).toBe('hello');
  });

  test('returns null search for empty string', () => {
    const result = parseRequest({ query: { search: '   ' } }, config);
    expect(result.search).toBe(null);
  });

  test('parses ?sort', () => {
    const result = parseRequest({ query: { sort: '-name' } }, config);
    expect(result.sort).toEqual([{ field: 'name', direction: 'DESC' }]);
  });

  test('parses ?filters', () => {
    const result = parseRequest({ query: { filters: JSON.stringify(['age', '>', 18]) } }, config);
    expect(result.filters).toEqual({ type: 'simple', field: 'age', operator: '>', value: 18 });
  });

  test('handles missing req.query gracefully', () => {
    const result = parseRequest({}, config);
    expect(result.page).toBe(0);
    expect(result.size).toBe(10);
  });
});
