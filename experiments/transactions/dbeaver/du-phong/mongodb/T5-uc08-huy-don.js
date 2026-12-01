// T5. UC08: hủy đơn đã xác nhận, sau đó thử hủy lặp.
// Đơn có sẵn: DB-20261105-000001, CONFIRMED, 2 x RAM-KIN-08 (dòng DB1-L1).
// Lớp chặn 1: điều kiện status: 'CONFIRMED'. Lớp chặn 2: unique index {movement_type, line_id}.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function tonRam8() { return db.getCollection('txdemo_inventory').findOne({ _id: 'RAM-KIN-08' }).quantity_on_hand; }
function soDong1() {
  return db.getCollection('txdemo_ledger').find({ line_id: 'DB1-L1' }, { _id: 0, movement_type: 1, quantity_delta: 1 }).toArray();
}
var OPTS = { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } };
var truoc = tonRam8();

// ---- Khối 1: hủy đơn trong một transaction ----
var s = db.getMongo().startSession();
try {
  s.withTransaction(async function () {
    var tx = s.getDatabase('partstock_lab');
    var r = await tx.getCollection('txdemo_orders').updateOne(
      { _id: 'DB-20261105-000001', status: 'CONFIRMED' },
      { $set: { status: 'CANCELLED', cancelled_at: new Date(), cancel_reason: 'Khach tra hang (demo T5)' } });
    if (r.matchedCount !== 1) throw new Error('ORDER_NOT_CANCELLABLE');
    var don = await tx.getCollection('txdemo_orders').findOne({ _id: 'DB-20261105-000001' });
    for (var i = 0; i < don.lines.length; i++) {
      var line = don.lines[i];
      await tx.getCollection('txdemo_inventory').updateOne({ _id: line.sku }, { $inc: { quantity_on_hand: line.quantity } });
      var sau = (await tx.getCollection('txdemo_inventory').findOne({ _id: line.sku })).quantity_on_hand;
      await tx.getCollection('txdemo_ledger').insertOne({
        movement_type: 'SALE_CANCEL', line_id: line._id, sku: line.sku,
        quantity_delta: line.quantity, quantity_after: sau, occurred_at: new Date(),
      });
    }
  }, OPTS);
} finally {
  s.endSession();
}
var sauHuy = tonRam8();
print('Sau huy: don ' + db.getCollection('txdemo_orders').findOne({ _id: 'DB-20261105-000001' }).status
  + ', ton RAM-KIN-08 ' + truoc + ' -> ' + sauHuy + ', so cua dong ' + JSON.stringify(soDong1()));
kiem(sauHuy === truoc + 2 && soDong1().length === 2, 'huy don hoan ton 2 va ghi 1 SALE_CANCEL');

// ---- Khối 2: hủy lần 2, lớp chặn 1 ----
var lap = db.getCollection('txdemo_orders').updateOne(
  { _id: 'DB-20261105-000001', status: 'CONFIRMED' }, { $set: { status: 'CANCELLED', cancel_reason: 'Huy lan 2' } });
print('Huy lan 2: matchedCount ' + lap.matchedCount);
kiem(lap.matchedCount === 0, 'lop chan 1: don khong con CONFIRMED');

// ---- Khối 3: bỏ qua lớp 1, cố hoàn kho lần nữa, lớp chặn 2 ----
var s2 = db.getMongo().startSession();
s2.startTransaction(OPTS);
var tx2 = s2.getDatabase('partstock_lab');
try {
  tx2.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08' }, { $inc: { quantity_on_hand: 2 } });
  tx2.getCollection('txdemo_ledger').insertOne({
    movement_type: 'SALE_CANCEL', line_id: 'DB1-L1', sku: 'RAM-KIN-08', quantity_delta: 2, quantity_after: sauHuy + 2, occurred_at: new Date(),
  });
  s2.commitTransaction();
  print('Hoan kho lan 2 KHONG bi chan');
} catch (e) {
  print('Hoan kho lan 2 bi chan: code ' + e.code + ', "' + String(e.message).split('\n')[0].slice(0, 90) + '"');
  try { s2.abortTransaction(); } catch (e2) { }
} finally {
  s2.endSession();
}
print('Cuoi: ton RAM-KIN-08 ' + tonRam8() + ', so cua dong ' + JSON.stringify(soDong1()));
kiem(tonRam8() === sauHuy && soDong1().length === 2, 'lop chan 2: ton chi duoc cong mot lan');
