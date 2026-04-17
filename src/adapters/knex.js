'use strict';

function applyFilter(query, node) {
  if (!node) return query;
  if (node.type === 'compound') {
    node.conditions.forEach(({ node: child, logical }, i) => {
      if (i === 0)               query = query.where(function () { applyFilter(this, child); });
      else if (logical === 'or') query = query.orWhere(function () { applyFilter(this, child); });
      else                       query = query.andWhere(function () { applyFilter(this, child); });
    });
    return query;
  }
  if (node.type === 'simple') return applySimple(query, node);
  return query;
}

function applyILike(query, col, val, method = 'whereILike') {
  if (typeof query[method] === 'function') return query[method](col, `%${val}%`);
  const raw = method === 'whereILike' ? 'whereRaw' : 'orWhereRaw';
  return query[raw]('LOWER(??) LIKE ?', [col, `%${String(val).toLowerCase()}%`]);
}

function applySimple(query, { field, operator, value }) {
  const fields = field.split(',').map(f => f.trim());
  if (fields.length > 1) {
    return query.where(function () {
      fields.forEach((f, i) => {
        if (i === 0) applySimple(this, { field: f, operator, value });
        else         this.orWhere(function () { applySimple(this, { field: f, operator, value }); });
      });
    });
  }
  switch (operator) {
    case '=':        return query.where(field, value);
    case '!=':       return query.whereNot(field, value);
    case '>':        return query.where(field, '>', value);
    case '<':        return query.where(field, '<', value);
    case '>=':       return query.where(field, '>=', value);
    case '<=':       return query.where(field, '<=', value);
    case 'like':     return applyILike(query, field, value, 'whereILike');
    case 'not like': return typeof query.whereNotILike === 'function'
      ? query.whereNotILike(field, `%${value}%`)
      : query.whereRaw('LOWER(??) NOT LIKE ?', [field, `%${String(value).toLowerCase()}%`]);
    case 'between':
      return Array.isArray(value) && value.length === 2 ? query.whereBetween(field, value) : query;
    case 'in':       return query.whereIn(field, value);
    case 'not in':   return query.whereNotIn(field, value);
    case 'is':       return value === null ? query.whereNull(field) : query.where(field, value);
    case 'is not':   return value === null ? query.whereNotNull(field) : query.whereNot(field, value);
    default:         return query;
  }
}

async function execute(knexOrQb, parsed, options = {}) {
  const { page, size, sort, filters, fields, search } = parsed;
  const sdField = options.softDelete === true ? 'deletedAt' : (options.softDelete || null);

  let baseQuery;
  if (options.table)                            baseQuery = knexOrQb(options.table);
  else if (typeof knexOrQb.clone === 'function') baseQuery = knexOrQb.clone();
  else throw new Error('[paginate-express] Knex: pass a query builder or set options.table');

  if (options.where) baseQuery = baseQuery.where(options.where);
  if (sdField)       baseQuery = baseQuery.whereNull(sdField);
  if (filters)       baseQuery = applyFilter(baseQuery, filters);

  if (search && options.searchableColumns?.length) {
    baseQuery = baseQuery.where(function () {
      options.searchableColumns.forEach((col, i) => {
        applyILike(this, col, search, i === 0 ? 'whereILike' : 'orWhereILike');
      });
    });
  }

  if (fields && fields.length) baseQuery = baseQuery.select(fields);
  else if (options.columns)    baseQuery = baseQuery.select(options.columns);

  sort.forEach(({ field, direction }) => {
    baseQuery = baseQuery.orderBy(field, direction.toLowerCase());
  });

  baseQuery = baseQuery.limit(size).offset(page * size);

  if (options.skipCount) {
    const rows = await baseQuery;
    return { items: rows, total: null };
  }

  const countQuery              = baseQuery.clone().clearSelect().count('* as _count').first();
  const [rows, countRow]        = await Promise.all([baseQuery, countQuery]);
  const total                   = parseInt(countRow._count ?? countRow.count ?? countRow['count(*)'] ?? 0, 10);
  return { items: rows, total };
}

module.exports = { execute, applyFilter };
