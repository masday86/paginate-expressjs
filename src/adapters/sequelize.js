'use strict';

const { escapeLike } = require('../utils/escape');

let Op;
try { ({ Op } = require('sequelize')); } catch { /* optional peer dep */ }

const OP_MAP = {
  '=':        () => Op.eq,   '!=':       () => Op.ne,
  '>':        () => Op.gt,   '<':        () => Op.lt,
  '>=':       () => Op.gte,  '<=':       () => Op.lte,
  'like':     () => Op.iLike,'not like': () => Op.notILike,
  'between':  () => Op.between, 'in':    () => Op.in,
  'not in':   () => Op.notIn,'is':       () => Op.is,
  'is not':   () => Op.not,
};

function buildWhere(node) {
  if (!node) return {};
  if (!Op) throw new Error('[paginate-express] sequelize package not found');
  if (node.type === 'compound') {
    if (node.conditions.length === 0) return {};
    const parts    = node.conditions.map(c => buildWhere(c.node));
    const logicals = node.conditions.slice(1).map(c => c.logical);
    // Fast path: all conditions share the same logical operator → flat array
    if (logicals.length === 0 || logicals.every(l => l === logicals[0])) {
      const op = (logicals[0] || 'and') === 'or' ? Op.or : Op.and;
      return { [op]: parts };
    }
    // Mixed AND/OR: fold left-to-right to preserve evaluation order
    let result = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const op = node.conditions[i].logical === 'or' ? Op.or : Op.and;
      result = { [op]: [result, parts[i]] };
    }
    return result;
  }
  if (node.type === 'simple') {
    const { field, operator, value } = node;
    const opFn = OP_MAP[operator];
    if (!opFn) return {};
    const seqOp = opFn();
    const fields = field.split(',').map(f => f.trim());
    if (fields.length > 1) {
      return { [Op.or]: fields.map(f => buildFieldCond(f, seqOp, operator, value)) };
    }
    return buildFieldCond(field, seqOp, operator, value);
  }
  return {};
}

function buildFieldCond(field, seqOp, operator, value) {
  const val = (operator === 'like' || operator === 'not like') ? `%${value}%` : value;
  return { [field]: { [seqOp]: val } };
}

async function execute(model, parsed, options = {}) {
  if (!Op) throw new Error('[paginate-express] sequelize package not found');

  const { page, size, sort, filters, fields, search } = parsed;
  const sdField = options.softDelete === true ? 'deletedAt' : (options.softDelete || null);

  const andConditions = [];
  if (filters) {
    const f = buildWhere(filters);
    if (Object.keys(f).length) andConditions.push(f);
  }
  if (options.where && Object.keys(options.where).length) andConditions.push(options.where);
  if (sdField) andConditions.push({ [sdField]: null });
  if (search && options.searchableColumns?.length) {
    andConditions.push({
      [Op.or]: options.searchableColumns.map(col => ({ [col]: { [Op.iLike]: `%${search}%` } })),
    });
  }

  const where       = andConditions.length > 1 ? { [Op.and]: andConditions } : (andConditions[0] || {});
  const order       = sort.length ? sort.map(({ field, direction }) => [field, direction]) : (options.order || []);
  const findOptions = { where, order, limit: size, offset: page * size };

  const attributes = fields || options.attributes;
  if (attributes)          findOptions.attributes  = attributes;
  if (options.include)     findOptions.include     = options.include;
  if (options.transaction) findOptions.transaction = options.transaction;
  Object.assign(findOptions, options.queryOptions || {});

  // skipCount — skip COUNT(*) for performance
  if (options.skipCount) {
    const rows = await model.findAll(findOptions);
    return { items: rows, total: null };
  }

  const { count, rows } = await model.findAndCountAll(findOptions);
  return { items: rows, total: count };
}

module.exports = { execute, buildWhere };
