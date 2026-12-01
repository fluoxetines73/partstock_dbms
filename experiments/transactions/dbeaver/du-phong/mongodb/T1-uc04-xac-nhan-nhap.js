// T1. UC04: xác nhận phiếu nhập trong một transaction rồi commit.
// Phiếu PN-DEMO-T1: 2 x RAM-KIN-08 và 3 x SSD-KIN-500, cùng dữ liệu với T1 của MySQL.
// Từ khối 2 đến khối 3 phải xong trong khoảng 40 giây: MongoDB tự hủy transaction quá 60 giây.
// Giữa khối 2 và khối 3, bấm F5 trên DBeaver ở txdemo_purchase_receipts và txdemo_inventory.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function ton(scope, skus) {
  var out = {};
  scope.getCollection('txdemo_inventory').find({ _id: { $in: skus } }).sort({ _id: 1 }).toArray()
    .forEach(function (d) { out[d._id] = d.quantity_on_hand; });
  return out;
}
function trangThai(scope, coll, id) { var d = scope.getCollection(coll).findOne({ _id: id }); return d ? d.status : null; }
var SKUS = ['RAM-KIN-08', 'SSD-KIN-500'];

// ---- Khối 1: phiếu nháp là một document có dòng nhúng, chưa đổi tồn ----
var truoc = ton(db, SKUS);
var soTruoc = db.getCollection('txdemo_ledger').countDocuments({});
db.getCollection('txdemo_purchase_receipts').insertOne({
  _id: 'PN-DEMO-T1', supplier_name: 'Nha cung cap mau A', status: 'DRAFT',
  lines: [
    { _id: 'PN-T1-L1', sku: 'RAM-KIN-08', quantity: 2, unit_cost: 350000 },
    { _id: 'PN-T1-L2', sku: 'SSD-KIN-500', quantity: 3, unit_cost: 800000 },
  ],
});
print('Truoc xac nhan: ton ' + JSON.stringify(truoc) + ', so bien dong ' + soTruoc);
kiem(JSON.stringify(ton(db, SKUS)) === JSON.stringify(truoc), 'phieu DRAFT khong doi ton');

// ---- Khối 2: mở transaction, ghi trạng thái, tồn và sổ. CHƯA commit. ----
var s = db.getMongo().startSession();
s.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
var tx = s.getDatabase('partstock_lab');
try {
  var r = tx.getCollection('txdemo_purchase_receipts').updateOne(
    { _id: 'PN-DEMO-T1', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
  if (r.matchedCount !== 1) throw new Error('RECEIPT_NOT_DRAFT');
  var phieu = tx.getCollection('txdemo_purchase_receipts').findOne({ _id: 'PN-DEMO-T1' });
  for (var i = 0; i < phieu.lines.length; i++) {
    var line = phieu.lines[i];
    tx.getCollection('txdemo_inventory').updateOne({ _id: line.sku }, { $inc: { quantity_on_hand: line.quantity } });
    var sau = tx.getCollection('txdemo_inventory').findOne({ _id: line.sku }).quantity_on_hand;
    tx.getCollection('txdemo_ledger').insertOne({
      movement_type: 'IMPORT', line_id: line._id, sku: line.sku,
      quantity_delta: line.quantity, quantity_after: sau, occurred_at: new Date(),
    });
  }
} catch (e) {
  s.abortTransaction();
  s.endSession();
  throw e;
}
var trong = ton(tx, SKUS);
var ngoai = ton(db, SKUS);
print('Trong transaction: ton ' + JSON.stringify(trong) + ', phieu ' + trangThai(tx, 'txdemo_purchase_receipts', 'PN-DEMO-T1'));
print('Phien khac thay:   ton ' + JSON.stringify(ngoai) + ', phieu ' + trangThai(db, 'txdemo_purchase_receipts', 'PN-DEMO-T1'));
kiem(trong['RAM-KIN-08'] === truoc['RAM-KIN-08'] + 2 && trong['SSD-KIN-500'] === truoc['SSD-KIN-500'] + 3,
  'trong transaction thay ton da tang 2 va 3');
kiem(JSON.stringify(ngoai) === JSON.stringify(truoc) && trangThai(db, 'txdemo_purchase_receipts', 'PN-DEMO-T1') === 'DRAFT',
  'phien khac chua thay thay doi nao');

// ---- Khối 3: commit ----
s.commitTransaction();
s.endSession();
var sauCommit = ton(db, SKUS);
var soSau = db.getCollection('txdemo_ledger').countDocuments({});
print('Sau commit: ton ' + JSON.stringify(sauCommit) + ', phieu ' + trangThai(db, 'txdemo_purchase_receipts', 'PN-DEMO-T1')
  + ', so bien dong ' + soSau);
kiem(sauCommit['RAM-KIN-08'] === truoc['RAM-KIN-08'] + 2 && sauCommit['SSD-KIN-500'] === truoc['SSD-KIN-500'] + 3
  && trangThai(db, 'txdemo_purchase_receipts', 'PN-DEMO-T1') === 'CONFIRMED' && soSau === soTruoc + 2,
  'sau commit phien khac thay du trang thai, ton va so bien dong');
