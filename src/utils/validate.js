'use strict';

// Only allow: letters, digits, underscore, dot (relation.field notation)
// Blocks: semicolons, dashes, quotes, spaces, SQL keywords, etc.
const SAFE_FIELD = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;

function isSafeField(f) {
  return SAFE_FIELD.test(String(f));
}

/** Validate a field string (including multi-column "a,b" syntax) */
function isValidField(field) {
  return String(field).split(',').map(f => f.trim()).every(isSafeField);
}

/**
 * Recursively remove filter nodes whose field names are unsafe.
 * Returns null if the entire node is stripped.
 */
function sanitizeFilters(node) {
  if (!node) return null;

  if (node.type === 'compound') {
    const conditions = node.conditions
      .map(c => ({ ...c, node: sanitizeFilters(c.node) }))
      .filter(c => c.node !== null);
    return conditions.length ? { ...node, conditions } : null;
  }

  if (node.type === 'simple') {
    return isValidField(node.field) ? node : null;
  }

  return null;
}

/** Remove sort entries with unsafe field names */
function sanitizeSort(sortArray) {
  return sortArray.filter(s => isSafeField(s.field));
}

module.exports = { isSafeField, isValidField, sanitizeFilters, sanitizeSort };
