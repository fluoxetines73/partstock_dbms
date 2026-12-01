-- T7. Client mất kết nối trước COMMIT. Phiên B ngắt kết nối của phiên A bằng KILL.
-- User partstock_lab được kill kết nối của chính mình, không cần root.
-- Đây là ca client hỏng, không phải phục hồi sau sập server (phần Recovery không làm).

-- ### A: ghi lại số phiên A để dùng ở bước KILL
SELECT CONNECTION_ID() AS phien_A;

-- ### A: tạo đơn nháp DB-DEMO-T7 (1 x RAM-KIN-08)
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
START TRANSACTION;
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T7', 'Demo T7');
SET @order = LAST_INSERT_ID();
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price) VALUES (@order, @ram8, 1, 420000);
COMMIT;
SET @line = (SELECT id FROM sales_order_lines WHERE order_id = @order);

-- ### A: mở transaction xác nhận và KHÔNG commit
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
START TRANSACTION;
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8 AND quantity_on_hand >= 1;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE', -1, @after, @line, @now);
SELECT code, status FROM sales_orders WHERE id = @order;
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';

-- ### B: xem các kết nối rồi ngắt phiên A. Trong DBeaver, thay {{A_CONNECTION_ID}} bằng số phien_A ở trên.
SHOW PROCESSLIST;
KILL CONNECTION {{A_CONNECTION_ID}};

-- ### B: kết nối A không còn nên transaction không thể commit. Server bỏ mọi thay đổi chưa commit.
SHOW PROCESSLIST;
SELECT code, status, confirmed_at FROM sales_orders WHERE code = 'DB-DEMO-T7';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = 'RAM-KIN-08';
SELECT COUNT(*) AS so_bien_dong_cua_don
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-DEMO-T7';
