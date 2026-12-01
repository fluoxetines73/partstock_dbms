// Chuẩn bị và kiểm chứng bộ demo Transaction trên DBeaver + mongosh (D). Chạy từ gốc repo:
//   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset
//   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs verify
// reset:  tạo lại database partstock_txdemo trên mysql-lab bằng root (chỉ đúng tên này, cấp SELECT/INSERT/
//         UPDATE/DELETE cho user lab) và các collection txdemo_* trong MongoDB lab (user lab).
// verify: chạy các file kịch bản như thao tác tay: MySQL dùng hai kết nối user lab giống hai tab DBeaver,
//         từng câu một; MongoDB chạy từng file bằng mongosh trong container. Hai lượt, mỗi lượt sau một lần reset:
//         lượt 1 là các file trong demo/ theo đúng thứ tự trình bày, lượt 2 là mọi ca theo thứ tự đã dùng cho
//         kết quả trong báo cáo. Ghi log vào evidence/, kiểm các đánh dấu [lỗi N], [0 dòng] và dòng "SAI",
//         rồi reset lại để lab sạch.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');

const root = resolve(__dirname, '../../..');
const backendRequire = createRequire(resolve(root, 'backend/package.json'));
const mysql = backendRequire('mysql2/promise');
const { applyMigrations } = backendRequire('./scripts/setup-catalog.cjs');

const DEMO_DB = 'partstock_txdemo';
const compose = ['compose', '--env-file', '.env.docker', '-f', 'compose.local.yaml'];
// Đường dẫn tính từ thư mục này. Lượt 1: đúng thứ tự trình bày. Lượt 2: thứ tự của kết quả trong báo cáo.
const DEMO_MYSQL = [
  'demo/0-B-quan-sat.sql', 'demo/1-T0-kiem-tra.sql', 'demo/2-T1-uc04-xac-nhan-nhap.sql',
  'demo/3-T4-loi-giua-transaction.sql', 'demo/5-T5-uc08-huy-don.sql',
];
const DEMO_MONGO = ['demo/4-T4-loi-giua-transaction.js'];
const MYSQL_ORDER = [
  'demo/0-B-quan-sat.sql', 'demo/1-T0-kiem-tra.sql', 'demo/2-T1-uc04-xac-nhan-nhap.sql',
  'du-phong/mysql/T2-uc07-chot-gia.sql', 'du-phong/mysql/T3-uc07-thieu-ton.sql',
  'demo/3-T4-loi-giua-transaction.sql', 'demo/5-T5-uc08-huy-don.sql',
  'du-phong/mysql/T7-mat-ket-noi.sql', 'du-phong/mysql/T8-savepoint.sql', 'du-phong/mysql/T6-doi-chung-autocommit.sql',
];
const MONGO_ORDER = [
  'du-phong/mongodb/T0-kiem-tra.js', 'du-phong/mongodb/T1-uc04-xac-nhan-nhap.js', 'du-phong/mongodb/T2-uc07-chot-gia.js',
  'du-phong/mongodb/T3-uc07-thieu-ton.js', 'demo/4-T4-loi-giua-transaction.js', 'du-phong/mongodb/T5-uc08-huy-don.js',
  'du-phong/mongodb/T7-mat-ket-noi.js', 'du-phong/mongodb/T9-mot-document.js', 'du-phong/mongodb/T6-doi-chung-khong-transaction.js',
];

function labEnv() {
  const env = process.env;
  assert.equal(env.LAB_MYSQL_HOST, '127.0.0.1', 'LAB_MYSQL_HOST phải là 127.0.0.1');
  assert.equal(env.LAB_MYSQL_PORT, '3308', 'LAB_MYSQL_PORT phải là cổng mysql-lab 3308');
  assert.notEqual(env.LAB_MYSQL_PORT, env.APP_MYSQL_PORT, 'cổng lab trùng cổng app');
  for (const key of ['LAB_MYSQL_ROOT_PASSWORD', 'LAB_MYSQL_USER', 'LAB_MYSQL_PASSWORD', 'APP_MYSQL_USER']) {
    assert.ok(env[key], `thiếu ${key} trong .env.docker`);
  }
  return env;
}

const connectionOptions = env => ({
  host: env.LAB_MYSQL_HOST, port: Number(env.LAB_MYSQL_PORT), connectTimeout: 5000,
  dateStrings: true, supportBigNumbers: true, bigNumberStrings: true,
});

async function resetMysql(env) {
  const admin = await mysql.createConnection({ ...connectionOptions(env), user: 'root', password: env.LAB_MYSQL_ROOT_PASSWORD, multipleStatements: true });
  try {
    // mysql-lab không có tài khoản app. Có tài khoản app nghĩa là đang nối nhầm server: dừng.
    const [[accounts]] = await admin.query('SELECT SUM(user = ?) AS app, SUM(user = ?) AS lab FROM mysql.user', [env.APP_MYSQL_USER, env.LAB_MYSQL_USER]);
    assert.equal(Number(accounts.app ?? 0), 0, 'server có tài khoản app, không phải mysql-lab');
    assert.ok(Number(accounts.lab ?? 0) > 0, 'server không có tài khoản lab');
    await admin.query('SET SESSION lock_wait_timeout = 10');
    await admin.query(`DROP DATABASE IF EXISTS ${DEMO_DB}`);
    await admin.query(`CREATE DATABASE ${DEMO_DB} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${DEMO_DB}.* TO ?@'%'`, [env.LAB_MYSQL_USER]);
    await admin.query(`USE ${DEMO_DB}`);
    await applyMigrations(admin);
    for (const file of ['001_catalogs.sql', '002_products_suppliers.sql', '003_inventory_documents.sql']) {
      await admin.query(readFileSync(resolve(root, 'database/seed', file), 'utf8'));
    }
  } finally {
    await admin.end();
  }
}

function mongosh(script) {
  const command = 'test "$MONGO_LAB_DATABASE" = partstock_lab; test "$MONGO_LAB_USERNAME" = partstock_lab; '
    + 'file=$(mktemp /tmp/txdemo-XXXXXX.js); trap \'rm -f "$file"\' EXIT; cat > "$file"; '
    + 'mongosh --quiet "mongodb://127.0.0.1:27017/$MONGO_LAB_DATABASE?replicaSet=rs0&directConnection=true" '
    + '--authenticationDatabase "$MONGO_LAB_DATABASE" --username "$MONGO_LAB_USERNAME" --password "$MONGO_LAB_PASSWORD" --file "$file"';
  return spawnSync('docker', [...compose, 'exec', '-T', 'mongo-lab', 'sh', '-eu', '-c', command],
    { cwd: root, input: script, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 120_000 });
}

function resetMongo() {
  const result = mongosh(readFileSync(resolve(__dirname, 'mongodb-reset.js'), 'utf8'));
  if (result.status !== 0) throw new Error(`MongoDB setup lỗi (${result.status}): ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.trim();
}

async function reset(env) {
  await resetMysql(env);
  return resetMongo();
}

// ---- Chạy file .sql như thao tác tay trên hai tab -------------------------------------------------------
function parseSql(text) {
  const steps = [];
  let section = null;
  let buffer = [];
  let expect = null;
  let pending = null;
  for (const line of text.split(/\r?\n/)) {
    const marker = line.match(/^-- ### (A|B)\b:?\s*(.*)$/);
    if (marker) {
      section = { session: marker[1], title: marker[2] };
      continue;
    }
    const mark = line.match(/^--\s*\[(?:lỗi (\d+)|(0) dòng)\]\s*$/);
    if (mark) {
      pending = mark[1] ? { errno: Number(mark[1]) } : { affectedRows: 0 };
      continue;
    }
    if (/^\s*--/.test(line) || line.trim() === '') continue;
    if (buffer.length === 0) {
      expect = pending;
      pending = null;
    }
    buffer.push(line);
    if (/;\s*$/.test(line)) {
      steps.push({ session: section ? section.session : 'B', title: section ? section.title : '', sql: buffer.join('\n').replace(/;\s*$/, ''), expect });
      buffer = [];
    }
  }
  assert.equal(buffer.length, 0, 'câu cuối thiếu dấu ;');
  return steps;
}

function table(rows) {
  if (rows.length === 0) return '   (0 dòng)';
  const columns = Object.keys(rows[0]);
  const cells = rows.slice(0, 40).map(row => columns.map(column => (row[column] === null ? 'NULL' : String(row[column]))));
  const widths = columns.map((column, i) => Math.max(column.length, ...cells.map(cell => cell[i].length)));
  const format = values => '   ' + values.map((value, i) => value.padEnd(widths[i])).join(' | ').trimEnd();
  return [format(columns), '   ' + widths.map(width => '-'.repeat(width)).join('-+-'), ...cells.map(format)].join('\n');
}

async function runSqlFile(env, name, log, failures) {
  const steps = parseSql(readFileSync(resolve(__dirname, name), 'utf8'));
  const options = { ...connectionOptions(env), user: env.LAB_MYSQL_USER, password: env.LAB_MYSQL_PASSWORD, database: DEMO_DB };
  const sessions = { A: await mysql.createConnection(options), B: await mysql.createConnection(options) };
  for (const connection of Object.values(sessions)) connection.on('error', () => {});
  log.push(`\n===== ${name}  (phiên A = kết nối ${sessions.A.threadId}, phiên B = kết nối ${sessions.B.threadId}) =====`);
  let lastTitle = null;
  try {
    for (const step of steps) {
      const heading = `${step.session}: ${step.title}`;
      if (heading !== lastTitle) {
        log.push(`\n-- [${heading}]`);
        lastTitle = heading;
      }
      const sql = step.sql.replace('{{A_CONNECTION_ID}}', String(sessions.A.threadId));
      log.push(`${step.session}> ${sql.replace(/\s+/g, ' ')}`);
      try {
        const [result] = await sessions[step.session].query(sql);
        if (Array.isArray(result)) {
          log.push(table(result));
        } else {
          log.push(`   OK, affectedRows=${result.affectedRows}`);
        }
        if (step.expect?.errno) failures.push(`${name}: mong đợi lỗi ${step.expect.errno} nhưng câu chạy được: ${sql.slice(0, 80)}`);
        if (step.expect?.affectedRows === 0 && result.affectedRows !== 0) failures.push(`${name}: mong đợi 0 dòng nhưng có ${result.affectedRows}: ${sql.slice(0, 80)}`);
      } catch (error) {
        log.push(`   ERROR ${error.errno} (${error.code}): ${error.sqlMessage ?? error.message}`);
        if (error.errno !== step.expect?.errno) failures.push(`${name}: lỗi ${error.errno} không mong đợi: ${sql.slice(0, 80)}`);
      }
    }
  } finally {
    for (const connection of Object.values(sessions)) connection.destroy();
  }
}

function runMongoFile(name, log, failures) {
  const result = mongosh(readFileSync(resolve(__dirname, name), 'utf8'));
  log.push(`\n===== ${name} =====`);
  log.push(result.stdout.trimEnd());
  if (result.stderr.trim()) log.push(`[stderr] ${result.stderr.trim()}`);
  if (result.status !== 0) failures.push(`${name}: mongosh thoát mã ${result.status}`);
  for (const line of result.stdout.split('\n')) if (line.startsWith('SAI ')) failures.push(`${name}: ${line.trim()}`);
}

async function verify(env) {
  const stamp = new Date().toISOString();
  const header = [
    `Chạy lúc ${stamp} bằng experiments/transactions/dbeaver/lab.cjs verify.`,
    'Log thô, sinh tự động. Kết quả của chính các file kịch bản trong thư mục này. Hai lượt, mỗi lượt bắt đầu bằng một lần reset;',
    'trong một lượt các ca chạy nối tiếp theo thứ tự bên dưới, không reset giữa các ca.',
  ];
  const mysqlLog = [...header, `MySQL: ${env.LAB_MYSQL_HOST}:${env.LAB_MYSQL_PORT}, database ${DEMO_DB}, user ${env.LAB_MYSQL_USER}, hai kết nối như hai tab DBeaver.`];
  const mongoLog = [...header, 'MongoDB: mongosh trong container mongo-lab, database partstock_lab, user lab, collection txdemo_*.'];
  const failures = [];
  const passes = [
    { title: 'Lượt 1: các file trong demo/, đúng thứ tự trình bày', mysqlFiles: DEMO_MYSQL, mongoFiles: DEMO_MONGO },
    { title: 'Lượt 2: mọi ca, thứ tự của kết quả trong báo cáo', mysqlFiles: MYSQL_ORDER, mongoFiles: MONGO_ORDER },
  ];
  for (const pass of passes) {
    await reset(env);
    mysqlLog.push(`\n######## ${pass.title} ########`);
    mongoLog.push(`\n######## ${pass.title} ########`);
    const before = failures.length;
    for (const name of pass.mysqlFiles) await runSqlFile(env, name, mysqlLog, failures);
    for (const name of pass.mongoFiles) runMongoFile(name, mongoLog, failures);
    for (let i = before; i < failures.length; i += 1) failures[i] = `[${pass.title.split(':')[0]}] ${failures[i]}`;
  }
  const day = stamp.slice(0, 10);
  const dir = resolve(__dirname, 'evidence');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${day}-mysql.txt`), mysqlLog.join('\n') + '\n');
  writeFileSync(resolve(dir, `${day}-mongodb.txt`), mongoLog.join('\n') + '\n');
  await reset(env);
  console.log(`Log: experiments/transactions/dbeaver/evidence/${day}-mysql.txt, ${day}-mongodb.txt`);
  if (failures.length > 0) {
    console.error('FAIL:\n' + failures.map(item => '  ' + item).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('PASS: mọi câu cho đúng kết quả đã đánh dấu, không có dòng SAI. Lab đã được reset.');
  }
}

async function main() {
  const env = labEnv();
  const mode = process.argv[2];
  if (mode === 'reset') {
    console.log(await reset(env));
    console.log(`PASS: đã tạo lại ${DEMO_DB} (migration 001-004, seed 001-003) trên mysql-lab và txdemo_* trên MongoDB lab.`);
  } else if (mode === 'verify') {
    await verify(env);
  } else {
    console.error('Dùng: lab.cjs reset | lab.cjs verify');
    process.exitCode = 2;
  }
}

main().catch(error => {
  console.error('FAIL:', error.message);
  process.exitCode = 1;
});
