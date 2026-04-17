'use strict';

/** Escape SQL LIKE wildcards so user input matches literally, not as wildcards. */
function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

/** Escape MongoDB regex special characters so user input matches literally. */
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { escapeLike, escapeRegex };
