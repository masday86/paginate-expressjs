'use strict';

const VALID_OPERATORS = new Set([
  '=', '!=', 'like', 'not like',
  '>', '<', '>=', '<=',
  'between', 'in', 'not in',
  'is', 'is not',
]);

const LOGICAL_OPS = new Set(['and', 'or']);

// ─── Filter Parser ────────────────────────────────────────────────────────────

function parseFilters(param) {
  if (!param) return null;
  try {
    const raw = typeof param === 'string' ? JSON.parse(param) : param;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    return parseNode(raw);
  } catch {
    return null;
  }
}

function parseNode(node) {
  if (!Array.isArray(node) || node.length === 0) return null;
  if (node.some(el => typeof el === 'string' && LOGICAL_OPS.has(el.toLowerCase()))) {
    return parseCompound(node);
  }
  if (Array.isArray(node[0])) return parseCompound(node, 'and');
  return parseSimple(node);
}

function parseCompound(node, defaultLogical = 'and') {
  const conditions = [];
  let pendingOp = defaultLogical;
  for (const el of node) {
    if (typeof el === 'string' && LOGICAL_OPS.has(el.toLowerCase())) {
      pendingOp = el.toLowerCase();
    } else if (Array.isArray(el)) {
      const parsed = parseNode(el);
      if (parsed) { conditions.push({ node: parsed, logical: pendingOp }); pendingOp = defaultLogical; }
    }
  }
  if (conditions.length === 0) return null;
  return { type: 'compound', conditions };
}

function parseSimple(node) {
  if (node.length === 2) {
    return { type: 'simple', field: String(node[0]), operator: '=', value: node[1] };
  }
  if (node.length === 3) {
    const op = String(node[1]).toLowerCase();
    if (!VALID_OPERATORS.has(op)) return null;
    return { type: 'simple', field: String(node[0]), operator: op, value: node[2] };
  }
  return null;
}

// ─── Sort Parser ──────────────────────────────────────────────────────────────

function parseSort(param) {
  if (!param) return [];
  return String(param).split(',').map(s => {
    s = s.trim();
    if (!s) return null;
    if (s.startsWith('-')) return { field: s.slice(1), direction: 'DESC' };
    const colon = s.lastIndexOf(':');
    if (colon > 0) {
      const dir = s.slice(colon + 1).toUpperCase();
      if (dir === 'ASC' || dir === 'DESC') return { field: s.slice(0, colon), direction: dir };
    }
    return { field: s, direction: 'ASC' };
  }).filter(Boolean);
}

// ─── Field Selector Parser ────────────────────────────────────────────────────

function parseFields(param) {
  if (!param) return null;
  return String(param).split(',').map(f => f.trim()).filter(Boolean);
}

// ─── Request Parser ───────────────────────────────────────────────────────────

function parseRequest(req, config) {
  const q        = req.query || {};
  const pageBase = config.pageBase || 0;

  // Normalize page to 0-based internally regardless of pageBase config
  const rawPage = Math.max(pageBase, parseInt(q.page) || pageBase);
  const page    = rawPage - pageBase;

  const rawSize = parseInt(q.size);
  const size    = Math.max(1, Math.min(isNaN(rawSize) ? config.defaultSize : rawSize, config.maxSize));
  const sort    = parseSort(q.sort);
  const filters = parseFilters(q.filters);
  const fields  = config.fieldSelectorEnabled ? parseFields(q.fields) : null;
  const search  = q.search ? String(q.search).trim() || null : null;

  return { page, size, sort, filters, fields, search, pageBase };
}

module.exports = { parseRequest, parseFilters, parseSort, parseFields };
