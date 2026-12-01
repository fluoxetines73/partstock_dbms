// T2. UC07: xác nhận đơn bán và chốt giá trong cùng transaction (bất biến I6).
// Dùng Callback API withTransaction như lab tự động. Đơn nháp DB-20261110-000003: 1 x RAM-KIN-16.
// Giá bán đổi 790000 -> 800000 trước khi xác nhận, rồi 800000 -> 850000 sau khi bán.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function giaDong() { return db.getCollection('txdemo_orders').findOne({ _id: 'DB-20261110-000003' }).lines[0].unit_price; }
function giaHienHanh() { return db.getCollection('txdemo_products').findOne({ _id: 'RAM-KIN-16' }).selling_price; }

// ---- Khối 1: đổi giá trước khi xác nhận ----
db.getCollection('txdemo_products').updateOne({ _id: 'RAM-KIN-16' }, { $set: { selling_price: 800000 } });
print('Don nhap: gia dong ' + giaDong() + ', gia hien hanh ' + giaHienHanh());
var tonTruoc = db.getCollection('txdemo_inventory').findOne({ _id: 'RAM-KIN-16' }).quantity_on_hand;

// ---- Khối 2: xác nhận và chốt giá trong một transaction ----
var s = db.getMongo().startSession();
try {
  s.withTransaction(async function () {
    var tx = s.getDatabase('partstock_lab');
    var r = await tx.getCollection('txdemo_orders').updateOne(
      { _id: 'DB-20261110-000003', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
    if (r.matchedCount !== 1) throw new Error('ORDER_NOT_DRAFT');
    var don = await tx.getCollection('txdemo_orders').findOne({ _id: 'DB-20261110-000003' });
    for (var i = 0; i < don.lines.length; i++) {
      var line = don.lines[i];
      var sp = await tx.getCollection('txdemo_products').findOne({ _id: line.sku });
      if (sp.status !== 'ACTIVE') throw new Error('PRODUCT_DISCONTINUED');
      var m = await tx.getCollection('txdemo_inventory').updateOne(
        { _id: line.sku, quantity_on_hand: { $gte: line.quantity } }, { $inc: { quantity_on_hand: -line.quantity } });
      if (m.matchedCount === 0) throw new Error('INSUFFICIENT_STOCK');
      var sau = (await tx.getCollection('txdemo_inventory').findOne({ _id: line.sku })).quantity_on_hand;
      await tx.getCollection('txdemo_ledger').insertOne({
        movement_type: 'SALE', line_id: line._id, sku: line.sku,
        quantity_delta: -line.quantity, quantity_after: sau, occurred_at: new Date(),
      });
      await tx.getCollection('txdemo_orders').updateOne(
        { _id: don._id, 'lines._id': line._id }, { $set: { 'lines.$.unit_price': sp.selling_price } });
    }
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
} finally {
  s.endSession();
}

// ---- Khối 3: đổi giá sau khi bán, giá dòng đơn giữ nguyên ----
db.getCollection('txdemo_products').updateOne({ _id: 'RAM-KIN-16' }, { $set: { selling_price: 850000 } });
var tonSau = db.getCollection('txdemo_inventory').findOne({ _id: 'RAM-KIN-16' }).quantity_on_hand;
print('Sau khi ban: gia dong ' + giaDong() + ', gia hien hanh ' + giaHienHanh() + ', ton RAM-KIN-16 ' + tonTruoc + ' -> ' + tonSau);
kiem(giaDong() === 800000 && giaHienHanh() === 850000 && tonSau === tonTruoc - 1,
  'dong don chot gia luc xac nhan, doi gia sau do khong anh huong');
