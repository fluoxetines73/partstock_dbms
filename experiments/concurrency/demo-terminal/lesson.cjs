'use strict';

const commonTables = [
  ['demo_meta', 'Thông tin lượt chạy', [
    ['run_id', 'Mã lượt', 'Tên schema riêng của lượt chạy; không phải timestamp của thuật toán TO.'],
    ['mode', 'Testcase', 'last-unit, snapshot, deadlock-retry hoặc rollback.'],
    ['initial_qty', 'Tồn đầu', 'Số lượng trước các giao dịch của testcase.'],
    ['label', 'Nhãn người xem', 'Nội dung truyền bằng --label, được lưu thật vào DB.'],
    ['created_at', 'Thời điểm tạo', 'Thời gian server ghi thông tin lượt.'],
  ]],
  ['inventory', 'Tồn kho hiện tại', [
    ['sku', 'Mã sản phẩm', 'SKU của sản phẩm; demo dùng GPU-LAST.'],
    ['quantity', 'Tồn hiện tại', 'Số lượng đang lưu; phải không âm.'],
    ['low_threshold', 'Ngưỡng cảnh báo', 'Dưới ngưỡng là tồn thấp; không phải số lượng mua.'],
  ]],
  ['orders', 'Đơn bán', [
    ['order_id', 'Mã đơn', 'A/B là mã đơn, khác với A/B là tên phiên DB.'],
    ['sku', 'Mã sản phẩm', 'Sản phẩm được đặt mua.'],
    ['quantity', 'Số lượng mua', 'Số sản phẩm của đơn, không phải tồn kho.'],
    ['status', 'Trạng thái đơn', 'DRAFT: nháp; CONFIRMED: đã xác nhận.'],
  ]],
  ['movements', 'Sổ biến động kho', [
    ['movement_id', 'Mã biến động', 'Khóa tự tăng. Rollback có thể để lại khoảng trống ID.'],
    ['order_id', 'Đơn nguồn', 'Đơn gây ra biến động; UNIQUE ngăn lặp cùng đơn.'],
    ['quantity_delta', 'Chênh lệch', 'Bán là số âm, ví dụ -1 hoặc -2.'],
    ['quantity_after', 'Tồn sau biến động', 'Tồn ngay sau thao tác đã tạo dòng sổ này.'],
  ]],
];

const probeTable = ['lock_probe', 'Hai dòng dùng riêng cho thí nghiệm khóa', [
  ['id', 'Mã dòng', 'Dòng1 và dòng2 là hai tài nguyên khóa khác nhau.'],
  ['value', 'Giá trị', 'Mỗi transaction cộng1 vào cả hai dòng. Hai transaction commit thì cuối cùng2/2.'],
]];

const derived = [
  ['connection_id', 'Mã phiên server', 'Phân biệt các kết nối DB thật; PID tiến trình Node là một mã khác.'],
  ['stored_quantity', 'Tồn lưu', 'Đọc từ inventory.quantity.'],
  ['ledger_quantity', 'Tồn tái dựng', 'Tồn đầu cộng tổng quantity_delta; không cộng quantity_after.'],
  ['movements', 'Số dòng sổ', 'Số biến động đã nhìn thấy trong góc nhìn đang đọc.'],
  ['reconciles', 'Tồn khớp sổ', 'true khi tồn lưu bằng tồn tái dựng.'],
  ['sources_agree', 'Nguồn khớp đơn', 'Mỗi đơn CONFIRMED có đúng một movement với delta đúng số lượng.'],
  ['waiting_connection', 'Phiên chờ khóa', 'Phiên đang xin khóa nhưng chưa được cấp.'],
  ['blocking_connection', 'Phiên giữ khóa', 'Phiên giữ khóa làm bên xin phải chờ.'],
  ['requesting_mode / blocking_mode', 'Chế độ khóa', 'X là độc quyền; REC_NOT_GAP là khóa record, không khóa gap.'],
  ['attempts', 'Số lần callback', 'Tính cả lần bị rollback; không phải số lần commit.'],
];

const lessons = {
  'last-unit': {
    title: 'Hai đơn tranh sản phẩm cuối',
    question: 'Tồn1, hai đơn mỗi đơn mua1: làm sao chỉ một đơn được xác nhận và sổ không ghi thừa?',
    theory: [
      'Slide3: hai transaction cùng ghi một dữ liệu tạo xung đột ghi–ghi.',
      'Slide10: X lock không tương thích X lock trên cùng dữ liệu; bên đến sau phải chờ.',
      'Slide18–25: giữ khóa ghi đến COMMIT/ROLLBACK phù hợp nguyên tắc Strict2PL. Reader snapshot vẫn có thể đọc phiên bản committed.',
      'Điều kiện đủ hàng và trừ kho nằm trong một UPDATE có điều kiện; trạng thái đơn, tồn và sổ nằm trong cùng transaction.',
      'Xác nhận lại đơn là idempotency, hỗ trợ tính đúng nghiệp vụ; không phải một thuật toán khóa riêng trong slide.',
    ],
    tables: commonTables,
  },
  snapshot: {
    title: 'MVCC: reader cũ và reader mới',
    question: 'B bán2 từ tồn10 và commit, vì sao A đang đọc vẫn thấy10 nhưng observer mới thấy8?',
    theory: [
      'Slide41–44: MVCC giữ nhiều phiên bản, reader được phục vụ bằng phiên bản phù hợp góc nhìn của mình.',
      'A dùng REPEATABLE READ và WITH CONSISTENT SNAPSHOT. Các SELECT thường trong transaction đọc cùng góc nhìn.',
      'SELECT của chính writer có thể thấy thay đổi chưa commit của mình; observer khác chỉ thấy dữ liệu được phép đọc.',
      'Snapshot nhất quán không có nghĩa luôn đọc dữ liệu mới nhất, cũng không tự chứng minh serializability cho mọi giao dịch.',
      'Phiên B ở testcase này xác nhận đơn có order_id=A. Tên phiên và mã đơn là hai khái niệm khác nhau.',
    ],
    tables: commonTables,
  },
  'deadlock-retry': {
    title: 'Deadlock, backend retry và đối chứng thứ tự khóa',
    question: 'Hai transaction tăng hai dòng theo thứ tự ngược nhau: xử lý vòng chờ và retry thế nào?',
    theory: [
      'Slide26: một transaction giữ dòng1 xin dòng2; transaction kia giữ dòng2 xin dòng1 có thể tạo deadlock.',
      'Slide29–30: wait-for graph có cạnh Ti→Tj khi Ti chờ khóa Tj giữ; chu trình là dấu hiệu deadlock trong mô hình này.',
      'DBMS chọn victim và hủy transaction. Backend inTransaction thật xử lý lỗi1213 và chạy lại toàn bộ callback.',
      'Bộ demo chỉ đặt điểm dừng trước các thao tác của wrapper; không tự viết lại thuật toán retry của backend.',
      'Khóa cùng thứ tự giúp tránh vòng chờ trong ca này. Không phải Wait-Die/Wound-Wait hoặc Conservative2PL.',
    ],
    tables: [probeTable],
  },
  rollback: {
    title: 'Rollback khi ứng dụng lỗi giữa chừng',
    question: 'Đã sửa tồn nhưng chưa hoàn tất nghiệp vụ: rollback có bỏ hết thay đổi không?',
    theory: [
      'Atomicity: giao dịch hoàn thành trọn vẹn hoặc rollback các thay đổi chưa commit.',
      'Isolation: observer độc lập chưa thấy dữ liệu writer chưa commit theo cách đọc của demo.',
      'FAULT_INJECTED là lỗi ứng dụng được chèn công khai, không phải server crash hay crash recovery.',
    ],
    tables: commonTables,
  },
};

function introduce(mode, schema) {
  const lesson = lessons[mode];
  console.log('\n' + '='.repeat(64));
  console.log('TESTCASE: ' + lesson.title);
  console.log('Schema thật: ' + schema);
  console.log('Câu hỏi: ' + lesson.question);
  console.log('\nA. CÁC BẢNG VÀ NHÃN CỘT');
  for (const [name, meaning, columns] of lesson.tables) {
    console.log('\nBảng ' + name + ' — ' + meaning);
    console.table(columns.map(([column, label, purpose]) => ({ 'Cột SQL': column, 'Nhãn': label, 'Ý nghĩa': purpose })));
  }
  if (mode === 'deadlock-retry') {
    console.log('inventory/orders/movements vẫn tồn tại trong schema dùng chung, nhưng không tham gia phép thử deadlock; màn hình chỉ tập trung lock_probe.');
  } else console.log('lock_probe là bảng dành cho ca deadlock, không tham gia testcase này.');
  console.log('\nB. CÁC NHÃN QUAN SÁT / ĐỐI SOÁT');
  console.table(derived.map(([column, label, purpose]) => ({ 'Nhãn gốc': column, 'Nhãn đọc': label, 'Ý nghĩa': purpose })));
  console.log('\nC. LÝ THUYẾT SỬ DỤNG');
  for (const text of lesson.theory) console.log(' • ' + text);
  console.log('\nCách chạy: chương trình IN BƯỚC SẮP LÀM → chờ Enter → thực hiện → in dữ liệu thật → nhận xét.');
  console.log('Chỉ nhấn Enter sau khi bạn đã đọc mục “Trước Enter”. Setup schema là chuẩn bị, đã hoàn tất trước phần xử lý giao dịch.');
  console.log('Các điểm dừng là lịch được điều phối để quan sát; không dùng thời gian demo này so hiệu năng.');
}

function printSnapshot(observation, mode) {
  console.log('Observer độc lập: process=' + observation.processId + ', connection=' + observation.identity.connection_id);
  if (mode === 'deadlock-retry') {
    console.log('Bảng lock_probe — giá trị ĐÃ COMMIT nhìn từ observer');
    console.table(observation.probe.map(r => ({ 'Mã dòng [id]': r.id, 'Giá trị [value]': r.value })));
  } else {
    console.log('Bảng inventory — góc nhìn observer');
    console.table(observation.inventory.map(r => ({ 'Mã SP [sku]': r.sku,
      'Tồn [quantity]': r.quantity, 'Ngưỡng [low_threshold]': r.low_threshold })));
    console.log('Bảng orders — góc nhìn observer');
    console.table(observation.orders.map(r => ({ 'Mã đơn [order_id]': r.order_id,
      'Số mua [quantity]': r.quantity, 'Trạng thái [status]': r.status })));
    console.log('Bảng movements — ' + (observation.movements.length ? 'dữ liệu đã nhìn thấy' : 'RỖNG, chưa thấy biến động nào'));
    if (observation.movements.length) console.table(observation.movements.map(r => ({
      'Mã [movement_id]': r.movement_id, 'Đơn nguồn [order_id]': r.order_id,
      'Delta [quantity_delta]': r.quantity_delta, 'Tồn sau [quantity_after]': r.quantity_after,
    })));
    console.log('Bảng đối soát (kết quả truy vấn/tính toán, không phải bảng lưu riêng)');
    console.table([{ 'Tồn lưu [stored_quantity]': observation.summary.quantity,
      'Tồn tái dựng [ledger_quantity]': observation.summary.ledger,
      'Khớp sổ [reconciles]': observation.summary.reconciles,
      'Khớp nguồn [sources_agree]': observation.summary.sourcesAgree }]);
  }
  console.log('Thông tin chờ khóa live từ Performance Schema: ' + (observation.waits.length ? '' : 'không có cạnh chờ tại lúc đọc'));
  if (observation.waits.length) console.table(observation.waits);
}

module.exports = { lessons, introduce, printSnapshot };
