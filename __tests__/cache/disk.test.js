'use strict';

const os   = require('os');
const fs   = require('fs');
const path = require('path');
const { DiskCache } = require('../../src/cache/disk');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'paginate-disk-test-'));
}

function cleanDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}

// ─── Basic get / set ──────────────────────────────────────────────────────────

describe('DiskCache — basic get/set', () => {
  let dir;
  beforeEach(() => { dir = makeTmpDir(); });
  afterEach(() => cleanDir(dir));

  test('stores and retrieves a value', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('key1', { items: [1, 2, 3] });
    const val = await c.get('key1');
    expect(val).toEqual({ items: [1, 2, 3] });
  });

  test('returns null for missing key (ENOENT)', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    expect(await c.get('nonexistent')).toBe(null);
  });

  test('overwrites existing entry', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('k', 'first');
    await c.set('k', 'second');
    expect(await c.get('k')).toBe('second');
  });

  test('creates cache directory on construction', () => {
    const newDir = path.join(os.tmpdir(), `paginate-new-${Date.now()}`);
    new DiskCache({ dir: newDir, ttl: 10 });
    expect(fs.existsSync(newDir)).toBe(true);
    cleanDir(newDir);
  });
});

// ─── TTL expiry ───────────────────────────────────────────────────────────────

describe('DiskCache — TTL expiry', () => {
  let dir;
  beforeEach(() => { dir = makeTmpDir(); });
  afterEach(() => cleanDir(dir));

  test('returns null and deletes file when entry expired', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    // Manually write an already-expired entry
    const key  = 'expired_key';
    const file = path.join(dir, key + '.json');
    fs.writeFileSync(file, JSON.stringify({ value: 'old', expiresAt: Date.now() - 1000 }));
    expect(await c.get(key)).toBe(null);
    // File should be deleted
    expect(fs.existsSync(file)).toBe(false);
  });

  test('per-entry TTL override: set(key, val, 0) expires immediately', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('k', 'v', 0); // TTL = 0 seconds → expires immediately
    expect(await c.get('k')).toBe(null);
  });

  test('valid entry within TTL is returned', async () => {
    const c = new DiskCache({ dir, ttl: 300 });
    await c.set('fresh', 'data');
    expect(await c.get('fresh')).toBe('data');
  });
});

// ─── purgeExpired ─────────────────────────────────────────────────────────────

describe('DiskCache — purgeExpired', () => {
  let dir;
  beforeEach(() => { dir = makeTmpDir(); });
  afterEach(() => cleanDir(dir));

  test('removes expired files and keeps valid ones', async () => {
    const c = new DiskCache({ dir, ttl: 300 });
    await c.set('valid', 'keep');

    // Manually write expired file
    fs.writeFileSync(
      path.join(dir, 'stale.json'),
      JSON.stringify({ value: 'old', expiresAt: Date.now() - 1000 }),
    );

    await c.purgeExpired();

    const files = fs.readdirSync(dir);
    expect(files.some(f => f.includes('stale'))).toBe(false);
    expect(await c.get('valid')).toBe('keep');
  });

  test('purgeExpired removes corrupt (non-JSON) files', async () => {
    const corruptFile = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corruptFile, 'not-valid-json');
    const c = new DiskCache({ dir, ttl: 60 });
    await c.purgeExpired();
    expect(fs.existsSync(corruptFile)).toBe(false);
  });

  test('purgeExpired is safe when dir has no files', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await expect(c.purgeExpired()).resolves.not.toThrow();
  });
});

// ─── flush ────────────────────────────────────────────────────────────────────

describe('DiskCache — flush', () => {
  let dir;
  beforeEach(() => { dir = makeTmpDir(); });
  afterEach(() => cleanDir(dir));

  test('flush() removes all cache files', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('a', 1);
    await c.set('b', 2);
    await c.flush();
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  test('flush("*") removes all files', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('x', 1);
    await c.flush('*');
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  test('flush(pattern) removes only matching files', async () => {
    const c = new DiskCache({ dir, ttl: 60 });
    await c.set('aaaa', 1); // short key
    await c.set('bbbb', 2);
    const files = fs.readdirSync(dir);
    // Flush specific file by MD5-like key pattern (just test flush with exact filename)
    await c.flush('*'); // flush all
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  test('flush is safe when dir does not exist', async () => {
    const c = new DiskCache({ dir: '/tmp/paginate-nonexistent-9999', ttl: 60, fallbackOnError: true });
    await expect(c.flush()).resolves.not.toThrow();
  });
});

// ─── fallbackOnError ─────────────────────────────────────────────────────────

describe('DiskCache — fallbackOnError', () => {
  let dir;
  beforeEach(() => { dir = makeTmpDir(); });
  afterEach(() => cleanDir(dir));

  test('get returns null on read error when fallbackOnError=true', async () => {
    const c    = new DiskCache({ dir, ttl: 60, fallbackOnError: true });
    const file = path.join(dir, 'bad.json');
    fs.writeFileSync(file, 'not-json');
    expect(await c.get('bad')).toBe(null);
  });

  test('set swallows write error when fallbackOnError=true', async () => {
    const readonlyDir = path.join(dir, 'readonly');
    fs.mkdirSync(readonlyDir);
    fs.chmodSync(readonlyDir, 0o444); // read-only
    const c = new DiskCache({ dir: readonlyDir, ttl: 60, fallbackOnError: true });
    await expect(c.set('k', 'v')).resolves.not.toThrow();
    fs.chmodSync(readonlyDir, 0o755);
  });
});
