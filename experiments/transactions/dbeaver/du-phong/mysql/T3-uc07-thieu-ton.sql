-- T3. UC07: dòng 2 thiếu tồn nên ROLLBACK cả đơn.
-- Đơn DB-DEMO-T3: 1 x RAM-KIN-08 (đủ hàng) và 5 x SSD-SAM-1000 (chỉ còn 4).
-- Dòng 1 đã bị trừ tồn và ghi sổ bên trong transaction. Sau ROLLBACK, cả hai đều được hoàn lại.

-- ### A: tạo đơn nháp
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
START TRANSACTION;
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T3', 'Demo T3');
SET @order = LAST_INSERT_ID();
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price)
VALUES (@order, @ram8, 1, 420000), (@order, @ssd1000, 5, 1990000);
COMMIT;
SET @line1 = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram8);

-- ### A: bắt đầu xác nhận. Dòng 1 đủ hàng nên trừ tồn và ghi sổ.
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
START TRANSACTION;
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8 AND quantity_on_hand >= 1;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram8);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram8, 'SALE', -1, @after, @line1, @now);
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### B: phiên B chưa thấy gì thay đổi
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T3';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### A: dòng 2 cần 5 nhưng chỉ còn 4. Câu trừ có điều kiện không cập nhật dòng nào, nên ROLLBACK.
-- [0 dòng]
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 5 WHERE product_id = @ssd1000 AND quantity_on_hand >= 5;
ROLLBACK;

-- ### B: đơn vẫn là DRAFT, tồn RAM-KIN-08 như cũ, đơn không có dòng sổ nào
SELECT code, status, confirmed_at FROM sales_orders WHERE code = 'DB-DEMO-T3';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;
SELECT COUNT(*) AS so_bien_dong_cua_don
FROM stock_movements m JOIN sales_order_lines l ON l.id = m.sales_order_line_id JOIN sales_orders o ON o.id = l.order_id
WHERE o.code = 'DB-DEMO-T3';
