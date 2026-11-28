'use strict';

// pool belongs to the runner's newly created, isolated partstock_e_* schema.
async function runLockCases(pool, inTransaction, check) {
  await pool.query('CREATE TABLE e_lock_probe (id INT PRIMARY KEY, value INT NOT NULL) ENGINE=InnoDB');
  await pool.query('INSERT INTO e_lock_probe VALUES (1,0),(2,0)');
  async function values() {
    const [rows] = await pool.query('SELECT value FROM e_lock_probe ORDER BY id');
    return rows.map(row => Number(row.value));
  }
  let firstLocked, secondLocked;
  const first = new Promise(resolve => { firstLocked = resolve; });
  const second = new Promise(resolve => { secondLocked = resolve; });
  const attempts = [0, 0];
  async function writer(index, order, ownLocked, otherLocked) {
    return inTransaction(pool, async connection => {
      attempts[index]++;
      await connection.query('SET SESSION innodb_lock_wait_timeout = 5');
      await connection.query('UPDATE e_lock_probe SET value=value+1 WHERE id=?', [order[0]]);
      ownLocked();
      let timer;
      try {
        await Promise.race([otherLocked,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Other lock probe did not start')), 10000);
          })]);
        await connection.query('UPDATE e_lock_probe SET value=value+1 WHERE id=?', [order[1]]);
      } finally { clearTimeout(timer); }
    });
  }
  const completed = await Promise.allSettled([
    writer(0, [1, 2], firstLocked, second),
    writer(1, [2, 1], secondLocked, first),
  ]);
  for (const result of completed) {
    if (result.status === 'rejected') throw result.reason;
  }
  check('mysql.locks reverse order causes retry of the whole transaction',
    [attempts.slice().sort(), await values()], [[1, 2], [2, 2]]);

  await pool.query('UPDATE e_lock_probe SET value=0');
  const orderedAttempts = [0, 0];
  await Promise.all(orderedAttempts.map((_, index) => inTransaction(pool, async connection => {
    orderedAttempts[index]++;
    await connection.query('UPDATE e_lock_probe SET value=value+1 WHERE id=1');
    await connection.query('UPDATE e_lock_probe SET value=value+1 WHERE id=2');
  })));
  check('mysql.locks consistent order completes without retry',
    [orderedAttempts, await values()], [[1, 1], [2, 2]]);
}

module.exports = { runLockCases };
