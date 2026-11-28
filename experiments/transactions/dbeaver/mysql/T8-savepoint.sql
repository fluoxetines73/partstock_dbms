-- T8 (tùy chọn, cho vấn đáp). SAVEPOINT: hủy một phần transaction mà không kết thúc nó.
-- MongoDB không có lệnh tương đương: API session chỉ có start, commit và abort.
-- Cuối ca dùng ROLLBACK để không để lại phiếu PN-DEMO-T8.

-- ### A: phiếu nháp với dòng 1, đặt savepoint, thêm dòng 2 nhập nhầm
SET @supplier = (SELECT id FROM suppliers WHERE name = 'Nha cung cap mau A');
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd500 = (SELECT id FROM products WHERE sku = 'SSD-KIN-500');
START TRANSACTION;
INSERT INTO purchase_receipts (code, supplier_id, note) VALUES ('PN-DEMO-T8', @supplier, 'Demo SAVEPOINT');
SET @receipt = LAST_INSERT_ID();
INSERT INTO purchase_receipt_lines (receipt_id, product_id, quantity, unit_cost) VALUES (@receipt, @ram8, 2, 350000);
SAVEPOINT sau_dong_1;
INSERT INTO purchase_receipt_lines (receipt_id, product_id, quantity, unit_cost) VALUES (@receipt, @ssd500, 99, 800000);
SELECT p.sku, l.quantity FROM purchase_receipt_lines l JOIN products p ON p.id = l.product_id
WHERE l.receipt_id = @receipt ORDER BY p.sku;

-- ### A: quay về savepoint. Dòng 2 mất, dòng 1 còn, transaction vẫn mở.
ROLLBACK TO SAVEPOINT sau_dong_1;
SELECT p.sku, l.quantity FROM purchase_receipt_lines l JOIN products p ON p.id = l.product_id
WHERE l.receipt_id = @receipt ORDER BY p.sku;

-- ### A: ROLLBACK cả transaction
ROLLBACK;
SELECT COUNT(*) AS so_phieu FROM purchase_receipts WHERE code = 'PN-DEMO-T8';
