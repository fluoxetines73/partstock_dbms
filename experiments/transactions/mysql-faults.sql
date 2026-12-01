-- =============================================================================
-- Cơ chế chèn lỗi (fault injection) phục vụ lab Transaction tự động (run.cjs)
-- Phạm vi: chỉ được áp dụng trên schema lab dùng một lần (partstock_tx_*), không
-- chỉnh sửa mã nguồn backend/src/sales.ts hay chạm vào database ứng dụng.
-- =============================================================================
CREATE TABLE lab_faults (
    point VARCHAR(40) NOT NULL PRIMARY KEY,
    armed TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

INSERT INTO lab_faults (point) VALUES ('before_stock_update'), ('before_ledger'), ('hang_before_commit');

-- Điểm lỗi 1: sau khi đổi trạng thái đơn bán, trước khi cập nhật bảng inventory.
CREATE TRIGGER lab_fault_inventory BEFORE UPDATE ON inventory FOR EACH ROW
BEGIN
    IF (SELECT armed FROM lab_faults WHERE point = 'before_stock_update') = 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LAB fault: before_stock_update';
    END IF;
END;

-- Điểm lỗi 2: đã trừ tồn kho nhưng chưa kịp ghi sổ stock_movements.
-- Điểm lỗi 3 (hang_before_commit): mọi thao tác ghi đã xong nhưng chưa COMMIT;
-- runner dùng KILL CONNECTION để mô phỏng client mất kết nối.
CREATE TRIGGER lab_fault_ledger BEFORE INSERT ON stock_movements FOR EACH ROW
BEGIN
    IF (SELECT armed FROM lab_faults WHERE point = 'before_ledger') = 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LAB fault: before_ledger';
    END IF;
    IF (SELECT armed FROM lab_faults WHERE point = 'hang_before_commit') = 1 THEN
        DO SLEEP(30);
    END IF;
END;
