// T7. Client bỏ đi trước khi commit: kết thúc session khi transaction còn mở.
// Tài liệu MongoDB: session kết thúc khi còn transaction mở thì transaction bị abort.
// Tương ứng T7 của MySQL (KILL CONNECTION). Không phải phục hồi sau sập server.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function tonRam8(scope) { return scope.getCollection('txdemo_inventory').findOne({ _id: 'RAM-KIN-08' }).quantity_on_hand; }

// ---- Khối 1: đơn nháp ----
db.getCollection('txdemo_orders').insertOne({
  _id: 'DB-DEMO-T7', status: 'DRAFT', customer_name: null,
  lines: [{ _id: 'DB-T7-L1', sku: 'RAM-KIN-08', quantity: 1, unit_price: 420000 }],
});
var truoc = tonRam8(db);

// ---- Khối 2: mở transaction, ghi, KHÔNG commit ----
var s = db.getMongo().startSession();
s.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
var tx = s.getDatabase('partstock_lab');
tx.getCollection('txdemo_orders').updateOne({ _id: 'DB-DEMO-T7', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
tx.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08', quantity_on_hand: { $gte: 1 } }, { $inc: { quantity_on_hand: -1 } });
tx.getCollection('txdemo_ledger').insertOne({
  movement_type: 'SALE', line_id: 'DB-T7-L1', sku: 'RAM-KIN-08', quantity_delta: -1, quantity_after: truoc - 1, occurred_at: new Date(),
});
print('Trong transaction: ton RAM-KIN-08 ' + tonRam8(tx) + '; phien khac thay ' + tonRam8(db));

// ---- Khối 3: kết thúc session mà không commit ----
s.endSession();
var don = db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T7' }).status;
var so = db.getCollection('txdemo_ledger').countDocuments({ line_id: 'DB-T7-L1' });
print('Sau endSession: don ' + don + ', ton RAM-KIN-08 ' + tonRam8(db) + ', so bien dong cua don ' + so);
kiem(don === 'DRAFT' && tonRam8(db) === truoc && so === 0, 'transaction chua commit bi huy, khong con dau vet');
