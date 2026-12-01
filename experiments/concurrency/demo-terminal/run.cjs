'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { createInterface } = require('node:readline/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { root, modes, environment, driver, options, waitSql, dashboardSql,
  summarize, expectedSale, parse } = require('./shared.cjs');
const executeFile = promisify(execFile);
const { introduce, printSnapshot } = require('./lesson.cjs');
const scenarios = require('./scenarios.cjs');

function usage() {
  console.log('Chọn một testcase và chạy từ gốc PartStock:');
  console.log('  node experiments/concurrency/demo-terminal/run.cjs [last-unit|snapshot|deadlock-retry|rollback|all]');
  console.log('  Mỗi Enter thực hiện một bước xử lý, kèm dữ liệu và lời nhận xét.');
  console.log('  --auto bỏ điểm dừng; --verbose in SQL đầy đủ. all chỉ chạy khi bạn chọn rõ.');
  console.log('  last-unit: --stock N --quantity N --label "Nguoi xem chon"');
  console.log('  node experiments/concurrency/demo-terminal/run.cjs mongodb: chay 32 ca tich hop MongoDB, in bang ket qua ngan.');
}

async function runScenario(opts) {
  const e = environment();
  const mysql = driver();
  // Load the original backend retry wrapper before creating a schema.
  let inTransaction;
  if (opts.mode === 'deadlock-retry') {
    try {
      ({ inTransaction } = createRequire(path.join(root, 'backend/package.json'))('./dist/documents.js'));
    } catch (error) {
      throw new Error('Can backend da build: npm run build --prefix backend. ' + error.message);
    }
  }
  const schema = 'partstock_e_term_' + crypto.randomBytes(8).toString('hex');
  const runDir = path.join(root, 'role-e-results', 'terminal', schema);
  fs.mkdirSync(runDir, { recursive: true });
  const state = { suite: 'Role E - Terminal observer', mode: opts.mode, schema, label: opts.label,
    started: new Date().toISOString(), status: 'RUNNING', checks: [], steps: [], observations: [], serverErrors: [] };
  const connections = [];
  let pool, rl, sequence = 0, stage = 0, stepIndex = 0;
  const controls = [];
  const identities = new Map();
  const save = () => fs.writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(state, null, 2) + '\n');
  const record = (kind, data) => fs.appendFileSync(path.join(runDir, 'events.jsonl'),
    JSON.stringify({ sequence: ++sequence, time: new Date().toISOString(), kind, ...data }) + '\n');

  async function query(connection, sql, values = []) {
    const operation = ++sequence;
    record('query', { operation, connection: connection.demoName, sql, values });
    if (opts.verbose) console.log('[' + connection.demoName + '] SQL:', sql, values);
    try {
      const [rows] = await connection.query(sql, values);
      record('reply', { operation, connection: connection.demoName, rows });
      if (opts.verbose) console.dir(rows, { depth: null });
      return rows;
    } catch (error) {
      state.serverErrors.push({ connection: connection.demoName, code: error.code, errno: error.errno });
      record('server-error', { operation, connection: connection.demoName, code: error.code,
        errno: error.errno, message: error.message });
      console.log('  SERVER ERROR [' + connection.demoName + ']:', error.code, error.errno);
      throw error;
    }
  }

  function check(id, actual, expected) {
    let passed = true;
    try { assert.deepEqual(actual, expected); } catch (_) { passed = false; }
    state.checks.push({ id, actual, expected, passed });
    record('check', { id, actual, expected, passed });
    console.log('  ' + (passed ? 'PASS ' : 'FAIL ') + id);
    if (!passed) {
      console.log('  actual:', actual, '\n  expected:', expected);
      throw new Error('Assertion failed: ' + id);
    }
  }

  async function identify(connection, name) {
    connection.demoName = name;
    const identity = (await query(connection, `SELECT CONNECTION_ID() AS connection_id,
      @@hostname AS hostname, VERSION() AS version, CURRENT_USER() AS account`))[0];
    identities.set(name, identity);
    return identity;
  }

  async function connect(name, database) {
    const connection = await mysql.createConnection(options(e, database));
    connections.push(connection);
    await identify(connection, name);
    await query(connection, 'SET SESSION innodb_lock_wait_timeout=600');
    return connection;
  }

  async function pause() {
    if (opts.auto) return;
    rl ??= createInterface({ input: process.stdin, output: process.stdout });
    await rl.question('  Nhấn Enter để THỰC HIỆN bước này: ');
  }

  async function step(title, sayBefore, operation, action, sayAfter) {
    const number = ++stepIndex;
    console.log('\n' + '─'.repeat(64));
    console.log('ENTER ' + number + ' — ' + title);
    console.log('TRƯỚC ENTER / LỜI TRÌNH BÀY: ' + sayBefore);
    console.log('XỬ LÝ SẮP THỰC HIỆN: ' + operation);
    await pause();
    const entry = { number, title, sayBefore, operation, sayAfter, started: new Date().toISOString() };
    state.steps.push(entry); record('step-start', { number, title }); save();
    await action();
    entry.finished = new Date().toISOString(); record('step-finished', { number, title });
    console.log('SAU ENTER / NHẬN XÉT: ' + sayAfter);
    save();
  }

  function show(title, rows) { console.log('\n' + title); console.table(rows); }

  async function own(connection) {
    const stock = await query(connection, 'SELECT * FROM inventory');
    const orders = await query(connection, 'SELECT * FROM orders ORDER BY order_id');
    const moves = await query(connection, 'SELECT * FROM movements ORDER BY movement_id');
    console.log('GÓC NHÌN RIÊNG CỦA ' + connection.demoName + ' — có thể chứa thay đổi CHƯA COMMIT');
    console.table([{ 'Phiên': connection.demoName, 'Tồn [inventory.quantity]': stock[0].quantity,
      'Đơn A [orders.status]': orders[0].status, 'Đơn B [orders.status]': orders[1].status,
      'Số dòng [movements]': moves.length }]);
    // Do not assert committed invariants on a deliberately intermediate writer state.
    return { stock, orders, moves };
  }

  async function observe() {
    const observationNumber = ++stage;
    // This child creates its own DB connection; no DBeaver or copied results needed.
    const { stdout } = await executeFile(process.execPath,
      [path.join(__dirname, 'observe.cjs'), schema, '--json'],
      { cwd: root, timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
    const observation = JSON.parse(stdout);
    const observerId = String(observation.identity.connection_id);
    check('observer is an independent server connection',
      [...identities.values()].every(id => String(id.connection_id) !== observerId), true);
    check('observer uses the same live server and schema',
      [observation.identity.hostname, observation.identity.database_name],
      [identities.get('SETUP').hostname, schema]);
    const file = 'step-' + String(stepIndex).padStart(2, '0') + '-observer-' + observationNumber + '.json';
    fs.writeFileSync(path.join(runDir, file), JSON.stringify(observation, null, 2) + '\n');
    state.observations.push({ step: stepIndex, observation: observationNumber, file, connection: observerId });
    record('independent-observation', { step: stepIndex, file, observation });
    printSnapshot(observation, opts.mode);
    if (opts.mode !== 'deadlock-retry') {
      check('stock and source invariants',
        [observation.summary.nonnegative, observation.summary.reconciles, observation.summary.sourcesAgree],
        [true, true, true]);
      check('SQL server independently reconstructs stock and checks each order source',
        [observation.serverAudit.length === 1 && observation.serverAudit.every(row => Number(row.agrees) === 1),
          observation.serverSources.length === 2 && observation.serverSources.every(row => Number(row.agrees) === 1)],
        [true, true]);
    }
    save();
    return observation;
  }

  async function waitForLock(observer, requesting, blocking, table = 'inventory') {
    for (let i = 0; i < 100; i++) {
      const rows = await query(observer, waitSql, [schema]);
      if (rows.some(r => String(r.waiting_connection) === String(requesting) &&
          String(r.blocking_connection) === String(blocking) && r.table_name === table)) return;
      await delay(50);
    }
    throw new Error('Khong quan sat duoc B cho A trong 5 giay; khong ket luan ca nay da chung minh cho khoa.');
  }

  const interrupted = () => {
    for (const control of controls) control.cancel();
    state.status = 'INTERRUPTED'; save();
    for (const connection of connections) connection.destroy();
    if (pool) pool.end().catch(() => {});
    process.exit(130);
  };
  process.once('SIGINT', interrupted);

  try {
    console.log('\n=== ROLE E / ' + opts.mode + ' ===');
    console.log('Label: ' + opts.label);
    const admin = await connect('SETUP');
    const backendUser = e.APP_MYSQL_USER;
    const accounts = await query(admin, `SELECT SUM(User='partstock_lab') AS lab,
      SUM(User=?) AS app FROM mysql.user`, [backendUser || 'partstock_app']);
    assert.ok(Number(accounts[0].lab) > 0, 'Missing lab account');
    assert.equal(Number(accounts[0].app || 0), 0, 'Server has application account; stop: wrong lab');
    const detector = (await query(admin, 'SELECT @@innodb_deadlock_detect AS enabled'))[0];
    if (opts.mode === 'deadlock-retry') assert.equal(Number(detector.enabled), 1, 'Enable deadlock detector');
    await query(admin, 'CREATE DATABASE `' + schema + '`');
    await query(admin, 'USE `' + schema + '`');
    const ddl = [
      `CREATE TABLE demo_meta(run_id VARCHAR(64) PRIMARY KEY,mode VARCHAR(30),initial_qty INT NOT NULL,
        label VARCHAR(150),created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6)) ENGINE=InnoDB`,
      'CREATE TABLE inventory(sku VARCHAR(30) PRIMARY KEY,quantity INT NOT NULL CHECK(quantity>=0),low_threshold INT NOT NULL) ENGINE=InnoDB',
      `CREATE TABLE orders(order_id CHAR(1) PRIMARY KEY,sku VARCHAR(30) NOT NULL,quantity INT NOT NULL,
        status ENUM('DRAFT','CONFIRMED') NOT NULL,FOREIGN KEY(sku) REFERENCES inventory(sku)) ENGINE=InnoDB`,
      `CREATE TABLE movements(movement_id BIGINT AUTO_INCREMENT PRIMARY KEY,order_id CHAR(1) NOT NULL UNIQUE,
        quantity_delta INT NOT NULL,quantity_after INT NOT NULL,FOREIGN KEY(order_id) REFERENCES orders(order_id)) ENGINE=InnoDB`,
      'CREATE TABLE lock_probe(id INT PRIMARY KEY,value INT NOT NULL) ENGINE=InnoDB',
    ];
    for (const sql of ddl) await query(admin, sql);
    const initial = opts.mode === 'snapshot' ? 10 : opts.stock;
    await query(admin, 'INSERT INTO demo_meta(run_id,mode,initial_qty,label) VALUES(?,?,?,?)',
      [schema, opts.mode, initial, opts.label]);
    await query(admin, "INSERT INTO inventory VALUES('GPU-LAST',?,9)", [initial]);
    await query(admin, "INSERT INTO orders VALUES('A','GPU-LAST',?,'DRAFT'),('B','GPU-LAST',?,'DRAFT')",
      [opts.quantity, opts.quantity]);
    await query(admin, 'INSERT INTO lock_probe VALUES(1,0),(2,0)');

    const A = await connect('A', schema), B = await connect('B', schema), C = await connect('C', schema);
    check('writer and observer connections differ', new Set([A.threadId, B.threadId, C.threadId]).size, 3);
    console.log('MySQL ' + identities.get('SETUP').version + ' | host 127.0.0.1:3308 | ' + schema);
    console.table([...identities].filter(([name]) => opts.mode !== 'deadlock-retry' || ['SETUP', 'C'].includes(name))
      .map(([name, id]) => ({ session: name, connection: id.connection_id })));
    if (opts.mode === 'deadlock-retry') console.log('Writer TX-1/TX-2 sẽ dùng pool backend riêng; ID thật được in khi mỗi writer nhận connection.');

    introduce(opts.mode, schema);
    if (opts.mode === 'deadlock-retry') {
      pool = mysql.createPool({ ...options(e, schema), connectionLimit: 2 });
    }
    const api = { A, B, C, opts, query, check, observe, show, step, own, record, state,
      pool, inTransaction, identify, waitForLock, controls };
    const scenario = { 'last-unit': scenarios.lastUnit, snapshot: scenarios.snapshot,
      'deadlock-retry': scenarios.deadlock, rollback: scenarios.rollback }[opts.mode];
    await scenario(api);
    const expectedSteps = opts.mode === 'last-unit'
      ? (expectedSale(opts.stock, opts.quantity).confirmed === 2 ? 14 : 13)
      : { snapshot: 13, 'deadlock-retry': 21, rollback: 6 }[opts.mode];
    check('Đã thực hiện đủ các bước Enter', state.steps.length, expectedSteps);
    check('Mọi bước đã thực hiện xong', state.steps.every(entry => Boolean(entry.finished)), true);
    state.status = 'PASS';
  } catch (error) {
    state.status = 'FAIL'; state.error = { code: error.code, message: error.message };
    record('failure', state.error);
    throw error;
  } finally {
    for (const control of controls) control.cancel();
    if (rl) rl.close();
    await Promise.allSettled(connections.map(async connection => {
      try { await connection.rollback(); } finally { await connection.end(); }
    }));
    await Promise.all(controls.map(control => control.done));
    if (pool) await pool.end();
    process.removeListener('SIGINT', interrupted);
    state.finished = new Date().toISOString(); save();
    console.log('\n' + state.status + ' | ' + opts.mode);
    console.log('Bang chung: ' + runDir);
    console.log('Schema duoc giu lai: ' + schema);
    console.log('Doc lai doc lap: node experiments/concurrency/demo-terminal/observe.cjs ' + schema);
  }
  return state;
}

async function mongoSuite() {
  console.log('MongoDB: chay bo32 ca tich hop; day khong phai demo khoa MySQL.');
  const { stdout } = await executeFile(process.execPath,
    [path.join(__dirname, '../stock-ucs/run.cjs'), 'mongodb', '--save'],
    { cwd: root, timeout: 300000, maxBuffer: 8 * 1024 * 1024 });
  const report = JSON.parse(stdout);
  console.table(report.runs.flatMap(run => run.checks.map(c => ({
    test: c.id, passed: c.passed, actual: JSON.stringify(c.actual),
  }))));
  assert.equal(report.status, 'PASS');
  console.log('MongoDB PASS. JSON day du o role-e-results/uc-mongodb-*.json.');
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help')) return usage();
  if (args[0] === 'mongodb') {
    if (args.length !== 1) throw new Error('Dung: node experiments/concurrency/demo-terminal/run.cjs mongodb');
    return mongoSuite();
  }
  const opts = parse(args);
  if (!opts.auto && !process.stdin.isTTY) throw new Error('Can Terminal tuong tac; them --auto de chay tu dong.');
  if (opts.mode === 'all') {
    for (const mode of ['last-unit', 'snapshot', 'deadlock-retry']) await runScenario({ ...opts, mode });
    console.log('\nPASS: 3 ca demo MySQL. Moi ca co schema va observer process rieng.');
  } else await runScenario(opts);
}

if (require.main === module) main().catch(error => {
  console.error('DEMO FAILED:', error.code || '', error.message);
  if (error.stderr) console.error(error.stderr);
  if (error.stdout) {
    try {
      const report = JSON.parse(error.stdout);
      console.error(report.status, report.runs?.map(r => ({ target: r.target, status: r.status, error: r.error })));
    } catch (_) { console.error(error.stdout.slice(0, 2000)); }
  }
  process.exitCode = 1;
});
module.exports = { runScenario, usage };
