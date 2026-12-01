# Kịch bản nói và thao tác theo từng lần Enter

Bản này đi cùng runner đã tách bước, không dùng số bước của output cũ. Chọn một testcase để chạy; chương trình giới thiệu bảng/cột và lý thuyết trước Enter đầu tiên. Mỗi bước dưới đây có lời nói **trước Enter** và nhận xét **sau Enter**, được trích từ chính kịch bản trong code.

## Chuẩn bị và cách dùng

1. Mở Terminal ở gốc PartStock. Bật lab, cài dependency và build backend theo README nếu chưa có.
2. Chạy một lệnh bên dưới. Đọc phần giới thiệu, chỉ đúng tên bảng/cột trên màn hình.
3. Ở dòng “TRƯỚC ENTER”, trình bày điều sắp làm và dự đoán kết quả. Sau đó mới nhấn Enter.
4. Chỉ vào dữ liệu thật vừa in, rồi đọc “SAU ENTER”. Không đọc hết mọi dòng PASS.
5. ID connection, PID observer và tên schema thay đổi theo lượt; sử dụng số đang hiện trong lượt của bạn.

> Bản mặc định last-unit có tồn1/mỗi đơn1. Trong deadlock không cố định victim là TX-1 hay TX-2; thứ tự hai transaction trong attempts có thể là [2,1] hoặc [1,2].

## Testcase: Hai đơn tranh sản phẩm cuối

```bash
node experiments/concurrency/demo-terminal/run.cjs last-unit
```

**Mở đầu:** “Tồn1, hai đơn mỗi đơn mua1: làm sao chỉ một đơn được xác nhận và sổ không ghi thừa?”

### Giới thiệu từng bảng trước demo

**Bảng `demo_meta`: Thông tin lượt chạy.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `run_id` | Mã lượt | Tên schema riêng của lượt chạy; không phải timestamp của thuật toán TO. |
| `mode` | Testcase | last-unit, snapshot, deadlock-retry hoặc rollback. |
| `initial_qty` | Tồn đầu | Số lượng trước các giao dịch của testcase. |
| `label` | Nhãn người xem | Nội dung truyền bằng --label, được lưu thật vào DB. |
| `created_at` | Thời điểm tạo | Thời gian server ghi thông tin lượt. |

**Bảng `inventory`: Tồn kho hiện tại.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `sku` | Mã sản phẩm | SKU của sản phẩm; demo dùng GPU-LAST. |
| `quantity` | Tồn hiện tại | Số lượng đang lưu; phải không âm. |
| `low_threshold` | Ngưỡng cảnh báo | Dưới ngưỡng là tồn thấp; không phải số lượng mua. |

**Bảng `orders`: Đơn bán.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `order_id` | Mã đơn | A/B là mã đơn, khác với A/B là tên phiên DB. |
| `sku` | Mã sản phẩm | Sản phẩm được đặt mua. |
| `quantity` | Số lượng mua | Số sản phẩm của đơn, không phải tồn kho. |
| `status` | Trạng thái đơn | DRAFT: nháp; CONFIRMED: đã xác nhận. |

**Bảng `movements`: Sổ biến động kho.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `movement_id` | Mã biến động | Khóa tự tăng. Rollback có thể để lại khoảng trống ID. |
| `order_id` | Đơn nguồn | Đơn gây ra biến động; UNIQUE ngăn lặp cùng đơn. |
| `quantity_delta` | Chênh lệch | Bán là số âm, ví dụ -1 hoặc -2. |
| `quantity_after` | Tồn sau biến động | Tồn ngay sau thao tác đã tạo dòng sổ này. |

### Lý thuyết sử dụng

- Slide3: hai transaction cùng ghi một dữ liệu tạo xung đột ghi–ghi.
- Slide10: X lock không tương thích X lock trên cùng dữ liệu; bên đến sau phải chờ.
- Slide18–25: giữ khóa ghi đến COMMIT/ROLLBACK phù hợp nguyên tắc Strict2PL. Reader snapshot vẫn có thể đọc phiên bản committed.
- Điều kiện đủ hàng và trừ kho nằm trong một UPDATE có điều kiện; trạng thái đơn, tồn và sổ nằm trong cùng transaction.
- Xác nhận lại đơn là idempotency, hỗ trợ tính đúng nghiệp vụ; không phải một thuật toán khóa riêng trong slide.

### Trình bày từng lần Enter

#### Enter 1 — Đọc đầu vào

**Trước Enter, nói:**

> Chỉ vào inventory.quantity và orders.quantity: một bên là tồn, một bên là số mua.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Kho có 1, mỗi đơn mua 1. Hai đơn nháp, chưa có xuất kho.

#### Enter 2 — A mở transaction

**Trước Enter, nói:**

> START TRANSACTION xác định ranh giới; chưa tự trừ hàng.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A đang có transaction mở; dữ liệu nghiệp vụ chưa đổi.

#### Enter 3 — A đổi trạng thái đơn A

**Trước Enter, nói:**

> Đây là thay đổi CHƯA COMMIT; nếu bước sau lỗi thì phải rollback cả trạng thái.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A tự thấy CONFIRMED; observer vẫn thấy DRAFT. Chưa được kết luận đơn đã xác nhận bền vững.

#### Enter 4 — A kiểm tra đủ hàng và trừ kho

**Trước Enter, nói:**

> Slide10: UPDATE cần X lock. Điều kiện đủ tồn và trừ nằm trong cùng câu SQL.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A tự thấy tồn 0; observer vẫn thấy 1. A đang giữ khóa ghi trên dòng tồn.

#### Enter 5 — A ghi một dòng xuất kho

**Trước Enter, nói:**

> Ghi sổ cùng transaction để trạng thái, tồn, sổ được commit/rollback chung.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Trong A đã có movement, nhưng observer chưa thấy. Không lấy các trạng thái dở dang của writer làm kết quả cuối.

#### Enter 6 — B mở transaction

**Trước Enter, nói:**

> B là connection khác, không dùng transaction của A.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> B chưa thực hiện cập nhật nghiệp vụ.

#### Enter 7 — B đổi trạng thái đơn B

**Trước Enter, nói:**

> Hai đơn là hai dòng khác nhau nên B có thể đổi dòng đơn của mình trước.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> B tự thấy đơn B CONFIRMED nhưng chưa commit; nếu thiếu hàng thì trạng thái này phải được hoàn tác.

#### Enter 8 — B xin cập nhật cùng dòng tồn — quan sát chờ khóa

**Trước Enter, nói:**

> Slide10: X không tương thích X. Dự đoán B sẽ chờ A, không được tự dùng giá trị cũ để bán tiếp.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Chỉ vào waiting_connection=B, blocking_connection=A, X lock. Đây là chờ một chiều, chưa phải deadlock. B đang bận: không gửi thêm SELECT vào B lúc nó chờ.

#### Enter 9 — A commit — giải phóng khóa cho B

**Trước Enter, nói:**

> Slide25: khóa ghi được giữ đến khi transaction kết thúc. Chưa nhấn Enter thì A chưa commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Observer đã thấy thay đổi của A. Kết quả UPDATE của B được đánh giá sau khi hết chờ khóa.

#### Enter 10 — B rollback vì thiếu hàng

**Trước Enter, nói:**

> Rollback toàn transaction B, gồm cả trạng thái CONFIRMED tạm thời.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Đơn B trở về DRAFT. Tồn cuối và sổ chỉ chứa tác động của A.

#### Enter 11 — A mở transaction cho yêu cầu gửi lại

**Trước Enter, nói:**

> Idempotency kiểm tra yêu cầu lặp không xuất kho thêm.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Chưa có thao tác trừ tồn mới.

#### Enter 12 — Thử xác nhận lại đơn A

**Trước Enter, nói:**

> Điều kiện status=DRAFT bảo vệ chuyển trạng thái; affectedRows0 phải được giải thích.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Không phải mọi affectedRows0 đều nghĩa đã xác nhận. Ở đây đã SELECT và thấy CONFIRMED thật.

#### Enter 13 — Kết thúc yêu cầu lặp và đối soát cuối

**Trước Enter, nói:**

> Tồn tái dựng = tồn đầu + SUM(delta); sources_agree kiểm tra nguồn từng đơn.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Số movement không tăng khi gửi lại. Ca này chứng minh lịch bán có khóa và chống lặp trong mô hình lab, không phải benchmark.

### Nếu đổi đầu vào đủ cho hai đơn

Sau Enter9, thay bước rollback B bằng hai bước: **B ghi sổ** rồi **B COMMIT**. Các bước yêu cầu lặp phía sau tăng số thứ tự thêm1; tổng14 Enter. Kết luận phải dựa vào tồn/số mua thực tế, không nói mặc định chỉ một đơn thắng.

## Testcase: MVCC: reader cũ và reader mới

```bash
node experiments/concurrency/demo-terminal/run.cjs snapshot
```

**Mở đầu:** “B bán2 từ tồn10 và commit, vì sao A đang đọc vẫn thấy10 nhưng observer mới thấy8?”

### Giới thiệu từng bảng trước demo

**Bảng `demo_meta`: Thông tin lượt chạy.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `run_id` | Mã lượt | Tên schema riêng của lượt chạy; không phải timestamp của thuật toán TO. |
| `mode` | Testcase | last-unit, snapshot, deadlock-retry hoặc rollback. |
| `initial_qty` | Tồn đầu | Số lượng trước các giao dịch của testcase. |
| `label` | Nhãn người xem | Nội dung truyền bằng --label, được lưu thật vào DB. |
| `created_at` | Thời điểm tạo | Thời gian server ghi thông tin lượt. |

**Bảng `inventory`: Tồn kho hiện tại.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `sku` | Mã sản phẩm | SKU của sản phẩm; demo dùng GPU-LAST. |
| `quantity` | Tồn hiện tại | Số lượng đang lưu; phải không âm. |
| `low_threshold` | Ngưỡng cảnh báo | Dưới ngưỡng là tồn thấp; không phải số lượng mua. |

**Bảng `orders`: Đơn bán.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `order_id` | Mã đơn | A/B là mã đơn, khác với A/B là tên phiên DB. |
| `sku` | Mã sản phẩm | Sản phẩm được đặt mua. |
| `quantity` | Số lượng mua | Số sản phẩm của đơn, không phải tồn kho. |
| `status` | Trạng thái đơn | DRAFT: nháp; CONFIRMED: đã xác nhận. |

**Bảng `movements`: Sổ biến động kho.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `movement_id` | Mã biến động | Khóa tự tăng. Rollback có thể để lại khoảng trống ID. |
| `order_id` | Đơn nguồn | Đơn gây ra biến động; UNIQUE ngăn lặp cùng đơn. |
| `quantity_delta` | Chênh lệch | Bán là số âm, ví dụ -1 hoặc -2. |
| `quantity_after` | Tồn sau biến động | Tồn ngay sau thao tác đã tạo dòng sổ này. |

### Lý thuyết sử dụng

- Slide41–44: MVCC giữ nhiều phiên bản, reader được phục vụ bằng phiên bản phù hợp góc nhìn của mình.
- A dùng REPEATABLE READ và WITH CONSISTENT SNAPSHOT. Các SELECT thường trong transaction đọc cùng góc nhìn.
- SELECT của chính writer có thể thấy thay đổi chưa commit của mình; observer khác chỉ thấy dữ liệu được phép đọc.
- Snapshot nhất quán không có nghĩa luôn đọc dữ liệu mới nhất, cũng không tự chứng minh serializability cho mọi giao dịch.
- Phiên B ở testcase này xác nhận đơn có order_id=A. Tên phiên và mã đơn là hai khái niệm khác nhau.

### Trình bày từng lần Enter

#### Enter 1 — Đọc đầu vào

**Trước Enter, nói:**

> Phân biệt phiên A/B với mã đơn A/B. Phiên B sắp xác nhận đơn có mã A.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Tồn10, sổ rỗng. low_threshold9 không phải trọng tâm ca snapshot.

#### Enter 2 — A cấu hình và mở snapshot

**Trước Enter, nói:**

> Slide41–44: reader sử dụng phiên bản phù hợp góc nhìn. Đây là cấu hình + mở transaction đọc.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A đã mở consistent snapshot; bước kế tiếp sẽ đọc để quan sát dữ liệu của góc nhìn này.

#### Enter 3 — A đọc lần đầu

**Trước Enter, nói:**

> Ghi nhận dữ liệu thật để so với lần đọc sau, không đặt actual bằng giá trị kỳ vọng.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A đọc tồn10 và sổ0. Giữ nguyên transaction này qua các bước cập nhật của B.

#### Enter 4 — B mở transaction ghi

**Trước Enter, nói:**

> Reader A còn mở trong lúc writer B bắt đầu; hai phiên độc lập.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Chưa có thay đổi committed.

#### Enter 5 — B chuẩn bị đơn A mua2

**Trước Enter, nói:**

> order_id=A là mã đơn; B là phiên thực hiện. Hai khái niệm này không trùng nhau.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Phiên B tự thấy đơn A mua2 và CONFIRMED, nhưng đó vẫn là trạng thái chưa commit.

#### Enter 6 — B trừ tồn từ10 xuống8

**Trước Enter, nói:**

> Câu UPDATE có điều kiện đủ hàng; A không bị buộc phải đọc phiên bản writer đang sửa.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Trong B tồn8; chưa công bố cho phiên khác.

#### Enter 7 — B ghi biến động bán−2

**Trước Enter, nói:**

> Sổ và tồn thuộc cùng transaction để giữ nhất quán khi commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Trong B đã đủ trạng thái, tồn, sổ cho giao dịch bán.

#### Enter 8 — Observer đọc trước khi B commit

**Trước Enter, nói:**

> Không nhầm dữ liệu writer tự thấy với dữ liệu phiên khác được phép đọc.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Observer vẫn thấy10, sổ0. B chưa commit nên dữ liệu mới chưa được công bố.

#### Enter 9 — B commit

**Trước Enter, nói:**

> Commit công bố thay đổi; không thay snapshot A đang giữ.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> B đã kết thúc transaction; A vẫn đang trong transaction đọc cũ.

#### Enter 10 — Observer mới đọc sau B commit

**Trước Enter, nói:**

> Nếu observer đã thấy8 thì không thể giải thích A thấy10 bằng việc B chưa commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Observer mới thấy8, có1 movement−2; đây là bằng chứng độc lập dữ liệu mới đã tồn tại.

#### Enter 11 — A đọc lần hai, giữ snapshot cũ

**Trước Enter, nói:**

> MVCC chọn phiên bản cũ phù hợp với transaction A (slide41–44). Dự đoán trước khi Enter:10 hay8?

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A vẫn thấy10 trong khi observer mới thấy8. Đây là hai góc nhìn khác nhau trên cùng database.

#### Enter 12 — A kết thúc snapshot

**Trước Enter, nói:**

> COMMIT kết thúc góc nhìn transaction đọc này; chưa tự tạo truy vấn mới.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Giao dịch A đã kết thúc.

#### Enter 13 — A đọc mới và nhận xét

**Trước Enter, nói:**

> Snapshot giúp đọc nhất quán, không đồng nghĩa luôn mới nhất hoặc tự động serializable.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Nhận xét: reader cũ10, reader mới8, tồn hiện tại và sổ khớp8. Đây là minh họa MVCC của MySQL, không tự cài MVTO bằng timestamp.

## Testcase: Deadlock, backend retry và đối chứng thứ tự khóa

```bash
node experiments/concurrency/demo-terminal/run.cjs deadlock-retry
```

**Mở đầu:** “Hai transaction tăng hai dòng theo thứ tự ngược nhau: xử lý vòng chờ và retry thế nào?”

### Giới thiệu từng bảng trước demo

**Bảng `lock_probe`: Hai dòng dùng riêng cho thí nghiệm khóa.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `id` | Mã dòng | Dòng1 và dòng2 là hai tài nguyên khóa khác nhau. |
| `value` | Giá trị | Mỗi transaction cộng1 vào cả hai dòng. Hai transaction commit thì cuối cùng2/2. |

### Lý thuyết sử dụng

- Slide26: một transaction giữ dòng1 xin dòng2; transaction kia giữ dòng2 xin dòng1 có thể tạo deadlock.
- Slide29–30: wait-for graph có cạnh Ti→Tj khi Ti chờ khóa Tj giữ; chu trình là dấu hiệu deadlock trong mô hình này.
- DBMS chọn victim và hủy transaction. Backend inTransaction thật xử lý lỗi1213 và chạy lại toàn bộ callback.
- Bộ demo chỉ đặt điểm dừng trước các thao tác của wrapper; không tự viết lại thuật toán retry của backend.
- Khóa cùng thứ tự giúp tránh vòng chờ trong ca này. Không phải Wait-Die/Wound-Wait hoặc Conservative2PL.

### Trình bày từng lần Enter

#### Enter 1 — Đọc hai dòng probe

**Trước Enter, nói:**

> Chỉ tập trung lock_probe. inventory/orders/movements không tham gia phép thử này.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Mỗi transaction tăng cả hai dòng1 đơn vị. Cả hai commit thì mỗi dòng phải bằng2.

#### Enter 2 — TX-1 mở transaction bằng backend thật

**Trước Enter, nói:**

> Wrapper backend nhận connection riêng; demo chỉ đặt cổng trước thao tác, không viết lại retry.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-1 đã BEGIN, chưa lấy khóa dòng đầu.

#### Enter 3 — TX-1 khóa và tăng dòng1

**Trước Enter, nói:**

> UPDATE lấy X lock trên dòng1; khóa ghi giữ đến COMMIT/ROLLBACK.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-1 tự thấy dòng1=1; observer vẫn0/0 vì chưa commit.

#### Enter 4 — TX-2 mở transaction

**Trước Enter, nói:**

> TX-2 là một transaction khác trong cùng wrapper backend.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-2 đã BEGIN, chưa khóa dòng2.

#### Enter 5 — TX-2 khóa và tăng dòng2

**Trước Enter, nói:**

> Hai dòng khác nhau nên hai khóa đầu có thể được cấp.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-1 giữ1, TX-2 giữ2. Chưa có vòng chờ.

#### Enter 6 — TX-1 xin dòng2 — tạo một cạnh chờ

**Trước Enter, nói:**

> Slide29: cạnh TX-1→TX-2 vì TX-1 chờ tài nguyên TX-2 giữ. Chưa có chu trình.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Chỉ vào waiting_connection và blocking_connection. TX-1 đang bị chặn; không gửi query mới vào connection đó.

#### Enter 7 — TX-2 xin dòng1 — MySQL phát hiện deadlock

**Trước Enter, nói:**

> Slide26–30: thêm cạnh ngược tạo vòng chờ. Chờ lỗi1213 thật, không giả định victim là ai.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Rollback do server/wrapper xử lý tự động trong bước lỗi. Survivor chưa commit; retry chưa BEGIN. Không nói bảng0/0 tự chứng minh được toàn chu trình.

#### Enter 8 — Survivor commit

**Trước Enter, nói:**

> Giao dịch không bị chọn làm victim đã tăng cả hai dòng, nhưng đến Enter này mới được commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Một transaction đã hoàn tất nên cả hai dòng=1. Tác động lần thất bại của victim đã bị loại bỏ.

#### Enter 9 — Victim mở lần thử lại

**Trước Enter, nói:**

> inTransaction gốc yêu cầu chạy lại. Demo cho phép BEGIN lần2 tại Enter này.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Không chỉ chạy lại câu lỗi: callback bắt đầu lại từ đầu.

#### Enter 10 — Retry: thực hiện lại UPDATE đầu

**Trước Enter, nói:**

> Lần thực hiện mới đọc/cập nhật dữ liệu sau survivor commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Victim tự thấy một dòng lên2; observer vẫn1/1 vì lần retry chưa commit.

#### Enter 11 — Retry: thực hiện lại UPDATE còn lại

**Trước Enter, nói:**

> Hai cập nhật vẫn nằm trong cùng một transaction.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Victim tự thấy2/2; observer vẫn1/1. Chưa được coi retry hoàn thành.

#### Enter 12 — Retry commit và kiểm tra số lần

**Trước Enter, nói:**

> Chỉ sau commit mới có đủ tác động của hai giao dịch thành công.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Mỗi dòng2, không phải3: lần victim bị hủy không cộng thừa. Retry toàn callback do backend, không do demo tự sửa số liệu.

#### Enter 13 — Đối chứng: đưa probe về0

**Trước Enter, nói:**

> Đây là setup cho đối chứng, sau khi hai giao dịch trước đã hoàn tất.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Đối chứng dùng cùng thứ tự1→2 cho cả hai transaction.

#### Enter 14 — Đối chứng: TX-1 mở transaction

**Trước Enter, nói:**

> Vẫn dùng wrapper backend gốc.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-2 đã nhận connection nhưng vẫn đứng trước BEGIN cho đến Enter của nó.

#### Enter 15 — Đối chứng: TX-1 tăng dòng1

**Trước Enter, nói:**

> Lấy X lock đầu theo thứ tự đã thống nhất.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-1 giữ khóa dòng1.

#### Enter 16 — Đối chứng: TX-2 mở transaction

**Trước Enter, nói:**

> Transaction thứ hai chưa giữ khóa dòng2.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-2 sẽ xin cùng dòng1 trước.

#### Enter 17 — Đối chứng: TX-2 xin dòng1 và chờ

**Trước Enter, nói:**

> TX-2 chưa giữ dòng2 nên không tạo cạnh ngược khóa TX-1.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Có chờ khóa nhưng không có deadlock. Chờ tự nó không phải lỗi.

#### Enter 18 — Đối chứng: TX-1 tăng dòng2

**Trước Enter, nói:**

> TX-1 được lấy dòng2 vì TX-2 không giữ nó.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-1 tự thấy1/1, chuẩn bị commit.

#### Enter 19 — Đối chứng: TX-1 commit, TX-2 hết chờ

**Trước Enter, nói:**

> Khóa dòng1 được giải phóng; câu UPDATE của TX-2 mới tiếp tục.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Observer1/1. TX-2 đã tăng dòng1 ở bản chưa commit, không cần abort/retry.

#### Enter 20 — Đối chứng: TX-2 tăng dòng2

**Trước Enter, nói:**

> Cùng thứ tự khóa giúp loại vòng chờ trong lịch này.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> TX-2 tự thấy2/2, vẫn chưa commit.

#### Enter 21 — Đối chứng: TX-2 commit và nhận xét cuối

**Trước Enter, nói:**

> Không dùng số lần chạy làm chỉ số tốc độ. Chỉ so chi phí phải thực hiện lại trong hai lịch cụ thể.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Nhận xét: xử lý victim+retry giữ kết quả đúng; thứ tự thống nhất tránh deadlock ở ca này. Không khẳng định toàn hệ thống không bao giờ deadlock.

## Testcase: Rollback khi ứng dụng lỗi giữa chừng

```bash
node experiments/concurrency/demo-terminal/run.cjs rollback
```

**Mở đầu:** “Đã sửa tồn nhưng chưa hoàn tất nghiệp vụ: rollback có bỏ hết thay đổi không?”

### Giới thiệu từng bảng trước demo

**Bảng `demo_meta`: Thông tin lượt chạy.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `run_id` | Mã lượt | Tên schema riêng của lượt chạy; không phải timestamp của thuật toán TO. |
| `mode` | Testcase | last-unit, snapshot, deadlock-retry hoặc rollback. |
| `initial_qty` | Tồn đầu | Số lượng trước các giao dịch của testcase. |
| `label` | Nhãn người xem | Nội dung truyền bằng --label, được lưu thật vào DB. |
| `created_at` | Thời điểm tạo | Thời gian server ghi thông tin lượt. |

**Bảng `inventory`: Tồn kho hiện tại.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `sku` | Mã sản phẩm | SKU của sản phẩm; demo dùng GPU-LAST. |
| `quantity` | Tồn hiện tại | Số lượng đang lưu; phải không âm. |
| `low_threshold` | Ngưỡng cảnh báo | Dưới ngưỡng là tồn thấp; không phải số lượng mua. |

**Bảng `orders`: Đơn bán.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `order_id` | Mã đơn | A/B là mã đơn, khác với A/B là tên phiên DB. |
| `sku` | Mã sản phẩm | Sản phẩm được đặt mua. |
| `quantity` | Số lượng mua | Số sản phẩm của đơn, không phải tồn kho. |
| `status` | Trạng thái đơn | DRAFT: nháp; CONFIRMED: đã xác nhận. |

**Bảng `movements`: Sổ biến động kho.**

| Tên cột | Nhãn khi trình bày | Ý nghĩa |
|---|---|---|
| `movement_id` | Mã biến động | Khóa tự tăng. Rollback có thể để lại khoảng trống ID. |
| `order_id` | Đơn nguồn | Đơn gây ra biến động; UNIQUE ngăn lặp cùng đơn. |
| `quantity_delta` | Chênh lệch | Bán là số âm, ví dụ -1 hoặc -2. |
| `quantity_after` | Tồn sau biến động | Tồn ngay sau thao tác đã tạo dòng sổ này. |

### Lý thuyết sử dụng

- Atomicity: giao dịch hoàn thành trọn vẹn hoặc rollback các thay đổi chưa commit.
- Isolation: observer độc lập chưa thấy dữ liệu writer chưa commit theo cách đọc của demo.
- FAULT_INJECTED là lỗi ứng dụng được chèn công khai, không phải server crash hay crash recovery.

### Trình bày từng lần Enter

#### Enter 1 — Đọc đầu vào

**Trước Enter, nói:**

> Atomicity và isolation: phân biệt bản writer tự thấy với bản observer.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Tồn1, hai đơn nháp, sổ rỗng.

#### Enter 2 — A mở transaction

**Trước Enter, nói:**

> Transaction bao quanh thay đổi sắp thực hiện.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Chưa đổi dữ liệu.

#### Enter 3 — A sửa tồn thành0

**Trước Enter, nói:**

> A tự thấy thay đổi của mình; observer chưa thấy vì chưa commit.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Trong A đang có trạng thái dở dang: tồn0 nhưng chưa hoàn tất nghiệp vụ.

#### Enter 4 — Chèn lỗi ứng dụng có công khai vị trí

**Trước Enter, nói:**

> Không mô tả là crash MySQL. Bước này chỉ tạo lỗi, chưa gửi ROLLBACK cho đến Enter tiếp.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Ứng dụng cần quyết định rollback transaction khi không thể hoàn tất công việc.

#### Enter 5 — A rollback

**Trước Enter, nói:**

> Atomicity: loại toàn bộ thay đổi chưa commit của transaction.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> A đọc lại cũng trở về tồn1.

#### Enter 6 — Đối soát sau rollback

**Trước Enter, nói:**

> Kiểm tra dữ liệu thật thay vì suy từ dòng thông báo rollback.

**Thao tác:** Nhấn Enter một lần, chờ truy vấn và các bảng của bước này in xong.

**Sau Enter, chỉ vào dữ liệu rồi nói:**

> Tồn1, hai đơn nháp, sổ rỗng. Đây là rollback lỗi ứng dụng, không phải kiểm chứng crash recovery.

## Kết thúc bài trình bày

> “Khóa bảo vệ cập nhật xung đột; MVCC giúp reader giữ góc nhìn nhất quán; rollback và retry xử lý transaction bị deadlock. Các bảng ở đây là dữ liệu đọc từ database thật, và schema được giữ lại để truy vấn bằng observer mới.”

Không gọi chờ khóa một chiều là deadlock. Không gọi snapshot là luôn mới nhất. Không gọi FAULT_INJECTED là crash server. Không lấy số callback làm số transaction commit hoặc thước đo tốc độ.

## Trạng thái xác minh

Output trước của người dùng cho thấy ba ca MySQL bản cũ đã PASS. Bản này thay đổi điểm dừng và điều phối, mới được kiểm tra cú pháp, contract và cổng cấp phép bằng connection giả trong môi trường biên soạn; cần chạy DB lại trên máy người dùng. Không coi hướng dẫn hoặc số liệu minh họa trong tài liệu là kết quả runtime mới.
