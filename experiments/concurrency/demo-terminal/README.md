# Demo concurrency: giới thiệu trước, thực hiện từng lần Enter

Bộ này nằm riêng trong `experiments/concurrency/demo-terminal/`, không sửa code thí nghiệm cũ. Bản mới tách các bước xử lý để người demo giải thích được **trước thao tác, sau thao tác và dữ liệu quan sát**.

## Cách chạy

Giải nén vào gốc PartStock, gộp/cập nhật **riêng thư mục `demo-terminal/`**. Giữ các file cũ ngoài thư mục này.

Chuẩn bị nếu chưa bật lab hoặc chưa build backend:

```bash
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-lab mongo-lab
npm ci --prefix backend
npm run build --prefix backend
```

Chọn **một testcase** để trình bày:

```bash
node experiments/concurrency/demo-terminal/run.cjs last-unit
node experiments/concurrency/demo-terminal/run.cjs snapshot
node experiments/concurrency/demo-terminal/run.cjs deadlock-retry
```

Chạy không có đối số chỉ in cách dùng, không tự chạy cả ba ca. Chỉ khi chọn rõ `all` mới chạy nối tiếp:

```bash
node experiments/concurrency/demo-terminal/run.cjs all
```

## Màn hình đầu của mỗi testcase

Sau bước chuẩn bị schema, chương trình giới thiệu:

1. Câu hỏi nghiệp vụ mà testcase cần trả lời.
2. Tên từng bảng, tên cột SQL, nhãn tiếng Việt và ý nghĩa.
3. Các cột kết quả đối soát và thông tin khóa; phân biệt chúng với bảng lưu dữ liệu.
4. Lý thuyết sử dụng và số slide liên quan.
5. Danh sách connection thật của lượt chạy.

Ca bán và snapshot giải thích `demo_meta`, `inventory`, `orders`, `movements`. Ca deadlock tập trung `lock_probe`; không lặp các bảng kho không liên quan. A/B là tên phiên, còn `order_id=A/B` là mã đơn. Trong ca snapshot, **phiên B xác nhận đơn có mã A**.

## Mỗi lần Enter làm gì?

Mỗi bước có cấu trúc:

```text
ENTER n — Tên bước
TRƯỚC ENTER / LỜI TRÌNH BÀY: lý thuyết hoặc điều cần dự đoán
XỬ LÝ SẮP THỰC HIỆN: câu lệnh/thao tác kế tiếp
Nhấn Enter để THỰC HIỆN bước này:

[thao tác thực sự chạy sau Enter]
[bảng dữ liệu thật và assertion tương ứng]
SAU ENTER / NHẬN XÉT: giải thích dữ liệu vừa quan sát
```

Các SELECT kiểm tra có thể tự chạy sau thao tác chính, không cần Enter cho từng SELECT đọc lại. DDL tạo schema, thiết lập connection và seed là bước chuẩn bị. Deadlock do server phát hiện và rollback tự động là một phần của bước gây lỗi, không thể biến thành hai nút điều khiển nội bộ server. Tuy nhiên, **retry BEGIN, từng UPDATE và COMMIT đã có các cổng Enter riêng**.

Hướng dẫn đầy đủ, lời trình bày và kết quả cần nhìn ở **từng lần Enter** nằm trong [KICH_BAN.md](KICH_BAN.md).

| Testcase | Số Enter | Trọng tâm |
|---|---:|---|
| `last-unit`, đầu vào mặc định | 13 | Tách đổi trạng thái, trừ tồn, ghi sổ, B chờ, A commit, B rollback, yêu cầu lặp |
| `last-unit`, đủ tồn cho hai đơn | 14 | B có thêm bước ghi sổ và commit thay vì rollback |
| `snapshot` | 13 | A mở/đọc snapshot; B mở/đổi đơn/trừ/ghi sổ/commit; observer mới; A đọc cũ/kết thúc/đọc mới |
| `deadlock-retry` | 21 | Từng khóa đầu, cạnh chờ một chiều, lỗi1213, survivor commit, retry từng thao tác, đối chứng cùng thứ tự |
| `rollback` | 6 | BEGIN, cập nhật, lỗi ứng dụng, ROLLBACK và đối soát |

## Góc nhìn writer và observer

- **Writer tự thấy:** truy vấn bằng chính connection đang làm transaction, có thể thấy dữ liệu chưa commit của nó. Các trạng thái trung gian có thể chưa khớp sổ; không áp bất biến kết quả cuối lên từng nửa thao tác này.
- **Observer thấy:** tiến trình Node khác mở connection DB mới, đọc các bảng trong một consistent snapshot. Nó không đọc `result.json` làm bằng chứng. Thông tin khóa live được lấy sau khi kết thúc snapshot đọc dữ liệu.
- Trong ca deadlock, chỉ quan sát `lock_probe` và cạnh chờ. Không nói số0/0 trong observer tự chứng minh writer đã giữ khóa; code điều phối điểm giữ khóa, bảng chờ và lỗi1213 là bằng chứng bổ sung.

## Đổi đầu vào

```bash
node experiments/concurrency/demo-terminal/run.cjs last-unit --stock 2 --label "Thầy chọn tồn 2"
node experiments/concurrency/demo-terminal/run.cjs last-unit --stock 3 --quantity 2 --label "Tồn 3, mỗi đơn mua 2"
```

Với tồn2/mỗi đơn1: hai đơn thành công, tồn0, hai biến động. Với tồn3/mỗi đơn2: chỉ một đơn thành công, tồn1, một biến động−2. Sau khi A commit, B có thể đã trừ được tồn nhưng **chưa commit**; observer chỉ thấy các transaction đã công bố trong góc nhìn của nó.

## Bằng chứng và lệnh đọc độc lập

```text
role-e-results/terminal/partstock_e_term_<run>/
  result.json                  # steps, checks, actual/expected, trạng thái
  events.jsonl                 # SQL, tham số, phản hồi, lỗi từ server
  step-XX-observer-Y.json      # SQL và dữ liệu observer độc lập tại bước đó
```

Schema được giữ lại. Script in lệnh với tên thật để bạn đọc lại:

```bash
node experiments/concurrency/demo-terminal/observe.cjs partstock_e_term_REPLACE_WITH_16HEX
```

Thay tên schema giả bằng tên in từ lượt vừa chạy. Mật khẩu lấy từ `.env.docker`: chỉ dùng root lab ở `127.0.0.1:3308`, không cần sửa tài khoản DBeaver. Cần Node có `process.loadEnvFile`, dependency backend và InnoDB bật phát hiện deadlock cho ca retry.

## Các lựa chọn khác

```bash
node experiments/concurrency/demo-terminal/run.cjs rollback
node experiments/concurrency/demo-terminal/run.cjs last-unit --verbose
node experiments/concurrency/demo-terminal/run.cjs all --auto
node experiments/concurrency/demo-terminal/run.cjs mongodb
```

- `--verbose`: in SQL và phản hồi đầy đủ; mặc định vẫn ghi đủ vào log.
- `--auto`: bỏ các lần chờ Enter, vẫn chạy observer và assertion, dùng khi nghiệm thu tự động.
- `mongodb`: gọi bộ32 ca MongoDB cũ và in bảng gọn. **Chưa chuyển32 ca này thành bài giảng Enter từng thao tác**; không mô tả đây là phiên bản Mongo tương đương ba ca SQL mới.
- Không dừng quá lâu ở cạnh đang chờ khóa: session đặt timeout600 giây. Nếu timeout, lượt đó không đạt lịch yêu cầu.

## Phạm vi và kiểm chứng

Code thực hiện nghiệp vụ bán/snapshot là mô hình SQL lab. Deadlock gọi hàm `inTransaction` thật từ backend đã build; `controlled-writer.cjs` chỉ đặt điểm dừng trước BEGIN, UPDATE và COMMIT. Nó không tự quyết định retry thay wrapper.

Output bản trước bạn gửi đã có PASS cho ba ca MySQL. **Bản Enter chi tiết này thay đổi lịch điều phối nên cần chạy lại trên máy bạn**; không lấy output trước làm kết quả cho bản mới.

Đã kiểm tra cú pháp, đối số, đối soát và cổng điều phối cục bộ. `check-steps.cjs` dùng connection giả để xác nhận chưa cấp phép thì BEGIN/UPDATE/COMMIT không chạy; nó **không kiểm tra MySQL**. Môi trường biên soạn không có Docker nên chưa nghiệm thu runtime DB bản mới.

```bash
node experiments/concurrency/demo-terminal/check-local.cjs
node experiments/concurrency/demo-terminal/check-steps.cjs
node experiments/concurrency/demo-terminal/run.cjs all --auto
```

Khi chạy DB, chỉ nghiệm thu từng ca sau khi kết thúc với mã thoát0, có `result.json` trạng thái PASS và đủ các bước/kiểm tra. Đây là thí nghiệm dữ liệu nhỏ có điều phối; không đo hiệu năng, failover hay chứng minh mọi lịch đồng thời.
