      // T4. Lỗi phía server giữa transaction. So với T4 của MySQL: cùng hai loại lỗi, cùng thứ tự.
// Phần 1: lệnh trừ tồn vi phạm $jsonSchema (tồn >= 0), tương ứng CHECK 3819 của MySQL.
// Phần 2: ghi sổ hai lần cho cùng dòng, vi phạm unique index, tương ứng UNIQUE 1062 của MySQL.
// Tài liệu MongoDB ghi: thao tác nào trong transaction lỗi thì transaction bị abort.
// Mỗi phần thử đọc tiếp trong transaction và thử commit, để xem server còn giữ transaction không.
// Đơn DB-DEMO-T4: 1 x RAM-KIN-08 và 5 x SSD-SAM-1000 (chỉ còn 4).
//
// Cách chạy: copy từng khối "// ---- Khối N ----" dán vào mongosh rồi Enter, theo thứ tự 0, 1, 2, 3.
// Khối 0 chỉ định nghĩa hàm, không in gì. Khối 2 tự mở transaction, chạy lệnh lỗi, thử đọc tiếp, thử commit
// và đóng session, nên dán lại khối 2 bao nhiêu lần cũng được. Dòng "DAT" là đúng như mong đợi, "SAI" là khác.
// Khối 1 báo lỗi trùng khóa (E11000) nghĩa là đơn đã có từ lượt trước, vẫn đi tiếp được.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function ton(scope, skus) {
  var out = {};
  scope.getCollection('txdemo_inventory').find({ _id: { $in: skus } }).sort({ _id: 1 }).toArray()
    .forEach(function (d) { out[d._id] = d.quantity_on_hand; });
  return out;
}
function moTaLoi(e) {
  return 'code ' + e.code + (e.codeName ? ' ' + e.codeName : '') + ', nhan ' + JSON.stringify(e.errorLabels || [])
    + ', "' + String(e.message).split('\n')[0].slice(0, 90) + '"';
}
// Sau lệnh lỗi: thử đọc trong transaction, thử commit, rồi dọn session. Trả về lỗi của commit (null nếu commit được).
function sauLoi(s, tx) {
  try {
    print('Doc tiep trong transaction: ' + JSON.stringify(ton(tx, SKUS)));
  } catch (e) {
    print('Doc tiep trong transaction bi tu choi: ' + moTaLoi(e));
  }
  var loiCommit = null;
  try {
    s.commitTransaction();
    print('commitTransaction THANH CONG');
  } catch (e) {
    loiCommit = e;
    print('commitTransaction bi tu choi: ' + moTaLoi(e));
  }
  try { s.abortTransaction(); } catch (e) { }
  s.endSession();
  return loiCommit;
}
var SKUS = ['RAM-KIN-08', 'SSD-SAM-1000'];
var OPTS = { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } };

// ---- Khối 1: đơn nháp ----
db.getCollection('txdemo_orders').insertOne({
  _id: 'DB-DEMO-T4', status: 'DRAFT', customer_name: null,
  lines: [
    { _id: 'DB-T4-L1', sku: 'RAM-KIN-08', quantity: 1, unit_price: 420000 },
    { _id: 'DB-T4-L2', sku: 'SSD-SAM-1000', quantity: 5, unit_price: 1990000 },
  ],
});
var truoc = ton(db, SKUS);
print('Truoc: ton ' + JSON.stringify(truoc));

// ---- Khối 2: Phần 1, trừ tồn dòng 2 không có điều kiện, vi phạm validator ----
var s1 = db.getMongo().startSession();
s1.startTransaction(OPTS);
var tx1 = s1.getDatabase('partstock_lab');
tx1.getCollection('txdemo_orders').updateOne({ _id: 'DB-DEMO-T4', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
tx1.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08' }, { $inc: { quantity_on_hand: -1 } });
tx1.getCollection('txdemo_ledger').insertOne({
  movement_type: 'SALE', line_id: 'DB-T4-L1', sku: 'RAM-KIN-08', quantity_delta: -1, quantity_after: truoc['RAM-KIN-08'] - 1, occurred_at: new Date(),
});
print('Truoc lenh loi, trong transaction: ' + JSON.stringify(ton(tx1, SKUS)));
try {
  tx1.getCollection('txdemo_inventory').updateOne({ _id: 'SSD-SAM-1000' }, { $inc: { quantity_on_hand: -5 } });
  print('Lenh tru SSD-SAM-1000 KHONG bao loi');
} catch (e) {
  print('Lenh tru SSD-SAM-1000 bao loi: ' + moTaLoi(e));
}
var loi1 = sauLoi(s1, tx1);

// ---- Khối 3: kiểm tra phần 1 ----
var don1 = db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T4' }).status;
var so1 = db.getCollection('txdemo_ledger').countDocuments({ line_id: 'DB-T4-L1' });
print('Sau phan 1: don ' + don1 + ', ton ' + JSON.stringify(ton(db, SKUS)) + ', so bien dong dong 1 ' + so1);
kiem(loi1 !== null, 'server khong cho commit sau loi validator');
kiem(don1 === 'DRAFT' && JSON.stringify(ton(db, SKUS)) === JSON.stringify(truoc) && so1 === 0, 'phan 1 khong con dau vet');

// =====================================================================================================
// DỪNG Ở ĐÂY KHI DEMO. Khối 4 và 5 là dự phòng, chỉ chạy khi cô hỏi về lỗi trùng khóa.
// =====================================================================================================

// ---- Khối 4: Phần 2, ghi sổ hai lần cho cùng dòng, vi phạm unique index ----
var s2 = db.getMongo().startSession();
s2.startTransaction(OPTS);
var tx2 = s2.getDatabase('partstock_lab');
tx2.getCollection('txdemo_orders').updateOne({ _id: 'DB-DEMO-T4', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
tx2.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08' }, { $inc: { quantity_on_hand: -1 } });
var dongSo = { movement_type: 'SALE', line_id: 'DB-T4-L1', sku: 'RAM-KIN-08', quantity_delta: -1, quantity_after: truoc['RAM-KIN-08'] - 1 };
tx2.getCollection('txdemo_ledger').insertOne(Object.assign({ occurred_at: new Date() }, dongSo));
try {
  tx2.getCollection('txdemo_ledger').insertOne(Object.assign({ occurred_at: new Date() }, dongSo));
  print('Ghi so lan 2 KHONG bao loi');
} catch (e) {
  print('Ghi so lan 2 bao loi: ' + moTaLoi(e));
}
var loi2 = sauLoi(s2, tx2);

// ---- Khối 5: kiểm tra phần 2 ----
var don2 = db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T4' }).status;
var so2 = db.getCollection('txdemo_ledger').countDocuments({ line_id: 'DB-T4-L1' });
print('Sau phan 2: don ' + don2 + ', ton ' + JSON.stringify(ton(db, SKUS)) + ', so bien dong dong 1 ' + so2);
kiem(loi2 !== null, 'server khong cho commit sau loi trung khoa');
kiem(don2 === 'DRAFT' && JSON.stringify(ton(db, SKUS)) === JSON.stringify(truoc) && so2 === 0, 'phan 2 khong con dau vet');
