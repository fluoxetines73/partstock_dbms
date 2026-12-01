'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '../../..');
const modes = ['last-unit', 'snapshot', 'deadlock-retry', 'rollback', 'all'];
const schemaPattern = /^partstock_e_term_[a-f0-9]{16}$/;

function environment() {
  if (!fs.existsSync(path.join(root, 'compose.local.yaml'))) {
    throw new Error('Giai nen vao goc PartStock, cung cap backend/ va compose.local.yaml.');
  }
  process.loadEnvFile(path.join(root, '.env.docker'));
  const e = process.env;
  if (e.LAB_MYSQL_HOST !== '127.0.0.1' || e.LAB_MYSQL_PORT !== '3308' ||
      e.LAB_MYSQL_DATABASE !== 'partstock_lab' || e.LAB_MYSQL_USER !== 'partstock_lab' ||
      e.APP_MYSQL_PORT === e.LAB_MYSQL_PORT || !e.LAB_MYSQL_ROOT_PASSWORD ||
      e.LAB_MYSQL_ROOT_PASSWORD === e.APP_MYSQL_ROOT_PASSWORD) {
    throw new Error('Can mysql-lab 127.0.0.1:3308 va mat khau root lab rieng trong .env.docker.');
  }
  return e;
}

function driver() {
  return createRequire(path.join(root, 'backend/package.json'))('mysql2/promise');
}

function options(e, database) {
  return {
    host: e.LAB_MYSQL_HOST, port: Number(e.LAB_MYSQL_PORT), user: 'root',
    password: e.LAB_MYSQL_ROOT_PASSWORD, database, connectTimeout: 5000,
    supportBigNumbers: true, bigNumberStrings: true,
  };
}

const waitSql = `SELECT r.OBJECT_SCHEMA AS schema_name, r.OBJECT_NAME AS table_name,
 r.LOCK_MODE AS requesting_mode, b.LOCK_MODE AS blocking_mode,
 tr.PROCESSLIST_ID AS waiting_connection, tb.PROCESSLIST_ID AS blocking_connection
 FROM performance_schema.data_lock_waits w
 JOIN performance_schema.data_locks r ON r.ENGINE_LOCK_ID=w.REQUESTING_ENGINE_LOCK_ID AND r.ENGINE=w.ENGINE
 JOIN performance_schema.data_locks b ON b.ENGINE_LOCK_ID=w.BLOCKING_ENGINE_LOCK_ID AND b.ENGINE=w.ENGINE
 LEFT JOIN performance_schema.threads tr ON tr.THREAD_ID=w.REQUESTING_THREAD_ID
 LEFT JOIN performance_schema.threads tb ON tb.THREAD_ID=w.BLOCKING_THREAD_ID
 WHERE r.OBJECT_SCHEMA=?`;

const dashboardSql = `SELECT quantity,
 (SELECT COUNT(*) FROM movements) AS movement_count,
 (SELECT initial_qty FROM demo_meta)+COALESCE((SELECT SUM(quantity_delta) FROM movements),0) AS ledger_quantity
 FROM inventory WHERE sku='GPU-LAST'`;

// Normalizes mysql2 number/string results without changing what the database observed.
function summarize(observation) {
  const stock = observation.inventory[0];
  const initial = Number(observation.meta[0].initial_qty);
  const moves = observation.movements;
  const orders = observation.orders;
  const ledger = initial + moves.reduce((sum, m) => sum + Number(m.quantity_delta), 0);
  const quantity = Number(stock.quantity);
  return {
    quantity, ledger, movementCount: moves.length,
    confirmed: orders.filter(o => o.status === 'CONFIRMED').length,
    draft: orders.filter(o => o.status === 'DRAFT').length,
    nonnegative: quantity >= 0,
    reconciles: quantity === ledger,
    sourcesAgree: moves.length === orders.filter(o => o.status === 'CONFIRMED').length &&
      orders.every(o => {
        const rows = moves.filter(m => m.order_id === o.order_id);
        return o.status === 'CONFIRMED'
          ? rows.length === 1 && Number(rows[0].quantity_delta) === -Number(o.quantity)
          : o.status === 'DRAFT' && rows.length === 0;
      }),
  };
}

function expectedSale(stock, quantity) {
  const confirmed = Math.min(2, Math.floor(stock / quantity));
  return { quantity: stock - confirmed * quantity, confirmed, movements: confirmed };
}

function parse(args) {
  const mode = args.shift() || 'all';
  if (!modes.includes(mode)) throw new Error('Ca khong hop le: ' + mode);
  const result = { mode, stock: 1, quantity: 1, auto: false, verbose: false, label: 'Role E - demo Terminal' };
  while (args.length) {
    const key = args.shift();
    if (key === '--auto' || key === '--verbose') result[key.slice(2)] = true;
    else if (['--stock', '--quantity', '--label'].includes(key)) {
      if (!args.length) throw new Error('Thieu gia tri ' + key);
      result[key.slice(2)] = args.shift();
    } else throw new Error('Tuy chon khong hop le: ' + key);
  }
  for (const field of ['stock', 'quantity']) {
    if (!/^\d+$/.test(String(result[field])) || Number(result[field]) < 1 || Number(result[field]) > 1000) {
      throw new Error(field + ' phai la so nguyen 1..1000.');
    }
    result[field] = Number(result[field]);
  }
  if ((mode !== 'last-unit') && (result.stock !== 1 || result.quantity !== 1)) {
    throw new Error('--stock/--quantity chi dung voi last-unit.');
  }
  if (result.stock < result.quantity) throw new Error('stock phai >= quantity.');
  if (!result.label.trim() || result.label.length > 150) throw new Error('Label can 1..150 ky tu.');
  return result;
}

module.exports = { root, modes, schemaPattern, environment, driver, options, waitSql,
  dashboardSql, summarize, expectedSale, parse };
