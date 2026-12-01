-- =============================================================================
-- T6. Đối chứng: cùng lỗi ràng buộc như T4 nhưng không dùng transaction
-- Mục tiêu:
--   - Minh họa hậu quả khi mỗi câu lệnh tự commit ở chế độ autocommit = 1:
--     câu lệnh cuối lỗi (3819) nhưng các thay đổi trước đó đã được ghi vĩnh viễn.
--   - Kiểm chứng bất biến I2 (tồn kho lệch tổng sổ) và I4 (đơn CONFIRMED thiếu SALE) bị vi phạm.
-- Dữ liệu đầu vào:
--   - Đơn DB-DEMO-T6: 1 x RAM-KIN-08 và 5 x SSD-SAM-1000 (tồn chỉ còn 4).
-- Lưu ý:
--   - Chạy cuối cùng trong buổi trình diễn (tab A để Auto-commit, không mở START TRANSACTION).
--   - Sau khi quan sát và đối chiếu kết quả, chạy `lab.cjs reset` để khôi phục dữ liệu sạch.
-- =============================================================================

-- ### A: xác nhận phiên A đang ở chế độ autocommit = 1
SELECT @@autocommit AS phai_bang_1;

-- ### A: tạo đơn nháp DB-DEMO-T6 (1 x RAM-KIN-08, 5 x SSD-SAM-1000)
SET @ram8 = (SELECT id FROM products WHERE sku = 'RAM-KIN-08');
SET @ssd1000 = (SELECT id FROM products WHERE sku = 'SSD-SAM-1000');
INSERT INTO sales_orders (code, note) VALUES ('DB-DEMO-T6', 'Demo T6');
SET @order = (SELECT id FROM sales_orders WHERE code = 'DB-DEMO-T6');
INSERT INTO sales_order_lines (order_id, product_id, quantity, unit_price)
VALUES (@order, @ram8, 1, 420000), (@order, @ssd1000, 5, 1990000);

-- ### A: thực thi các bước xác nhận khi không bọc transaction (mỗi câu tự commit)
SET @now = CONVERT_TZ(UTC_TIMESTAMP(3), '+00:00', '+07:00');
UPDATE sales_orders SET status = 'CONFIRMED', confirmed_at = @now WHERE id = @order AND status = 'DRAFT';
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = @ram8 AND quantity_on_hand >= 1;
-- [lỗi 3819]
UPDATE inventory SET quantity_on_hand = quantity_on_hand - 5 WHERE product_id = @ssd1000;

-- ### B: kết quả nửa vời — đơn đã CONFIRMED, RAM-KIN-08 đã giảm 1 nhưng chưa có dòng SALE
SELECT code, status FROM sales_orders WHERE code = 'DB-DEMO-T6';
SELECT p.sku, i.quantity_on_hand FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.sku IN ('RAM-KIN-08', 'SSD-SAM-1000') ORDER BY p.sku;

-- ### B: kiểm tra I2 — trả về RAM-KIN-08 do tồn kho lệch tổng sổ biến động 1 đơn vị
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;

-- ### B: kiểm tra I4 — trả về 2 dòng của DB-DEMO-T6 (đơn CONFIRMED nhưng thiếu biến động SALE)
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
