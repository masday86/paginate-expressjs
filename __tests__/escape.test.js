'use strict';

const { escapeLike, escapeRegex } = require('../src/utils/escape');

describe('escapeLike', () => {
  test('escapes backslash', () => expect(escapeLike('a\\b')).toBe('a\\\\b'));
  test('escapes % wildcard', () => expect(escapeLike('100%')).toBe('100\\%'));
  test('escapes _ wildcard', () => expect(escapeLike('a_b')).toBe('a\\_b'));
  test('leaves normal strings unchanged', () => expect(escapeLike('hello world')).toBe('hello world'));
  test('handles multiple special chars', () => expect(escapeLike('50%_off')).toBe('50\\%\\_off'));
  test('converts non-string to string', () => expect(escapeLike(100)).toBe('100'));
});

describe('escapeRegex', () => {
  test('escapes dot', () => expect(escapeRegex('a.b')).toBe('a\\.b'));
  test('escapes star', () => expect(escapeRegex('a*b')).toBe('a\\*b'));
  test('escapes plus', () => expect(escapeRegex('a+b')).toBe('a\\+b'));
  test('escapes parens', () => expect(escapeRegex('(test)')).toBe('\\(test\\)'));
  test('escapes brackets (dash not special outside char class)', () => expect(escapeRegex('[a-z]')).toBe('\\[a-z\\]'));
  test('leaves safe strings unchanged', () => expect(escapeRegex('hello world')).toBe('hello world'));
  test('converts non-string to string', () => expect(escapeRegex(42)).toBe('42'));
});
