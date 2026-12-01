-- T4. Lỗi ràng buộc phía server giữa transaction. Đây là điểm so sánh chính với MongoDB.
-- InnoDB chỉ hoàn tác câu bị lỗi. Transaction vẫn mở và các câu trước đó vẫn còn,
-- cho đến khi phiên A tự gửi ROLLBACK. Nếu gửi nhầm COMMIT thì dữ liệu dở dang sẽ được lưu.
-- Đơn DB-DEMO-T4: 1 x RAM-KIN-08 và 5 x SSD-SAM-1000 (chỉ còn 4).
--
-- Cách chạy an toàn:
--   * Câu có "[lỗi 3819]" phải chạy riêng bằng Ctrl+Enter. Các câu khác có thể bôi đen cả khối rồi Alt+X.
--   * Mỗi khối "### A" tự gán lại biến nó cần, tìm theo mã đơn. Lỡ Disconnect hay mở lại tab
--     thì chạy lại khối đang làm từ câu đầu tiên của khối.
--   * ROLLBACK đứng trước mỗi START TRANSACTION để dọn transaction cũ nếu còn (không có thì không làm gì).
--     Lý do: trong MySQL, START TRANSACTION khi đang có transaction mở sẽ ngầm COMMIT transaction đó.

-- ### A: tạo đơn nháp. Chỉ cần chạy một lần sau reset. Báo lỗi trùng mã DB-DEMO-T4 nghĩa là đơn đã có, đi tiếp.
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
ROLLBACK;
START TRANSACTION;
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T4', 'Demo T4');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-DEMO-T4');
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price)
VALUES (@order, @ram8, 1, 420000), (@order, @ssd1000, 5, 1990000);
COMMIT;

-- ### B: đơn DB-DEMO-T4 là DRAFT, có 2 dòng, tồn chưa đổi
SELECT o.code, o.status, COUNT(l.id) AS so_dong_don
FROM sales_orders o LEFT JOIN sales_order_lines l ON l.order_id = o.id
WHERE o.code = 'DB-DEMO-T4' GROUP BY o.code, o.status;
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### A: Phần 1. Dòng 1 thành công, dòng 2 trừ tồn không có điều kiện nên vi phạm CHECK tồn >= 0.
-- Câu UPDATE sales_orders phải báo cập nhật 1 dòng. Bôi đen từ SET @ram8 tới hết câu INSERT rồi Alt+X được.
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-DEMO-T4');
SET @line1 = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram8);
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE', -1, @after, @line1, @now);

-- ### A: câu lỗi. Click vào câu UPDATE bên dưới rồi Ctrl+Enter.
-- [lỗi 3819]
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 5 WHERE product_id = @ssd1000;

-- ### A: ngay sau lỗi, phiên A vẫn thấy đơn CONFIRMED, RAM-KIN-08 đã giảm 1 và 1 dòng SALE
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;
SELECT COUNT(*) AS so_sale_dong_1 FROM stock_movements WHERE sales_order_line_id = @line1;

-- ### B: phiên B vẫn thấy đơn DRAFT và tồn cũ, vì transaction của A chưa kết thúc
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### A: phiên A tự ROLLBACK
ROLLBACK;

-- ### B: sau ROLLBACK không còn dấu vết
SELECT code, status, confirmed_at FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong_cua_don
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-DEMO-T4';

-- =====================================================================================================
-- DỪNG Ở ĐÂY KHI DEMO. Phần 2 bên dưới là dự phòng, chỉ chạy khi cô hỏi về lỗi trùng khóa.
-- =====================================================================================================

-- ### A: Phần 2. Ghi sổ hai lần cho cùng dòng đơn: UNIQUE (movement_type, sales_order_line_id) chặn.
-- Bôi đen từ SET @ram8 tới hết câu INSERT thứ nhất rồi Alt+X được.
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-DEMO-T4');
SET @line1 = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram8);
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
ROLLBACK;
START TRANSACTION;
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE', -1, @after, @line1, @now);

-- ### A: câu lỗi. Click vào câu INSERT bên dưới rồi Ctrl+Enter.
-- [lỗi 1062]
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE', -1, @after, @line1, @now);

-- ### A: cũng như phần 1, transaction vẫn mở và các câu trước vẫn còn
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
SELECT COUNT(*) AS so_sale_dong_1 FROM stock_movements WHERE sales_order_line_id = @line1;
ROLLBACK;

-- ### B: sau ROLLBACK không còn dấu vết
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
