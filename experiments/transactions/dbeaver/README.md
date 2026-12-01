# Demo Transaction bằng DBeaver và mongosh · D

Bộ kịch bản để trình diễn tay chủ đề Transaction trên hai hệ, cùng nghiệp vụ UC04, UC07, UC08 của PartStock.
MySQL chạy trên DBeaver với hai tab là hai phiên. MongoDB chạy transaction bằng mongosh trong terminal.
Hướng dẫn demo tổng hợp (cả script tự động và DBeaver/mongosh) ở [DEMO.md](../DEMO.md); lab tự động 10 ca vẫn ở [thư mục cha](../README.md).

## Thư mục

```text
dbeaver/
├── demo/                              ← chỉ mở các file này khi demo, theo số thứ tự
│   ├── 0-B-quan-sat.sql               tab B, mở suốt buổi
│   ├── 1-T0-kiem-tra.sql              tab A, chỉ chạy câu đầu
│   ├── 2-T1-uc04-xac-nhan-nhap.sql    tab A
│   ├── 3-T4-loi-giua-transaction.sql  tab A
│   ├── 4-T4-loi-giua-transaction.js   mongosh, dán khối 0 tới 3
│   └── 5-T5-uc08-huy-don.sql          tab A, chỉ khi còn giờ
├── du-phong/                          các ca không demo, mở khi cô hỏi (T2, T3, T6, T7, T8, T9, MongoDB khác)
├── evidence/                          log thô của lệnh verify
├── lab.cjs                            reset và verify, chạy trong PowerShell
└── mongodb-reset.js                   lab.cjs dùng khi reset, không mở khi demo
```

## Thứ tự demo và kết quả đúng

Chạy nối tiếp sau **một lần reset**, không reset giữa các ca. Các con số dưới đây lấy từ lượt 1 của `verify`
ngày 30/11/2026, chạy đúng các file và thứ tự này.

| # | File | Kết quả đúng | Phút |
|---|---|---|---|
| 1 | `1-T0` câu đầu ở tab A, câu 1 của `0-B` ở tab B | Hai `phien` khác nhau, `autocommit` 1, `isolation` REPEATABLE-READ, `flush_log_at_commit` 1 | 0,25 |
| 2 | `2-T1` | Trước COMMIT: tab A thấy `CONFIRMED`, RAM-KIN-08 10, SSD-KIN-500 11, sổ 9 dòng; tab B vẫn thấy `DRAFT`, 8 và 8, 7 dòng. Sau COMMIT tab B thấy 10, 11, 9 dòng, I2 rỗng | 2 |
| 3 | `3-T4` | Tab B trước: `DRAFT`, RAM-KIN-08 10, SSD-SAM-1000 4. Câu trừ 5 báo **lỗi 3819** `chk_inventory_quantity`. Ngay sau lỗi tab A vẫn thấy `CONFIRMED`, RAM-KIN-08 **9**, 1 dòng SALE; tab B thấy `DRAFT`, 10. Sau ROLLBACK: `DRAFT`, 10, 0 dòng sổ | 1 |
| 4 | `4-T4` khối 0 tới 3 | `Truoc: ton {"RAM-KIN-08":8,"SSD-SAM-1000":4}`, trong transaction 7. Lệnh trừ báo **code 121**. Đọc tiếp và commit đều bị từ chối với **code 251 NoSuchTransaction**. Sau đó đơn `DRAFT`, tồn 8 và 4, hai dòng `DAT` | 1 |
| 5 | `5-T5` (nếu còn giờ) | Trước COMMIT tab B thấy `CONFIRMED`, RAM-KIN-08 10. Sau COMMIT `CANCELLED`, 12, sổ có SALE −2 và SALE_CANCEL +2. Hủy lần 2 cập nhật **0 dòng** | 1 |

MongoDB và MySQL là hai hệ riêng, nên T1 trên MySQL không làm đổi tồn bên MongoDB. Vì vậy ở bước 4, RAM-KIN-08 bên MongoDB vẫn là 8.

## Ba quy tắc khi chạy

1. **Câu có `-- [lỗi N]` luôn chạy riêng bằng Ctrl+Enter.** Các câu khác có thể bôi đen cả khối rồi Alt+X.
2. **Có gì sai thì chạy `ROLLBACK;` trước.** Trong MySQL, `START TRANSACTION` khi đang có transaction mở sẽ ngầm
   COMMIT transaction đó. Các file trong `demo/` đã đặt sẵn `ROLLBACK;` ngay trước mỗi `START TRANSACTION` (không có
   transaction thì câu này không làm gì), nên chạy lại một khối từ đầu là an toàn.
3. **Lỡ Disconnect hoặc mở lại tab thì chạy lại khối đang làm từ câu đầu.** Biến `@` mất khi kết nối lại. Mỗi khối
   `### A` trong `demo/` tự gán lại biến nó cần, tìm theo mã chứng từ.

Nếu dữ liệu đã lệch (ví dụ tồn khác bảng trên), Disconnect, chạy `reset`, rồi làm lại từ T0.

## Chuẩn bị (làm một lần trước buổi demo)

1. Bật Docker Desktop, rồi bật hai dịch vụ lab:
   `docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-lab mongo-lab`.
2. Tạo dữ liệu demo sạch từ gốc repo. Trước khi chạy, Disconnect DBeaver hoặc ROLLBACK ở mọi tab, nếu không lệnh sẽ
   chờ khóa rồi báo lỗi:

   ```powershell
   node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset
   ```

   Lệnh dùng root của `mysql-lab` để xóa và tạo lại đúng database `partstock_txdemo`, áp migration 001–004 và seed 001–003,
   rồi cấp `SELECT, INSERT, UPDATE, DELETE` trên database này cho `partstock_lab`. Lệnh dừng nếu server có tài khoản app,
   nên không chạy được trên `mysql-app`. Phía MongoDB, lệnh chỉ xóa và tạo lại collection `txdemo_*` trong `partstock_lab`.
3. Trên DBeaver, connection MySQL tới `127.0.0.1:3308`, database `partstock_txdemo`, user `partstock_lab`
   (mật khẩu `LAB_MYSQL_PASSWORD` trong `.env.docker`).
4. Cấu hình DBeaver:

   | Mục | Đặt | Lý do |
   |---|---|---|
   | Connection type của `mysql-app` | Production | Màu đỏ, hỏi xác nhận trước khi chạy SQL. Không mở khi demo |
   | Connection type của connection demo | Test | Auto-commit bật, Smart commit tắt |
   | Preferences → Editors → SQL Editor → *Open separate connection for each editor* | Bật | Hai tab là hai phiên thật |
   | Toolbar của cả hai tab | Auto-commit | Tab A mở và kết thúc transaction bằng SQL. Tab B luôn đọc bản mới nhất đã commit |
   | SQL Editor → SQL Processing → *Invalidate connection before execute* | Tắt | Nếu bật, DBeaver kết nối lại trước mỗi lần chạy, làm mất transaction và biến `@` |
   | SQL Processing → Scripts → Error handling | Stop + rollback (mặc định) | Alt+X dừng ngay khi có lỗi bất ngờ. Câu lỗi cố ý luôn chạy riêng bằng Ctrl+Enter |

5. Mở file bằng File → Open File từ thư mục `demo/`, rồi chọn connection và database `partstock_txdemo` trên thanh
   công cụ của editor. Tab B mở `0-B-quan-sat.sql`. Kéo tab B sang nửa phải màn hình để thấy hai tab cùng lúc.
   Tab đang mở file ở đường dẫn cũ (`mysql/`, `mongodb/`) phải đóng và mở lại từ `demo/`.
6. Mở mongosh trong một cửa sổ PowerShell ở gốc repo. Lệnh lấy mật khẩu từ biến môi trường của container nên không
   phải nhập. Dán mật khẩu vào dấu nhắc `Enter password` dễ bị terminal chèn thêm ký tự điều khiển và báo
   `Prohibited character`. Lệnh dùng nháy đơn kép (`''`) thay cho nháy kép vì PowerShell 5.1 làm hỏng nháy kép lồng nhau:

   ```powershell
   docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab sh -c 'mongosh ''mongodb://127.0.0.1:27017/partstock_lab?replicaSet=rs0&directConnection=true'' --authenticationDatabase partstock_lab --username partstock_lab --password $MONGO_LAB_PASSWORD'
   ```

## Cách đọc file kịch bản

- File `.sql`: dòng `-- ### A: ...` là khối chạy ở tab A, `-- ### B: ...` là khối xem ở tab B. Ở tab B có thể chạy câu
  trong file hoặc câu tương ứng của `0-B-quan-sat.sql` (câu 2 tồn, câu 3 chứng từ, câu 4 sổ, câu 6 I2).
- `-- [lỗi N]` đứng ngay trước câu sẽ báo lỗi MySQL N, là lỗi cố ý. `-- [0 dòng]` đứng trước câu chạy được nhưng
  không cập nhật dòng nào.
- File `.js`: copy từng khối `// ---- Khối N ----` dán vào mongosh rồi Enter. Khối 0 chỉ định nghĩa hàm. Dòng `DAT` là
  đúng như mong đợi, `SAI` là khác.

## Ảnh cần chụp khi demo

Lưu vào `evidence/` với tên `<hệ>-<ca>-<bước>.png`, ghi số phiên bản DBeaver (Help → About) vào báo cáo.

1. T0: hai tab với hai `CONNECTION_ID` khác nhau.
2. T1: tab A thấy `CONFIRMED`, 10 và 11 trong khi tab B vẫn thấy `DRAFT`, 8 và 8. Ảnh thứ hai sau COMMIT.
3. T4 MySQL: thông báo lỗi 3819 và lưới kết quả ngay sau đó (đơn `CONFIRMED`, RAM-KIN-08 9).
4. T4 MongoDB: dòng lỗi 121, rồi hai dòng lỗi 251 `NoSuchTransaction`.
5. T5 (nếu demo): tồn 12 sau COMMIT và câu hủy lần 2 cập nhật 0 dòng.

## Kiểm chứng bằng máy

```powershell
node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs verify
```

Lệnh chạy hai lượt, mỗi lượt bắt đầu bằng một lần reset. Lượt 1 chạy các file trong `demo/` đúng thứ tự trình bày.
Lượt 2 chạy mọi ca theo thứ tự đã dùng cho kết quả trong báo cáo (bảng `DEMO_*` và `*_ORDER` trong [lab.cjs](lab.cjs)).
MySQL dùng hai kết nối user lab như hai tab DBeaver, gửi từng câu một. Lỗi ở câu có `[lỗi N]` thì ghi lại và chạy tiếp,
giống Ctrl+Enter. MongoDB chạy từng file bằng mongosh trong container. Lệnh báo FAIL nếu một câu lỗi khác đánh dấu,
câu `[0 dòng]` cập nhật dòng, hoặc mongosh in dòng `SAI`. Log thô ghi vào `evidence/<ngày>-mysql.txt` và
`evidence/<ngày>-mongodb.txt` (chạy lại trong cùng ngày thì ghi đè), rồi lab được reset lại. Đây là kiểm tra script,
không thay ảnh chụp thao tác trên DBeaver. Lệnh reset lab, nên Disconnect DBeaver trước khi chạy.

## Kết quả

Ngày 30/11/2026, sau khi sắp lại thư mục và sửa các file `demo/`, `verify` báo PASS cả hai lượt. Log:
[MySQL](evidence/2026-11-30-mysql.txt) · [MongoDB](evidence/2026-11-30-mongodb.txt). Số liệu lượt 1 ở bảng
[Thứ tự demo](#thứ-tự-demo-và-kết-quả-đúng).

Bảng dưới là lượt ngày 27/11/2026, trước khi sắp lại thư mục, cùng thứ tự với lượt 2 hiện nay. `verify` báo PASS trên
MySQL 8.4.13 (InnoDB, `REPEATABLE-READ`, `innodb_flush_log_at_trx_commit = 1`) và MongoDB 8.0.34 (rs0 một node), máy
Windows 11 của D. Log: [MySQL](evidence/2026-11-27-mysql.txt) · [MongoDB](evidence/2026-11-27-mongodb.txt).
Chạy nối tiếp sau một lần reset (T2 trước T3, T7 và T8 trước T6).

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

Trong buổi tập ngày 30/11 trên DBeaver có hai sự cố, đọc lại qua `performance_schema` của mysql-lab:

- Chạy lại khối tạo đơn của T4 thì câu INSERT bị trùng mã, `LAST_INSERT_ID()` giữ giá trị cũ nên `@order` trỏ sai
  và câu xác nhận đơn cập nhật 0 dòng.
- Sau đó dữ liệu đã commit có RAM-KIN-08 bị trừ 1 mà không có dòng sổ, I2 sai cho tới khi reset. Nhiều khả năng một
  `START TRANSACTION` được chạy khi transaction trước chưa ROLLBACK, nên MySQL ngầm COMMIT phần dở dang.

Đây là lý do các file `demo/` tra biến theo mã chứng từ thay vì `LAST_INSERT_ID()` và có `ROLLBACK;` trước mỗi
`START TRANSACTION`.

## Giới hạn

- Lượt chạy trên là kiểm tra bằng máy qua mysql2 và mongosh, cùng các câu lệnh sẽ gõ trên DBeaver. Ảnh chụp thao tác
  trên DBeaver chưa có. Chưa có thành viên khác chạy lại.
- Các file trong `du-phong/` giữ nguyên như lượt 27/11: chưa có `ROLLBACK;` trước `START TRANSACTION` và vài file còn dùng
  `LAST_INSERT_ID()`. Chạy chúng từ đầu, mỗi khối một lần, sau reset.
- Dán khối vào mongosh chưa được kiểm bằng máy. `verify` chạy cả file bằng `mongosh --file`.
- MongoDB một node, không kiểm chứng failover. Không đo hiệu năng. T7 chỉ là client mất kết nối, không phải sập server.
- Model MongoDB ở đây có thêm `txdemo_products`, `txdemo_purchase_receipts` và validator so với lab tự động. Đây là mở
  rộng cho demo, không phải model ứng dụng.
