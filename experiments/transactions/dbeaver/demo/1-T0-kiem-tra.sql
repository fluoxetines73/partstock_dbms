-- T0. Kiểm tra đích, hai phiên và bất biến ban đầu. Chỉ đọc.
-- Khi demo chỉ cần câu đầu ở tab A và câu 1 của 0-B-quan-sat.sql ở tab B. Các câu còn lại để tự kiểm trước giờ demo.
-- Quy ước cho mọi file T*.sql:
--   "### A" là bước chạy ở tab phiên A, "### B" là bước chạy ở tab phiên B (có thể dùng 0-B-quan-sat.sql).
--   Chạy từng câu bằng Ctrl+Enter, theo đúng thứ tự trong file.
--   "[lỗi N]" đứng trước câu nào thì câu đó sẽ báo lỗi MySQL N. Đây là lỗi cố ý.
--   "[0 dòng]" đứng trước câu nào thì câu đó chạy được nhưng không cập nhật dòng nào.

-- ### A: thông tin phiên A
SELECT DATABASE() AS db, CURRENT_USER() AS user_name, CONNECTION_ID() AS phien,
       VERSION() AS version, @@autocommit AS autocommit,
       @@transaction_isolation AS isolation, @@innodb_flush_log_at_trx_commit AS flush_log_at_commit;

-- ### B: CONNECTION_ID phải khác phiên A, autocommit phải bằng 1
SELECT DATABASE() AS db, CONNECTION_ID() AS phien, @@autocommit AS autocommit;

-- ### B: tồn kho sau reset là 8, 5, 8, 4 và 0 (SSD-SAM-500 đã ngừng kinh doanh)
SELECT p.sku, p.status, i.quantity_on_hand
FROM inventory i JOIN products p ON p.id = i.product_id
ORDER BY p.sku;

-- ### B: I1, tồn không âm. Rỗng là đúng.
SELECT p.sku, i.quantity_on_hand
FROM inventory i JOIN products p ON p.id = i.product_id
WHERE i.quantity_on_hand < 0;

-- ### B: I2, tồn bằng tổng sổ biến động. Rỗng là đúng.
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;

-- ### B: I3, dòng phiếu nhập đã xác nhận có đúng một IMPORT, phiếu nháp không có. Rỗng là đúng.
SELECT r.code, r.status, p.sku, COALESCE(SUM(m.movement_type = 'IMPORT'), 0) AS so_import
FROM purchase_receipt_lines l
JOIN purchase_receipts r ON r.id = l.receipt_id
JOIN products p ON p.id = l.product_id
LEFT JOIN stock_movements m ON m.purchase_receipt_line_id = l.id
GROUP BY l.id, r.code, r.status, p.sku
HAVING NOT ((r.status = 'DRAFT' AND so_import = 0) OR (r.status = 'CONFIRMED' AND so_import = 1));

-- ### B: I4, số biến động mỗi dòng đơn khớp trạng thái đơn. Rỗng là đúng.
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
