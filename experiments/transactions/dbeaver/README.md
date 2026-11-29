  # Demo Transaction bằng DBeaver và mongosh · D

Bộ kịch bản để trình diễn tay chủ đề Transaction trên hai hệ, cùng nghiệp vụ UC04, UC07, UC08 của PartStock.
MySQL chạy hoàn toàn trên DBeaver với hai tab là hai phiên. MongoDB chạy transaction bằng mongosh trong terminal,
còn DBeaver mở các collection `txdemo_*` để xem dữ liệu trước, trong và sau. Lab tự động 10 ca vẫn ở
[thư mục cha](../README.md). Bộ này bổ sung phần thao tác nhìn thấy được trên công cụ.

## Chuẩn bị (làm một lần trước buổi demo)

1. Bật hai dịch vụ lab: `docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-lab mongo-lab`.
2. Tạo dữ liệu demo sạch từ gốc repo. Chạy lại lệnh này trước mỗi lượt demo và sau ca T6:

   ```powershell
   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset
   ```

   Lệnh dùng root của `mysql-lab` để xóa và tạo lại đúng database `partstock_txdemo`, áp migration 001–004 và seed 001–003,
   rồi cấp `SELECT, INSERT, UPDATE, DELETE` trên database này cho `partstock_lab`. Lệnh dừng nếu server có tài khoản app,
   nên không chạy được trên `mysql-app`. Phía MongoDB, lệnh chỉ xóa và tạo lại collection `txdemo_*` trong `partstock_lab`.
   Nếu DBeaver còn transaction mở trên `partstock_txdemo`, bấm Rollback trước, nếu không lệnh xóa database sẽ chờ khóa rồi báo lỗi.
3. Trên DBeaver, tạo connection MySQL mới tới `127.0.0.1:3308`, database `partstock_txdemo`, user `partstock_lab`
   (mật khẩu `LAB_MYSQL_PASSWORD` trong `.env.docker`). Connection MongoDB giữ như [hướng dẫn setup](../../../setup-local-docker.md#7-kết-nối-dbeaver).
4. Cấu hình DBeaver:

   | Mục | Đặt | Lý do |
   |---|---|---|
   | Connection type của `mysql-app` | Production | Màu đỏ, hỏi xác nhận trước khi chạy SQL. Không mở tab này khi demo |
   | Connection type của connection demo | Test | Auto-commit bật, Smart commit tắt (mặc định của loại Test) |
   | Preferences → Editors → SQL Editor → *Open separate connection for each editor* | Bật | Hai tab là hai phiên thật. Mở tab bằng SQL Script, không dùng SQL Console |
   | Toolbar của cả hai tab | Auto-commit | Tab A mở và kết thúc transaction bằng SQL. T6 cần autocommit thật |
   | Preferences → Editors → SQL Editor → SQL Processing → *Invalidate connection before execute* | Tắt | Nếu bật, DBeaver kết nối lại trước mỗi lần chạy, làm mất transaction và biến `@` |
   | SQL Processing → Scripts → Error handling | Stop + rollback | Chỉ áp dụng khi chạy cả file bằng Alt+X. Khi demo luôn chạy từng câu bằng Ctrl+Enter |

   Mở tab A bằng file kịch bản `mysql/T*.sql`, tab B bằng [mysql/B-quan-sat.sql](mysql/B-quan-sat.sql). Chạy câu 1 của
   `B-quan-sat.sql` và câu đầu của `T0` để kiểm `CONNECTION_ID()` của hai tab khác nhau và `@@autocommit` bằng 1.
   Connection type Test tự đóng transaction nhàn rỗi sau 900 giây, không ảnh hưởng demo.
5. Mở mongosh trong một cửa sổ PowerShell, nhập `MONGO_LAB_PASSWORD` khi được hỏi:

   ```powershell
   docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab mongosh "mongodb://127.0.0.1:27017/partstock_lab?replicaSet=rs0&directConnection=true" --username partstock_lab --authenticationDatabase partstock_lab --password
   ```

## Cách đọc và chạy file kịch bản

- File `.sql`: dòng `-- ### A: ...` là bước chạy ở tab A, `-- ### B: ...` là bước xem ở tab B. Câu ở bước B có sẵn
  trong file, hoặc dùng câu tương ứng của `B-quan-sat.sql`. Chạy từng câu bằng Ctrl+Enter theo đúng thứ tự.
- `-- [lỗi N]` đứng ngay trước câu sẽ báo lỗi MySQL N. Đây là lỗi cố ý. `-- [0 dòng]` đứng trước câu chạy được nhưng
  không cập nhật dòng nào.
- File `.js`: dán lần lượt từng khối `// ---- Khối N ----` vào mongosh. Dòng `DAT` là đúng như mong đợi, `SAI` là khác.
  Khối 0 định nghĩa hàm dùng chung, phải dán trước. Bấm F5 trên DBeaver ở collection tương ứng để xem song song.
- Transaction MongoDB bị server tự hủy sau 60 giây (`transactionLifetimeLimitSeconds`). Trong T1, dán khối 2 và khối 3
  liền nhau trong khoảng 40 giây, giải thích sau khi commit.

## Kịch bản và thứ tự trình bày

Khoảng 9 phút. Các ca dùng chung dữ liệu và chạy nối tiếp sau một lần reset. Không ca nào làm tăng tồn SSD-SAM-1000,
nên dòng 2 của T3, T4, T6 luôn thiếu hàng.

| Thứ tự | Ca | Hệ | Chứng minh | Phút |
|---|---|---|---|---|
| 1 | T0 [MySQL](mysql/T0-kiem-tra.sql) · [MongoDB](mongodb/T0-kiem-tra.js) | Cả hai | Đúng đích lab, hai phiên khác nhau, I1–I4 rỗng | 0,5 |
| 2 | T1 [MySQL](mysql/T1-uc04-xac-nhan-nhap.sql) · [MongoDB](mongodb/T1-uc04-xac-nhan-nhap.js) | Cả hai | UC04. Trước COMMIT phiên khác không thấy thay đổi. Sau COMMIT thấy cùng lúc trạng thái, tồn và sổ | 2 |
| 3 | T4 [MySQL](mysql/T4-loi-giua-transaction.sql) · [MongoDB](mongodb/T4-loi-giua-transaction.js) | Cả hai | Lỗi ràng buộc giữa transaction. MySQL chỉ hủy câu lỗi, transaction vẫn mở. MongoDB hủy cả transaction | 2 |
| 4 | T5 [MySQL](mysql/T5-uc08-huy-don.sql) | MySQL | UC08. Hủy đơn hoàn tồn một lần, hủy lặp bị chặn ở hai lớp | 1 |
| 5 | T6 [MySQL](mysql/T6-doi-chung-autocommit.sql) | MySQL | Bỏ transaction thì dữ liệu dở dang, I2 và I4 có dòng vi phạm | 0,75 |

Phần còn lại của 9 phút dành cho lý thuyết (khoảng 1,5 phút) và so sánh, kết luận (khoảng 1,25 phút).

Dự phòng hoặc khi giảng viên hỏi: T2 chốt giá (I6), T3 thiếu tồn dòng 2, T7 mất kết nối trước COMMIT, T5 và T6 trên
MongoDB, T8 SAVEPOINT (chỉ MySQL), T9 thao tác một document (chỉ MongoDB). Bản rút gọn 5 phút: T1 MySQL, T4 cả hai hệ,
T6 MySQL, rồi mở log ở mục Kết quả.

## Ảnh cần chụp khi demo

Lưu vào `evidence/` với tên `<hệ>-<ca>-<bước>.png`, ghi số phiên bản DBeaver (Help → About) vào báo cáo.

1. T0: hai tab với hai `CONNECTION_ID` khác nhau, `@@autocommit = 1`. mongosh in `replica set=rs0, primary=true`.
2. T1 MySQL: tab A thấy `CONFIRMED`, tồn 10 và 11, trong khi tab B vẫn thấy `DRAFT`, 8 và 8. Ảnh thứ hai sau COMMIT.
3. T1 MongoDB: dòng "Trong transaction" và "Phien khac thay", kèm DBeaver F5 ở `txdemo_inventory` lúc chưa commit.
4. T4 MySQL: thông báo lỗi 3819 và lưới kết quả ngay sau đó cho thấy đơn `CONFIRMED`, RAM-KIN-08 đã giảm 1.
5. T4 MongoDB: lỗi 121, rồi lỗi 251 `NoSuchTransaction` khi đọc tiếp và khi commit.
6. T5: lỗi 1062 ở lần hoàn kho thứ hai và tồn cuối chỉ tăng 2.
7. T6: lưới I2 và I4 có dòng vi phạm.

## Kiểm chứng bằng máy

```powershell
node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs verify
```

Lệnh reset rồi chạy đúng các file trên theo thứ tự ở bảng `MYSQL_ORDER` và `MONGO_ORDER` trong [lab.cjs](lab.cjs).
MySQL dùng hai kết nối user lab như hai tab DBeaver, gửi từng câu một. Lỗi ở câu có `[lỗi N]` thì ghi lại và chạy tiếp,
giống Ctrl+Enter. MongoDB chạy từng file bằng mongosh trong container. Lệnh báo FAIL nếu một câu lỗi khác đánh dấu,
câu `[0 dòng]` cập nhật dòng, hoặc mongosh in dòng `SAI`. Log thô ghi vào `evidence/<ngày>-mysql.txt` và
`evidence/<ngày>-mongodb.txt`, rồi lab được reset lại. Đây là kiểm tra script, không thay ảnh chụp thao tác trên DBeaver.

## Kết quả lượt chạy ngày 27/11/2026

`verify` báo PASS trên MySQL 8.4.13 (InnoDB, `REPEATABLE-READ`, `innodb_flush_log_at_trx_commit = 1`) và MongoDB 8.0.34
(rs0 một node), máy Windows 11 của D. Log: [MySQL](evidence/2026-11-27-mysql.txt) · [MongoDB](evidence/2026-11-27-mongodb.txt).
Chạy nối tiếp sau một lần reset, theo thứ tự trong `lab.cjs` (T2 trước T3, T7 và T8 trước T6).

| Ca | MySQL | MongoDB |
|---|---|---|
| T1 | Trong transaction tab A thấy RAM-KIN-08 10, SSD-KIN-500 11, sổ 9 dòng. Tab B vẫn thấy 8, 8, 7 dòng, phiếu `DRAFT`. Sau COMMIT tab B thấy 10, 11, 9 dòng, `CONFIRMED` | Giống: trong transaction 10 và 11, phiên khác 8 và 8. Sau commit sổ 9 dòng |
| T2 | Dòng đơn chốt 800000, giá hiện hành 850000, RAM-KIN-16 5 → 4 | Giống |
| T3 | Câu trừ dòng 2 cập nhật 0 dòng. Sau ROLLBACK đơn `DRAFT`, RAM-KIN-08 về 10, 0 dòng sổ | `matchedCount` 0 ở dòng 2, sau abort như MySQL |
| T4 phần 1 | Lỗi 3819 `chk_inventory_quantity`. Ngay sau lỗi tab A vẫn thấy `CONFIRMED`, RAM-KIN-08 9, 1 dòng SALE. Tab B thấy `DRAFT`, 10. Sau ROLLBACK không còn dấu vết | Lỗi 121 (validator). Đọc tiếp trong transaction và commit đều bị từ chối với lỗi 251 `NoSuchTransaction`, nhãn `TransientTransactionError`. Không còn dấu vết |
| T4 phần 2 | Lỗi 1062 `uq_movements_order_line`. Transaction vẫn mở với các câu trước. ROLLBACK xóa hết | Lỗi 11000. Sau đó đọc và commit bị từ chối với lỗi 251 như phần 1 |
| T5 | Hủy đơn: RAM-KIN-08 10 → 12, 1 SALE và 1 SALE_CANCEL. Hủy lần 2 cập nhật 0 dòng. Cố hoàn kho lần nữa bị lỗi 1062, tab A vẫn thấy 14 cho đến khi ROLLBACK. Cuối cùng 12 | Giống: 10 → 12, `matchedCount` 0, lỗi 11000, cuối cùng 12 |
| T6 | Lỗi 3819 ở dòng 2 nhưng đơn đã `CONFIRMED`, RAM-KIN-08 11. I2 trả RAM-KIN-08 (11 so với tổng sổ 12). I4 trả 2 dòng của DB-DEMO-T6 | Giống: lỗi 121, I2 trả RAM-KIN-08 (11 và 12), I4 trả 2 dòng |
| T7 | Tab B `KILL CONNECTION` phiên A. Đơn `DRAFT`, RAM-KIN-08 12, 0 dòng sổ | `endSession` khi chưa commit: đơn `DRAFT`, tồn 12, 0 dòng sổ |
| T8 / T9 | ROLLBACK TO SAVEPOINT giữ dòng 1, bỏ dòng 2. ROLLBACK cuối không để lại phiếu | Một `updateOne` áp dụng cùng lúc ghi chú và dòng nhúng mới |

Khác biệt rút ra ở T4: sau một lệnh lỗi giữa transaction, InnoDB giữ transaction mở với các thay đổi trước đó, ứng dụng
phải tự ROLLBACK. MongoDB hủy luôn transaction ở phía server, mọi lệnh sau đó trong transaction nhận lỗi 251.

## Giới hạn

- Lượt chạy trên là kiểm tra bằng máy qua mysql2 và mongosh, cùng các câu lệnh sẽ gõ trên DBeaver. Thao tác trên DBeaver
  và ảnh chụp chưa có. Chưa có thành viên khác chạy lại.
- MongoDB một node, không kiểm chứng failover. Không đo hiệu năng. T7 chỉ là client mất kết nối, không phải sập server.
- Model MongoDB ở đây có thêm `txdemo_products`, `txdemo_purchase_receipts` và validator so với lab tự động. Đây là mở
  rộng cho demo, không phải model ứng dụng.
