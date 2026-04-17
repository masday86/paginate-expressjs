'use strict';

const { RedisCache } = require('../../src/cache/redis');

// ─── Mock Redis clients ───────────────────────────────────────────────────────

// ioredis style: client.set(key, val, 'EX', ttl)
function makeIoredisClient(stored = {}) {
  return {
    get: jest.fn().mockImplementation(async key => stored[key] ?? null),
    set: jest.fn().mockImplementation(async (key, val, _ex, _ttl) => { stored[key] = val; }),
    del: jest.fn().mockResolvedValue(1),
    keys: jest.fn().mockImplementation(async pattern => {
      const re = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      return Object.keys(stored).filter(k => re.test(k));
    }),
    _stored: stored,
  };
}

// redis@4 style: client.setEx(key, ttl, val)
function makeRedis4Client(stored = {}) {
  return {
    get:   jest.fn().mockImplementation(async key => stored[key] ?? null),
    setEx: jest.fn().mockImplementation(async (key, _ttl, val) => { stored[key] = val; }),
    del:   jest.fn().mockResolvedValue(1),
    keys:  jest.fn().mockImplementation(async pattern => {
      const re = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      return Object.keys(stored).filter(k => re.test(k));
    }),
    _stored: stored,
  };
}

// ─── Basic get / set ──────────────────────────────────────────────────────────

describe('RedisCache — basic get/set', () => {
  test('stores and retrieves a value (ioredis style)', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client, { ttl: 60 });
    await c.set('key1', { items: [1, 2, 3] });
    const val = await c.get('key1');
    expect(val).toEqual({ items: [1, 2, 3] });
  });

  test('stores and retrieves a value (redis@4 style)', async () => {
    const client = makeRedis4Client();
    const c = new RedisCache(client, { ttl: 60 });
    await c.set('key2', { total: 10 });
    const val = await c.get('key2');
    expect(val).toEqual({ total: 10 });
  });

  test('returns null for missing key', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client);
    expect(await c.get('missing')).toBe(null);
  });

  test('returns null when client.get returns null', async () => {
    const client = makeIoredisClient({ 'paginate:k': null });
    const c = new RedisCache(client);
    expect(await c.get('k')).toBe(null);
  });
});

// ─── Key prefix ───────────────────────────────────────────────────────────────

describe('RedisCache — key prefix', () => {
  test('default prefix is "paginate:"', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client, { ttl: 60 });
    await c.set('abc', 'val');
    expect(client.set).toHaveBeenCalledWith(
      'paginate:abc', expect.any(String), 'EX', 60,
    );
  });

  test('custom prefix is applied', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client, { ttl: 60, prefix: 'app:pg:' });
    await c.set('abc', 'val');
    expect(client.set).toHaveBeenCalledWith(
      'app:pg:abc', expect.any(String), 'EX', 60,
    );
  });
});

// ─── redis@4 setEx vs ioredis set...EX branching ─────────────────────────────

describe('RedisCache — setEx vs set...EX', () => {
  test('uses setEx when available (redis@4)', async () => {
    const client = makeRedis4Client();
    const c = new RedisCache(client, { ttl: 30 });
    await c.set('k', 'v');
    expect(client.setEx).toHaveBeenCalledWith('paginate:k', 30, expect.any(String));
    expect(client.set).toBeUndefined();
  });

  test('uses set...EX when setEx not available (ioredis)', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client, { ttl: 30 });
    await c.set('k', 'v');
    expect(client.set).toHaveBeenCalledWith('paginate:k', expect.any(String), 'EX', 30);
  });

  test('per-call TTL overrides global TTL (ioredis)', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client, { ttl: 60 });
    await c.set('k', 'v', 5);
    expect(client.set).toHaveBeenCalledWith('paginate:k', expect.any(String), 'EX', 5);
  });

  test('per-call TTL overrides global TTL (redis@4)', async () => {
    const client = makeRedis4Client();
    const c = new RedisCache(client, { ttl: 60 });
    await c.set('k', 'v', 5);
    expect(client.setEx).toHaveBeenCalledWith('paginate:k', 5, expect.any(String));
  });
});

// ─── flush ────────────────────────────────────────────────────────────────────

describe('RedisCache — flush', () => {
  test('flush() deletes all keys with prefix', async () => {
    const stored = { 'paginate:a': '1', 'paginate:b': '2', 'other:c': '3' };
    const client = makeIoredisClient(stored);
    const c = new RedisCache(client);
    await c.flush();
    expect(client.del).toHaveBeenCalledWith(['paginate:a', 'paginate:b']);
  });

  test('flush(pattern) only deletes matching keys', async () => {
    const stored = { 'paginate:users:1': '1', 'paginate:posts:1': '2' };
    const client = makeIoredisClient(stored);
    const c = new RedisCache(client);
    await c.flush('users:*');
    expect(client.keys).toHaveBeenCalledWith('paginate:users:*');
  });

  test('flush does nothing when no matching keys', async () => {
    const client = makeIoredisClient({});
    const c = new RedisCache(client);
    await c.flush('nope:*');
    expect(client.del).not.toHaveBeenCalled();
  });
});

// ─── fallbackOnError ─────────────────────────────────────────────────────────

describe('RedisCache — fallbackOnError', () => {
  test('get returns null on error when fallbackOnError=true', async () => {
    const client = { get: jest.fn().mockRejectedValue(new Error('Redis down')) };
    const c = new RedisCache(client, { fallbackOnError: true });
    expect(await c.get('k')).toBe(null);
  });

  test('get throws on error when fallbackOnError=false', async () => {
    const client = { get: jest.fn().mockRejectedValue(new Error('Redis down')) };
    const c = new RedisCache(client, { fallbackOnError: false });
    await expect(c.get('k')).rejects.toThrow('Redis down');
  });

  test('set swallows error when fallbackOnError=true', async () => {
    const client = {
      set:   jest.fn().mockRejectedValue(new Error('Redis down')),
      setEx: undefined,
    };
    const c = new RedisCache(client, { fallbackOnError: true });
    await expect(c.set('k', 'v')).resolves.not.toThrow();
  });

  test('set throws on error when fallbackOnError=false', async () => {
    const client = {
      set:   jest.fn().mockRejectedValue(new Error('Redis down')),
      setEx: undefined,
    };
    const c = new RedisCache(client, { fallbackOnError: false });
    await expect(c.set('k', 'v')).rejects.toThrow('Redis down');
  });

  test('flush swallows error when fallbackOnError=true', async () => {
    const client = {
      keys: jest.fn().mockRejectedValue(new Error('Redis down')),
    };
    const c = new RedisCache(client, { fallbackOnError: true });
    await expect(c.flush()).resolves.not.toThrow();
  });
});

// ─── JSON serialization ───────────────────────────────────────────────────────

describe('RedisCache — JSON serialization', () => {
  test('serializes and deserializes complex objects correctly', async () => {
    const client = makeIoredisClient();
    const c = new RedisCache(client);
    const payload = { items: [{ id: 1, tags: ['a', 'b'] }], total: 1, nested: { deep: true } };
    await c.set('k', payload);
    expect(await c.get('k')).toEqual(payload);
  });

  test('returns null when stored value is not valid JSON', async () => {
    const client = makeIoredisClient({ 'paginate:bad': 'not-json' });
    const c = new RedisCache(client, { fallbackOnError: true });
    expect(await c.get('bad')).toBe(null);
  });
});
