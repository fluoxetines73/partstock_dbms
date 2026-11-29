// T0. Kiểm tra đích, replica set và bất biến ban đầu. Chỉ đọc.
// Quy ước cho mọi file T*.js: dán lần lượt từng khối vào mongosh.
// Dòng "DAT" là kết quả đúng như mong đợi, dòng "SAI" là khác mong đợi.
// Song song, mở các collection txdemo_* trên DBeaver và bấm F5 để xem dữ liệu.

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
function ton(scope, skus) {
  var out = {};
  scope.getCollection('txdemo_inventory').find({ _id: { $in: skus } }).sort({ _id: 1 }).toArray()
    .forEach(function (d) { out[d._id] = d.quantity_on_hand; });
  return out;
}
var TAT_CA = ['RAM-KIN-08', 'RAM-KIN-16', 'SSD-KIN-500', 'SSD-SAM-1000', 'SSD-SAM-500'];
var I2 = [
  { $lookup: { from: 'txdemo_ledger', localField: '_id', foreignField: 'sku', as: 'm' } },
  { $project: { quantity_on_hand: 1, tong_bien_dong: { $sum: '$m.quantity_delta' } } },
  { $match: { $expr: { $ne: ['$quantity_on_hand', '$tong_bien_dong'] } } },
];
var I4 = [
  { $unwind: '$lines' },
  { $lookup: { from: 'txdemo_ledger', localField: 'lines._id', foreignField: 'line_id', as: 'm' } },
  { $project: {
    status: 1, sku: '$lines.sku', line_id: '$lines._id',
    so_sale: { $size: { $filter: { input: '$m', as: 'x', cond: { $eq: ['$$x.movement_type', 'SALE'] } } } },
    so_huy: { $size: { $filter: { input: '$m', as: 'x', cond: { $eq: ['$$x.movement_type', 'SALE_CANCEL'] } } } },
  } },
  { $match: { $nor: [
    { status: 'DRAFT', so_sale: 0, so_huy: 0 },
    { status: 'CONFIRMED', so_sale: 1, so_huy: 0 },
    { status: 'CANCELLED', so_sale: 1, so_huy: 1 },
  ] } },
];

// ---- Khối 1: đích và replica set ----
var h = db.hello();
print('MongoDB ' + db.version() + ', db=' + db.getName() + ', replica set=' + h.setName + ', primary=' + h.isWritablePrimary);
kiem(db.getName() === 'partstock_lab' && h.setName === 'rs0' && h.isWritablePrimary, 'dung db lab tren rs0 PRIMARY');

// ---- Khối 2: tồn và bất biến ----
print('Ton: ' + JSON.stringify(ton(db, TAT_CA)));
print('So bien dong: ' + db.getCollection('txdemo_ledger').countDocuments({}));
var viPhamI2 = db.getCollection('txdemo_inventory').aggregate(I2).toArray();
var viPhamI4 = db.getCollection('txdemo_orders').aggregate(I4).toArray();
kiem(db.getCollection('txdemo_inventory').countDocuments({ quantity_on_hand: { $lt: 0 } }) === 0, 'I1: khong co ton am');
kiem(viPhamI2.length === 0, 'I2: ton bang tong so bien dong ' + JSON.stringify(viPhamI2));
kiem(viPhamI4.length === 0, 'I4: so bien dong khop trang thai don ' + JSON.stringify(viPhamI4));
