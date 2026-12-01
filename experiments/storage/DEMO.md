# Demo Storage & Management

**Phụ trách** Nguyễn Tấn Đạt (A)

## Mục tiêu

Quan sát dung lượng lưu trữ thay đổi thế nào khi thêm sản phẩm, mở rộng mô tả rồi xóa bớt dữ liệu. Hai DBMS nhận cùng dữ liệu logic gồm ID, SKU, tên, giá và mô tả. MySQL/InnoDB lưu sản phẩm và thông số trong hai bảng liên kết 1–1. MongoDB/WiredTiger nhúng thông số vào tài liệu sản phẩm.

## Chuẩn bị

Làm theo [thiết lập lab](../../README.md#thuc-nghiem) để bật `mysql-lab`, `mongo-lab` và khởi tạo replica set `rs0`. Kiểm tra hai container chạy ổn định trước khi trình bày.

```bash
docker compose --env-file .env.docker -f compose.local.yaml ps mysql-lab mongo-lab
```

Máy cần Node.js để chạy script. Bài này dùng hai dịch vụ lab và các công cụ có sẵn trong container.

## Chạy trực tiếp

Từ thư mục gốc repo, chạy một lệnh cho cả hai hệ.

```bash
node experiments/storage/run.cjs
```

Script in một JSON gồm các phần `mysql`, `mongodb` và `validation`. Cuối kết quả, chỉ cho người xem dòng sau.

```text
"validation": "PASS: exact counts, ID/price totals and all fixture values at five phases"
```

Nếu muốn lưu JSON để mở tách riêng, trên Linux hoặc macOS có thể chạy lệnh sau thay cho lệnh trên.

```bash
node experiments/storage/run.cjs > /tmp/partstock-storage-result.json
```

Script tạo schema MySQL và collection MongoDB riêng cho lượt chạy. Khi hoàn tất bình thường, script dọn các đối tượng đã tạo. Nếu lệnh thoát với lỗi, kiểm tra trạng thái container và cấu hình lab trước khi chạy lại.

## Trình tự trình bày

1. **Giới thiệu hai cách lưu.** MySQL tách hai bảng, MongoDB nhúng thông số. Mỗi run tạo cùng một bộ dữ liệu. Mô tả ban đầu dài 32 byte, lấy từ 32 ký tự hex đầu của SHA-256 trên ID dạng chuỗi.
2. **So sánh hai pha nạp dữ liệu.** Tìm `1000` và `5000` trong `mysql.phases` và `mongodb.phases`. Chỉ số `logical.count` lần lượt là 1.000 và 5.000 trên cả hai hệ.
3. **Chỉ ra tác động của mô tả dài hơn.** Pha `expanded` vẫn có 5.000 sản phẩm. Script lặp mô tả 16 lần thành 512 byte mỗi sản phẩm, nên `logical.payloadBytes` tăng từ 160.000 lên 2.560.000 byte.
4. **Đối chiếu sau khi xóa.** Pha `deleted_half` xóa ID chẵn. Cả hai hệ còn 2.500 sản phẩm và 1.280.000 byte mô tả. So sánh dung lượng cấp phát của pha này với `expanded` để thấy số bản ghi giảm một nửa nhưng cấp phát không giảm tương ứng.
5. **Kết thúc bằng `validation`.** `PASS` xác nhận số lượng, tổng ID, tổng giá và giá trị dữ liệu đã được đối chiếu ở cả năm pha, kể cả pha `empty` dùng làm mốc ban đầu.

## Đọc số liệu

| Hệ | Trường cần mở | Cách đọc |
| --- | --- | --- |
| MySQL | `tables[].dataLength`, `tables[].indexLength` | Cộng riêng từng chỉ số qua hai bảng. `dataLength` phản ánh dung lượng cấp phát cho chỉ mục phân cụm chứa dữ liệu, còn `indexLength` phản ánh các chỉ mục thứ cấp. |
| MongoDB | `size`, `storageSize`, `freeStorageSize`, `totalIndexSize` | `size` là dung lượng tài liệu chưa nén. `storageSize` phản ánh cấp phát cho dữ liệu, `freeStorageSize` là phần có thể tái sử dụng, và `totalIndexSize` là dung lượng chỉ mục. |

Trong [lượt chạy đã lưu](results-initial.json), tổng `dataLength` của MySQL đổi từ **5.029.888** xuống **4.882.432 byte** sau xóa, còn `storageSize` của MongoDB đổi từ **937.984** lên **1.159.168 byte**. Khi demo, dùng các giá trị trong JSON vừa chạy vì dung lượng cấp phát có thể thay đổi giữa các lượt.

Bài này minh họa sự khác nhau giữa dữ liệu logic và dung lượng cấp phát. Mỗi pha lấy một lần thống kê trên dữ liệu mô tả lặp. Kết luận giới hạn ở mô hình, dữ liệu và cấu hình của lượt thử.

[Mã chạy](run.cjs) · [Lược đồ MySQL](../../database/lab/storage/mysql.sql) · [Kịch bản MongoDB](../../database/lab/storage/mongodb.js) · [Báo cáo Storage](../../docs/report/3-2-storage.md)
