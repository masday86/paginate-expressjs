'use strict';

const { escapeRegex } = require('../utils/escape');

function buildQuery(node) {
  if (!node) return {};
  if (node.type === 'compound') {
    if (node.conditions.length === 0) return {};
    const parts    = node.conditions.map(c => buildQuery(c.node));
    const logicals = node.conditions.slice(1).map(c => c.logical);
    // Fast path: all conditions share the same logical operator → flat array
    if (logicals.length === 0 || logicals.every(l => l === logicals[0])) {
      return (logicals[0] || 'and') === 'or' ? { $or: parts } : { $and: parts };
    }
    // Mixed AND/OR: fold left-to-right to preserve evaluation order
    let result = parts[0];
    for (let i = 1; i < parts.length; i++) {
      result = node.conditions[i].logical === 'or'
        ? { $or:  [result, parts[i]] }
        : { $and: [result, parts[i]] };
    }
    return result;
  }
  if (node.type === 'simple') {
    const { field, operator, value } = node;
    const fields = field.split(',').map(f => f.trim());
    if (fields.length > 1) {
      return { $or: fields.map(f => buildFieldQuery(f, operator, value)).filter(Boolean) };
    }
    return buildFieldQuery(field, operator, value) || {};
  }
  return {};
}

function buildFieldQuery(field, operator, value) {
  switch (operator) {
    case '=':        return { [field]: value };
    case '!=':       return { [field]: { $ne: value } };
    case '>':        return { [field]: { $gt: value } };
    case '<':        return { [field]: { $lt: value } };
    case '>=':       return { [field]: { $gte: value } };
    case '<=':       return { [field]: { $lte: value } };
    case 'like':     return { [field]: { $regex: escapeRegex(String(value)), $options: 'i' } };
    case 'not like': return { [field]: { $not: new RegExp(escapeRegex(String(value)), 'i') } };
    case 'between':
      return Array.isArray(value) && value.length === 2
        ? { [field]: { $gte: value[0], $lte: value[1] } } : null;
    case 'in':       return { [field]: { $in: value } };
    case 'not in':   return { [field]: { $nin: value } };
    case 'is':       return { [field]: value };
    case 'is not':   return { [field]: { $ne: value } };
    default:         return null;
  }
}

function buildSort(sortArray) {
  return sortArray.reduce((acc, { field, direction }) => {
    acc[field] = direction === 'DESC' ? -1 : 1;
    return acc;
  }, {});
}

async function execute(model, parsed, options = {}) {
  const { page, size, sort, filters, fields, search } = parsed;
  const sdField = options.softDelete === true ? 'deletedAt' : (options.softDelete || null);

  let query = { ...(filters ? buildQuery(filters) : {}), ...(options.where || {}) };
  if (sdField) query[sdField] = null;

  if (search && options.searchableColumns?.length) {
    const searchCond = {
      $or: options.searchableColumns.map(col => ({ [col]: { $regex: search, $options: 'i' } })),
    };
    query = Object.keys(query).length ? { $and: [query, searchCond] } : searchCond;
  }

  const sortObj   = sort.length ? buildSort(sort) : (options.sort || {});
  const findQuery = model.find(query);

  const projection = fields
    ? fields.reduce((acc, f) => ({ ...acc, [f]: 1 }), {})
    : (options.projection || options.select || null);
  if (projection)                   findQuery.select(projection);
  if (Object.keys(sortObj).length)  findQuery.sort(sortObj);
  if (options.populate)             findQuery.populate(options.populate);
  if (options.lean !== false)       findQuery.lean();

  findQuery.skip(page * size).limit(size);

  if (options.skipCount) {
    const items = await findQuery.exec();
    return { items, total: null };
  }

  const [items, total] = await Promise.all([
    findQuery.exec(),
    model.countDocuments(query),
  ]);
  return { items, total };
}

module.exports = { execute, buildQuery };
