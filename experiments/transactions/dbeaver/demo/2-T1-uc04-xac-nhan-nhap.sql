-- T1. UC04: xác nhận phiếu nhập trong một transaction rồi COMMIT.
-- Chứng minh: phiếu nháp không đổi tồn. Khi đang xác nhận, phiên B không thấy thay đổi nào.
-- Sau COMMIT, phiên B thấy cùng lúc cả ba phần: trạng thái phiếu, tồn và sổ biến động.
-- Phiếu PN-DEMO-T1: 2 x RAM-KIN-08 và 3 x SSD-KIN-500. Sau reset tồn hai mã là 8 và 8, sổ có 7 dòng.
--
-- Cách chạy an toàn:
--   * Ca này không có câu lỗi cố ý, nên mỗi khối "### A" có thể bôi đen cả khối rồi Alt+X.
--   * Mỗi khối "### A" tự gán lại biến nó cần, tìm theo mã phiếu. Lỡ Disconnect hay mở lại tab
--     thì chạy lại khối đang làm từ câu đầu tiên của khối.
--   * ROLLBACK đứng trước mỗi START TRANSACTION để dọn transaction cũ nếu còn (không có thì không làm gì).
--     Lý do: trong MySQL, START TRANSACTION khi đang có transaction mở sẽ ngầm COMMIT transaction đó.

-- ### A: tạo phiếu nháp (một transaction ngắn, giống API tạo nháp). Chỉ cần chạy một lần sau reset.
SET @supplier = (SELECT id FROM suppliers WHERE name = 'Nha cung cap mau A');
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd500 = (SELECT id FROM products WHERE sku = 'SSD-KIN-500');
ROLLBACK;
START TRANSACTION;
INSERT INTO purchase_receipts (code, supplier_id, note) VALUES ('PN-DEMO-T1', @supplier, 'Demo T1');
SET @receipt = (SELECT id FROM purchase_receipts WHERE code = 'PN-DEMO-T1');
INSERT INTO purchase_receipt_lines (receipt_id, product_id, quantity, unit_cost)
VALUES (@receipt, @ram8, 2, 350000), (@receipt, @ssd500, 3, 800000);
COMMIT;

-- ### B: phiếu là DRAFT, tồn chưa đổi, sổ chưa có dòng mới
SELECT code, status, confirmed_at FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### A: mở transaction xác nhận phiếu. CHƯA commit.
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd500 = (SELECT id FROM products WHERE sku = 'SSD-KIN-500');
SET @receipt = (SELECT id FROM purchase_receipts WHERE code = 'PN-DEMO-T1');
SET @line_ram8 = (SELECT id FROM purchase_receipt_lines WHERE receipt_id = @receipt AND product_id = @ram8);
SET @line_ssd500 = (SELECT id FROM purchase_receipt_lines WHERE receipt_id = @receipt AND product_id = @ssd500);
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
UPDATE purchase_receipts SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @receipt AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand + 2 WHERE product_id = @ram8;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, purchase_receipt_line_id, occurred_at)
VALUES (@ram8, 'IMPORT', 2, @after, @line_ram8, @now);
UPDATE inventory SET quantity_on_hand = quantity_on_hand + 3 WHERE product_id = @ssd500;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ssd500);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, purchase_receipt_line_id, occurred_at)
VALUES (@ssd500, 'IMPORT', 3, @after, @line_ssd500, @now);

-- ### A: phiên A tự thấy thay đổi của mình: CONFIRMED, tồn tăng 2 và 3, sổ thêm 2 dòng
SELECT code, status FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### B: phiên B vẫn thấy dữ liệu cũ vì transaction của A chưa commit
SELECT code, status, confirmed_at FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### A: COMMIT
COMMIT;

-- ### B: sau COMMIT phiên B thấy đủ ba phần, I2 vẫn rỗng
SELECT code, status, confirmed_at FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;
