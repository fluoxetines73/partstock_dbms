-- =============================================================================
-- T4 (MySQL). Lỗi ràng buộc phía server giữa transaction — đối chiếu với MongoDB
-- Mục tiêu:
--   - Minh họa cơ chế xử lý lỗi của InnoDB: khi một câu lệnh vi phạm ràng buộc
--     CHECK (lỗi 3819), InnoDB chỉ hoàn tác riêng câu lệnh lỗi; transaction vẫn
--     mở và các thay đổi trước đó vẫn còn hiệu lực cho đến khi gọi ROLLBACK.
-- Dữ liệu đầu vào:
--   - Đơn DB-DEMO-T4: 1 x RAM-KIN-08 (đủ tồn) và 5 x SSD-SAM-1000 (chỉ còn 4).
-- Lưu ý thực thi:
--   - Chạy riêng câu có đánh dấu "-- [lỗi 3819]" bằng Ctrl+Enter để không kích hoạt
--     chế độ tự rollback script của công cụ SQL.
-- =============================================================================

-- ### A: tạo đơn bán nháp DB-DEMO-T4 (chạy một lần sau reset)
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
ROLLBACK;
START TRANSACTION;
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T4', 'Demo T4');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-DEMO-T4');
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price)
VALUES (@order, @ram8, 1, 420000), (@order, @ssd1000, 5, 1990000);
COMMIT;

-- ### B: đơn DB-DEMO-T4 ở trạng thái DRAFT với 2 dòng, tồn kho chưa đổi
SELECT o.code, o.status, COUNT(l.id) AS so_dong_don
FROM sales_orders o LEFT JOIN sales_order_lines l ON l.order_id = o.id
WHERE o.code = 'DB-DEMO-T4' GROUP BY o.code, o.status;
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### A: mở transaction xác nhận đơn; dòng 1 (RAM-KIN-08) trừ tồn và ghi sổ thành công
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

-- ### A: câu lệnh lỗi — trừ 5 trên SSD-SAM-1000 (chỉ còn 4) vi phạm CHECK chk_inventory_quantity
-- [lỗi 3819]
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 5 WHERE product_id = @ssd1000;

-- ### A: ngay sau lỗi 3819, transaction vẫn mở: phiên A thấy đơn CONFIRMED, RAM-KIN-08 giảm 1 và 1 dòng SALE
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;
SELECT COUNT(*) AS so_sale_dong_1 FROM stock_movements WHERE sales_order_line_id = @line1;

-- ### B: phiên B vẫn thấy đơn DRAFT và tồn cũ do transaction của phiên A chưa kết thúc
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### A: ứng dụng chủ động ROLLBACK toàn bộ transaction
ROLLBACK;

-- ### B: sau ROLLBACK, mọi thay đổi dở dang đều được hoàn nguyên hoàn toàn
SELECT code, status, confirmed_at FROM sales_orders WHERE code = 'DB-DEMO-T4';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong_cua_don
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-DEMO-T4';
