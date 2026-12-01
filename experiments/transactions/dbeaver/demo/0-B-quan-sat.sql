-- =============================================================================
-- Phiên B (tab quan sát). Mở ở tab DBeaver thứ hai với chế độ Auto-commit.
-- Mục tiêu:
--   - Kiểm tra trạng thái đã commit trước, trong và sau mỗi thao tác của phiên A.
--   - Đối chiếu tính cô lập (Isolation) và các bất biến I2, I4 của hệ thống.
-- Kết nối: partstock_txdemo trên mysql-lab (127.0.0.1:3308), user partstock_lab.
-- =============================================================================

-- 1. Thông tin phiên B: CONNECTION_ID phải khác phiên A và autocommit = 1.
SELECT DATABASE() AS db, CONNECTION_ID() AS phien, @@autocommit AS autocommit;

-- 2. Tồn kho hiện tại theo từng mã linh kiện.
SELECT p.sku, p.status, i.quantity_on_hand
FROM inventory i JOIN products p ON p.id = i.product_id
ORDER BY p.sku;

-- 3. Danh sách chứng từ nhập/xuất và trạng thái hiện hành.
SELECT 'NHAP' AS loai, code, status, confirmed_at, NULL AS cancelled_at FROM purchase_receipts
UNION ALL
SELECT 'BAN', code, status, confirmed_at, cancelled_at FROM sales_orders
ORDER BY loai, code;

-- 4. Tổng hợp sổ biến động kho theo từng loại nghiệp vụ.
SELECT movement_type, COUNT(*) AS so_dong, SUM(quantity_delta) AS tong_delta
FROM stock_movements
GROUP BY movement_type
ORDER BY movement_type;

-- 5. Đối chiếu giá chốt trên dòng đơn bán với giá bán hiện hành của sản phẩm (bất biến I6).
SELECT o.code, o.status, p.sku, l.unit_price AS gia_dong, p.selling_price AS gia_hien_hanh
FROM sales_order_lines l
JOIN sales_orders o ON o.id = l.order_id
JOIN products p ON p.id = l.product_id
ORDER BY o.code, p.sku;

-- 6. Kiểm tra bất biến I2: tồn kho phải bằng tổng biến động. Tập kết quả rỗng là đạt.
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;

-- 7. Kiểm tra bất biến I4: số biến động của mỗi dòng đơn phải khớp trạng thái đơn. Tập kết quả rỗng là đạt.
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

-- 8. Danh sách các kết nối đang mở của user partstock_lab.
SHOW PROCESSLIST;
