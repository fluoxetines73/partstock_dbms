// Tạo lại các collection txdemo_* trong partstock_lab, cùng dữ liệu logic với seed MySQL 001-003.
// Thường chạy qua lab.cjs reset. Có thể dán vào mongosh khi đang đăng nhập bằng user lab.
// Chỉ xóa collection có tiền tố txdemo_. Không đụng collection khác.
// Mở rộng so với lab tự động (mongodb.js): thêm txdemo_products, txdemo_purchase_receipts
// và $jsonSchema validator quantity_on_hand >= 0 trên txdemo_inventory.

var hello = db.hello();
if (db.getName() !== 'partstock_lab' || hello.setName !== 'rs0' || !hello.isWritablePrimary) {
  throw new Error('Can db partstock_lab tren rs0 PRIMARY; dang o db=' + db.getName() + ', set=' + hello.setName);
}

var names = db.getCollectionNames();
for (var i = 0; i < names.length; i++) {
  if (names[i].indexOf('txdemo_') === 0) db.getCollection(names[i]).drop();
}

// Collection và index phải có trước khi mở transaction.
db.createCollection('txdemo_products');
db.createCollection('txdemo_inventory', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['quantity_on_hand'],
      properties: { quantity_on_hand: { bsonType: ['int', 'long', 'double'], minimum: 0 } },
    },
  },
  validationLevel: 'strict',
  validationAction: 'error',
});
db.createCollection('txdemo_purchase_receipts');
db.createCollection('txdemo_orders');
db.createCollection('txdemo_ledger');
// Tương đương UNIQUE (movement_type, dòng chứng từ) của MySQL.
db.getCollection('txdemo_ledger').createIndex({ movement_type: 1, line_id: 1 }, { unique: true });

// Giờ Việt Nam của seed MySQL, đổi sang UTC.
var tImport = new Date('2026-11-01T02:30:00Z');
var tSale1 = new Date('2026-11-05T03:00:00Z');
var tSale2 = new Date('2026-11-06T04:00:00Z');
var tCancel2 = new Date('2026-11-07T08:00:00Z');

db.getCollection('txdemo_products').insertMany([
  { _id: 'RAM-KIN-08', name: 'Kingston DDR4 8GB', selling_price: 420000, status: 'ACTIVE' },
  { _id: 'RAM-KIN-16', name: 'Kingston DDR4 16GB', selling_price: 790000, status: 'ACTIVE' },
  { _id: 'SSD-KIN-500', name: 'Kingston NVMe 500GB', selling_price: 990000, status: 'ACTIVE' },
  { _id: 'SSD-SAM-500', name: 'Samsung SATA 500GB', selling_price: 1190000, status: 'DISCONTINUED' },
  { _id: 'SSD-SAM-1000', name: 'Samsung NVMe 1TB', selling_price: 1990000, status: 'ACTIVE' },
]);

db.getCollection('txdemo_inventory').insertMany([
  { _id: 'RAM-KIN-08', quantity_on_hand: 8 },
  { _id: 'RAM-KIN-16', quantity_on_hand: 5 },
  { _id: 'SSD-KIN-500', quantity_on_hand: 8 },
  { _id: 'SSD-SAM-500', quantity_on_hand: 0 },
  { _id: 'SSD-SAM-1000', quantity_on_hand: 4 },
]);

db.getCollection('txdemo_purchase_receipts').insertOne({
  _id: 'PN-20261101-000001', supplier_name: 'Nha cung cap mau A', status: 'CONFIRMED', confirmed_at: tImport,
  lines: [
    { _id: 'PN1-L1', sku: 'RAM-KIN-08', quantity: 10, unit_cost: 350000 },
    { _id: 'PN1-L2', sku: 'RAM-KIN-16', quantity: 5, unit_cost: 650000 },
    { _id: 'PN1-L3', sku: 'SSD-KIN-500', quantity: 8, unit_cost: 800000 },
    { _id: 'PN1-L4', sku: 'SSD-SAM-1000', quantity: 4, unit_cost: 1500000 },
  ],
});

db.getCollection('txdemo_orders').insertMany([
  { _id: 'DB-20261105-000001', status: 'CONFIRMED', customer_name: 'Khach le mau', confirmed_at: tSale1,
    lines: [{ _id: 'DB1-L1', sku: 'RAM-KIN-08', quantity: 2, unit_price: 420000 }] },
  { _id: 'DB-20261106-000002', status: 'CANCELLED', customer_name: null, confirmed_at: tSale2,
    cancelled_at: tCancel2, cancel_reason: 'Khach doi y',
    lines: [{ _id: 'DB2-L1', sku: 'SSD-KIN-500', quantity: 1, unit_price: 990000 }] },
  { _id: 'DB-20261110-000003', status: 'DRAFT', customer_name: null,
    lines: [{ _id: 'DB3-L1', sku: 'RAM-KIN-16', quantity: 1, unit_price: 790000 }] },
]);

// 7 biến động như seed MySQL: 4 IMPORT, 2 SALE, 1 SALE_CANCEL. Tồn = tổng biến động (I2).
db.getCollection('txdemo_ledger').insertMany([
  { movement_type: 'IMPORT', line_id: 'PN1-L1', sku: 'RAM-KIN-08', quantity_delta: 10, quantity_after: 10, occurred_at: tImport },
  { movement_type: 'IMPORT', line_id: 'PN1-L2', sku: 'RAM-KIN-16', quantity_delta: 5, quantity_after: 5, occurred_at: tImport },
  { movement_type: 'IMPORT', line_id: 'PN1-L3', sku: 'SSD-KIN-500', quantity_delta: 8, quantity_after: 8, occurred_at: tImport },
  { movement_type: 'IMPORT', line_id: 'PN1-L4', sku: 'SSD-SAM-1000', quantity_delta: 4, quantity_after: 4, occurred_at: tImport },
  { movement_type: 'SALE', line_id: 'DB1-L1', sku: 'RAM-KIN-08', quantity_delta: -2, quantity_after: 8, occurred_at: tSale1 },
  { movement_type: 'SALE', line_id: 'DB2-L1', sku: 'SSD-KIN-500', quantity_delta: -1, quantity_after: 7, occurred_at: tSale2 },
  { movement_type: 'SALE_CANCEL', line_id: 'DB2-L1', sku: 'SSD-KIN-500', quantity_delta: 1, quantity_after: 8, occurred_at: tCancel2 },
]);

print('Da tao lai txdemo_*: 5 SKU, tong ton 25, 7 bien dong, 1 phieu nhap, 3 don ban.');
