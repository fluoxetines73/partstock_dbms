# Demo Concurrency Control

**Phụ trách** Đào Văn Thanh Hải (E)

## Mục tiêu

Kiểm chứng kiểm soát tương tranh trên MySQL 8.4 (InnoDB) và MongoDB 8.0 (replica set `rs0`) cho các nghiệp vụ kho của PartStock: hai đơn hàng tranh đơn vị tồn cuối, UC09 (lịch sử nhập/xuất/tồn), UC10 (cảnh báo tồn kho dưới ngưỡng) và UC12 (kiểm kê và điều chỉnh tồn có lý do). Khi nhiều phiên đồng thời đọc hoặc ghi cùng một linh kiện, hệ thống phải giữ nhất quán bộ ba **chứng từ – tồn kho – sổ biến động**, không bán âm, không ghi lặp và không để phiên đọc báo cáo thấy trạng thái dở dang.

Điểm so sánh trọng tâm giữa hai DBMS là cách thực thi **khóa, ảnh chụp đọc và xử lý xung đột ghi**:
- **MySQL/InnoDB:** dùng khóa ghi độc quyền cấp dòng (`X,REC_NOT_GAP`, `SELECT ... FOR UPDATE`) giữ đến `COMMIT/ROLLBACK` theo nguyên tắc Strict 2PL; đọc nhất quán nhờ MVCC (`REPEATABLE READ` + `WITH CONSISTENT SNAPSHOT`); khi có vòng chờ, bộ phát hiện deadlock hủy nạn nhân với lỗi `1213 (ER_LOCK_DEADLOCK)` để hàm `inTransaction` của backend tự chạy lại giao dịch.
- **MongoDB:** dùng giao dịch nhiều document trên replica set `rs0` với `readConcern: snapshot` và `writeConcern: majority`; khi xung đột ghi đồng thời hoặc lỗi tạm thời, `session.withTransaction` tự thử lại giao dịch kết hợp điều kiện trạng thái và chỉ mục duy nhất để chống ghi lặp.

Bài demo gồm hai phần bổ trợ nhau: (1) bộ kiểm thử tự động `stock-ucs/run.cjs` đối chiếu trực tiếp hai hệ (MySQL 38 ca, MongoDB 32 ca) và (2) bộ trình diễn tương tác từng bước trên Terminal trong `demo-terminal/` với tiến trình `Observer` mở kết nối MySQL hoàn toàn độc lập.

## Chuẩn bị

1. Làm theo [hướng dẫn bật lab](../../docs/report/demo-tich-hop.md#bat-database) để khởi động `mysql-lab`, `mongo-lab` và khởi tạo replica set `rs0`. Kiểm tra hai container ở trạng thái `healthy`:

   ```bash
   docker compose --env-file .env.docker -f compose.local.yaml ps mysql-lab mongo-lab
   ```

2. Cài dependency và build `backend` (cả `stock-ucs` lẫn ca `deadlock-retry` đều gọi trực tiếp store và hàm `inTransaction` đã build trong `backend/dist/`):

   ```bash
   npm ci --prefix backend
   npm run build --prefix backend
   ```

3. Kiểm tra nhanh điều kiện cho `demo-terminal/`: `.env.docker` cấu hình `mysql-lab` tại `127.0.0.1:3308` với mật khẩu root lab tách biệt ứng dụng, dùng Node.js có `process.loadEnvFile` (từ 22.13 trở lên). Chạy hai kiểm tra hợp đồng cục bộ (tùy chọn trước buổi demo):

   ```bash
   node experiments/concurrency/demo-terminal/check-local.cjs
   node experiments/concurrency/demo-terminal/check-steps.cjs
   ```

## Lệnh chạy

### Cách 1 — Bộ đối chiếu tự động trên hai DBMS (MySQL 38 ca và MongoDB 32 ca)

Từ thư mục gốc repo, chạy một lệnh chung cho cả hai hệ (dùng được trên cả macOS/Linux và Windows PowerShell):

```bash
node experiments/concurrency/stock-ucs/run.cjs all --save
```

*(Trên macOS/Linux có thể dùng `bash experiments/concurrency/run-role-e.sh stock-ucs`.)* Script tạo database ngẫu nhiên `partstock_e_*` trên `mysql-lab` và collection theo tiền tố riêng trên `mongo-lab`, dọn sạch sau lượt chạy và không chạm vào database ứng dụng `partstock`. Kết quả JSON lưu trong `role-e-results/uc-all-*.json` với trạng thái chung `PASS` (MySQL 38/38, MongoDB 32/32).

Nếu muốn chạy riêng 32 ca MongoDB và in bảng gọn ngay trên Terminal:

```bash
node experiments/concurrency/demo-terminal/run.cjs mongodb
```

### Cách 2 — Trình diễn tương tác từng bước trên Terminal (`demo-terminal/`)

Chọn chạy riêng từng testcase để chủ động nhịp trình bày (mỗi lượt tự tạo schema mới `partstock_e_term_<16hex>`, in phần giới thiệu bảng/nhãn/lý thuyết trước `Enter 1` và giữ lại schema để kiểm chứng sau khi xong):

```bash
node experiments/concurrency/demo-terminal/run.cjs last-unit
node experiments/concurrency/demo-terminal/run.cjs snapshot
node experiments/concurrency/demo-terminal/run.cjs deadlock-retry
```

1. **Cho giảng viên đổi đầu vào ngay tại chỗ ở ca `last-unit`:**

   ```bash
   node experiments/concurrency/demo-terminal/run.cjs last-unit --stock 2 --label "Thầy chọn tồn 2"
   node experiments/concurrency/demo-terminal/run.cjs last-unit --stock 3 --quantity 2 --label "Tồn 3, mỗi đơn mua 2"
   ```

2. **Ca dự phòng rollback và lệnh đọc lại độc lập (không đọc `result.json`):**

   ```bash
   node experiments/concurrency/demo-terminal/run.cjs rollback
   node experiments/concurrency/demo-terminal/observe.cjs partstock_e_term_<16hex>
   ```

3. **Nghiệm thu nhanh không dừng Enter trước buổi demo:**

   ```bash
   node experiments/concurrency/demo-terminal/run.cjs all --auto
   ```

## Trình tự demo trên MySQL và MongoDB

### Phần A — Bộ đối chiếu hai hệ (`stock-ucs/run.cjs`, ~2 phút)

Chạy `node experiments/concurrency/stock-ucs/run.cjs all --save` (hoặc `run.cjs mongodb` sau khi xong Phần B) và điểm qua các nhóm kiểm chứng trong kết quả:

1. **UC09 (lịch sử kho và kỳ tra cứu):** kiểm tra chứng từ nguồn, số dư đầu/cuối theo khoảng `[từ, đến)`, lọc loại biến động và đọc lại cùng snapshot trong lúc phiên khác commit bán hàng.
2. **UC10 (ranh giới ngưỡng tồn thấp):** kiểm tra dưới/bằng/trên ngưỡng, ngưỡng `0`, chưa cấu hình (`NULL`), bán từ `10 → 8` với ngưỡng `9` bật cảnh báo thiếu `1`, hủy đơn phục hồi tồn và tắt cảnh báo.
3. **UC12 (kiểm kê và điều chỉnh tồn):** bán xen giữa lúc đếm (`10` thực đếm `9`, bán `2` trước khi duyệt → áp chênh lệch `-1` vào tồn `8` cho tồn cuối `7`), hai phiên duyệt cùng phiếu chỉ tạo 1 điều chỉnh, hai phiếu cùng phiên bản trả `COUNT_SUPERSEDED`, lỗi giữa chừng rollback về nháp và chặn tồn âm.
4. **Tranh chấp món cuối và ghi đồng thời:** hai đơn tranh 1 đơn vị cuối chỉ 1 đơn thắng; đơn bán và phiếu kiểm kê cùng SKU giữ đủ hai tác động; tồn cả 6 SKU khớp tổng sổ biến động trên cả hai hệ.
5. **6 ca riêng MySQL (`mysql-integration`):** áp migration `004` lũy đẳng, UC02 tạo tồn `0` / ngưỡng `NULL`, đổi ngưỡng không đổi tồn/sổ, store UC10 ứng dụng khớp truy vấn lab, cùng hai ca deadlock ngược thứ tự (`attempts = [1, 2]`) và cùng thứ tự (`attempts = [1, 1]`).

### Phần B — Trình diễn tương tác trên Terminal (`demo-terminal/`, ~5–6 phút)

Tại mỗi điểm dừng, màn hình đối chiếu trực tiếp **Góc nhìn riêng của Writer** (chứa dữ liệu chưa commit) với **Observer độc lập** (tiến trình Node và `CONNECTION_ID` mới). Chi tiết từng lần Enter nằm trong [demo-terminal/KICH_BAN.md](demo-terminal/KICH_BAN.md).

| Thứ tự | Lệnh trong `demo-terminal/` | Số Enter | Cơ chế chứng minh và điểm cần chỉ trên bảng |
|---|---|---:|---|
| 1 | `run.cjs last-unit` | 13 (14 nếu đủ 2 đơn) | Khóa ghi `X,REC_NOT_GAP` (Strict 2PL), `UPDATE` có điều kiện, chống bán âm và idempotency |
| 2 | `run.cjs snapshot` | 13 | MVCC `REPEATABLE READ` + `CONSISTENT SNAPSHOT`: phiên A giữ tồn `10` khi Observer đã thấy `8` |
| 3 | `run.cjs deadlock-retry` | 21 | Wait-for graph, lỗi thật `1213`, hàm `inTransaction` gốc của backend tự retry và đối chứng khóa `1 → 2` |
| Dự phòng | `run.cjs rollback` | 6 | Atomicity khi chèn lỗi ứng dụng `FAULT_INJECTED` sau `UPDATE` tồn, hoàn tác về tồn `1` |

Trình tự thực hiện:

1. **`last-unit` — Hai đơn tranh đơn vị cuối (tồn `1`, mỗi đơn mua `1`):**
   - Trước `Enter 1`: giới thiệu 4 bảng (`demo_meta`, `inventory`, `orders`, `movements`), bảng đối soát (`stored_quantity`, `ledger_quantity`, `reconciles`, `sources_agree`) và bảng phiên kết nối.
   - `Enter 3–5`: chỉ sự tương phản giữa bảng `GÓC NHÌN RIÊNG CỦA A` (tồn `0`, đơn A `CONFIRMED`, 1 movement) và bảng `Observer` (tồn vẫn `1`, hai đơn `DRAFT`, sổ rỗng).
   - `Enter 8`: B gửi `UPDATE inventory` và bị chặn; chỉ vào bảng chờ khóa từ `performance_schema.data_lock_waits` (`table_name = inventory`, `X,REC_NOT_GAP`, `waiting_connection = B`, `blocking_connection = A`) — nhấn mạnh chờ một chiều **chưa phải deadlock**.
   - `Enter 9–10`: A `COMMIT` giải phóng khóa; bảng của B báo `affectedRows = 0` (thiếu hàng) nên B `ROLLBACK` trả đơn B về `DRAFT`. Kết quả: tồn `0`, A `CONFIRMED`, 1 dòng sổ `-1`, `Khớp sổ = true`.
   - `Enter 11–13`: thử xác nhận lặp đơn A trả `ALREADY_CONFIRMED`, tồn và số dòng sổ không đổi.
2. **`snapshot` — MVCC giữa reader cũ và reader mới (tồn đầu `10`):**
   - `Enter 2–3`: phiên A mở `REPEATABLE READ` với `CONSISTENT SNAPSHOT, READ ONLY`, đọc lần 1 thấy tồn `10` và giữ nguyên transaction.
   - `Enter 4–9`: phiên B xác nhận đơn mã `A` mua `2`, trừ tồn `10 → 8`, ghi biến động `-2`; ở `Enter 8` (trước commit) Observer vẫn thấy `10`, đến `Enter 9` B `COMMIT`.
   - `Enter 10–11`: Observer mới đọc thấy tồn **`8`** và 1 biến động `-2` (bằng chứng đã commit thật); ngay sau đó A đọc lần 2 trong cùng snapshot vẫn thấy **`10`**.
   - `Enter 12–13`: A `COMMIT` kết thúc snapshot rồi đọc mới thấy **`8`**; chỉ vào bảng so sánh hai góc nhìn (`10` vs `8`).
3. **`deadlock-retry` — Deadlock thật, backend retry và đối chứng thứ tự khóa (`lock_probe` `[0, 0]`):**
   - `Enter 2–6`: `TX-1` (`1 → 2`) và `TX-2` (`2 → 1`) dùng trực tiếp `inTransaction` trong `backend/dist/documents.js`; mỗi bên khóa dòng đầu rồi `TX-1` xin dòng `2` tạo cạnh chờ một chiều thật trên `Performance Schema`.
   - `Enter 7–8`: `TX-2` xin dòng `1` khép vòng chờ; màn hình in lỗi thật `SERVER ERROR ... ER_LOCK_DEADLOCK 1213`, InnoDB chọn victim và rollback, Survivor `COMMIT` đưa `lock_probe` lên `[1, 1]`.
   - `Enter 9–12`: `inTransaction` tự chạy lại toàn bộ callback của victim qua từng bước `BEGIN → UPDATE → COMMIT`; `lock_probe` đạt đúng **`[2, 2]`** (không cộng thừa thành `3`), `attempts` là `[2, 1]` hoặc `[1, 2]`.
   - `Enter 13–21`: đối chứng đưa `lock_probe` về `[0, 0]` và cho cả hai cùng khóa theo thứ tự **`1 → 2`**; ở `Enter 17` có chờ khóa một chiều nhưng **không có deadlock**, cuối cùng bảng so sánh cho thấy cùng kết quả `[2, 2]` nhưng `attempts` giảm xuống **`[1, 1]`**.

**Quy tắc an toàn khi chạy demo Terminal:**
- Chạy lẻ từng testcase thay vì `all` để có thời gian chốt ý sau bước cuối mỗi ca; dùng phím `Enter` nhanh qua các bước `BEGIN`/chuyển tiếp và dừng kỹ ở các bảng kết quả cao trào.
- Không dừng ở trạng thái đang chờ khóa quá **600 giây** (`innodb_lock_wait_timeout = 600`); nếu giảng viên muốn xác minh dữ liệu không bị giả lập, chạy `observe.cjs <schema>` được in ở cuối lượt chạy hoặc thêm cờ `--verbose` để hiện SQL gốc.

## Kết quả cần quan sát

| Hạng mục | MySQL 8.4 (InnoDB, `REPEATABLE READ`) | MongoDB 8.0 (`rs0` một node, `snapshot` / `majority`) |
|---|---|---|
| Bộ đối chiếu `stock-ucs` ([JSON 28/11](evidence/2026-11-28/uc-all-2026-11-28T12-02-27-877Z-0f2e20.json)) | **38/38 kiểm tra đạt** (32 ca nghiệp vụ UC09/10/12 & đồng thời + 6 ca `mysql-integration`, gồm deadlock `[1, 2]` và cùng thứ tự `[1, 1]`) | **32/32 kiểm tra đạt**; khớp 100% danh sách 32 ca nghiệp vụ chung và bất biến tồn – sổ kho với MySQL |
| Demo tương tác `demo-terminal` ([chi tiết kịch bản](demo-terminal/KICH_BAN.md)) | 3 ca tương tác (`last-unit`, `snapshot`, `deadlock-retry`) + `observe.cjs` độc lập: quan sát trực tiếp chờ khóa `X,REC_NOT_GAP`, hai góc nhìn `10` vs `8`, lỗi `1213` + retry `[2, 2]` và đối chứng `[1, 1]` | `run.cjs mongodb` chạy lại bộ 32 ca tích hợp trên MongoDB và in bảng gọn `test / passed / actual` (chưa tách phiên bản Enter từng thao tác tương đương MySQL) |
| Lưu ý phạm vi | Dữ liệu nhỏ có điều phối, không đo hiệu năng; `attempts` là số lần chạy callback (không phải số lần commit); chờ khóa 1 chiều ≠ deadlock; snapshot ≠ serializable cho mọi lịch ghi; không phải Wait-Die/Wound-Wait/Conservative 2PL | `rs0` một node (không kiểm chứng failover); lượt thử `stock-ucs` chưa có 2 ca thăm dò deadlock tương đương bảng `lock_probe` của MySQL; bản `demo-terminal` Enter chi tiết cần chạy đủ `--auto` trên `mysql-lab` trước buổi bảo vệ |

[Bộ đối chiếu 2 hệ](stock-ucs/run.cjs) · [Script MySQL](mysql/stock-ucs.cjs) · [Script MongoDB](mongodb/stock-ucs.js) · [Demo Terminal](demo-terminal/run.cjs) · [Observer độc lập](demo-terminal/observe.cjs) · [Kịch bản từng Enter](demo-terminal/KICH_BAN.md) · [Kết quả 28/11](evidence/2026-11-28/uc-all-2026-11-28T12-02-27-877Z-0f2e20.json) · [Hướng dẫn chi tiết](README.md) · [Báo cáo Concurrency](Bao_cao_concurrency.md)
