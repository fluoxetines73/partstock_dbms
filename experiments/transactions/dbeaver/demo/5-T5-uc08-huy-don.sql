-- =============================================================================
-- T5. UC08: hủy đơn bán đã xác nhận và chặn hủy lặp
-- Mục tiêu:
--   - Chứng minh thao tác hủy đơn cập nhật đồng bộ trạng thái đơn, hoàn tồn kho
--     và ghi nhận biến động SALE_CANCEL trong một transaction.
--   - Chứng minh cơ chế chặn hủy lặp ở tầng câu lệnh: điều kiện WHERE status = 'CONFIRMED'
--     khiến lần hủy thứ hai chỉ cập nhật 0 dòng, không hoàn kho lặp.
-- Dữ liệu đầu vào:
--   - Đơn seed có sẵn: DB-20261105-000001 (CONFIRMED, 2 x RAM-KIN-08).
-- =============================================================================

-- ### A: mở transaction hủy đơn DB-20261105-000001 (CHƯA COMMIT)
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-20261105-000001');
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @line = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram8);
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
UPDATE sales_orders SET status = 'CANCELLED', cancelled_at = @now, cancel_reason = 'Khach tra hang (demo T5)'
WHERE id = @order AND status = 'CONFIRMED';
UPDATE inventory SET quantity_on_hand = quantity_on_hand + 2 WHERE product_id = @ram8;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE_CANCEL', 2, @after, @line, @now);

-- ### B: trước COMMIT, phiên B vẫn thấy đơn CONFIRMED và tồn RAM-KIN-08 chưa tăng
SELECT code, status, cancel_reason FROM sales_orders WHERE code = 'DB-20261105-000001';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';

-- ### A: xác nhận hủy đơn
COMMIT;

-- ### B: sau COMMIT, đơn chuyển CANCELLED, tồn tăng 2 và dòng đơn có đủ 1 SALE + 1 SALE_CANCEL
SELECT code, status, cancel_reason FROM sales_orders WHERE code = 'DB-20261105-000001';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
SELECT m.movement_type, m.quantity_delta, m.quantity_after
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-20261105-000001' ORDER BY m.id;

-- ### A: thử hủy lặp lần 2 — điều kiện status = 'CONFIRMED' không khớp nên cập nhật 0 dòng
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-20261105-000001');
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
-- [0 dòng]
UPDATE sales_orders SET status = 'CANCELLED', cancelled_at = @now, cancel_reason = 'Huy lan 2'
WHERE id = @order AND status = 'CONFIRMED';
ROLLBACK;
