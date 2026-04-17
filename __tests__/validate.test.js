'use strict';

const { isSafeField, isValidField, sanitizeFilters, sanitizeSort } = require('../src/utils/validate');

describe('isSafeField', () => {
  test('accepts simple field name', () => expect(isSafeField('name')).toBe(true));
  test('accepts field with underscore', () => expect(isSafeField('first_name')).toBe(true));
  test('accepts dot notation (relation.field)', () => expect(isSafeField('user.name')).toBe(true));
  test('accepts field starting with underscore', () => expect(isSafeField('_id')).toBe(true));
  test('accepts field with trailing digits', () => expect(isSafeField('field1')).toBe(true));
  test('rejects field starting with digit', () => expect(isSafeField('1field')).toBe(false));
  test('rejects semicolon (SQL injection)', () => expect(isSafeField('name;DROP')).toBe(false));
  test('rejects space', () => expect(isSafeField('first name')).toBe(false));
  test('rejects dash', () => expect(isSafeField('first-name')).toBe(false));
  test('rejects empty string', () => expect(isSafeField('')).toBe(false));
  test('rejects SQL keyword injection', () => expect(isSafeField('1 OR 1')).toBe(false));
});

describe('isValidField', () => {
  test('accepts single safe field', () => expect(isValidField('name')).toBe(true));
  test('accepts multi-column "a,b"', () => expect(isValidField('name,email')).toBe(true));
  test('accepts multi-column with spaces around comma', () => expect(isValidField('name, email')).toBe(true));
  test('rejects if any part is unsafe', () => expect(isValidField('name,1bad')).toBe(false));
  test('accepts SQL-keyword-looking names (blocked at query level, not field level)', () => expect(isValidField('DROP,TABLE')).toBe(true));
  test('rejects if any part has special chars', () => expect(isValidField('name,1bad')).toBe(false));
});

describe('sanitizeFilters', () => {
  test('returns null for null input', () => expect(sanitizeFilters(null)).toBe(null));

  test('keeps safe simple node', () => {
    const node = { type: 'simple', field: 'name', operator: '=', value: 'test' };
    expect(sanitizeFilters(node)).toEqual(node);
  });

  test('removes unsafe simple node (field starts with digit)', () => {
    const node = { type: 'simple', field: '1bad', operator: '=', value: 'test' };
    expect(sanitizeFilters(node)).toBe(null);
  });

  test('removes unsafe simple node (SQL injection field)', () => {
    const node = { type: 'simple', field: 'name;DROP TABLE users', operator: '=', value: 'x' };
    expect(sanitizeFilters(node)).toBe(null);
  });

  test('keeps safe compound node intact', () => {
    const node = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: 'name', operator: '=', value: 'a' }, logical: 'and' },
        { node: { type: 'simple', field: 'age',  operator: '>',  value: 18  }, logical: 'and' },
      ],
    };
    expect(sanitizeFilters(node)).toEqual(node);
  });

  test('removes only unsafe conditions from compound', () => {
    const node = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: 'name',       operator: '=', value: 'a' }, logical: 'and' },
        { node: { type: 'simple', field: 'DROP TABLE', operator: '=', value: 'b' }, logical: 'and' },
      ],
    };
    const result = sanitizeFilters(node);
    expect(result.conditions).toHaveLength(1);
    expect(result.conditions[0].node.field).toBe('name');
  });

  test('returns null when all compound conditions removed', () => {
    const node = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: '1bad', operator: '=', value: 'a' }, logical: 'and' },
        { node: { type: 'simple', field: '2bad', operator: '=', value: 'b' }, logical: 'and' },
      ],
    };
    expect(sanitizeFilters(node)).toBe(null);
  });

  test('handles nested compound recursively', () => {
    const nested = {
      type: 'compound',
      conditions: [
        { node: { type: 'simple', field: 'safe',   operator: '=', value: 1 }, logical: 'and' },
        { node: { type: 'simple', field: '1bad',   operator: '=', value: 2 }, logical: 'or'  },
      ],
    };
    const outer = {
      type: 'compound',
      conditions: [
        { node: nested, logical: 'and' },
        { node: { type: 'simple', field: 'email', operator: '=', value: 'a@b.com' }, logical: 'and' },
      ],
    };
    const result = sanitizeFilters(outer);
    expect(result.conditions).toHaveLength(2);
    expect(result.conditions[0].node.conditions).toHaveLength(1); // DROP removed
  });
});

describe('sanitizeSort', () => {
  test('keeps safe sort entries', () => {
    const sort = [{ field: 'name', direction: 'ASC' }];
    expect(sanitizeSort(sort)).toHaveLength(1);
  });

  test('removes unsafe sort entries', () => {
    const sort = [{ field: 'DROP TABLE', direction: 'ASC' }];
    expect(sanitizeSort(sort)).toHaveLength(0);
  });

  test('filters mixed array correctly', () => {
    const sort = [
      { field: 'name',       direction: 'ASC'  },
      { field: '1bad',       direction: 'DESC' },
      { field: 'created_at', direction: 'DESC' },
    ];
    const result = sanitizeSort(sort);
    expect(result).toHaveLength(2);
    expect(result[0].field).toBe('name');
    expect(result[1].field).toBe('created_at');
  });

  test('returns empty array for empty input', () => {
    expect(sanitizeSort([])).toEqual([]);
  });
});
