// T6. Đối chứng: cùng điểm lỗi như T4 phần 1 nhưng KHÔNG dùng transaction.
// Mỗi lệnh ghi chỉ atomic trên một document và tự lưu ngay. Khi lệnh trừ tồn dòng 2 lỗi, các lệnh trước đã được lưu.
// Chạy ca này cuối cùng, sau đó chạy lại lệnh reset (README).

// ---- Khối 0: hàm dùng chung ----
function kiem(ok, moTa) { print((ok ? 'DAT  ' : 'SAI  ') + moTa); }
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

// ---- Khối 1: đơn nháp ----
db.getCollection('txdemo_orders').insertOne({
  _id: 'DB-DEMO-T6', status: 'DRAFT', customer_name: null,
  lines: [
    { _id: 'DB-T6-L1', sku: 'RAM-KIN-08', quantity: 1, unit_price: 420000 },
    { _id: 'DB-T6-L2', sku: 'SSD-SAM-1000', quantity: 5, unit_price: 1990000 },
  ],
});

// ---- Khối 2: các bước xác nhận, không có session ----
db.getCollection('txdemo_orders').updateOne({ _id: 'DB-DEMO-T6', status: 'DRAFT' }, { $set: { status: 'CONFIRMED', confirmed_at: new Date() } });
db.getCollection('txdemo_inventory').updateOne({ _id: 'RAM-KIN-08', quantity_on_hand: { $gte: 1 } }, { $inc: { quantity_on_hand: -1 } });
try {
  db.getCollection('txdemo_inventory').updateOne({ _id: 'SSD-SAM-1000' }, { $inc: { quantity_on_hand: -5 } });
  print('Lenh tru SSD-SAM-1000 KHONG bao loi');
} catch (e) {
  print('Lenh tru SSD-SAM-1000 bao loi: code ' + e.code + ', "' + String(e.message).split('\n')[0].slice(0, 90) + '"');
  print('Luong xac nhan dung tai day, chua ghi so.');
}

// ---- Khối 3: dữ liệu dở dang ----
var viPhamI2 = db.getCollection('txdemo_inventory').aggregate(I2).toArray();
var viPhamI4 = db.getCollection('txdemo_orders').aggregate(I4).toArray();
print('Don DB-DEMO-T6: ' + db.getCollection('txdemo_orders').findOne({ _id: 'DB-DEMO-T6' }).status);
print('I2 vi pham: ' + JSON.stringify(viPhamI2));
print('I4 vi pham: ' + JSON.stringify(viPhamI4));
kiem(viPhamI2.length === 1 && viPhamI2[0]._id === 'RAM-KIN-08', 'I2 bi vi pham o RAM-KIN-08 (mong doi cua ca doi chung)');
kiem(viPhamI4.length === 2, 'I4 bi vi pham o 2 dong cua DB-DEMO-T6 (mong doi cua ca doi chung)');
