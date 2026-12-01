// T9 (tùy chọn, cho vấn đáp). Thao tác trên một document luôn atomic, không cần transaction.
// Sửa đơn nháp (đổi ghi chú và thêm dòng nhúng) là một lệnh updateOne trên một document.
// Ngược lại, xác nhận đơn phải ghi vào orders, inventory và ledger, nên vẫn cần transaction nhiều document.

// ---- Khối 0 ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }

// ---- Khối 1: đơn nháp một dòng ----
db.getCollection('txdemo_orders').insertOne({
  _id: 'DB-DEMO-T9', status: 'DRAFT', customer_name: null,
  lines: [{ _id: 'DB-T9-L1', sku: 'RAM-KIN-08', quantity: 1, unit_price: 420000 }],
});

// ---- Khối 2: một lệnh, một document: đổi ghi chú và thêm dòng cùng lúc ----
var r = db.getCollection('txdemo_orders').updateOne(
  { _id: 'DB-DEMO-T9', status: 'DRAFT' },
  { $set: { note: 'Them SSD theo yeu cau khach' },
    $push: { lines: { _id: 'DB-T9-L2', sku: 'SSD-KIN-500', quantity: 1, unit_price: 990000 } } });
var don = db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T9' });
printjson(don);
kiem(r.modifiedCount === 1 && don.lines.length === 2 && don.note !== undefined, 'ghi chu va dong moi cung duoc ap dung trong mot lenh');
