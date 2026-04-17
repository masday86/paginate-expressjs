'use strict';

const { buildResponse, buildErrorResponse, buildLinks } = require('../src/response');

// ─── buildResponse ────────────────────────────────────────────────────────────

describe('buildResponse', () => {
  const parsed = { page: 0, size: 10, pageBase: 0 };

  test('returns correct shape', () => {
    const r = buildResponse([1, 2, 3], 50, parsed);
    expect(r).toMatchObject({
      items:         [1, 2, 3],
      total:         50,
      page:          0,
      size:          10,
      total_pages:   5,
      max_page:      4,
      visible:       3,
      first:         true,
      last:          false,
      error:         false,
      error_message: '',
    });
  });

  test('first=true only on page 0', () => {
    expect(buildResponse([], 20, { page: 0, size: 10, pageBase: 0 }).first).toBe(true);
    expect(buildResponse([], 20, { page: 1, size: 10, pageBase: 0 }).first).toBe(false);
  });

  test('last=true on final page', () => {
    const r = buildResponse([1], 10, { page: 0, size: 10, pageBase: 0 });
    expect(r.last).toBe(true);
  });

  test('last=false on non-final page', () => {
    const r = buildResponse([1], 20, { page: 0, size: 10, pageBase: 0 });
    expect(r.last).toBe(false);
  });

  test('visible equals items.length', () => {
    const r = buildResponse([1, 2], 100, parsed);
    expect(r.visible).toBe(2);
  });

  test('total=0 gives total_pages=1 (not 0)', () => {
    const r = buildResponse([], 0, parsed);
    expect(r.total_pages).toBe(1);
    expect(r.max_page).toBe(0);
  });

  test('skipCount (total=null) gives null totals', () => {
    const r = buildResponse([1, 2], null, parsed);
    expect(r.total).toBe(null);
    expect(r.total_pages).toBe(null);
    expect(r.max_page).toBe(null);
    expect(r.last).toBe(false);
  });

  test('pageBase=1 shifts display page number', () => {
    const r = buildResponse([], 20, { page: 0, size: 10, pageBase: 1 });
    expect(r.page).toBe(1);
    expect(r.max_page).toBe(2);   // 0-based max_page=1, +pageBase=2
  });

  test('includes HATEOAS links when options.links=true', () => {
    const req = { path: '/users', query: { size: '10' } };
    const r   = buildResponse([1], 30, { page: 0, size: 10, pageBase: 0 }, { links: true, req });
    expect(r.links).toBeDefined();
    expect(r.links.first).toContain('/users');
    expect(r.links.next).toContain('page=1');
    expect(r.links.prev).toBe(null);
  });

  test('no links property when options.links=false', () => {
    const r = buildResponse([1], 20, parsed);
    expect(r.links).toBeUndefined();
  });

  test('last page link is null on final page', () => {
    const req = { path: '/users', query: {} };
    const r   = buildResponse([1], 10, { page: 0, size: 10, pageBase: 0 }, { links: true, req });
    expect(r.links.next).toBe(null);
  });
});

// ─── buildErrorResponse ───────────────────────────────────────────────────────

describe('buildErrorResponse', () => {
  test('returns error shape with message', () => {
    const r = buildErrorResponse('DB connection failed');
    expect(r.error).toBe(true);
    expect(r.error_message).toBe('DB connection failed');
    expect(r.items).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.total_pages).toBe(0);
    expect(r.first).toBe(true);
    expect(r.last).toBe(true);
  });

  test('uses parsed page/size when provided', () => {
    const r = buildErrorResponse('fail', { page: 2, size: 25, pageBase: 0 });
    expect(r.page).toBe(2);
    expect(r.size).toBe(25);
  });

  test('uses defaults when parsed is empty', () => {
    const r = buildErrorResponse('fail', {});
    expect(r.page).toBe(0);
    expect(r.size).toBe(10);
  });
});

// ─── buildLinks ───────────────────────────────────────────────────────────────

describe('buildLinks', () => {
  const req = { path: '/items', query: { size: '10' } };

  test('first link always points to page 0', () => {
    const links = buildLinks(2, 4, 10, req, 0);
    expect(links.first).toContain('page=0');
  });

  test('last link points to maxPage', () => {
    const links = buildLinks(0, 4, 10, req, 0);
    expect(links.last).toContain('page=4');
  });

  test('prev is null on first page', () => {
    const links = buildLinks(0, 4, 10, req, 0);
    expect(links.prev).toBe(null);
  });

  test('next is null on last page', () => {
    const links = buildLinks(4, 4, 10, req, 0);
    expect(links.next).toBe(null);
  });

  test('prev and next both present on middle page', () => {
    const links = buildLinks(2, 4, 10, req, 0);
    expect(links.prev).toContain('page=1');
    expect(links.next).toContain('page=3');
  });

  test('respects pageBase=1 offset in URLs', () => {
    const links = buildLinks(0, 4, 10, req, 1);
    expect(links.first).toContain('page=1');
    expect(links.last).toContain('page=5');
  });
});
