'use strict';

const { escapeLike } = require('../utils/escape');

let Brackets;
try { ({ Brackets } = require('typeorm')); } catch { /* optional peer dep */ }

function applyCondition(qb, node, alias, idx, method) {
  if (!node || node.type !== 'simple') return;
  const { field, operator, value } = node;
  const p   = `_p${idx.n++}`;
  const col = `${alias}.${field}`;

  switch (operator) {
    case '=':       return qb[method](`${col} = :${p}`, { [p]: value });
    case '!=':      return qb[method](`${col} != :${p}`, { [p]: value });
    case '>':       return qb[method](`${col} > :${p}`, { [p]: value });
    case '<':       return qb[method](`${col} < :${p}`, { [p]: value });
    case '>=':      return qb[method](`${col} >= :${p}`, { [p]: value });
    case '<=':      return qb[method](`${col} <= :${p}`, { [p]: value });
    case 'like':
      return qb[method](`LOWER(${col}) LIKE :${p}`, { [p]: `%${String(value).toLowerCase()}%` });
    case 'not like':
      return qb[method](`LOWER(${col}) NOT LIKE :${p}`, { [p]: `%${String(value).toLowerCase()}%` });
    case 'between':
      if (Array.isArray(value) && value.length === 2) {
        return qb[method](`${col} BETWEEN :${p}a AND :${p}b`, { [`${p}a`]: value[0], [`${p}b`]: value[1] });
      }
      break;
    case 'in':      return qb[method](`${col} IN (:...${p})`, { [p]: value });
    case 'not in':  return qb[method](`${col} NOT IN (:...${p})`, { [p]: value });
    case 'is':
      return value === null ? qb[method](`${col} IS NULL`) : qb[method](`${col} IS :${p}`, { [p]: value });
    case 'is not':
      return value === null ? qb[method](`${col} IS NOT NULL`) : qb[method](`${col} IS NOT :${p}`, { [p]: value });
  }
}

function applyFilter(qb, node, alias, idx, outerMethod = 'andWhere') {
  if (!node) return;
  if (node.type === 'compound') {
    node.conditions.forEach(({ node: child, logical }, i) => {
      const method = i === 0 ? outerMethod : (logical === 'or' ? 'orWhere' : 'andWhere');
      if (child.type === 'compound') {
        qb[method](new Brackets(qb2 => applyFilter(qb2, child, alias, idx, 'where')));
      } else {
        applyCondition(qb, child, alias, idx, method);
      }
    });
    return;
  }
  applyCondition(qb, node, alias, idx, outerMethod);
}

async function execute(repository, parsed, options = {}) {
  if (!Brackets) throw new Error('[paginate-express] typeorm package not found');

  const { page, size, sort, filters, search } = parsed;
  const alias   = options.alias || 'entity';
  const idx     = { n: 0 };
  const sdField = options.softDelete === true ? 'deletedAt' : (options.softDelete || null);

  const qb = repository.createQueryBuilder(alias);

  if (filters)  applyFilter(qb, filters, alias, idx);
  if (options.where) {
    Object.entries(options.where).forEach(([key, val]) => {
      qb.andWhere(`${alias}.${key} = :_s_${key}`, { [`_s_${key}`]: val });
    });
  }
  if (sdField) qb.andWhere(`${alias}.${sdField} IS NULL`);

  if (search && options.searchableColumns?.length) {
    qb.andWhere(new Brackets(qb2 => {
      options.searchableColumns.forEach((col, i) => {
        const p  = `_search_${idx.n++}`;
        const fn = i === 0 ? 'where' : 'orWhere';
        qb2[fn](`LOWER(${alias}.${col}) LIKE :${p}`, { [p]: `%${search.toLowerCase()}%` });
      });
    }));
  }

  sort.forEach(({ field, direction }, i) => {
    if (i === 0) qb.orderBy(`${alias}.${field}`, direction);
    else         qb.addOrderBy(`${alias}.${field}`, direction);
  });

  (options.relations || []).forEach(rel => qb.leftJoinAndSelect(`${alias}.${rel}`, rel));
  qb.skip(page * size).take(size);

  if (options.skipCount) {
    const items = await qb.getMany();
    return { items, total: null };
  }

  const [items, total] = await qb.getManyAndCount();
  return { items, total };
}

module.exports = { execute, applyFilter };
