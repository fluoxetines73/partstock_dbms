-- T6. Đối chứng: cùng điểm lỗi như T4 phần 1 nhưng KHÔNG dùng transaction.
-- Tab phiên A phải đang ở Auto-commit (nút trên toolbar DBeaver), không chạy START TRANSACTION.
-- Mỗi câu tự commit, nên khi câu trừ tồn dòng 2 lỗi thì các câu trước đã được lưu.
-- Chạy ca này cuối cùng. Sau khi chụp kết quả, chạy lại lệnh reset (README).

-- ### A: autocommit phải bằng 1
SELECT @@autocommit AS phai_bang_1;

-- ### A: tạo đơn nháp DB-DEMO-T6 (1 x RAM-KIN-08, 5 x SSD-SAM-1000)
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T6', 'Demo T6');
SET @order = LAST_INSERT_ID();
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price)
VALUES (@order, @ram8, 1, 420000), (@order, @ssd1000, 5, 1990000);

-- ### A: các bước xác nhận, mỗi câu tự commit
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8 AND quantity_on_hand >= 1;
-- [lỗi 3819]
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 5 WHERE product_id = @ssd1000;

-- ### B: đơn đã CONFIRMED, RAM-KIN-08 đã bị trừ nhưng không có dòng SALE nào
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T6';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### B: I2 trả về RAM-KIN-08 (tồn lệch tổng sổ 1 đơn vị)
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;

-- ### B: I4 trả về hai dòng của DB-DEMO-T6 (đơn CONFIRMED nhưng không có SALE)
SELECT o.code, o.status, p.sku,
       COALESCE(SUM(m.movement_type = 'SALE'), 0) AS so_sale,
       COALESCE(SUM(m.movement_type = 'SALE_CANCEL'), 0) AS so_huy
FROM sales_order_lines l
JOIN sales_orders o ON o.id = l.order_id
JOIN products p ON p.id = l.product_id
LEFT JOIN stock_movements m ON m.sales_order_line_id = l.id
GROUP BY l.id, o.code, o.status, p.sku
HAVING NOT ((o.status = 'DRAFT' AND so_sale = 0 AND so_huy = 0)
         OR (o.status = 'CONFIRMED' AND so_sale = 1 AND so_huy = 0)
         OR (o.status = 'CANCELLED' AND so_sale = 1 AND so_huy = 1));
