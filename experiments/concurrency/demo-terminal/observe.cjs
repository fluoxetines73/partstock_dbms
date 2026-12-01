'use strict';
// A separate process and server connection: never uses result.json as evidence.
const { schemaPattern, environment, driver, options, waitSql, summarize } = require('./shared.cjs');

async function main() {
  const [schema, format] = process.argv.slice(2);
  if (!schemaPattern.test(schema || '') || (format && format !== '--json')) {
    throw new Error('Dung: node experiments/concurrency/demo-terminal/observe.cjs partstock_e_term_<16hex> [--json]');
  }
  const e = environment();
  const connection = await driver().createConnection(options(e, schema));
  const queries = [];
  async function read(name, sql, values = []) {
    const [rows] = await connection.query(sql, values);
    queries.push({ name, sql, values, rows });
    return rows;
  }
  try {
    await connection.query('SET SESSION autocommit=1');
    const identity = (await read('identity', `SELECT CONNECTION_ID() AS connection_id,
      DATABASE() AS database_name, @@hostname AS hostname, @@port AS server_port,
      VERSION() AS version, CURRENT_USER() AS account`))[0];
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const observation = {
      observedAt: new Date().toISOString(), processId: process.pid, identity,
      meta: await read('meta', 'SELECT * FROM demo_meta'),
      inventory: await read('inventory', 'SELECT * FROM inventory ORDER BY sku'),
      orders: await read('orders', 'SELECT * FROM orders ORDER BY order_id'),
      movements: await read('movements', 'SELECT * FROM movements ORDER BY movement_id'),
      probe: await read('probe', 'SELECT * FROM lock_probe ORDER BY id'),
      serverAudit: await read('serverAudit', `SELECT i.quantity AS stored_quantity,
        m.initial_qty+COALESCE(SUM(v.quantity_delta),0) AS reconstructed_quantity,
        i.quantity=(m.initial_qty+COALESCE(SUM(v.quantity_delta),0)) AS agrees
        FROM inventory i CROSS JOIN demo_meta m LEFT JOIN movements v ON TRUE
        GROUP BY i.quantity,m.initial_qty`),
      serverSources: await read('serverSources', `SELECT o.order_id,o.status,
        COUNT(m.movement_id) AS movement_count,
        IF(o.status='CONFIRMED',COUNT(m.movement_id)=1 AND SUM(m.quantity_delta)=-o.quantity,
          COUNT(m.movement_id)=0) AS agrees
        FROM orders o LEFT JOIN movements m ON m.order_id=o.order_id
        GROUP BY o.order_id,o.status,o.quantity ORDER BY o.order_id`),
    };
    await connection.commit();
    observation.waits = await read('waits', waitSql, [schema]);
    observation.summary = summarize(observation);
    observation.queries = queries;
    if (format === '--json') process.stdout.write(JSON.stringify(observation) + '\n');
    else {
      console.log('QUAN SAT DOC LAP: ' + schema);
      console.table([identity]);
      console.table(observation.inventory);
      console.table(observation.orders);
      console.table(observation.movements);
      console.table(observation.probe);
      console.table(observation.waits);
      console.table(observation.serverAudit);
      console.table(observation.serverSources);
      console.table([observation.summary]);
    }
    if (!Object.values({nonnegative: observation.summary.nonnegative,
      reconciles: observation.summary.reconciles, sourcesAgree: observation.summary.sourcesAgree}).every(Boolean)) {
      process.exitCode = 2;
    }
  } finally {
    try { await connection.rollback(); } finally { await connection.end(); }
  }
}

if (require.main === module) main().catch(error => {
  console.error('OBSERVER FAILED:', error.code || '', error.message);
  process.exitCode = 1;
});
