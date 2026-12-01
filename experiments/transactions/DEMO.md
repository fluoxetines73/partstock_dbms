# Demo Transaction

**Phụ trách** Phạm Hoàng Nam (D)

## Mục tiêu

Kiểm chứng commit/rollback trên MySQL 8.4 (InnoDB) và MongoDB 8.0 (replica set `rs0`) cho các nghiệp vụ kho của PartStock: UC04 (nhập kho), UC07 (bán hàng) và UC08 (hủy đơn). Dù lỗi xảy ra giữa chừng (lỗi ràng buộc, thiếu tồn, mất kết nối trước khi commit), bộ ba **chứng từ – tồn kho – sổ biến động** phải luôn nhất quán (bất biến I1, I2, I4).

Điểm so sánh trọng tâm giữa hai DBMS là hành vi khi **một câu lệnh lỗi giữa transaction**:
- **MySQL/InnoDB:** chỉ hoàn tác câu lệnh bị lỗi, transaction vẫn mở và các thay đổi trước đó vẫn còn đến khi ứng dụng chủ động gọi `ROLLBACK`.
- **MongoDB:** hủy toàn bộ transaction ngay ở phía server; mọi lệnh đọc tiếp theo và `commitTransaction` trong transaction đó đều bị từ chối với mã lỗi `251 NoSuchTransaction`.

Bài demo gồm hai phần bổ trợ nhau: (1) script tự động `run.cjs` chạy 10 ca đối chiếu trên hai hệ và (2) kịch bản thao tác tay trên DBeaver và `mongosh` trong `dbeaver/demo/`.

## Chuẩn bị

1. Làm theo [hướng dẫn bật lab](../../docs/report/demo-tich-hop.md#bat-database) để khởi động `mysql-lab`, `mongo-lab` và khởi tạo replica set `rs0`. Kiểm tra hai container ở trạng thái `healthy`:

   ```bash
   docker compose --env-file .env.docker -f compose.local.yaml ps mysql-lab mongo-lab
   ```

2. **Cho phần script tự động (`run.cjs`):** máy cần Node.js và đã cài/build `backend`:

   ```bash
   npm ci --prefix backend
   npm run build --prefix backend
   ```

3. **Cho phần thao tác tay (DBeaver + `mongosh`):**
   - Tạo connection MySQL tới `127.0.0.1:3308`, database `partstock_txdemo`, user `partstock_lab` (mật khẩu `LAB_MYSQL_PASSWORD` trong `.env.docker`).
   - Bật *Open separate connection for each editor* để hai tab là hai phiên độc lập; giữ cả hai tab ở chế độ **Auto-commit**; tắt *Invalidate connection before execute* để DBeaver không tự ngắt kết nối làm mất transaction và biến `@`. Xem bảng cấu hình đầy đủ tại [mục Chuẩn bị trong dbeaver/README.md](dbeaver/README.md#chuẩn-bị-làm-một-lần-trước-buổi-demo).

## Lệnh chạy

### Cách 1 — Lab tự động 10 ca (so sánh trực tiếp MySQL và MongoDB)

Từ thư mục gốc repo, chạy một lệnh cho cả hai hệ:

```bash
node --env-file=.env.docker experiments/transactions/run.cjs
```

Script tạo schema dùng một lần `partstock_tx_*` trên `mysql-lab` và các collection `tx_<runId>_*` trên `mongo-lab`, dọn sạch khi chạy xong và không chạm vào database ứng dụng `partstock`. Đầu ra JSON kết thúc với:

```text
"checks_passed": 38
```

### Cách 2 — Trình diễn trực tiếp trên DBeaver và mongosh

1. **Reset dữ liệu demo sạch** (Disconnect các tab DBeaver đang nối vào `partstock_txdemo` trước khi chạy):

   ```bash
   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset
   ```

2. **Mở `mongosh` trong container `mongo-lab`:**

   - **Windows PowerShell:**

     ```powershell
     docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab sh -c 'mongosh ''mongodb://127.0.0.1:27017/partstock_lab?replicaSet=rs0&directConnection=true'' --authenticationDatabase partstock_lab --username partstock_lab --password $MONGO_LAB_PASSWORD'
     ```

   - **Linux / macOS:**

     ```bash
     docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab sh -c 'mongosh "mongodb://127.0.0.1:27017/partstock_lab?replicaSet=rs0&directConnection=true" --authenticationDatabase partstock_lab --username partstock_lab --password "$MONGO_LAB_PASSWORD"'
     ```

3. **Kiểm chứng tự động toàn bộ bộ kịch bản thao tác tay (tùy chọn trước buổi demo):**

   ```bash
   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs verify
   ```

## Trình tự demo trên MySQL và MongoDB

### Phần A — Qua script tự động (`run.cjs`, ~2 phút)

Chạy `node --env-file=.env.docker experiments/transactions/run.cjs` và đi qua các ca tiêu biểu trong kết quả JSON (4 sản phẩm giống seed 003, 6 đơn nháp `O1`–`O6`):

1. **Ca 1 (`O1`, xác nhận thành công):** `CONFIRMED`, tồn `RAM-KIN-08` `8 → 5`, `RAM-KIN-16` `5 → 3`, thêm 2 biến động `SALE`.
2. **Ca 2–3 (`O2`, `O3`, lỗi giữa chừng):** trigger lỗi sau khi đổi trạng thái đơn / sau khi trừ tồn dòng 1 → rollback sạch, toàn bộ trạng thái giữ nguyên như sau ca 1.
3. **Ca 4 (`O4`, thiếu tồn dòng 2):** dòng 1 đủ hàng nhưng dòng 2 thiếu tồn → `INSUFFICIENT_STOCK`, dòng 1 được hoàn nguyên hoàn toàn.
4. **Ca 5 (`O5`, mất kết nối trước `COMMIT`):** MySQL `KILL CONNECTION` phiên đang mở giao dịch; MongoDB kết thúc session trước khi commit → `CONNECTION_LOST`, không để lại dấu vết.
5. **Ca 6–9 (chống lặp & hủy đơn):** xác nhận lặp (`ORDER_NOT_DRAFT`), hủy `O1` (`CANCELLED`, hoàn tồn + 2 `SALE_CANCEL`), hủy lặp (`ORDER_NOT_CANCELLABLE`), xác nhận lại `O2` từng lỗi ở ca 2 (`CONFIRMED`).
6. **Ca 10 (đối chứng không dùng transaction):** cùng điểm lỗi ca 3 nhưng chạy không bọc transaction → `O6` chuyển `CONFIRMED`, tồn `RAM-KIN-16` giảm `5 → 4` nhưng thiếu biến động `SALE`, làm gãy bất biến **I2** và **I4** trên cả hai hệ.

### Phần B — Thao tác tay trên DBeaver và mongosh (`dbeaver/demo/`, ~5–6 phút)

Chạy nối tiếp theo đúng thứ tự sau **một lần reset** (không reset giữa các bước). Mở hai tab DBeaver cạnh nhau: **tab A** thực thi transaction, **tab B** mở `0-B-quan-sat.sql`.

| Thứ tự | File trong `dbeaver/demo/` | Vai trò khi demo |
|---|---|---|
| 0 | [0-B-quan-sat.sql](dbeaver/demo/0-B-quan-sat.sql) | Tab B (Auto-commit), quan sát tồn, chứng từ, sổ biến động và kiểm tra I2/I4 |
| 1 | [1-T0-kiem-tra.sql](dbeaver/demo/1-T0-kiem-tra.sql) | Tab A, chỉ chạy câu đầu để đối chiếu 2 `CONNECTION_ID` khác nhau và cấu hình InnoDB |
| 2 | [2-T1-uc04-xac-nhan-nhap.sql](dbeaver/demo/2-T1-uc04-xac-nhan-nhap.sql) | Tab A, UC04: tạo phiếu nháp `PN-DEMO-T1`, đối chiếu Isolation trước và sau `COMMIT` |
| 3 | [3-T4-loi-giua-transaction.sql](dbeaver/demo/3-T4-loi-giua-transaction.sql) | Tab A, UC07: tạo `DB-DEMO-T4`, gây lỗi 3819 giữa chừng và chứng minh InnoDB giữ transaction mở |
| 4 | [4-T4-loi-giua-transaction.js](dbeaver/demo/4-T4-loi-giua-transaction.js) | `mongosh`, dán lần lượt khối 0 → 3: gây lỗi 121 và quan sát server abort transaction (lỗi 251) |
| 5 | [5-T5-uc08-huy-don.sql](dbeaver/demo/5-T5-uc08-huy-don.sql) | Tab A, UC08: hủy đơn `DB-20261105-000001` và thử hủy lần 2 |
| 6 | [6-T6-doi-chung-autocommit.sql](dbeaver/demo/6-T6-doi-chung-autocommit.sql) | Tab A (Auto-commit, chạy cuối cùng): đối chứng không dùng transaction làm gãy I2 và I4 |

Trình tự thực hiện:

1. **T0 — Kiểm tra hai phiên:** chạy câu đầu của `1-T0-kiem-tra.sql` ở tab A và câu 1 của `0-B-quan-sat.sql` ở tab B. Xác nhận hai `phien` (`CONNECTION_ID`) khác nhau, `autocommit = 1`, `isolation = REPEATABLE-READ`, `flush_log_at_commit = 1`.
2. **T1 — Xác nhận phiếu nhập (UC04, MySQL):**
   - Chạy khối tạo phiếu nháp `PN-DEMO-T1` (`2 × RAM-KIN-08`, `3 × SSD-KIN-500`), sau đó mở transaction xác nhận nhưng **chưa `COMMIT`**.
   - Tab A thấy `CONFIRMED`, tồn `RAM-KIN-08 = 10`, `SSD-KIN-500 = 11`, sổ `9` dòng; tab B vẫn thấy `DRAFT`, tồn `8` và `8`, sổ `7` dòng.
   - Chạy `COMMIT` ở tab A → tab B thấy đồng thời `CONFIRMED`, tồn `10` và `11`, sổ `9` dòng và truy vấn bất biến **I2** trả rỗng.
3. **T4 — Lỗi ràng buộc giữa transaction trên MySQL (UC07):**
   - Tạo đơn `DB-DEMO-T4` (`1 × RAM-KIN-08`, `5 × SSD-SAM-1000` trong khi tồn chỉ có `4`).
   - Mở transaction, cập nhật đơn và trừ tồn dòng 1 (`RAM-KIN-08`), rồi click riêng câu `-- [lỗi 3819]` nhấn **`Ctrl+Enter`**.
   - Server báo **lỗi 3819** (`chk_inventory_quantity`). Truy vấn ngay sau lỗi cho thấy tab A vẫn thấy đơn `CONFIRMED`, `RAM-KIN-08 = 9`, `1` dòng `SALE` (transaction vẫn đang mở); tab B vẫn thấy `DRAFT`, `10`.
   - Chạy `ROLLBACK;` ở tab A → đơn trở về `DRAFT`, tồn về `10`, `0` dòng sổ.
4. **T4 — Lỗi ràng buộc giữa transaction trên MongoDB (`mongosh`):**
   - Dán lần lượt **Khối 0 → Khối 3** của `4-T4-loi-giua-transaction.js` vào `mongosh`. Lưu ý MongoDB độc lập với MySQL nên `RAM-KIN-08` bên MongoDB bắt đầu từ `8`.
   - Lệnh trừ `SSD-SAM-1000` báo **code 121** (`$jsonSchema` validator). Ngay sau đó, cả lệnh đọc tiếp trong transaction lẫn `commitTransaction()` đều bị từ chối với **code 251 `NoSuchTransaction`** (nhãn `TransientTransactionError`).
   - Khối 3 kiểm tra lại đơn vẫn `DRAFT`, tồn `8` và `4`, in hai dòng `DAT`.
5. **T5 — Hủy đơn và chặn hủy lặp (UC08):**
   - Hủy đơn `DB-20261105-000001` (`CONFIRMED`, `2 × RAM-KIN-08`) trong transaction: trước `COMMIT`, tab B vẫn thấy `CONFIRMED`, tồn `10`; sau `COMMIT`, đơn thành `CANCELLED`, tồn tăng lên `12`, sổ có `SALE -2` và `SALE_CANCEL +2`.
   - Chạy khối hủy lần 2 (`WHERE id = @order AND status = 'CONFIRMED'`) → cập nhật **0 dòng**.
6. **T6 — Đối chứng không dùng transaction (chạy cuối cùng):**
   - Giữ tab A ở chế độ `autocommit = 1` (không dùng `START TRANSACTION`) và chạy `6-T6-doi-chung-autocommit.sql` cho đơn `DB-DEMO-T6`.
   - Khi câu trừ `SSD-SAM-1000` báo **lỗi 3819**, các câu trước đó đã tự commit: đơn thành `CONFIRMED`, tồn `RAM-KIN-08` giảm từ `12` xuống `11` nhưng thiếu biến động `SALE`, làm truy vấn **I2** (trả `RAM-KIN-08`, 11 vs tổng sổ 12) và **I4** (trả 2 dòng của `DB-DEMO-T6`) đều bị vi phạm.
   - Chạy lại `node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset` sau khi kết thúc để trả dữ liệu về trạng thái sạch.

**Quy tắc an toàn khi chạy DBeaver:**
- Câu có `-- [lỗi N]` luôn chạy riêng bằng **`Ctrl+Enter`**; các khối khác có thể bôi đen rồi **`Alt+X`**.
- Mỗi khối `### A` trong `dbeaver/demo/` đã đặt sẵn `ROLLBACK;` trước `START TRANSACTION` và tự tra biến `@` theo mã chứng từ, nên có thể chạy lại khối đang làm nếu lỡ `Disconnect`.

## Kết quả cần quan sát

| Hạng mục | MySQL 8.4 (InnoDB, `REPEATABLE-READ`) | MongoDB 8.0 (`rs0` một node, `snapshot` / `majority`) |
|---|---|---|
| Lab tự động `run.cjs` ([results-local.json](results-local.json)) | **38/38 kiểm tra đạt** qua 10 ca; ca 1–9 giữ nguyên I1, I2, I4; ca 10 không transaction làm gãy I2 và I4 | Kết quả logic và trạng thái ở cả 10 ca khớp hoàn toàn với MySQL; `attempts = 1` ở các ca `withTransaction` |
| DBeaver & `mongosh` ([log MySQL](dbeaver/evidence/2026-11-30-mysql.txt) · [log MongoDB](dbeaver/evidence/2026-11-30-mongodb.txt)) | Lỗi `3819` ở T4 chỉ rollback câu lệnh lỗi; transaction vẫn mở với thay đổi trước đó cho tới khi `ROLLBACK` | Lỗi `121` ở T4 khiến server **abort luôn transaction**; đọc tiếp và `commitTransaction` bị từ chối với lỗi `251 NoSuchTransaction` |
| Lưu ý phạm vi | Không đo hiệu năng; trigger lỗi ở `run.cjs` chỉ nằm trên schema lab dùng một lần | `rs0` một node (không kiểm chứng failover); ca 5/T7 mô phỏng client ngắt kết nối, chưa kiểm chứng sập server |

[Mã chạy tự động](run.cjs) · [Trigger lỗi MySQL](mysql-faults.sql) · [Kịch bản MongoDB](mongodb.js) · [Kết quả đã lưu](results-local.json) · [Chi tiết DBeaver/mongosh](dbeaver/README.md) · [Báo cáo Transaction](../../docs/report/3-5-transaction.md)
