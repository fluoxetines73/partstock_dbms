'use strict';
const assert = require('node:assert/strict');
const { controlledWriter, until } = require('./controlled-writer.cjs');

// Checks admission gates only, with a fake connection. Never asserts InnoDB behavior.
async function checkGates() {
  const events = [];
  const connection = { threadId: 123, release() { events.push('release'); } };
  const api = {
    pool: { getConnection: async () => connection },
    identify: async () => {}, show: () => {},
    query: async (_, sql) => {
      events.push(sql);
      return sql.startsWith('SELECT') ? [{ id: 1, value: 1 }, { id: 2, value: 1 }] : { affectedRows: 1 };
    },
    inTransaction: async (pool, work) => {
      const c = await pool.getConnection();
      try { await c.beginTransaction(); await work(c); await c.commit(); }
      catch (error) { await c.rollback(); throw error; }
      finally { c.release(); }
    },
  };
  const worker = controlledWriter(api, 0, [1, 2]);
  await worker.wait('ready1');
  assert(!events.includes('START TRANSACTION'), 'BEGIN must wait for permission');
  worker.open('begin1'); await worker.wait('begin1');
  assert.equal(events.filter(x => x.startsWith('UPDATE')).length, 0, 'No UPDATE before its own permission');
  worker.open('first1'); await worker.wait('first1');
  assert.equal(events.filter(x => x.startsWith('UPDATE')).length, 1);
  assert(!events.includes('COMMIT'));
  worker.open('second1'); await worker.wait('second1'); await worker.wait('commitReady1');
  assert.equal(events.filter(x => x.startsWith('UPDATE')).length, 2);
  assert(!events.includes('COMMIT'), 'COMMIT must wait for its own permission');
  worker.open('commit1');
  const completed = await worker.done;
  assert(!completed.error); assert(events.includes('COMMIT')); assert(events.includes('release'));

  events.length = 0;
  const cancelled = controlledWriter(api, 1, [2, 1]);
  await cancelled.wait('ready1'); cancelled.cancel();
  const stopped = await cancelled.done;
  assert(stopped.error); assert(!events.includes('START TRANSACTION'));
  assert(events.includes('ROLLBACK')); assert(events.includes('release'));
  await assert.rejects(until(new Promise(() => {}), new Promise(() => {}), 'timeout check', 5), /Hết thời gian/);
  console.log('PASS step admission gates: BEGIN/UPDATE/COMMIT require separate permits; cancellation releases resources.');
  console.log('This checks scheduling with a fake connection; NO DATABASE EXECUTION VERIFIED.');
}
checkGates().catch(error => { console.error(error); process.exitCode = 1; });
