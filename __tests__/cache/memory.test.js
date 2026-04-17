'use strict';

const { MemoryCache } = require('../../src/cache/memory');

// ─── Basic get / set ──────────────────────────────────────────────────────────

describe('MemoryCache — basic get/set', () => {
  test('stores and retrieves a value', () => {
    const c = new MemoryCache({ ttl: 60 });
    c.set('k', { data: 1 });
    expect(c.get('k')).toEqual({ data: 1 });
  });

  test('returns null for missing key', () => {
    const c = new MemoryCache();
    expect(c.get('missing')).toBe(null);
  });

  test('size reflects stored entries', () => {
    const c = new MemoryCache();
    expect(c.size).toBe(0);
    c.set('a', 1);
    c.set('b', 2);
    expect(c.size).toBe(2);
  });

  test('overwriting a key updates the value', () => {
    const c = new MemoryCache();
    c.set('k', 'first');
    c.set('k', 'second');
    expect(c.get('k')).toBe('second');
  });
});

// ─── TTL expiry ───────────────────────────────────────────────────────────────

describe('MemoryCache — TTL expiry', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('returns null after TTL expires', () => {
    const c = new MemoryCache({ ttl: 1 });
    c.set('k', 'value');
    jest.advanceTimersByTime(1001);
    expect(c.get('k')).toBe(null);
  });

  test('still returns value before TTL expires', () => {
    const c = new MemoryCache({ ttl: 5 });
    c.set('k', 'value');
    jest.advanceTimersByTime(4000);
    expect(c.get('k')).toBe('value');
  });

  test('per-entry TTL override takes precedence', () => {
    const c = new MemoryCache({ ttl: 60 });
    c.set('k', 'value', 1);   // 1 second TTL override
    jest.advanceTimersByTime(1001);
    expect(c.get('k')).toBe(null);
  });

  test('deletes expired key on get (no stale data)', () => {
    const c = new MemoryCache({ ttl: 1 });
    c.set('k', 'v');
    jest.advanceTimersByTime(1001);
    c.get('k');
    expect(c.size).toBe(0);
  });
});

// ─── LRU eviction ────────────────────────────────────────────────────────────

describe('MemoryCache — LRU eviction', () => {
  test('evicts least-recently-used entry when maxSize exceeded', () => {
    const c = new MemoryCache({ ttl: 60, maxSize: 3 });
    c.set('a', 1);
    c.set('b', 2);
    c.set('c', 3);
    // Access 'a' to make it recently used
    c.get('a');
    // Add 'd' — 'b' (LRU) should be evicted
    c.set('d', 4);
    expect(c.get('b')).toBe(null);  // evicted
    expect(c.get('a')).toBe(1);     // still present
    expect(c.get('c')).toBe(3);
    expect(c.get('d')).toBe(4);
  });

  test('does not evict when key already exists (update in-place)', () => {
    const c = new MemoryCache({ ttl: 60, maxSize: 2 });
    c.set('a', 1);
    c.set('b', 2);
    c.set('a', 99); // update existing — should NOT evict 'b'
    expect(c.get('b')).toBe(2);
    expect(c.get('a')).toBe(99);
  });
});

// ─── flush ────────────────────────────────────────────────────────────────────

describe('MemoryCache — flush', () => {
  test('flush() with no arg clears all entries', () => {
    const c = new MemoryCache();
    c.set('a', 1);
    c.set('b', 2);
    c.flush();
    expect(c.size).toBe(0);
  });

  test('flush("*") clears all entries', () => {
    const c = new MemoryCache();
    c.set('abc', 1);
    c.set('xyz', 2);
    c.flush('*');
    expect(c.size).toBe(0);
  });

  test('flush(pattern) removes only matching keys', () => {
    const c = new MemoryCache();
    c.set('paginate:a', 1);
    c.set('paginate:b', 2);
    c.set('other:c',    3);
    c.flush('paginate:*');
    expect(c.get('paginate:a')).toBe(null);
    expect(c.get('paginate:b')).toBe(null);
    expect(c.get('other:c')).toBe(3);
  });
});

// ─── cleanupInterval sweep ────────────────────────────────────────────────────

describe('MemoryCache — cleanupInterval', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('expired entries are swept by interval', () => {
    const c = new MemoryCache({ ttl: 1, cleanupInterval: 2 });
    c.set('x', 'v');
    jest.advanceTimersByTime(1100); // expire
    jest.advanceTimersByTime(1000); // trigger sweep
    expect(c.size).toBe(0);
    c.destroy();
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('MemoryCache — destroy', () => {
  test('clears store and stops timer', () => {
    const c = new MemoryCache({ cleanupInterval: 60 });
    c.set('k', 'v');
    c.destroy();
    expect(c.size).toBe(0);
    expect(c._timer).toBe(null);
  });
});

// ─── fallbackOnError ─────────────────────────────────────────────────────────

describe('MemoryCache — fallbackOnError', () => {
  test('get returns null on error when fallbackOnError=true', () => {
    const c = new MemoryCache({ fallbackOnError: true });
    // Corrupt the store to force an error
    c._store = { get: () => { throw new Error('oops'); } };
    expect(c.get('k')).toBe(null);
  });

  test('set silently returns on error when fallbackOnError=true', () => {
    const c = new MemoryCache({ fallbackOnError: true });
    c._store = { has: () => { throw new Error('oops'); } };
    expect(() => c.set('k', 'v')).not.toThrow();
  });
});
