-- =============================================================================
-- T1. UC04: xác nhận phiếu nhập kho trong transaction và COMMIT
-- Mục tiêu:
--   - Chứng minh phiếu nháp (DRAFT) không làm thay đổi tồn kho.
--   - Chứng minh tính cô lập (Isolation): trước khi COMMIT, phiên B không thấy
--     dữ liệu chưa xác nhận của phiên A.
--   - Chứng minh tính nguyên tử (Atomicity): sau COMMIT, phiên B thấy đồng thời
--     cả ba thay đổi (trạng thái phiếu, tồn kho, sổ biến động) và I2 giữ nguyên.
-- Dữ liệu đầu vào:
--   - Phiếu PN-DEMO-T1: 2 x RAM-KIN-08 và 3 x SSD-KIN-500 (tồn đầu đều là 8, sổ 7 dòng).
-- Lưu ý thực thi:
--   - Đặt ROLLBACK trước START TRANSACTION để bảo đảm không có transaction treo
--     từ thao tác trước (tránh COMMIT ngầm trong MySQL).
-- =============================================================================

-- ### A: tạo phiếu nhập nháp PN-DEMO-T1 (chạy một lần sau reset)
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

-- ### B: xác nhận phiếu ở trạng thái DRAFT, tồn kho và sổ biến động chưa đổi
SELECT code, status, confirmed_at FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### A: mở transaction xác nhận phiếu nhập (CHƯA COMMIT)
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

-- ### A: trong transaction, phiên A thấy phiếu CONFIRMED, tồn tăng lên 10 và 11, sổ có 9 dòng
SELECT code, status FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### B: cùng thời điểm, phiên B vẫn thấy DRAFT, tồn 8 và 8, sổ 7 dòng (Isolation)
SELECT code, status, confirmed_at FROM purchase_receipts WHERE code = 'PN-DEMO-T1';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-KIN-500') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong FROM stock_movements;

-- ### A: xác nhận kết thúc transaction
COMMIT;

-- ### B: sau COMMIT, phiên B thấy đồng bộ cả 3 phần (10, 11, 9 dòng) và I2 rỗng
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
