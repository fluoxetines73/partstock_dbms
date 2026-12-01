'use strict';
const { expectedSale, dashboardSql } = require('./shared.cjs');
const { controlledWriter, until } = require('./controlled-writer.cjs');

const statusSql = "UPDATE orders SET status='CONFIRMED' WHERE order_id=? AND status='DRAFT'";
const stockSql = "UPDATE inventory SET quantity=quantity-? WHERE sku='GPU-LAST' AND quantity>=?";
const moveSql = `INSERT INTO movements(order_id,quantity_delta,quantity_after)
 SELECT ?,-?,quantity FROM inventory WHERE sku='GPU-LAST'`;

async function lastUnit(api) {
  const { A, B, C, opts, query, check, observe, show, step, own } = api;
  const n = opts.quantity;
  const expected = expectedSale(opts.stock, n);
  const committed = async (quantity, confirmed, movements) => {
    const o = await observe();
    check('Tồn / số đơn xác nhận / số dòng sổ ở observer',
      [o.summary.quantity, o.summary.confirmed, o.summary.movementCount], [quantity, confirmed, movements]);
    return o;
  };
  await step('Đọc đầu vào', 'Chỉ vào inventory.quantity và orders.quantity: một bên là tồn, một bên là số mua.',
    'SELECT inventory, orders, movements bằng observer riêng',
    async () => { await committed(opts.stock, 0, 0); },
    'Kho có ' + opts.stock + ', mỗi đơn mua ' + n + '. Hai đơn nháp, chưa có xuất kho.');
  await step('A mở transaction', 'START TRANSACTION xác định ranh giới; chưa tự trừ hàng.', 'A: START TRANSACTION',
    async () => { await query(A, 'START TRANSACTION'); await own(A); },
    'A đang có transaction mở; dữ liệu nghiệp vụ chưa đổi.');
  await step('A đổi trạng thái đơn A', 'Đây là thay đổi CHƯA COMMIT; nếu bước sau lỗi thì phải rollback cả trạng thái.',
    "A: UPDATE orders ... WHERE order_id='A' AND status='DRAFT'",
    async () => { check('A nhận quyền xác nhận', (await query(A, statusSql, ['A'])).affectedRows, 1); await own(A); await committed(opts.stock, 0, 0); },
    'A tự thấy CONFIRMED; observer vẫn thấy DRAFT. Chưa được kết luận đơn đã xác nhận bền vững.');
  await step('A kiểm tra đủ hàng và trừ kho', 'Slide10: UPDATE cần X lock. Điều kiện đủ tồn và trừ nằm trong cùng câu SQL.',
    'A: ' + stockSql + ' ; tham số [' + n + ',' + n + ']',
    async () => { check('A trừ được tồn', (await query(A, stockSql, [n, n])).affectedRows, 1); await own(A); await committed(opts.stock, 0, 0); },
    'A tự thấy tồn ' + (opts.stock - n) + '; observer vẫn thấy ' + opts.stock + '. A đang giữ khóa ghi trên dòng tồn.');
  await step('A ghi một dòng xuất kho', 'Ghi sổ cùng transaction để trạng thái, tồn, sổ được commit/rollback chung.',
    "A: INSERT movements SELECT 'A',-" + n + ',quantity FROM inventory',
    async () => { await query(A, moveSql, ['A', n]); await own(A); await committed(opts.stock, 0, 0); },
    'Trong A đã có movement, nhưng observer chưa thấy. Không lấy các trạng thái dở dang của writer làm kết quả cuối.');
  await step('B mở transaction', 'B là connection khác, không dùng transaction của A.', 'B: START TRANSACTION',
    async () => { await query(B, 'START TRANSACTION'); }, 'B chưa thực hiện cập nhật nghiệp vụ.');
  await step('B đổi trạng thái đơn B', 'Hai đơn là hai dòng khác nhau nên B có thể đổi dòng đơn của mình trước.',
    "B: UPDATE orders ... WHERE order_id='B' AND status='DRAFT'",
    async () => { check('B nhận quyền xác nhận đơn B', (await query(B, statusSql, ['B'])).affectedRows, 1); await own(B); },
    'B tự thấy đơn B CONFIRMED nhưng chưa commit; nếu thiếu hàng thì trạng thái này phải được hoàn tác.');
  let pending;
  await step('B xin cập nhật cùng dòng tồn — quan sát chờ khóa',
    'Slide10: X không tương thích X. Dự đoán B sẽ chờ A, không được tự dùng giá trị cũ để bán tiếp.',
    'B gửi UPDATE inventory có điều kiện; observer đọc performance_schema.data_lock_waits',
    async () => {
      pending = query(B, stockSql, [n, n]).then(rows => ({ rows }), error => ({ error }));
      await api.waitForLock(C, B.threadId, A.threadId, 'inventory');
      const o = await committed(opts.stock, 0, 0);
      check('Có đúng cạnh B chờ A trên inventory', o.waits.some(r =>
        Number(r.waiting_connection) === B.threadId && Number(r.blocking_connection) === A.threadId && r.table_name === 'inventory'), true);
    },
    'Chỉ vào waiting_connection=B, blocking_connection=A, X lock. Đây là chờ một chiều, chưa phải deadlock. B đang bận: không gửi thêm SELECT vào B lúc nó chờ.');
  let bUpdated;
  await step('A commit — giải phóng khóa cho B', 'Slide25: khóa ghi được giữ đến khi transaction kết thúc. Chưa nhấn Enter thì A chưa commit.',
    'A: COMMIT; B tiếp tục câu UPDATE đã gửi, chưa tự commit',
    async () => {
      await query(A, 'COMMIT');
      const result = await pending;
      if (result.error) throw result.error;
      bUpdated = Number(result.rows.affectedRows);
      check('Số dòng B trừ được sau khi A commit', bUpdated, expected.confirmed === 2 ? 1 : 0);
      console.table([{ 'Phiên': 'B', 'affectedRows': bUpdated, 'Ý nghĩa': bUpdated ? 'Đủ hàng, chưa commit' : 'Thiếu hàng, cần rollback' }]);
      await committed(opts.stock - n, 1, 1);
    }, 'Observer đã thấy thay đổi của A. Kết quả UPDATE của B được đánh giá sau khi hết chờ khóa.');
  if (!bUpdated) {
    await step('B rollback vì thiếu hàng', 'Rollback toàn transaction B, gồm cả trạng thái CONFIRMED tạm thời.', 'B: ROLLBACK',
      async () => { await query(B, 'ROLLBACK'); await committed(expected.quantity, 1, 1); },
      'Đơn B trở về DRAFT. Tồn cuối và sổ chỉ chứa tác động của A.');
  } else {
    await step('B ghi sổ vì đầu vào còn đủ hàng', 'Khi đổi --stock, phải chấp nhận kết quả đúng khác nhau; không cố định một người thắng.',
      "B: INSERT movements SELECT 'B',-" + n + ',quantity FROM inventory',
      async () => { await query(B, moveSql, ['B', n]); await own(B); }, 'B đã chuẩn bị đủ trạng thái, tồn, sổ; vẫn chưa commit.');
    await step('B commit', 'Công bố toàn bộ thay đổi của B.', 'B: COMMIT',
      async () => { await query(B, 'COMMIT'); await committed(expected.quantity, 2, 2); }, 'Với đầu vào này hai đơn đủ hàng, cả hai xác nhận hợp lệ.');
  }
  await step('A mở transaction cho yêu cầu gửi lại', 'Idempotency kiểm tra yêu cầu lặp không xuất kho thêm.', 'A: START TRANSACTION',
    async () => { await query(A, 'START TRANSACTION'); }, 'Chưa có thao tác trừ tồn mới.');
  await step('Thử xác nhận lại đơn A', 'Điều kiện status=DRAFT bảo vệ chuyển trạng thái; affectedRows0 phải được giải thích.',
    "A: UPDATE orders ... WHERE order_id='A' AND status='DRAFT'; SELECT status",
    async () => {
      check('Không chuyển trạng thái lần hai', (await query(A, statusSql, ['A'])).affectedRows, 0);
      const rows = await query(A, "SELECT order_id,status FROM orders WHERE order_id='A'");
      show('A đọc trạng thái thật', rows); check('Đơn đã xác nhận', rows[0].status, 'CONFIRMED');
      console.log('  Kết luận nghiệp vụ: ALREADY_CONFIRMED; không chạy UPDATE tồn/INSERT sổ.');
    }, 'Không phải mọi affectedRows0 đều nghĩa đã xác nhận. Ở đây đã SELECT và thấy CONFIRMED thật.');
  await step('Kết thúc yêu cầu lặp và đối soát cuối', 'Tồn tái dựng = tồn đầu + SUM(delta); sources_agree kiểm tra nguồn từng đơn.', 'A: COMMIT; observer đọc lại',
    async () => { await query(A, 'COMMIT'); await committed(expected.quantity, expected.confirmed, expected.movements); },
    'Số movement không tăng khi gửi lại. Ca này chứng minh lịch bán có khóa và chống lặp trong mô hình lab, không phải benchmark.');
}

async function snapshot(api) {
  const { A, B, query, check, observe, step, own, show, state } = api;
  let old;
  await step('Đọc đầu vào', 'Phân biệt phiên A/B với mã đơn A/B. Phiên B sắp xác nhận đơn có mã A.', 'Observer đọc tồn/đơn/sổ',
    async () => { const o = await observe(); check('Tồn đầu10', o.summary.quantity, 10); }, 'Tồn10, sổ rỗng. low_threshold9 không phải trọng tâm ca snapshot.');
  await step('A cấu hình và mở snapshot', 'Slide41–44: reader sử dụng phiên bản phù hợp góc nhìn. Đây là cấu hình + mở transaction đọc.',
    'A: SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY',
    async () => { await query(A, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); await query(A, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY'); },
    'A đã mở consistent snapshot; bước kế tiếp sẽ đọc để quan sát dữ liệu của góc nhìn này.');
  await step('A đọc lần đầu', 'Ghi nhận dữ liệu thật để so với lần đọc sau, không đặt actual bằng giá trị kỳ vọng.', 'A: SELECT dashboard tồn/sổ',
    async () => { old = await query(A, dashboardSql); show('Phiên A — đọc lần1', old); check('A đọc10', Number(old[0].quantity), 10); },
    'A đọc tồn10 và sổ0. Giữ nguyên transaction này qua các bước cập nhật của B.');
  await step('B mở transaction ghi', 'Reader A còn mở trong lúc writer B bắt đầu; hai phiên độc lập.', 'B: START TRANSACTION',
    async () => { await query(B, 'START TRANSACTION'); }, 'Chưa có thay đổi committed.');
  await step('B chuẩn bị đơn A mua2', 'order_id=A là mã đơn; B là phiên thực hiện. Hai khái niệm này không trùng nhau.',
    "B: UPDATE orders SET quantity=2,status='CONFIRMED' WHERE order_id='A' AND status='DRAFT'",
    async () => { check('B đổi một dòng đơn', (await query(B,
      "UPDATE orders SET quantity=2,status='CONFIRMED' WHERE order_id='A' AND status='DRAFT'")).affectedRows, 1); await own(B); },
    'Phiên B tự thấy đơn A mua2 và CONFIRMED, nhưng đó vẫn là trạng thái chưa commit.');
  await step('B trừ tồn từ10 xuống8', 'Câu UPDATE có điều kiện đủ hàng; A không bị buộc phải đọc phiên bản writer đang sửa.', 'B: UPDATE inventory ... -2 WHERE quantity>=2',
    async () => { check('B trừ được2', (await query(B, stockSql, [2, 2])).affectedRows, 1); await own(B); }, 'Trong B tồn8; chưa công bố cho phiên khác.');
  await step('B ghi biến động bán−2', 'Sổ và tồn thuộc cùng transaction để giữ nhất quán khi commit.', "B: INSERT movements ... order_id='A', delta=-2",
    async () => { await query(B, moveSql, ['A', 2]); await own(B); }, 'Trong B đã đủ trạng thái, tồn, sổ cho giao dịch bán.');
  await step('Observer đọc trước khi B commit', 'Không nhầm dữ liệu writer tự thấy với dữ liệu phiên khác được phép đọc.', 'Observer mở kết nối và snapshot mới',
    async () => { const o = await observe(); check('Observer chưa thấy bán', [o.summary.quantity, o.summary.movementCount], [10, 0]); },
    'Observer vẫn thấy10, sổ0. B chưa commit nên dữ liệu mới chưa được công bố.');
  await step('B commit', 'Commit công bố thay đổi; không thay snapshot A đang giữ.', 'B: COMMIT',
    async () => { await query(B, 'COMMIT'); }, 'B đã kết thúc transaction; A vẫn đang trong transaction đọc cũ.');
  await step('Observer mới đọc sau B commit', 'Nếu observer đã thấy8 thì không thể giải thích A thấy10 bằng việc B chưa commit.', 'Observer đọc tồn/đơn/sổ',
    async () => { const o = await observe(); check('Dữ liệu mới đã commit', [o.summary.quantity, o.summary.ledger, o.summary.movementCount], [8, 8, 1]); },
    'Observer mới thấy8, có1 movement−2; đây là bằng chứng độc lập dữ liệu mới đã tồn tại.');
  let again;
  await step('A đọc lần hai, giữ snapshot cũ', 'MVCC chọn phiên bản cũ phù hợp với transaction A (slide41–44). Dự đoán trước khi Enter:10 hay8?', 'A: SELECT dashboard lần2',
    async () => { again = await query(A, dashboardSql); show('A — vẫn cùng snapshot', again); check('A giữ nguyên góc nhìn', again, old); },
    'A vẫn thấy10 trong khi observer mới thấy8. Đây là hai góc nhìn khác nhau trên cùng database.');
  await step('A kết thúc snapshot', 'COMMIT kết thúc góc nhìn transaction đọc này; chưa tự tạo truy vấn mới.', 'A: COMMIT',
    async () => { await query(A, 'COMMIT'); }, 'Giao dịch A đã kết thúc.');
  await step('A đọc mới và nhận xét', 'Snapshot giúp đọc nhất quán, không đồng nghĩa luôn mới nhất hoặc tự động serializable.', 'A: SELECT dashboard sau COMMIT; observer đối soát',
    async () => {
      const fresh = await query(A, dashboardSql); show('A — đọc mới', fresh);
      check('A đọc mới8', Number(fresh[0].quantity), 8);
      state.snapshot = { old, again, fresh };
      console.table([{ 'Góc nhìn': 'A trong snapshot cũ', 'Tồn': Number(again[0].quantity) },
        { 'Góc nhìn': 'A đọc mới sau COMMIT', 'Tồn': Number(fresh[0].quantity) }]);
      await observe();
    }, 'Nhận xét: reader cũ10, reader mới8, tồn hiện tại và sổ khớp8. Đây là minh họa MVCC của MySQL, không tự cài MVTO bằng timestamp.');
}

async function deadlock(api) {
  const { query, check, observe, step, C, state } = api;
  const writers = [];
  let victim, winner;
  const create = (index, order) => {
    const writer = controlledWriter(api, index, order);
    api.controls.push(writer); return writer;
  };
  const probe = async expected => {
    const o = await observe(); check('lock_probe nhìn từ observer', o.probe.map(r => Number(r.value)), expected); return o;
  };
  const finish = async writer => { const result = await writer.done; if (result.error) throw result.error; };
  await step('Đọc hai dòng probe', 'Chỉ tập trung lock_probe. inventory/orders/movements không tham gia phép thử này.', 'Observer: SELECT id,value FROM lock_probe',
    async () => { await probe([0, 0]); }, 'Mỗi transaction tăng cả hai dòng1 đơn vị. Cả hai commit thì mỗi dòng phải bằng2.');
  await step('TX-1 mở transaction bằng backend thật', 'Wrapper backend nhận connection riêng; demo chỉ đặt cổng trước thao tác, không viết lại retry.', 'TX-1: START TRANSACTION',
    async () => { writers[0] = create(0, [1, 2]); await writers[0].wait('ready1'); writers[0].open('begin1'); await writers[0].wait('begin1'); }, 'TX-1 đã BEGIN, chưa lấy khóa dòng đầu.');
  await step('TX-1 khóa và tăng dòng1', 'UPDATE lấy X lock trên dòng1; khóa ghi giữ đến COMMIT/ROLLBACK.', 'TX-1: UPDATE lock_probe SET value=value+1 WHERE id=1',
    async () => { writers[0].open('first1'); await writers[0].wait('first1'); await probe([0, 0]); }, 'TX-1 tự thấy dòng1=1; observer vẫn0/0 vì chưa commit.');
  await step('TX-2 mở transaction', 'TX-2 là một transaction khác trong cùng wrapper backend.', 'TX-2: START TRANSACTION',
    async () => { writers[1] = create(1, [2, 1]); await writers[1].wait('ready1'); writers[1].open('begin1'); await writers[1].wait('begin1'); }, 'TX-2 đã BEGIN, chưa khóa dòng2.');
  await step('TX-2 khóa và tăng dòng2', 'Hai dòng khác nhau nên hai khóa đầu có thể được cấp.', 'TX-2: UPDATE lock_probe SET value=value+1 WHERE id=2',
    async () => { writers[1].open('first1'); await writers[1].wait('first1'); await probe([0, 0]); }, 'TX-1 giữ1, TX-2 giữ2. Chưa có vòng chờ.');
  await step('TX-1 xin dòng2 — tạo một cạnh chờ', 'Slide29: cạnh TX-1→TX-2 vì TX-1 chờ tài nguyên TX-2 giữ. Chưa có chu trình.', 'TX-1 gửi UPDATE dòng2; observer đọc data_lock_waits',
    async () => {
      writers[0].open('second1');
      await api.waitForLock(C, writers[0].connection(), writers[1].connection(), 'lock_probe');
      const o = await probe([0, 0]);
      check('Có cạnh TX-1 chờ TX-2 thật', o.waits.some(r =>
        Number(r.waiting_connection) === writers[0].connection() && Number(r.blocking_connection) === writers[1].connection()), true);
    }, 'Chỉ vào waiting_connection và blocking_connection. TX-1 đang bị chặn; không gửi query mới vào connection đó.');
  await step('TX-2 xin dòng1 — MySQL phát hiện deadlock', 'Slide26–30: thêm cạnh ngược tạo vòng chờ. Chờ lỗi1213 thật, không giả định victim là ai.', 'TX-2 gửi UPDATE dòng1; MySQL chọn victim; backend gọi ROLLBACK',
    async () => {
      writers[1].open('second1');
      const rolledBack = Promise.race(writers.map(w => w.signals.rolledBack.promise));
      const result = await until(rolledBack, Promise.all(writers.map(w => w.done)), 'server chọn victim');
      victim = writers[result.index]; winner = writers[1 - result.index];
      await winner.wait('commitReady1');
      await victim.wait('ready2');
      check('Một lỗi deadlock1213 thật', state.serverErrors.filter(e => e.code === 'ER_LOCK_DEADLOCK' && e.errno === 1213).length, 1);
      state.victimIndex = result.index;
      console.log('  Victim: TX-' + (result.index + 1) + '. Lần2 đang ĐỢI Enter trước START TRANSACTION, chưa được chạy tiếp.');
      await probe([0, 0]);
    }, 'Rollback do server/wrapper xử lý tự động trong bước lỗi. Survivor chưa commit; retry chưa BEGIN. Không nói bảng0/0 tự chứng minh được toàn chu trình.');
  await step('Survivor commit', 'Giao dịch không bị chọn làm victim đã tăng cả hai dòng, nhưng đến Enter này mới được commit.', 'Survivor: COMMIT',
    async () => { winner.open('commit1'); await finish(winner); await probe([1, 1]); },
    'Một transaction đã hoàn tất nên cả hai dòng=1. Tác động lần thất bại của victim đã bị loại bỏ.');
  await step('Victim mở lần thử lại', 'inTransaction gốc yêu cầu chạy lại. Demo cho phép BEGIN lần2 tại Enter này.', 'Victim: START TRANSACTION lần2',
    async () => { victim.open('begin2'); await victim.wait('begin2'); }, 'Không chỉ chạy lại câu lỗi: callback bắt đầu lại từ đầu.');
  await step('Retry: thực hiện lại UPDATE đầu', 'Lần thực hiện mới đọc/cập nhật dữ liệu sau survivor commit.', 'Victim: UPDATE dòng' + (victim.order[0]) + ' lần2',
    async () => { victim.open('first2'); await victim.wait('first2'); await probe([1, 1]); }, 'Victim tự thấy một dòng lên2; observer vẫn1/1 vì lần retry chưa commit.');
  await step('Retry: thực hiện lại UPDATE còn lại', 'Hai cập nhật vẫn nằm trong cùng một transaction.', 'Victim: UPDATE dòng' + victim.order[1] + ' lần2',
    async () => { victim.open('second2'); await victim.wait('second2'); await victim.wait('commitReady2'); await probe([1, 1]); },
    'Victim tự thấy2/2; observer vẫn1/1. Chưa được coi retry hoàn thành.');
  await step('Retry commit và kiểm tra số lần', 'Chỉ sau commit mới có đủ tác động của hai giao dịch thành công.', 'Victim: COMMIT lần2; observer đọc lại',
    async () => {
      victim.open('commit2'); await finish(victim);
      state.retryAttempts = writers.map(w => w.attempts());
      check('Một callback chạy2 lần, một callback chạy1 lần', state.retryAttempts.slice().sort(), [1, 2]);
      await probe([2, 2]);
      console.table([{ 'Thứ tự khóa': 'Ngược nhau', 'attempts': JSON.stringify(state.retryAttempts) }]);
    }, 'Mỗi dòng2, không phải3: lần victim bị hủy không cộng thừa. Retry toàn callback do backend, không do demo tự sửa số liệu.');

  let ordered;
  await step('Đối chứng: đưa probe về0', 'Đây là setup cho đối chứng, sau khi hai giao dịch trước đã hoàn tất.', 'C: UPDATE lock_probe SET value=0',
    async () => { await query(C, 'UPDATE lock_probe SET value=0'); await probe([0, 0]); }, 'Đối chứng dùng cùng thứ tự1→2 cho cả hai transaction.');
  await step('Đối chứng: TX-1 mở transaction', 'Vẫn dùng wrapper backend gốc.', 'TX-1: START TRANSACTION',
    async () => { ordered = [create(0, [1, 2]), create(1, [1, 2])]; await ordered[0].wait('ready1'); ordered[0].open('begin1'); await ordered[0].wait('begin1'); }, 'TX-2 đã nhận connection nhưng vẫn đứng trước BEGIN cho đến Enter của nó.');
  await step('Đối chứng: TX-1 tăng dòng1', 'Lấy X lock đầu theo thứ tự đã thống nhất.', 'TX-1: UPDATE dòng1',
    async () => { ordered[0].open('first1'); await ordered[0].wait('first1'); }, 'TX-1 giữ khóa dòng1.');
  await step('Đối chứng: TX-2 mở transaction', 'Transaction thứ hai chưa giữ khóa dòng2.', 'TX-2: START TRANSACTION',
    async () => { await ordered[1].wait('ready1'); ordered[1].open('begin1'); await ordered[1].wait('begin1'); }, 'TX-2 sẽ xin cùng dòng1 trước.');
  await step('Đối chứng: TX-2 xin dòng1 và chờ', 'TX-2 chưa giữ dòng2 nên không tạo cạnh ngược khóa TX-1.', 'TX-2 gửi UPDATE dòng1; observer đọc cạnh chờ',
    async () => { ordered[1].open('first1'); await api.waitForLock(C, ordered[1].connection(), ordered[0].connection(), 'lock_probe'); await probe([0, 0]); },
    'Có chờ khóa nhưng không có deadlock. Chờ tự nó không phải lỗi.');
  await step('Đối chứng: TX-1 tăng dòng2', 'TX-1 được lấy dòng2 vì TX-2 không giữ nó.', 'TX-1: UPDATE dòng2',
    async () => { ordered[0].open('second1'); await ordered[0].wait('second1'); await ordered[0].wait('commitReady1'); }, 'TX-1 tự thấy1/1, chuẩn bị commit.');
  await step('Đối chứng: TX-1 commit, TX-2 hết chờ', 'Khóa dòng1 được giải phóng; câu UPDATE của TX-2 mới tiếp tục.', 'TX-1: COMMIT; TX-2 tiếp tục UPDATE đã gửi',
    async () => { ordered[0].open('commit1'); await finish(ordered[0]); await ordered[1].wait('first1'); await probe([1, 1]); },
    'Observer1/1. TX-2 đã tăng dòng1 ở bản chưa commit, không cần abort/retry.');
  await step('Đối chứng: TX-2 tăng dòng2', 'Cùng thứ tự khóa giúp loại vòng chờ trong lịch này.', 'TX-2: UPDATE dòng2',
    async () => { ordered[1].open('second1'); await ordered[1].wait('second1'); await ordered[1].wait('commitReady1'); }, 'TX-2 tự thấy2/2, vẫn chưa commit.');
  await step('Đối chứng: TX-2 commit và nhận xét cuối', 'Không dùng số lần chạy làm chỉ số tốc độ. Chỉ so chi phí phải thực hiện lại trong hai lịch cụ thể.', 'TX-2: COMMIT; observer đọc lại',
    async () => {
      ordered[1].open('commit1'); await finish(ordered[1]);
      state.orderedAttempts = ordered.map(w => w.attempts());
      check('Đối chứng mỗi callback chạy1 lần', state.orderedAttempts, [1, 1]);
      await probe([2, 2]);
      console.table([{ 'Thứ tự': 'Ngược nhau', 'attempts': JSON.stringify(state.retryAttempts), 'Kết quả': '[2,2]' },
        { 'Thứ tự': 'Cùng1→2', 'attempts': JSON.stringify(state.orderedAttempts), 'Kết quả': '[2,2]' }]);
    }, 'Nhận xét: xử lý victim+retry giữ kết quả đúng; thứ tự thống nhất tránh deadlock ở ca này. Không khẳng định toàn hệ thống không bao giờ deadlock.');
}

async function rollback(api) {
  const { A, query, observe, check, step, own, record } = api;
  await step('Đọc đầu vào', 'Atomicity và isolation: phân biệt bản writer tự thấy với bản observer.', 'Observer SELECT',
    async () => { const o = await observe(); check('Tồn ban đầu1', o.summary.quantity, 1); }, 'Tồn1, hai đơn nháp, sổ rỗng.');
  await step('A mở transaction', 'Transaction bao quanh thay đổi sắp thực hiện.', 'A: START TRANSACTION',
    async () => { await query(A, 'START TRANSACTION'); }, 'Chưa đổi dữ liệu.');
  await step('A sửa tồn thành0', 'A tự thấy thay đổi của mình; observer chưa thấy vì chưa commit.', "A: UPDATE inventory SET quantity=0 WHERE sku='GPU-LAST'",
    async () => { await query(A, "UPDATE inventory SET quantity=0 WHERE sku='GPU-LAST'"); await own(A); const o = await observe(); check('Observer vẫn thấy1', o.summary.quantity, 1); },
    'Trong A đang có trạng thái dở dang: tồn0 nhưng chưa hoàn tất nghiệp vụ.');
  await step('Chèn lỗi ứng dụng có công khai vị trí', 'Không mô tả là crash MySQL. Bước này chỉ tạo lỗi, chưa gửi ROLLBACK cho đến Enter tiếp.', 'Ứng dụng: FAULT_INJECTED sau UPDATE tồn',
    async () => { record('injected-error', { code: 'FAULT_INJECTED', position: 'after inventory UPDATE' }); console.log('APPLICATION ERROR: FAULT_INJECTED'); },
    'Ứng dụng cần quyết định rollback transaction khi không thể hoàn tất công việc.');
  await step('A rollback', 'Atomicity: loại toàn bộ thay đổi chưa commit của transaction.', 'A: ROLLBACK',
    async () => { await query(A, 'ROLLBACK'); await own(A); }, 'A đọc lại cũng trở về tồn1.');
  await step('Đối soát sau rollback', 'Kiểm tra dữ liệu thật thay vì suy từ dòng thông báo rollback.', 'Observer mới SELECT',
    async () => { const o = await observe(); check('Không có thay đổi dang dở', [o.summary.quantity, o.summary.draft, o.summary.movementCount], [1, 2, 0]); },
    'Tồn1, hai đơn nháp, sổ rỗng. Đây là rollback lỗi ứng dụng, không phải kiểm chứng crash recovery.');
}

module.exports = { lastUnit, snapshot, deadlock, rollback };
