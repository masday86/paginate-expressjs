'use strict';

/**
 * paginate-express — runnable example
 *
 * Install deps:  npm install express
 * Run:           node example/app.js
 *
 * Try these URLs:
 *   GET /users
 *   GET /users?page=1&size=5
 *   GET /users?sort=-age
 *   GET /users?sort=name,-age
 *   GET /users?filters=[["role","=","admin"]]
 *   GET /users?filters=[["age",">",25],["and"],["role","=","user"]]
 *   GET /users?filters=[["name","=","Alice 1"],["or"],["name","=","Bob 2"]]
 *   GET /users?search=alice
 *   GET /users?fields=id,name,role          (fieldSelectorEnabled required)
 *   GET /users/export
 *   GET /users/export?filters=[["role","=","admin"]]
 */

const express = require('express');
const { New, middleware, MemoryCache } = require('../src');

const app = express();

// ─── Seed data (50 fake users) ────────────────────────────────────────────────

const NAMES = ['Alice', 'Bob', 'Charlie', 'Diana', 'Eve'];
const ROLES = ['admin', 'user', 'moderator'];

const DB = Array.from({ length: 50 }, (_, i) => ({
  id:        i + 1,
  name:      `${NAMES[i % NAMES.length]} ${i + 1}`,
  email:     `user${i + 1}@example.com`,
  age:       20 + (i % 40),
  role:      ROLES[i % ROLES.length],
  active:    i % 7 !== 0,
  createdAt: new Date(Date.now() - i * 86_400_000).toISOString(),
  deletedAt: null,
}));

// ─── In-memory mock model (mimics Sequelize's findAndCountAll / findAll) ──────

function filterRows(rows, where) {
  // Naive passthrough — a real ORM translates `where` to SQL
  return rows;
}

function sortRows(rows, order) {
  if (!order?.length) return rows;
  return [...rows].sort((a, b) => {
    for (const [field, dir] of order) {
      const av = a[field], bv = b[field];
      if (av === bv) continue;
      if (av < bv) return dir === 'ASC' ? -1 : 1;
      return dir === 'ASC' ? 1 : -1;
    }
    return 0;
  });
}

const UserModel = {
  tableName: 'users',

  async findAndCountAll({ where, order, limit, offset, attributes }) {
    let rows = filterRows([...DB], where);
    rows     = sortRows(rows, order);
    if (attributes) rows = rows.map(r => Object.fromEntries(attributes.map(k => [k, r[k]])));
    return { count: rows.length, rows: rows.slice(offset, offset + limit) };
  },

  async findAll({ limit, offset }) {
    return DB.slice(offset, offset + limit);
  },
};

// ─── Paginate instances ───────────────────────────────────────────────────────

const pg = New({
  defaultSize:          10,
  maxSize:              50,
  maxExportSize:        200,
  devMode:              true,
  strictMode:           true,
  links:                true,
  fieldSelectorEnabled: true,
  allowedFilters:       ['name', 'age', 'role', 'email', 'active'],
  allowedSorts:         ['id', 'name', 'age', 'createdAt'],
  allowedFields:        ['id', 'name', 'email', 'age', 'role', 'active', 'createdAt'],
  defaultSort:          'id',
  cacheAdapter:         new MemoryCache({ ttl: 30 }),
});

// Alternatively, use express middleware style:
app.use(middleware({
  defaultSize:    10,
  maxSize:        50,
  devMode:        true,
  allowedFilters: ['name', 'age', 'role'],
  defaultSort:    'id',
}));

// ─── Routes ───────────────────────────────────────────────────────────────────

// List users — paginated
app.get('/users', async (req, res) => {
  try {
    const result = await pg
      .with(UserModel, 'sequelize')
      .request(req)
      .options({ searchableColumns: ['name', 'email'] })
      .transform(({ id, name, email, age, role, active, createdAt }) =>
        ({ id, name, email, age, role, active, createdAt }))
      .response();
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error:   err.message,
      details: err.errors ?? undefined,
    });
  }
});

// Export all users (no pagination, for CSV/Excel)
app.get('/users/export', async (req, res) => {
  try {
    const items = await pg
      .with(UserModel, 'sequelize')
      .request(req)
      .exportAll();
    res.json({ count: items.length, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── req.paginate style (from middleware) ──────────────────────────────────────

app.get('/v2/users', async (req, res) => {
  try {
    const result = await req.paginate(UserModel, 'sequelize', {
      searchableColumns: ['name', 'email'],
    });
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\npaginate-express example running at http://localhost:${PORT}`);
  console.log('\nEndpoints:');
  const base = `http://localhost:${PORT}`;
  console.log(`  GET ${base}/users`);
  console.log(`  GET ${base}/users?page=1&size=5`);
  console.log(`  GET ${base}/users?sort=-age`);
  console.log(`  GET ${base}/users?filters=${encodeURIComponent(JSON.stringify(['role', '=', 'admin']))}`);
  console.log(`  GET ${base}/users?filters=${encodeURIComponent(JSON.stringify([['age', '>', 25], 'and', ['role', '=', 'user']]))}`);
  console.log(`  GET ${base}/users?search=alice`);
  console.log(`  GET ${base}/users?fields=id,name,role`);
  console.log(`  GET ${base}/users/export`);
  console.log(`  GET ${base}/v2/users                (middleware style)`);
});

module.exports = app;
