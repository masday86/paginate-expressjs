'use strict';

function buildWhere(node) {
  if (!node) return {};
  if (node.type === 'compound') {
    if (node.conditions.length === 0) return {};
    const parts    = node.conditions.map(c => buildWhere(c.node));
    const logicals = node.conditions.slice(1).map(c => c.logical);
    // Fast path: all conditions share the same logical operator → flat array
    if (logicals.length === 0 || logicals.every(l => l === logicals[0])) {
      const key = (logicals[0] || 'and') === 'or' ? 'OR' : 'AND';
      return { [key]: parts };
    }
    // Mixed AND/OR: fold left-to-right to preserve evaluation order
    let result = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const key = node.conditions[i].logical === 'or' ? 'OR' : 'AND';
      result = { [key]: [result, parts[i]] };
    }
    return result;
  }
  if (node.type === 'simple') {
    const { field, operator, value } = node;
    const fields = field.split(',').map(f => f.trim());
    if (fields.length > 1) {
      return { OR: fields.map(f => buildFieldWhere(f, operator, value)).filter(Boolean) };
    }
    return buildFieldWhere(field, operator, value) || {};
  }
  return {};
}

function buildFieldWhere(field, operator, value) {
  switch (operator) {
    case '=':        return { [field]: { equals: value } };
    case '!=':       return { [field]: { not: value } };
    case '>':        return { [field]: { gt: value } };
    case '<':        return { [field]: { lt: value } };
    case '>=':       return { [field]: { gte: value } };
    case '<=':       return { [field]: { lte: value } };
    case 'like':     return { [field]: { contains: String(value), mode: 'insensitive' } };
    case 'not like': return { NOT: { [field]: { contains: String(value), mode: 'insensitive' } } };
    case 'between':
      return Array.isArray(value) && value.length === 2
        ? { [field]: { gte: value[0], lte: value[1] } } : null;
    case 'in':       return { [field]: { in: value } };
    case 'not in':   return { [field]: { notIn: value } };
    case 'is':       return { [field]: value === null ? null : { equals: value } };
    case 'is not':   return { NOT: { [field]: value === null ? null : { equals: value } } };
    default:         return null;
  }
}

async function execute(prismaModel, parsed, options = {}) {
  const { page, size, sort, filters, fields, search } = parsed;
  const sdField = options.softDelete === true ? 'deletedAt' : (options.softDelete || null);

  let where = { ...(filters ? buildWhere(filters) : {}), ...(options.where || {}) };
  if (sdField) where[sdField] = null;

  if (search && options.searchableColumns?.length) {
    const searchWhere = {
      OR: options.searchableColumns.map(col => ({ [col]: { contains: search, mode: 'insensitive' } })),
    };
    where = Object.keys(where).length ? { AND: [where, searchWhere] } : searchWhere;
  }

  const orderBy  = sort.length ? sort.map(({ field, direction }) => ({ [field]: direction.toLowerCase() })) : (options.orderBy || []);
  const select   = fields ? fields.reduce((acc, f) => ({ ...acc, [f]: true }), {}) : options.select;
  const findArgs = { where, orderBy, skip: page * size, take: size };
  if (select)          findArgs.select  = select;
  if (options.include) findArgs.include = options.include;

  if (options.skipCount) {
    const items = await prismaModel.findMany(findArgs);
    return { items, total: null };
  }

  const [items, total] = await Promise.all([
    prismaModel.findMany(findArgs),
    prismaModel.count({ where }),
  ]);
  return { items, total };
}

module.exports = { execute, buildWhere };
