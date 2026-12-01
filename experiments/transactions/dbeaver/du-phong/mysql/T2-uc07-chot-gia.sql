-- T2. UC07: xác nhận đơn bán và chốt giá trong cùng transaction (bất biến I6).
-- Đơn nháp có sẵn trong seed: DB-20261110-000003, 1 x RAM-KIN-16, giá tạm 790000.
-- Giá bán đổi lên 800000 trước khi xác nhận, nên dòng đơn chốt 800000.
-- Sau đó giá đổi tiếp lên 850000, dòng đơn đã xác nhận vẫn giữ 800000.

-- ### A: đổi giá bán trước khi xác nhận (autocommit, một câu)
UPDATE products SET selling_price = 800000 WHERE sku = 'RAM-KIN-16';

-- ### B: đơn nháp vẫn giữ giá tạm 790000
SELECT o.code, o.status, p.sku, l.unit_price AS gia_dong, p.selling_price AS gia_hien_hanh
FROM sales_order_lines l JOIN sales_orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id
WHERE o.code = 'DB-20261110-000003';

-- ### A: xác nhận đơn trong một transaction và chốt giá
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-20261110-000003');
SET @ram16 = (SELECT id FROM products WHERE sku = 'RAM-KIN-16');
SET @line = (SELECT id FROM sales_order_lines WHERE order_id = @order AND product_id = @ram16);
START TRANSACTION;
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram16 AND quantity_on_hand >= 1;
SET @after = (SELECT quantity_on_hand FROM inventory WHERE product_id = @ram16);
INSERT INTO stock_movements (product_id, movement_type, quantity_delta, quantity_after, sales_order_line_id, occurred_at)
VALUES (@ram16, 'SALE', -1, @after, @line, @now);
UPDATE sales_order_lines l JOIN products p ON p.id = l.product_id SET l.unit_price = p.selling_price WHERE l.id = @line;
COMMIT;

-- ### A: đổi giá bán sau khi đã bán
UPDATE products SET selling_price = 850000 WHERE sku = 'RAM-KIN-16';

-- ### B: dòng đơn giữ 800000, giá hiện hành là 850000, tồn RAM-KIN-16 giảm 1
SELECT o.code, o.status, p.sku, l.unit_price AS gia_dong, p.selling_price AS gia_hien_hanh, i.quantity_on_hand
FROM sales_order_lines l
JOIN sales_orders o ON o.id = l.order_id
JOIN products p ON p.id = l.product_id
JOIN inventory i ON i.product_id = p.id
WHERE o.code = 'DB-20261110-000003';
