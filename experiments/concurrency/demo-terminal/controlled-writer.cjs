'use strict';

function latch() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function until(signal, ended, label, milliseconds = 10000) {
  let timer;
  try {
    return await Promise.race([signal,
      ended.then(result => { throw result.error || new Error('Tác vụ kết thúc sớm: ' + label); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Hết thời gian chờ: ' + label)), milliseconds); }),
    ]);
  } finally { clearTimeout(timer); }
}

// Controls scheduling only. Retry/rollback still belong to the imported backend wrapper.
function controlledWriter(api, index, order) {
  const names = ['begin1', 'first1', 'second1', 'commit1', 'begin2', 'first2', 'second2', 'commit2'];
  const permits = Object.fromEntries(names.map(name => [name, latch()]));
  const signals = Object.fromEntries([...names, 'ready1', 'ready2', 'commitReady1', 'commitReady2', 'rolledBack']
    .map(name => [name, latch()]));
  let cancelled = false, attempts = 0, begins = 0, current;
  const open = name => permits[name].resolve();
  async function permission(name) {
    await permits[name].promise;
    if (cancelled) throw new Error('Đã hủy writer trước thao tác ' + name);
  }
  const work = api.inTransaction({ getConnection: async () => {
    const connection = await api.pool.getConnection();
    current = connection;
    try {
      await api.identify(connection, 'TX-' + (index + 1) + '/BACKEND-' + connection.threadId);
      await api.query(connection, 'SET SESSION innodb_lock_wait_timeout=600');
      api.show('Connection thật của writer backend', [{ 'Writer': 'TX-' + (index + 1),
        'connection_id': connection.threadId, 'Thứ tự khóa': order.join(' → ') }]);
    }
    catch (error) { connection.release(); throw error; }
    const attempt = ++begins;
    if (attempt > 2) { connection.release(); throw new Error('Demo dự kiến tối đa một lần retry mỗi writer.'); }
    signals['ready' + attempt].resolve(connection.threadId);
    return {
      beginTransaction: async () => {
        await permission('begin' + attempt);
        await api.query(connection, 'START TRANSACTION');
        signals['begin' + attempt].resolve(connection.threadId);
      },
      commit: async () => {
        signals['commitReady' + attempt].resolve();
        await permission('commit' + attempt);
        await api.query(connection, 'COMMIT');
        signals['commit' + attempt].resolve();
      },
      rollback: async () => {
        await api.query(connection, 'ROLLBACK');
        signals.rolledBack.resolve({ index, connection: connection.threadId });
      },
      release: () => connection.release(),
      query: async (sql, values) => api.query(connection, sql, values),
    };
  } }, async connection => {
    const attempt = ++attempts;
    for (const [part, id] of [['first', order[0]], ['second', order[1]]]) {
      await permission(part + attempt);
      await connection.query('UPDATE lock_probe SET value=value+1 WHERE id=?', [id]);
      const own = await connection.query('SELECT id,value FROM lock_probe ORDER BY id');
      api.show('TX-' + (index + 1) + ' — tự thấy thay đổi của lần ' + attempt, own);
      signals[part + attempt].resolve(own);
    }
  });
  // Handle rejection immediately while the coordinator is at an interactive pause.
  const done = work.then(value => ({ value }), error => ({ error }));
  return {
    index, order, signals, permits, done, open,
    attempts: () => attempts,
    connection: () => current?.threadId,
    wait: name => until(signals[name].promise, done, 'TX-' + (index + 1) + ' ' + name),
    cancel() { cancelled = true; for (const permit of Object.values(permits)) permit.resolve(); },
  };
}

module.exports = { latch, until, controlledWriter };
