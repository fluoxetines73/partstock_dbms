# 3.5. Transaction · D (Nam)

**Câu hỏi.** Khi xác nhận phiếu nhập, xác nhận đơn bán hoặc hủy đơn bị lỗi giữa chừng, chứng từ, tồn kho và sổ
biến động của PartStock có còn nhất quán không? MySQL và MongoDB bảo đảm điều đó bằng cơ chế nào, và cơ chế nào
phù hợp với ứng dụng?

**Phạm vi.** Chương này trình bày khái niệm transaction, ACID, vòng đời transaction, COMMIT/ROLLBACK và hành vi khi
lỗi xảy ra giữa transaction trên hai hệ. Tranh chấp giữa nhiều phiên cùng lúc thuộc chương 3.6 (E). Giảng viên đã
loại Recovery khỏi phần so sánh, nên cơ chế phục hồi sau sự cố chỉ được nhắc ở mức cần để giải thích Durability.

**Bằng chứng.** [Lab Transaction](../../experiments/transactions/README.md) chạy 10 tình huống trên hai hệ, đạt
38/38 kiểm tra ([JSON](../../experiments/transactions/results-local.json)). Phía MySQL, lab gọi đúng mã xác nhận và hủy
đơn của ứng dụng. [Bộ kiểm thử UC04/07/08](../../backend/tests-db/uc04-07-08.cjs) kiểm tra cùng cơ chế qua HTTP.
[Bộ kịch bản thao tác tay](../../experiments/transactions/dbeaver/README.md) dùng để trình diễn trên DBeaver và mongosh,
kết quả ở mục 3.5.5.

## 3.5.1. Cơ sở lý thuyết

### Transaction và ACID

Transaction là một đơn vị công việc gồm nhiều thao tác đọc và ghi. DBMS xử lý cả đơn vị như một khối: mọi thay đổi
được ghi nhận, hoặc cơ sở dữ liệu trở về như chưa có thao tác nào chạy [1]. Giảng viên nhấn mạnh rằng đơn vị xử lý
của DBMS là transaction, không phải từng câu lệnh. Trong PartStock, "xác nhận đơn bán" là một đơn vị như vậy. Nó
gồm bốn việc: đổi trạng thái đơn, trừ tồn từng dòng, chốt giá dòng và ghi sổ biến động.

| Tính chất | Ý nghĩa | Ví dụ trong PartStock | Bên bảo đảm |
|---|---|---|---|
| Atomicity | Mọi thay đổi được áp dụng, hoặc không thay đổi nào | Đơn hai dòng, dòng 2 thiếu tồn. Dòng 1 vừa bị trừ cũng phải được hoàn lại | DBMS hủy thay đổi khi transaction bị rollback hoặc abort |
| Consistency | Transaction đưa dữ liệu từ trạng thái hợp lệ sang trạng thái hợp lệ | Tồn không âm (I1). Tồn bằng tổng sổ biến động (I2). Số biến động của dòng đơn khớp trạng thái đơn (I4) | Ứng dụng viết transaction đúng nghiệp vụ. DBMS kiểm các ràng buộc khai báo (CHECK, UNIQUE, FK) |
| Isolation | Phiên khác không thấy thay đổi chưa commit | Người đang tra tồn không thấy tồn đã bị trừ của một đơn chưa xác nhận xong | DBMS, bằng MVCC và khóa. Chi tiết thuộc chương 3.6 |
| Durability | Đã commit thì không mất, kể cả khi server sập | Đơn đã xác nhận vẫn còn sau khi server khởi động lại | DBMS, bằng redo log (MySQL) hoặc journal (MongoDB) |

Các bất biến I1–I6 được định nghĩa trong [quy tắc F03 §5](../architecture/f03-quy-tac-chung-tu-kho.md). Theo [1],
Consistency một phần là trách nhiệm của người viết transaction. DBMS chỉ kiểm được những ràng buộc đã khai báo.

### Vòng đời transaction

Theo [1], một transaction đi qua các trạng thái sau:

```text
Active ──câu lệnh cuối chạy xong──▶ Partially committed ──ghi bền vững thành công──▶ Committed
   │                                        │
   └─────────── lỗi ──────▶ Failed ◀─── lỗi ┘
                              │
                     rollback, hủy mọi thay đổi
                              ▼
                           Aborted ──▶ chạy lại thành transaction mới, hoặc dừng hẳn
```

Ánh xạ sang lệnh xác nhận đơn bán:

- Transaction ở trạng thái **Active** từ `START TRANSACTION` (MySQL) hoặc `startTransaction` (MongoDB), trong lúc các
  câu cập nhật đang chạy.
- Câu cập nhật tồn của dòng 2 ảnh hưởng 0 dòng (thiếu hàng). Transaction chuyển sang **Failed**.
- Ứng dụng gửi `ROLLBACK` hoặc `abortTransaction`. Transaction chuyển sang **Aborted**, đơn vẫn là `DRAFT`.
- Chạy lại sau khi hết lỗi là một transaction mới (ca 9 của lab). Nếu không lỗi, `COMMIT` đưa transaction sang
  **Committed**.

## 3.5.2. MySQL 8.4 với InnoDB

**Autocommit và transaction tường minh.** Trong InnoDB, mọi thao tác của người dùng đều nằm trong một transaction.
Mặc định mỗi kết nối bật `autocommit`, nên mỗi câu lệnh là một transaction riêng và được commit ngay nếu không lỗi [2].
Muốn gom nhiều câu, dùng `START TRANSACTION` (hoặc `BEGIN`) rồi kết thúc bằng `COMMIT` hoặc `ROLLBACK`. Cách khác là
`SET autocommit = 0`, khi đó phiên luôn có một transaction đang mở [2][3]. `COMMIT` làm thay đổi thành vĩnh viễn và hiện
ra với phiên khác. `ROLLBACK` hủy mọi thay đổi của transaction hiện tại. Cả hai đều nhả mọi khóa InnoDB mà transaction
đã đặt [2]. Phiên tắt autocommit mà kết thúc khi chưa commit thì MySQL rollback transaction cuối [2].
Một số câu lệnh, chủ yếu là DDL như `CREATE TABLE`, `ALTER TABLE`, tự commit transaction đang mở [4]. Vì vậy không đặt
DDL giữa transaction nghiệp vụ. `CREATE TEMPORARY TABLE` không gây commit ngầm nhưng cũng không rollback được [4]. MySQL còn có `SAVEPOINT` và `ROLLBACK TO SAVEPOINT` để hủy một phần transaction [5].
PartStock không dùng savepoint vì nghiệp vụ luôn chấp nhận hoặc từ chối trọn một chứng từ.

**Lỗi giữa transaction.** Đây là điểm dễ hiểu nhầm nhất. InnoDB không phải lúc nào cũng rollback cả transaction khi
một câu lệnh lỗi [6]:

| Loại lỗi | InnoDB rollback |
|---|---|
| Trùng khóa (UNIQUE/PRIMARY KEY) khi không dùng `IGNORE` | Chỉ câu lệnh lỗi |
| Dòng quá dài, hết dung lượng tablespace | Chỉ câu lệnh lỗi |
| Các lỗi khác, phần lớn do tầng SQL phát hiện | Chỉ câu lệnh lỗi |
| Hết thời gian chờ khóa | Câu đang chờ khóa. Bật `--innodb-rollback-on-timeout` thì rollback cả transaction |
| Deadlock | Cả transaction, ứng dụng cần chạy lại toàn bộ |

Khi chỉ câu lỗi bị rollback, transaction vẫn mở, các câu trước đó vẫn còn hiệu lực và khóa không được nhả [6]. Nếu
ứng dụng bỏ qua lỗi rồi `COMMIT`, các câu trước đó sẽ được lưu, tức là ghi dở dang. Vì vậy ứng dụng phải chủ động
`ROLLBACK` khi gặp lỗi. PartStock làm việc này trong hàm `inTransaction` (mục 3.5.4).

**Cơ chế bên trong.**

- **Undo log** ghi cách hoàn tác thay đổi gần nhất của transaction trên bản ghi. InnoDB dùng undo log khi rollback và
  khi phiên khác cần đọc phiên bản cũ (consistent read) [7]. Đây là lý do phiên khác không thấy tồn đã bị trừ khi
  transaction chưa commit.
- **Redo log** phục vụ Durability. Mặc định `innodb_flush_log_at_trx_commit = 1`: log được ghi và flush xuống đĩa ở mỗi
  lần commit. Tài liệu ghi giá trị này là bắt buộc để tuân thủ ACID đầy đủ. Giá trị 0 hoặc 2 có thể làm mất khoảng
  một giây transaction khi sập [8]. Crash recovery của InnoDB áp dụng trọn hoặc xóa trọn từng transaction [8]. Nhóm
  không kiểm thử phần này vì nó thuộc Recovery.
- **Ràng buộc khai báo** là lớp chặn cuối cho Consistency. MySQL thực thi `CHECK` từ bản 8.0.16 [9]. Migration 003
  dùng `CHECK (quantity_on_hand >= 0)`, CHECK trạng thái–mốc thời gian của đơn và phiếu nhập, CHECK dạng biến động
  `chk_movements_shape`, UNIQUE `(movement_type, dòng chứng từ)` và FK ghép `(dòng, product_id)` từ sổ biến động tới dòng
  chứng từ.
- Mức cô lập mặc định ghi nhận trong lab là `REPEATABLE-READ` [10].

## 3.5.3. MongoDB 8.0

**Atomic trên một document.** Thao tác trên một document luôn atomic, kể cả khi cập nhật mảng nhúng trong document đó.
Tài liệu MongoDB nêu rằng nhúng dữ liệu liên quan vào một document giúp giảm nhu cầu dùng transaction nhiều document [11].

**Transaction nhiều document.** Khi cần atomic trên nhiều document hoặc nhiều collection, MongoDB có transaction ACID.
Các tính chất phụ thuộc read concern và write concern được cấu hình [11]. Điều kiện hạ tầng:

- Transaction chỉ chạy trên replica set hoặc sharded cluster. Server standalone không hỗ trợ. Trang lưu ý triển khai
  production ghi rằng cần replica set nhiều node [12]. Lab dùng replica set `rs0` **một node**. Transaction chạy được
  trên cấu hình này (xem 3.5.5), nhưng không có bản sao dự phòng hay failover.
- Transaction gắn với một session. Mỗi session có tối đa một transaction đang mở. Session kết thúc khi còn transaction
  mở thì transaction bị abort [11].
- Có hai cách viết [13]. **Core API** gọi tường minh `startTransaction`, `commitTransaction`, `abortTransaction`.
  **Callback API** (`withTransaction`) tự commit hoặc abort, và tự thử lại khi gặp lỗi có nhãn `TransientTransactionError`
  (chạy lại cả transaction) hoặc `UnknownTransactionCommitResult` (thử lại lệnh commit). Lab dùng Callback API.
- **Lỗi giữa transaction:** tài liệu ghi rằng thao tác nào trong transaction lỗi thì transaction bị abort và mọi thay đổi
  bị bỏ [12]. Hành vi này khác MySQL, nơi phần lớn lỗi chỉ rollback câu lệnh lỗi.
- **Read/write concern** đặt ở mức transaction. Không được đặt write concern cho từng lệnh bên trong transaction [11][14].
  Lab dùng `readConcern: snapshot` và `writeConcern: majority`. Với tổ hợp này, transaction đọc từ một snapshot dữ liệu
  đã được majority commit [11]. Trên `rs0` một node, majority chỉ là một thành viên. Mặc định
  `writeConcernMajorityJournalDefault = true`, nên ghi `w: majority` chỉ được xác nhận sau khi đã vào journal trên đĩa [14].
- **Giới hạn:** mặc định một transaction phải xong trong dưới một phút (`transactionLifetimeLimitSeconds`). Quá hạn thì
  bị một tiến trình dọn định kỳ abort. Transaction chờ khóa tối đa 5 ms rồi abort
  (`maxTransactionLockRequestTimeoutMillis`) [12]. Một số lệnh không dùng được trong transaction, ví dụ lệnh `count`,
  `listCollections`, `listIndexes` [11]. Lab tạo collection và index trước khi mở transaction.

**Ràng buộc toàn vẹn.** MongoDB không có khóa ngoại hay CHECK liên document như MySQL. Lab thay bằng ba cách: điều kiện
trong bộ lọc (`quantity_on_hand: {$gte: q}`), unique index `{movement_type: 1, line_id: 1}` trên sổ biến động, và logic
ứng dụng. MongoDB có schema validation bằng `$jsonSchema` để kiểm từng document [15], nhưng lab chưa dùng.
Tài liệu cũng lưu ý transaction nhiều document thường tốn hơn ghi một document và không thay cho thiết kế schema
hợp lý [11].

## 3.5.4. Transaction trong ứng dụng PartStock (UC04, UC07, UC08)

Ứng dụng chạy trên MySQL. Mọi thao tác làm đổi kho đều chạy trong hàm `inTransaction` ở
[documents.ts](../../backend/src/documents.ts). Hàm này lấy một kết nối, gọi `beginTransaction()`, chạy công việc rồi
`commit()`. Gặp lỗi bất kỳ, hàm gọi `rollback()` rồi ném lỗi lên. Khi deadlock (mã 1213), InnoDB đã rollback cả
transaction [6], nên hàm chạy lại toàn bộ, tối đa 3 lần.

Xác nhận đơn bán (UC07, [sales.ts](../../backend/src/sales.ts)) là một transaction:

1. `UPDATE sales_orders SET status='CONFIRMED', confirmed_at=… WHERE id=? AND status='DRAFT'`. Ảnh hưởng 0 dòng nghĩa là
   đơn không còn nháp (`ORDER_NOT_DRAFT`).
2. Đọc các dòng đơn kèm sản phẩm. Từ chối đơn rỗng (`EMPTY_DOCUMENT`) hoặc có sản phẩm ngừng kinh doanh
   (`PRODUCT_DISCONTINUED`).
3. Với từng dòng, theo `product_id` tăng dần: `UPDATE inventory SET quantity_on_hand = quantity_on_hand - q WHERE
   product_id = ? AND quantity_on_hand >= q`. Ảnh hưởng 0 dòng nghĩa là thiếu hàng (`INSUFFICIENT_STOCK`). Tiếp theo đọc
   tồn sau cập nhật, ghi `stock_movements` loại `SALE`, rồi chốt `unit_price` của dòng bằng giá bán hiện hành.
4. `COMMIT`. Lỗi ở bất kỳ bước nào dẫn tới `ROLLBACK` toàn bộ.

Xác nhận phiếu nhập (UC04, [purchases.ts](../../backend/src/purchases.ts)) có cùng khung: đổi trạng thái có điều kiện,
cộng tồn và ghi `IMPORT`. Hủy đơn (UC08) đổi trạng thái `CONFIRMED → CANCELLED` có điều kiện, cộng lại tồn từng dòng
và ghi `SALE_CANCEL`. Thao tác hủy chỉ dành cho Quản lý và bắt buộc có lý do.

| Cơ chế | Ngăn lỗi gì | Vị trí |
|---|---|---|
| Một transaction bao trạng thái, tồn và sổ | Ghi dở dang | `inTransaction`, `sales.confirm/cancel`, `purchases.confirm` |
| Đổi trạng thái có điều kiện (`WHERE status = …`) | Xác nhận lặp, hủy lặp | `sales.ts`, `purchases.ts` |
| Trừ tồn có điều kiện (`quantity_on_hand >= q`) | Bán vượt tồn | `moveStock` trong `documents.ts` |
| `CHECK (quantity_on_hand >= 0)`, `CHECK (quantity_after >= 0)` | Tồn âm nếu mã ứng dụng lỗi | migration 003 |
| UNIQUE `(movement_type, sales_order_line_id)` | Hoàn kho lặp, lớp chặn thứ hai | migration 003 |
| FK ghép `(sales_order_line_id, product_id)` | Biến động ghi sai sản phẩm | migration 003 |
| `chk_sales_orders_state` | Trạng thái và mốc thời gian lệch nhau | migration 003 |
| Chạy lại khi deadlock, tối đa 3 lần | Lỗi tạm thời do InnoDB hủy transaction | `inTransaction` |

Bộ kiểm thử ứng dụng [uc04-07-08.cjs](../../backend/tests-db/uc04-07-08.cjs) chạy qua HTTP trên schema dùng một lần của
MySQL lab. Lượt chạy 17/11 ([bàn giao D](../handoffs/d-sprint2.md)) và lượt chạy lại 24/11
([báo cáo tổng hợp](draft-integrated.md#21-tiến-độ-theo-use-case)) đều đạt. Các khẳng định liên quan tới transaction:

- **UC04.** Phiếu nháp không đổi tồn. Xác nhận phiếu 6 × RAM-KIN-08 và 2 × SSD-KIN-500 đưa tồn từ 8 lên 14 và từ 8 lên 10,
  thêm đúng hai biến động `IMPORT`. Xác nhận lại trả `409 RECEIPT_NOT_DRAFT`, tồn giữ nguyên.
- **UC07.** Giá RAM-KIN-08 được đổi sang 430.000 VND trước khi xác nhận. Dòng đơn chốt giá 430.000. Đổi giá tiếp lên
  999.000 không làm đổi dòng đã xác nhận (I6).
- **UC07, rollback.** Đơn gồm 1 × RAM-KIN-16 và 99 × SSD-SAM-1000 (tồn 4) trả `INSUFFICIENT_STOCK`. RAM-KIN-16 giữ tồn 3,
  số biến động không đổi, đơn vẫn `DRAFT`. Dòng 1 đã bị trừ bên trong transaction được hoàn lại.
- **UC08.** Hủy đơn hoàn tồn đúng một lần với hai biến động `SALE_CANCEL`. Hủy lại trả `409 ORDER_NOT_CANCELLABLE`.
  Ca hai yêu cầu hủy cùng lúc thuộc phần đồng thời của chương 3.6.

## 3.5.5. Thực nghiệm trên hai hệ

### Thiết lập

- **Môi trường.** MySQL 8.4.13, InnoDB, `REPEATABLE-READ`. MongoDB 8.0.34, replica set `rs0` một node
  (`mongo-lab:27017`). Docker Compose trên Windows 11, Docker Desktop 29.4.0, 12 CPU, khoảng 7,5 GiB RAM cấp cho engine.
  Lượt lưu trong JSON chạy ngày 17/11/2026 trên máy của D. Báo cáo tổng hợp ghi lượt chạy lại ngày 24/11 từ mã nguồn
  sạch cũng đạt 38 kiểm tra.
- **Dữ liệu.** Hai hệ dùng cùng dữ liệu logic: 4 sản phẩm (RAM-KIN-08 tồn 8, RAM-KIN-16 tồn 5, SSD-KIN-500 tồn 8,
  SSD-SAM-1000 tồn 4, khớp seed 003) và 6 đơn nháp O1–O6.
- **Cô lập với ứng dụng.** MySQL dùng schema dùng một lần `partstock_tx_*` trên `mysql-lab` (cổng 3308). Lab áp
  migration và seed 001–003 rồi xóa schema khi chạy xong. MongoDB dùng collection tiền tố `tx_<runId>_` trong
  `partstock_lab` và xóa chúng khi chạy xong. Database ứng dụng `partstock` không bị chạm.

| Khía cạnh | MySQL | MongoDB |
|---|---|---|
| Mô hình | `sales_orders` + `sales_order_lines`, `inventory`, `stock_movements` theo migration 003 | `orders` nhúng mảng `lines`, `inventory` một document mỗi SKU, `ledger` có unique index `{movement_type, line_id}` |
| Mã chạy | `sales.confirm` và `sales.cancel` của backend, không sửa | Script mongosh [mongodb.js](../../experiments/transactions/mongodb.js) tái hiện cùng các bước |
| Gây lỗi ca 2–3 | Trigger `SIGNAL SQLSTATE '45000'` chỉ có trong schema lab ([mysql-faults.sql](../../experiments/transactions/mysql-faults.sql)). Server báo lỗi câu lệnh, `inTransaction` gửi `ROLLBACK` | Script ném lỗi trong callback, `withTransaction` abort |
| Thiếu tồn ca 4 | `UPDATE` có điều kiện ảnh hưởng 0 dòng, ứng dụng ném lỗi rồi `ROLLBACK` | `matchedCount = 0`, script ném lỗi, transaction bị abort |
| Mất kết nối ca 5 | Trigger `SLEEP` giữ phiên sau khi mọi lệnh ghi đã chạy. Runner `KILL CONNECTION` đúng phiên đó trước `COMMIT` | `endSession` khi transaction còn mở, chưa `commitTransaction` |
| Không transaction ca 10 | Kết nối riêng ở chế độ autocommit, cùng các câu lệnh | Gọi trên database thường, không session |

Sau mỗi ca, runner chụp trạng thái đơn, tồn và số biến động của các đơn lab, rồi kiểm I1, I2, I4. Runner dừng nếu kết
quả hai hệ khác nhau.

### Kết quả

Hai hệ cho cùng kết quả và cùng trạng thái ở cả 10 ca. Cột tồn theo thứ tự RAM-KIN-08 / RAM-KIN-16 / SSD-KIN-500 /
SSD-SAM-1000. Số biến động chỉ tính các dòng của đơn O1–O6.

| Ca | Thao tác | Mã trả về | Tồn sau ca | `SALE` / `SALE_CANCEL` | Trạng thái đơn liên quan | Bất biến |
|---|---|---|---|---|---|---|
| Đầu | | | 8 / 5 / 8 / 4 | 0 / 0 | O1–O6 `DRAFT` | |
| 1 | Xác nhận O1 (3 × RAM-KIN-08, 2 × RAM-KIN-16) | `CONFIRMED` | 5 / 3 / 8 / 4 | 2 / 0 | O1 `CONFIRMED` | Đạt |
| 2 | Xác nhận O2, lỗi sau khi đổi trạng thái, trước khi trừ tồn | `FAULT_INJECTED` | 5 / 3 / 8 / 4 | 2 / 0 | O2 `DRAFT` | Đạt |
| 3 | Xác nhận O3, lỗi sau khi trừ tồn dòng 1, trước khi ghi sổ | `FAULT_INJECTED` | 5 / 3 / 8 / 4 | 2 / 0 | O3 `DRAFT` | Đạt |
| 4 | Xác nhận O4 (1 × RAM-KIN-08, 5 × SSD-SAM-1000), dòng 2 thiếu tồn | `INSUFFICIENT_STOCK` | 5 / 3 / 8 / 4 | 2 / 0 | O4 `DRAFT` | Đạt |
| 5 | Xác nhận O5 (2 × SSD-KIN-500), mất kết nối trước `COMMIT` | `CONNECTION_LOST` | 5 / 3 / 8 / 4 | 2 / 0 | O5 `DRAFT` | Đạt |
| 6 | Xác nhận lại O1 | `ORDER_NOT_DRAFT` | 5 / 3 / 8 / 4 | 2 / 0 | O1 `CONFIRMED` | Đạt |
| 7 | Hủy O1 | `CANCELLED` | 8 / 5 / 8 / 4 | 2 / 2 | O1 `CANCELLED` | Đạt |
| 8 | Hủy lại O1 | `ORDER_NOT_CANCELLABLE` | 8 / 5 / 8 / 4 | 2 / 2 | O1 `CANCELLED` | Đạt |
| 9 | Xác nhận lại O2 sau khi hết lỗi | `CONFIRMED` | 7 / 5 / 8 / 4 | 3 / 2 | O2 `CONFIRMED` | Đạt |
| 10 | Xác nhận O6 (1 × RAM-KIN-16) **không** dùng transaction, cùng điểm lỗi ca 3 | `FAULT_INJECTED` | 7 / 4 / 8 / 4 | 3 / 2 | O6 `CONFIRMED` | I2, I4 sai |

Ở các ca chạy bằng `withTransaction`, callback MongoDB chỉ chạy một lần (`attempts = 1`), không gặp lỗi
`TransientTransactionError`. Runner
ghi nhận 38/38 kiểm tra đạt. Các kiểm tra gồm: mã trả về đúng trên từng hệ, trạng thái hai hệ trùng nhau, ca 2–6 giữ
nguyên trạng thái sau ca 1, I1/I2/I4 đúng ở ca 1–9, và ca 10 vi phạm I2/I4 trên cả hai hệ.

### Phân tích

- **Atomicity (ca 2, 3, 4).** Sau mỗi lần lỗi, trạng thái trùng hoàn toàn với trạng thái sau ca 1. Ca 3 rõ nhất: tồn
  RAM-KIN-08 đã bị trừ bên trong transaction trước khi lỗi xảy ra, và được hoàn lại khi rollback. Ở ca 2–4, rollback do
  ứng dụng kích hoạt (`ROLLBACK` hoặc `withTransaction` abort), còn DBMS thực hiện việc hủy thay đổi. Như mục 3.5.2 đã nêu,
  nếu ứng dụng MySQL không gửi `ROLLBACK` sau lỗi, các câu trước vẫn treo trong transaction. Lab tự động không trình diễn
  tình huống đó. Ca T4 của bộ kịch bản thao tác tay bên dưới trình diễn trực tiếp.
- **Server tự hủy (ca 5).** Đây là ca duy nhất client không gửi lệnh rollback. MySQL hủy transaction của kết nối bị kill.
  MongoDB abort transaction khi session kết thúc. Hai hệ cùng không để lại dấu vết của transaction chưa commit. Ca này
  chỉ nói về client mất kết nối. Phục hồi sau sập DBMS hoặc mất nguồn chưa được kiểm chứng.
- **Không tác động lặp (ca 6, 8).** Câu đổi trạng thái có điều kiện ảnh hưởng 0 dòng/document, nên transaction bị
  từ chối trước khi chạm tồn. UNIQUE trên sổ biến động là lớp chặn thứ hai, nhưng lab không cần tới lớp này.
- **Transaction bị abort không để lại dấu vết (ca 9).** Đơn O2 từng lỗi ở ca 2 vẫn là nháp sạch. Xác nhận lại là một
  transaction mới và thành công.
- **Đối chứng (ca 10).** Mỗi câu lệnh vẫn atomic riêng lẻ, nhưng cả nhóm câu thì không. Đơn O6 đã thành `CONFIRMED` và
  tồn RAM-KIN-16 đã giảm từ 5 xuống 4, nhưng không có biến động `SALE`. Kết quả là tồn lệch tổng sổ (I2) và dòng đơn đã
  xác nhận thiếu biến động (I4). Không cơ chế nào tự sửa lại trạng thái này. Ca này cho thấy vì sao cần transaction,
  trên cả hai hệ.
- **Consistency.** I1, I2, I4 đúng ở mọi ca 1–9. CHECK tồn không âm của MySQL không bị kích hoạt, vì câu trừ tồn có
  điều kiện đã chặn trước. CHECK là lớp bảo vệ cuối khi mã ứng dụng sai. MongoDB không có CHECK liên document. Bộ kịch
  bản bên dưới thêm `$jsonSchema` validator cho tồn không âm trên từng document.

### Bộ kịch bản thao tác tay (DBeaver và mongosh)

Bộ này dùng để trình diễn. MySQL chạy trên DBeaver với hai tab là hai phiên: phiên A làm transaction, phiên B quan sát ở
chế độ autocommit. MongoDB chạy transaction bằng mongosh, DBeaver mở collection để xem. Dữ liệu là seed 001–003 trên
database riêng `partstock_txdemo` (MySQL) và collection `txdemo_*` (MongoDB), lỗi được gây bằng chính ràng buộc của schema
thay cho trigger. Lượt kiểm chứng ngày 27/11/2026 gửi đúng các câu lệnh trong file kịch bản, từng câu một, qua hai kết nối
user lab (MySQL) và mongosh trong container (MongoDB). Mọi kết quả khớp đánh dấu trong file
([log MySQL](../../experiments/transactions/dbeaver/evidence/2026-11-27-mysql.txt) ·
[log MongoDB](../../experiments/transactions/dbeaver/evidence/2026-11-27-mongodb.txt)). Ảnh chụp thao tác trên DBeaver
sẽ được bổ sung sau buổi diễn tập.

| Ca | MySQL | MongoDB |
|---|---|---|
| T1, UC04 xác nhận phiếu nhập | Trong transaction phiên A thấy tồn 10 và 11, sổ 9 dòng. Phiên B vẫn thấy phiếu `DRAFT`, tồn 8 và 8, sổ 7 dòng. Sau COMMIT phiên B thấy cùng lúc cả ba thay đổi | Giống MySQL |
| T4 phần 1, trừ tồn vi phạm ràng buộc | Lỗi 3819 `chk_inventory_quantity`. Ngay sau lỗi phiên A vẫn thấy đơn `CONFIRMED`, RAM-KIN-08 đã giảm 1, 1 dòng `SALE`. Chỉ sau `ROLLBACK` mới hết dấu vết | Lỗi 121 (validator). Đọc tiếp trong transaction và `commitTransaction` đều nhận lỗi 251 `NoSuchTransaction`, nhãn `TransientTransactionError`. Server báo transaction đã bị abort |
| T4 phần 2, ghi sổ hai lần cho một dòng | Lỗi 1062 `uq_movements_order_line`, transaction vẫn mở như phần 1 | Lỗi 11000, sau đó lỗi 251 như phần 1 |
| T5, UC08 hủy đơn và hủy lặp | Tồn 10 → 12. Hủy lần 2 cập nhật 0 dòng. Cố hoàn kho lần nữa bị lỗi 1062, cuối cùng tồn vẫn 12 | Giống MySQL, lỗi 11000 |
| T6, đối chứng không transaction | Đơn `CONFIRMED`, tồn RAM-KIN-08 11 nhưng tổng sổ 12. I2 trả 1 dòng, I4 trả 2 dòng | Giống MySQL |
| T7, mất kết nối trước COMMIT | Phiên B `KILL CONNECTION` phiên A (user được kill kết nối của chính mình [16]). Không còn dấu vết | `endSession` khi chưa commit. Không còn dấu vết |

T4 cho thấy khác biệt mà lab tự động chưa đo. Sau một lệnh lỗi, InnoDB chỉ hủy câu đó và để transaction tiếp tục, nên
ứng dụng phải tự quyết định `ROLLBACK`. MongoDB hủy cả transaction ở phía server, khớp với tài liệu [12]. Mọi lệnh sau đó
trong transaction, kể cả commit, bị từ chối với mã 251 [17]. Ở MongoDB vì vậy không thể commit nhầm phần dở dang sau
lỗi, nhưng cũng không có cách giữ lại phần đã làm như `SAVEPOINT` của MySQL.

## 3.5.6. So sánh MySQL và MongoDB

| Tiêu chí | MySQL 8.4 / InnoDB | MongoDB 8.0 |
|---|---|---|
| Đơn vị atomic mặc định | Mỗi câu lệnh, khi `autocommit = 1` [2] | Một thao tác trên một document, kể cả mảng nhúng [11] |
| Điều kiện để có transaction nhiều bản ghi | Mọi bảng InnoDB, kể cả server đơn | Replica set hoặc sharded cluster. Standalone không hỗ trợ [12] |
| Mở và kết thúc | Câu lệnh SQL `START TRANSACTION` / `COMMIT` / `ROLLBACK` [3] | Phương thức của session qua driver/mongosh: `startTransaction` / `commitTransaction` / `abortTransaction`, hoặc `withTransaction` [13] |
| Một lệnh lỗi giữa chừng | Phần lớn lỗi chỉ rollback câu lỗi, transaction còn mở. Deadlock rollback cả transaction [6]. Quan sát ở T4 với lỗi 3819 và 1062 | Transaction bị abort, mọi thay đổi bị bỏ [12]. Quan sát ở T4: lệnh tiếp theo và commit nhận lỗi 251 |
| Client mất kết nối trước commit | Transaction chưa commit bị rollback (ca 5) | Session kết thúc thì transaction bị abort [11] (ca 5) |
| Hủy một phần | `SAVEPOINT`, `ROLLBACK TO SAVEPOINT` [5] | API transaction chỉ có start, commit, abort |
| Ràng buộc phía server | CHECK, FK (kể cả FK ghép), UNIQUE, ENUM, NOT NULL | Unique index, `$jsonSchema` trên từng document [15]. Không có FK hay CHECK liên document |
| Durability | Redo log, mặc định flush ở mỗi commit [8] | Write concern. `w: majority` mặc định chờ ghi journal [14] |
| Giới hạn thời lượng | Không có giới hạn thời lượng transaction mặc định như MongoDB | Dưới 60 giây mặc định, chờ khóa tối đa 5 ms [12] |
| Thử lại | Ứng dụng tự xử lý. PartStock chạy lại khi deadlock | Callback API tự thử lại theo nhãn lỗi [13] |
| Ảnh hưởng của mô hình | Đơn và dòng tách bảng, nên ghi đơn kèm dòng đã cần transaction | Dòng nhúng trong đơn, nên đơn kèm dòng atomic sẵn. Tồn và sổ ở collection khác nên xác nhận đơn vẫn cần transaction |
| Quan sát transaction đang mở | `information_schema.innodb_trx`, Performance Schema [10] | `db.currentOp()`, `$currentOp`, `serverStatus().transactions` [11] |
| Kết quả trên 10 ca PartStock | Cả 10 ca đúng kết quả mong đợi, bất biến giữ ở ca 1–9 | Cả 10 ca đúng kết quả mong đợi, bất biến giữ ở ca 1–9 |

## 3.5.7. Kết luận theo ngữ cảnh PartStock

Với cùng dữ liệu và cùng 10 tình huống, hai hệ cho cùng kết quả. Cả hai bảo đảm rằng một lần xác nhận hoặc hủy chứng
từ được áp dụng trọn hoặc không áp dụng gì. Khác biệt nằm ở điều kiện để có bảo đảm đó và ở việc ai giữ ràng buộc.

MySQL phù hợp hơn với ứng dụng PartStock. Nhóm chọn dựa trên cơ chế và tính đúng, không dựa trên tốc độ:

- Mỗi nghiệp vụ kho ghi vào ba thực thể có quan hệ với nhau (chứng từ, tồn, sổ biến động). Transaction InnoDB dùng
  được ngay trên một server đơn, phù hợp quy mô một cửa hàng, một kho.
- CHECK, UNIQUE và FK ghép giữ các bất biến ở phía server. Chúng vẫn chặn được dữ liệu sai nếu mã ứng dụng có lỗi.
  MongoDB phải dựa vào điều kiện truy vấn, unique index và logic ứng dụng.
- Điểm cần lưu ý ở MySQL là phần lớn lỗi chỉ rollback câu lệnh lỗi. Ứng dụng phải luôn bọc thao tác bằng
  transaction và rollback tường minh. PartStock làm việc này trong `inTransaction`.

MongoDB đáp ứng được bài toán khi chạy replica set. Dòng nhúng trong đơn giúp đơn và dòng luôn atomic. Tuy vậy, tồn và
sổ biến động vẫn phải ở collection riêng vì nhiều đơn cùng cập nhật một sản phẩm. Vì vậy xác nhận đơn vẫn cần
transaction nhiều document, kèm điều kiện hạ tầng và giới hạn thời lượng nêu ở mục 3.5.3.

## 3.5.8. Cách chạy và trình diễn

- **Lab hai hệ.** Cần `.env.docker`, `mysql-lab` và `mongo-lab` healthy, `rs0` đã khởi tạo, dependency backend đã cài.
  Từ gốc repo chạy `npm run build --prefix backend`, rồi chạy
  `node --env-file=.env.docker experiments/transactions/run.cjs`. Stdout là JSON cùng dạng
  [results-local.json](../../experiments/transactions/results-local.json). Khi trình bày, đi theo bảng 3.5.5: ca 1 →
  ca 3 → ca 4 → ca 5 → ca 7–8 → ca 10.
- **Ứng dụng.** Luồng nhập → bán → thiếu tồn → hủy đơn trên giao diện nằm trong [demo tích hợp](demo-tich-hop.md).
- **Thao tác tay trên DBeaver và mongosh.** Chuẩn bị bằng
  `node --env-file=.env.docker experiments/transactions/dbeaver/lab.cjs reset`, cấu hình DBeaver và thứ tự trình bày
  (T0 → T1 → T4 → T5 → T6, khoảng 9 phút) ở [README bộ kịch bản](../../experiments/transactions/dbeaver/README.md).
  Lệnh `lab.cjs verify` chạy lại toàn bộ kịch bản và ghi log. MongoDB chạy transaction bằng mongosh vì tài liệu DBeaver
  chỉ nêu hỗ trợ một phần cú pháp mongo shell [18].

## 3.5.9. Giới hạn

- MongoDB chạy một node: không kiểm chứng failover. `w: majority` chỉ gồm một thành viên. Tài liệu production yêu cầu
  replica set nhiều node.
- Chưa kiểm chứng phục hồi sau sập DBMS hoặc mất nguồn, vì phần này thuộc Recovery. Ca 5 chỉ mô phỏng client mất kết nối.
- Trong lab tự động, điểm gây lỗi tương đương về logic nhưng khác cơ chế: MySQL lỗi từ trigger phía server, MongoDB lỗi
  do script ném ra. Bộ kịch bản thao tác tay bù phần này bằng lỗi ràng buộc thật trên cả hai hệ (T4).
- Phía MongoDB là script tái hiện, không phải ứng dụng. Phiếu nhập (UC04), `txdemo_products` và validator chỉ có trong bộ
  kịch bản thao tác tay, lab tự động chưa có.
- Bộ kịch bản thao tác tay mới được kiểm chứng bằng máy (mysql2 và mongosh gửi đúng các câu lệnh). Ảnh chụp thao tác
  trên DBeaver chưa có.
- Không đo hiệu năng. Một lượt chạy chỉ nói về tính đúng của commit và rollback.
- Lượt lưu chạy trên một máy Windows. Chưa có thành viên khác tái tạo lab Transaction theo [plan](../plan.md).
- Quy tắc hủy (không giới hạn thời gian, chỉ Quản lý, không hủy phiếu nhập) là đề xuất F03 Q1–Q8 đang được cài đặt
  làm mặc định, nhóm chưa chốt ([sổ quyết định](../../agent/decisions.md)).

## Tài liệu tham khảo

1. A. Silberschatz, H. F. Korth, S. Sudarshan. *Database System Concepts*, 7th ed., McGraw-Hill, 2019. Chương 17
   "Transactions": khái niệm transaction, ACID, các trạng thái của transaction.
2. MySQL 8.4 Reference Manual, §17.7.2.2 "autocommit, Commit, and Rollback".
   https://dev.mysql.com/doc/refman/8.4/en/innodb-autocommit-commit-rollback.html
3. MySQL 8.4 Reference Manual, §15.3.1 "START TRANSACTION, COMMIT, and ROLLBACK Statements".
   https://dev.mysql.com/doc/refman/8.4/en/commit.html
4. MySQL 8.4 Reference Manual, §15.3.3 "Statements That Cause an Implicit Commit".
   https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html
5. MySQL 8.4 Reference Manual, §15.3.4 "SAVEPOINT, ROLLBACK TO SAVEPOINT, and RELEASE SAVEPOINT Statements".
   https://dev.mysql.com/doc/refman/8.4/en/savepoint.html
6. MySQL 8.4 Reference Manual, §17.20.5 "InnoDB Error Handling".
   https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html
7. MySQL 8.4 Reference Manual, §17.6.6 "Undo Logs". https://dev.mysql.com/doc/refman/8.4/en/innodb-undo-logs.html
8. MySQL 8.4 Reference Manual, §17.14 "InnoDB Startup Options and System Variables", mục
   `innodb_flush_log_at_trx_commit`. https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html
9. MySQL 8.4 Reference Manual, §15.1.20.6 "CHECK Constraints".
   https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html
10. MySQL 8.4 Reference Manual, §17.2 "InnoDB and the ACID Model" và §17.7.2 "InnoDB Transaction Model".
    https://dev.mysql.com/doc/refman/8.4/en/mysql-acid.html ·
    https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-model.html
11. MongoDB 8.0 Manual, "Transactions". https://www.mongodb.com/docs/v8.0/core/transactions/
12. MongoDB 8.0 Manual, "Production Considerations" (Transactions).
    https://www.mongodb.com/docs/v8.0/core/transactions-production-consideration/
13. MongoDB 8.0 Manual, "Drivers API" (Transactions in Applications).
    https://www.mongodb.com/docs/v8.0/core/transactions-in-applications/
14. MongoDB 8.0 Manual, "Write Concern". https://www.mongodb.com/docs/v8.0/reference/write-concern/
15. MongoDB 8.0 Manual, "Schema Validation". https://www.mongodb.com/docs/v8.0/core/schema-validation/
16. MySQL 8.4 Reference Manual, §15.7.8.4 "KILL Statement". https://dev.mysql.com/doc/refman/8.4/en/kill.html
17. MongoDB 8.0 Manual, "Error Codes". https://www.mongodb.com/docs/v8.0/reference/error-codes/
18. DBeaver Documentation, "MongoDB" và "Transaction mode". https://dbeaver.com/docs/dbeaver/MongoDB/ ·
    https://dbeaver.com/docs/dbeaver/Auto-and-Manual-Commit-Modes/

Nội dung từ tài liệu MySQL và MongoDB đã được diễn đạt lại bằng tiếng Việt, không trích nguyên văn.
