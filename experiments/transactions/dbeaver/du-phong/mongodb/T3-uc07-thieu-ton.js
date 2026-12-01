// T3. UC07: dòng 2 thiếu tồn nên abort cả đơn.
// Đơn DB-DEMO-T3: 1 x RAM-KIN-08 (đủ hàng) và 5 x SSD-SAM-1000 (chỉ còn 4).

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function ton(scope, skus) {
  var out = {};
  scope.getCollection('txdemo_inventory').find({ _id: { $in: skus } }).sort({ _id: 1 }).toArray()
    .forEach(function (d) { out[d._id] = d.quantity_on_hand; });
  return out;
}
var SKUS = ['RAM-KIN-08', 'SSD-SAM-1000'];

// ---- Khối 1: đơn nháp ----
db.getCollection('txdemo_orders').insertOne({
  _id: 'DB-DEMO-T3', status: 'DRAFT', customer_name: null,
  lines: [
    { _id: 'DB-T3-L1', sku: 'RAM-KIN-08', quantity: 1, unit_price: 420000 },
    { _id: 'DB-T3-L2', sku: 'SSD-SAM-1000', quantity: 5, unit_price: 1990000 },
  ],
});
var truoc = ton(db, SKUS);
print('Truoc: ton ' + JSON.stringify(truoc));

// ---- Khối 2: xác nhận. Dòng 1 trừ được, dòng 2 không khớp điều kiện đủ hàng nên abort. ----
var s = db.getMongo().startSession();
s.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
var tx = s.getDatabase('partstock_lab');
try {
  tx.getCollection('txdemo_orders').updateOne({ _id: 'DB-DEMO-T3', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
  var d1 = tx.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08', quantity_on_hand: { $gte: 1 } }, { $inc: { quantity_on_hand: -1 } });
  var sau1 = tx.getCollection('txdemo_inventory').findOne({ _id: 'RAM-KIN-08' }).quantity_on_hand;
  tx.getCollection('txdemo_ledger').insertOne({
    movement_type: 'SALE', line_id: 'DB-T3-L1', sku: 'RAM-KIN-08', quantity_delta: -1, quantity_after: sau1, occurred_at: new Date(),
  });
  print('Dong 1: matchedCount ' + d1.matchedCount + '. Trong transaction ' + JSON.stringify(ton(tx, SKUS))
    + ', phien khac thay ' + JSON.stringify(ton(db, SKUS)));
  var d2 = tx.getCollection('txdemo_inventory').updateOne({ _id: 'SSD-SAM-1000', quantity_on_hand: { $gte: 5 } }, { $inc: { quantity_on_hand: -5 } });
  print('Dong 2: matchedCount ' + d2.matchedCount);
  if (d2.matchedCount === 0) throw new Error('INSUFFICIENT_STOCK');
  s.commitTransaction();
} catch (e) {
  print('Loi ' + e.message + ', goi abortTransaction');
  s.abortTransaction();
} finally {
  s.endSession();
}

// ---- Khối 3: kiểm tra ----
var don = db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T3' });
var soSo = db.getCollection('txdemo_ledger').countDocuments({ line_id: { $in: ['DB-T3-L1', 'DB-T3-L2'] } });
print('Sau abort: don ' + don.status + ', ton ' + JSON.stringify(ton(db, SKUS)) + ', so bien dong cua don ' + soSo);
kiem(don.status === 'DRAFT' && JSON.stringify(ton(db, SKUS)) === JSON.stringify(truoc) && soSo === 0,
  'dong 1 duoc hoan lai cung dong 2, khong con dau vet');
