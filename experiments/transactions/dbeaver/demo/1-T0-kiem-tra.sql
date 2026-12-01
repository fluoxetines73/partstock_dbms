-- =============================================================================
-- T0. Kiểm tra môi trường lab, hai phiên độc lập và các bất biến ban đầu (chỉ đọc)
-- Mục tiêu:
--   - Xác nhận đúng database partstock_txdemo trên MySQL 8.4 (InnoDB).
--   - Xác nhận phiên A và phiên B có CONNECTION_ID khác nhau, autocommit = 1,
--     mức cô lập REPEATABLE-READ và innodb_flush_log_at_trx_commit = 1.
--   - Kiểm tra dữ liệu khởi tạo sau reset thỏa mãn các bất biến I1, I2, I3, I4.
-- Quy ước đánh dấu trong bộ kịch bản:
--   - "-- ### A" / "-- ### B": khối lệnh chạy trên phiên A / phiên B.
--   - "-- [lỗi N]": câu lệnh cố ý vi phạm ràng buộc và trả về mã lỗi MySQL N.
--   - "-- [0 dòng]": câu lệnh hợp lệ nhưng không cập nhật dòng nào.
-- =============================================================================

-- ### A: thông tin cấu hình và mã kết nối của phiên A
SELECT DATABASE() AS db, CURRENT_USER() AS user_name, CONNECTION_ID() AS phien,
       VERSION() AS version, @@autocommit AS autocommit,
       @@transaction_isolation AS isolation, @@innodb_flush_log_at_trx_commit AS flush_log_at_commit;

-- ### B: thông tin phiên B (CONNECTION_ID phải khác phiên A, autocommit = 1)
SELECT DATABASE() AS db, CONNECTION_ID() AS phien, @@autocommit AS autocommit;

-- ### B: tồn kho khởi tạo sau reset (8, 5, 8, 4 và 0 cho sản phẩm ngừng kinh doanh)
SELECT p.sku, p.status, i.quantity_on_hand
FROM inventory i JOIN products p ON p.id = i.product_id
ORDER BY p.sku;

-- ### B: kiểm tra bất biến I1 — tồn kho không âm (tập rỗng là đạt)
SELECT p.sku, i.quantity_on_hand
FROM inventory i JOIN products p ON p.id = i.product_id
WHERE i.quantity_on_hand < 0;

-- ### B: kiểm tra bất biến I2 — tồn kho bằng tổng sổ biến động (tập rỗng là đạt)
SELECT p.sku, i.quantity_on_hand, COALESCE(SUM(m.quantity_delta), 0) AS tong_bien_dong
FROM inventory i
JOIN products p ON p.id = i.product_id
LEFT JOIN stock_movements m ON m.product_id = i.product_id
GROUP BY p.sku, i.quantity_on_hand
HAVING i.quantity_on_hand <> tong_bien_dong;

-- ### B: kiểm tra bất biến I3 — dòng phiếu nhập CONFIRMED có đúng 1 IMPORT, DRAFT có 0 (tập rỗng là đạt)
SELECT r.code, r.status, p.sku, COALESCE(SUM(m.movement_type = 'IMPORT'), 0) AS so_import
FROM purchase_receipt_lines l
JOIN purchase_receipts r ON r.id = l.receipt_id
JOIN products p ON p.id = l.product_id
LEFT JOIN stock_movements m ON m.purchase_receipt_line_id = l.id
GROUP BY l.id, r.code, r.status, p.sku
HAVING NOT ((r.status = 'DRAFT' AND so_import = 0) OR (r.status = 'CONFIRMED' AND so_import = 1));

-- ### B: kiểm tra bất biến I4 — số biến động của dòng đơn bán khớp trạng thái đơn (tập rỗng là đạt)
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
