'use strict';

// ─── HATEOAS Links ────────────────────────────────────────────────────────────

function buildLinks(page, maxPage, size, req, pageBase) {
  const base = req.path || '/';
  const q    = { ...(req.query || {}), size: String(size) };

  const url = (internalPage) => {
    const params = new URLSearchParams({ ...q, page: String(internalPage + pageBase) });
    return `${base}?${params.toString()}`;
  };

  return {
    first: url(0),
    last:  maxPage != null ? url(maxPage) : null,
    prev:  page > 0        ? url(page - 1) : null,
    next:  (maxPage != null && page < maxPage) ? url(page + 1) : null,
  };
}

// ─── Response Builder ─────────────────────────────────────────────────────────

function buildResponse(items, total, parsed, options = {}) {
  const { page, size, pageBase = 0 } = parsed;

  // total === null means skipCount was used
  const countKnown = total != null && total >= 0;
  const totalPages = countKnown ? (total > 0 ? Math.ceil(total / size) : 1) : null;
  const maxPage    = totalPages != null ? Math.max(0, totalPages - 1) : null;
  const displayPage = page + pageBase;

  const result = {
    items,
    total:         countKnown ? total : null,
    page:          displayPage,
    size,
    total_pages:   totalPages,
    max_page:      maxPage != null ? maxPage + pageBase : null,
    visible:       items.length,
    first:         page === 0,
    last:          maxPage != null ? page >= maxPage : false,
    error:         false,
    error_message: '',
  };

  if (options.links && options.req) {
    result.links = buildLinks(page, maxPage, size, options.req, pageBase);
  }

  return result;
}

function buildErrorResponse(message, parsed = {}) {
  const { page = 0, size = 10, pageBase = 0 } = parsed;
  return {
    items:         [],
    total:         0,
    page:          page + pageBase,
    size,
    total_pages:   0,
    max_page:      pageBase,
    visible:       0,
    first:         true,
    last:          true,
    error:         true,
    error_message: message,
  };
}

module.exports = { buildResponse, buildErrorResponse, buildLinks };
