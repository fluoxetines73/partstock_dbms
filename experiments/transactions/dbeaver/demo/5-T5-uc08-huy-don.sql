-- T5. UC08: hủy đơn đã xác nhận rồi COMMIT, sau đó thử hủy lặp. Chỉ demo khi còn giờ.
-- Đơn có sẵn trong seed: DB-20261105-000001, CONFIRMED, 2 x RAM-KIN-08.
-- Lớp chặn 1: câu đổi trạng thái có điều kiện status = 'CONFIRMED'.
-- Lớp chặn 2: UNIQUE (movement_type, sales_order_line_id) trên stock_movements.
--
-- Cách chạy an toàn:
--   * Câu có "[lỗi N]" phải chạy riêng bằng Ctrl+Enter. Các câu khác có thể bôi đen cả khối rồi Alt+X.
--   * Mỗi khối "### A" tự gán lại biến nó cần, tìm theo mã đơn. Lỡ Disconnect hay mở lại tab
--     thì chạy lại khối đang làm từ câu đầu tiên của khối.
--   * ROLLBACK đứng trước mỗi START TRANSACTION để dọn transaction cũ nếu còn (không có thì không làm gì).

-- ### A: hủy đơn trong transaction, CHƯA commit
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

-- ### B: chưa commit nên đơn vẫn CONFIRMED và tồn chưa tăng
SELECT code, status, cancel_reason FROM sales_orders WHERE code = 'DB-20261105-000001';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';

-- ### A: COMMIT
COMMIT;

-- ### B: đơn CANCELLED, tồn tăng 2, dòng đơn có đúng 1 SALE và 1 SALE_CANCEL
SELECT code, status, cancel_reason FROM sales_orders WHERE code = 'DB-20261105-000001';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
SELECT m.movement_type, m.quantity_delta, m.quantity_after
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-20261105-000001' ORDER BY m.id;

-- ### A: hủy lần 2. Lớp chặn 1: đơn không còn CONFIRMED nên câu đổi trạng thái không cập nhật dòng nào.
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-20261105-000001');
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
-- [0 dòng]
UPDATE sales_orders SET status = 'CANCELLED', cancelled_at = @now, cancel_reason = 'Huy lan 2'
WHERE id = @order AND status = 'CONFIRMED';
ROLLBACK;

-- =====================================================================================================
-- DỪNG Ở ĐÂY KHI DEMO. Phần dưới là dự phòng, chỉ chạy khi cô hỏi "nếu code bỏ qua lớp chặn 1 thì sao".
-- =====================================================================================================

-- ### A: giả lập code lỗi bỏ qua lớp 1 và cố hoàn kho lần nữa. Lớp chặn 2: UNIQUE từ chối dòng SALE_CANCEL thứ hai.
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-20261105-000001');
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @line = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram8);
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
UPDATE inventory SET quantity_on_hand = quantity_on_hand + 2 WHERE product_id = @ram8;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);

-- ### A: câu lỗi. Click vào câu INSERT bên dưới rồi Ctrl+Enter.
-- [lỗi 1062]
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE_CANCEL', 2, @after, @line, @now);

-- ### A: câu cộng tồn trước đó vẫn còn trong transaction đang mở, phải ROLLBACK
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
ROLLBACK;

-- ### B: tồn chỉ được cộng một lần, sổ vẫn là 1 SALE và 1 SALE_CANCEL
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
SELECT m.movement_type, m.quantity_delta, m.quantity_after
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-20261105-000001' ORDER BY m.id;
