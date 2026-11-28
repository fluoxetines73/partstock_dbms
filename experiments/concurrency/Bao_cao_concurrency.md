# Báo cáo tiến độ thực nghiệm concurrency

**Role E · PartStock · 28/11/2026**

Bộ thí nghiệm kiểm chứng UC09 (lịch sử kho), UC10 (cảnh báo tồn thấp) và UC12 (kiểm kê) khi nhiều giao dịch cùng đọc hoặc ghi. Lượt chạy ngày 28/11 trên máy Hải đạt **MySQL 38/38, MongoDB 32/32**, trạng thái chung **PASS**. Hai hệ chạy cùng 32 ca nghiệp vụ. Sáu ca riêng MySQL kiểm tra migration 004, tích hợp UC10 và xử lý deadlock. Tất cả kết quả thực tế khớp kỳ vọng.

## Thành phần hiện có

| Thư mục | Nội dung |
|---|---|
| [mysql/](mysql/) | Bộ chạy nạp migration 001–004 và seed vào database ngẫu nhiên trên mysql-lab. Dùng store UC02/04/07/08/10 của ứng dụng, phần truy vấn lịch sử/kiểm kê của E và hai ca kiểm tra khóa trong lock-cases.cjs. |
| [mongodb/](mongodb/) | Mô hình lab với dòng chứng từ nhúng, tồn và sổ biến động tách collection. Giao dịch đọc dùng snapshot, ghi dùng majority trên rs0. Mỗi lượt dùng tiền tố collection riêng. |
| [stock-ucs/](stock-ucs/) | 32 ca chung, dữ liệu mẫu, bộ chạy xuất JSON và mã đối chiếu SQLite. |
| [evidence/](evidence/) | Kết quả quan sát, kết quả mong đợi, cấu hình môi trường và trạng thái từng lần chạy. |

UC09 và UC12 dùng cấu trúc bổ sung của lab E. Trong bản ứng dụng, UC10 đã có migration 004, API và giao diện. Bộ thí nghiệm MySQL dùng trực tiếp store sửa ngưỡng của ứng dụng và đối chiếu danh sách cảnh báo với truy vấn snapshot của lab.

## Các tình huống đã kiểm chứng

| Nhóm | Kết quả mong đợi |
|---|---|
| UC09 · lịch sử và kỳ tra cứu | Chứng từ nguồn đúng, số dư đầu/cuối đúng theo khoảng [từ, đến). Bộ lọc chi tiết giữ đúng hai số dư. Dữ liệu ngày sai hoặc kỳ đảo bị từ chối. |
| UC09/10 · đọc nhất quán | Phiên đọc cũ giữ tồn 10 khi phiên bán commit 2 đơn vị. Phiên đọc mới thấy tồn 8 và cảnh báo tương ứng. |
| UC10 · ranh giới ngưỡng | Kiểm tra dưới/bằng/trên ngưỡng, ngưỡng 0, ngưỡng âm và chưa cấu hình. Bán từ 10 xuống 8 với ngưỡng 9 tạo cảnh báo thiếu 1. Hủy đơn phục hồi tồn và xóa cảnh báo. |
| UC12 · bán xen giữa | Tồn lúc đếm 10, thực đếm 9, bán 2 trước khi duyệt. Áp chênh lệch −1 vào tồn 8, cho tồn cuối 7. Sổ kho giữ mã phiếu và lý do. |
| UC12 · xác nhận đồng thời | Hai phiên duyệt cùng phiếu chỉ tạo một điều chỉnh. Hai phiếu khác nhau cùng phiên bản kiểm kê chỉ cho phiếu đầu được áp dụng. |
| UC12 · lỗi và thử lại | Lỗi sau cập nhật tồn, trước ghi sổ trả phiếu về nháp và giữ dữ liệu nhất quán. Thử lại ghi đúng một lần. Điều chỉnh gây tồn âm bị từ chối. |
| Bán tranh món cuối và ghi đồng thời | Chỉ một đơn mua được đơn vị cuối. Đơn bán và kiểm kê cùng SKU giữ đủ hai tác động. Tồn cả sáu SKU khớp tổng biến động. |

Sáu kiểm tra bổ sung của MySQL được đánh dấu scope mysql-integration trong JSON.

1. Migration 004 được áp dụng trên database mới. Chạy setup lần nữa không sinh migration mới.
2. UC02 tạo tồn 0 và ngưỡng NULL.
3. Đặt/đổi/bỏ ngưỡng bằng store UC10 giữ nguyên số lượng tồn và số dòng biến động.
4. Store đọc cảnh báo của ứng dụng trả danh sách khớp truy vấn lab, kể cả số SKU chưa cấu hình.
5. Hai giao dịch cập nhật hai dòng theo thứ tự ngược nhau gây deadlock. Hàm inTransaction của D chạy lại toàn bộ giao dịch bị hủy. Cả hai giao dịch hoàn tất và mỗi dòng tăng đúng 2.
6. Cùng hai giao dịch cập nhật theo thứ tự thống nhất hoàn tất với một lần thực thi mỗi giao dịch.

Hai ca khóa dùng bảng e_lock_probe trong database lab riêng của lượt chạy và cần InnoDB bật phát hiện deadlock. Chúng kiểm tra cơ chế thử lại của backend. Phiếu kiểm kê trong bộ thử có một dòng sản phẩm. Các lượt chạy đánh giá tính đúng đắn của dữ liệu.

## Kết quả và bằng chứng

| Môi trường | Kết quả của lượt chạy ngày 28/11 |
|---|---|
| MySQL 8.4.13/InnoDB | PASS 38/38, REPEATABLE READ, bật phát hiện deadlock. Dùng store UC02/04/07/08/10 của ứng dụng. |
| MongoDB 8.0.34 | PASS 32/32, rs0 một node, readConcern snapshot và writeConcern majority. |
| Kết quả chung | PASS 70/70. Danh sách 32 ca nghiệp vụ chung trùng nhau giữa hai hệ. |

[JSON gốc do Hải cung cấp](evidence/2026-11-28/uc-all-2026-11-28T12-02-27-877Z-0f2e20.json) ghi đầy đủ actual, expected, passed và môi trường từng hệ.

Ở ca khóa ngược thứ tự, số lần thực thi hai giao dịch sau khi sắp xếp là [1, 2]. Một giao dịch bị deadlock đã được hàm inTransaction của D chạy lại. Giá trị cuối hai dòng đều là 2. Khi hai giao dịch cùng khóa theo thứ tự 1 rồi 2, số lần thực thi là [1, 1], giá trị cuối vẫn là [2, 2].

Ca tích hợp UC10 xác nhận danh sách cảnh báo có E-COUNT-01 với tồn 7, ngưỡng 9, thiếu 2 và ba SKU chưa cấu hình. Sáu lần đặt/đổi/bỏ ngưỡng giữ nguyên số lượng tồn và số dòng biến động.

## So sánh cơ chế trên hai DBMS

| Tiêu chí | MySQL trong thí nghiệm | MongoDB trong thí nghiệm |
|---|---|---|
| Mô hình nghiệp vụ | Chứng từ, dòng chứng từ, tồn và biến động là các bảng có liên kết. | Dòng chứng từ nhúng trong document; tồn và biến động ở các collection riêng. |
| Đọc nhất quán | Giao dịch đọc REPEATABLE READ với WITH CONSISTENT SNAPSHOT giữ cùng góc nhìn trong suốt ca đọc. | Giao dịch đọc dùng readConcern snapshot, kết hợp writeConcern majority. |
| Ghi đồng thời | UC12 dùng FOR UPDATE trên dòng tồn trước khi kiểm tra phiên bản và cập nhật. Cơ chế khóa giữ đến commit/rollback. | UC12 cập nhật phiếu, tồn, biến động trong withTransaction. Thư viện có thể thử lại giao dịch với lỗi cho phép. |
| Chống ghi lặp | Chuyển trạng thái có điều kiện và ràng buộc duy nhất trên biến động nguồn. | Chuyển trạng thái có điều kiện và chỉ mục duy nhất trên SKU, loại biến động và nguồn. |
| Kết quả nghiệp vụ | Đạt đủ 32 ca chung, tồn cuối khớp sổ kho. | Đạt cùng 32 ca, tồn cuối khớp sổ kho. |
| Phép thử riêng | Hai ca có điều phối thứ tự khóa xác nhận cơ chế thử lại deadlock và cách giảm deadlock bằng thứ tự khóa. | Lượt này chưa có phép thử tương đương hai ca khóa riêng MySQL. |

MySQL dùng khóa độc quyền cho locking read và giải phóng khóa khi kết thúc giao dịch [1]. Cơ chế đọc nhất quán sử dụng phiên bản dữ liệu để phục vụ snapshot [2]. Với deadlock, ứng dụng cần có khả năng chạy lại giao dịch bị hủy và nên thống nhất thứ tự truy cập đối tượng [3]. MongoDB withTransaction hỗ trợ thử lại commit hoặc toàn bộ giao dịch khi loại lỗi cho phép [4]; readConcern snapshot cung cấp một ảnh chụp nhất quán với các điều kiện write concern tương ứng [5]. Code lab sử dụng các cơ chế này để đạt cùng bất biến kho.

## Liên hệ kiến thức trong slide

| Kiến thức Chương 6 | Thể hiện trong code và kết quả |
|---|---|
| Xung đột đọc–ghi và ghi–ghi, trang 3 | Phiên đọc xen giao dịch bán, hai đơn tranh món cuối, hai phiên duyệt cùng phiếu. |
| Khóa đọc/ghi và 2PL, trang 10–25 | MySQL FOR UPDATE minh họa khóa độc quyền giữ đến kết thúc giao dịch. Bộ thử không quan sát toàn bộ lịch cấp/nhả khóa nội bộ của DBMS. |
| Deadlock, trang 26–34 | Ca khóa ngược thứ tự tạo tình huống cần chạy lại, ca thứ tự thống nhất hoàn tất mỗi giao dịch một lần. |
| Đa phiên bản, trang 41–47 | Snapshot đang mở thấy tồn 10, phiên đọc mới thấy 8 sau khi giao dịch bán commit. |
| Kiểm tra lạc quan, trang 48–50 | Phiên bản kiểm kê được lưu khi đếm và kiểm tra lúc duyệt. Phiếu cùng phiên bản đã bị thay thế trả COUNT_SUPERSEDED. |

Ca gây lỗi rồi thử lại minh họa tính nguyên tử và rollback ở Chương 7. Timestamp ordering, giao thức validation ba pha đầy đủ, khóa đa mức và crash recovery chưa được thực nghiệm riêng trong bộ này.

## Kết luận lựa chọn cho PartStock

**Đề xuất duy trì MySQL cho ứng dụng PartStock hiện tại.** Đây là đánh giá theo bối cảnh một cửa hàng/một kho, dữ liệu quan hệ chứng từ–dòng–tồn–biến động và khả năng dùng lại các store, migration, khóa ngoại của ứng dụng. Lượt thử xác nhận các giao dịch nền UC02/04/07/08, cấu hình UC10 và thí nghiệm kiểm kê kết hợp được trên cùng schema lab.

MongoDB cũng đạt đủ 32 ca chung khi dùng giao dịch đa document, chỉ mục duy nhất và cấu hình snapshot/majority trên rs0. Mô hình nhúng dòng chứng từ có thể phù hợp với cách truy cập theo document, nhưng tồn và sổ biến động tách collection vẫn cần giao dịch chung để giữ nhất quán.

Các kết quả này hỗ trợ lựa chọn triển khai theo mô hình dữ liệu và nền tảng hiện có. Thí nghiệm dùng dữ liệu nhỏ, replica set một node và các lịch xen kẽ có điều phối. Chưa đo thông lượng, độ trễ dưới tải lớn, failover hoặc starvation. Số ca riêng MySQL phục vụ kiểm tra tích hợp và cơ chế khóa; chênh lệch số lượng ca giữa hai hệ không phải thước đo hiệu năng.

## Chạy và nghiệm thu

Chuẩn bị lab theo README, cài dependency backend từ lockfile và build. Từ gốc repo chạy:

```bash
bash experiments/concurrency/run-role-e.sh stock-ucs
```

JSON mới nằm trong role-e-results/. Điều kiện PASS gồm 38 kiểm tra MySQL và 32 kiểm tra MongoDB cùng đạt; lượt ngày 28/11 đã thỏa điều kiện này. Bộ chạy đối chiếu danh sách 32 ca chung giữa hai hệ. Sáu ca riêng MySQL kiểm tra đều phải đạt. JSON của lượt đạt đã được lưu trong evidence/.

Hải có thể chạy tiếp ngay với lab của nhóm. UC02 và UC04/07/08 đã cung cấp đầu vào. Khi review, Nam đối chiếu hai ca khóa với inTransaction; Tuấn hỗ trợ cấu hình môi trường nếu cần. [Hướng dẫn đầy đủ](README.md)


## Tài liệu tham khảo

[1] Oracle. MySQL 8.4 Reference Manual, 17.7.2.4 Locking Reads. [Tài liệu](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)

[2] Oracle. MySQL 8.4 Reference Manual, 17.7.2.3 Consistent Nonlocking Reads. [Tài liệu](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html)

[3] Oracle. MySQL 8.4 Reference Manual, 17.7.5.3 How to Minimize and Handle Deadlocks. [Tài liệu](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks-handling.html)

[4] MongoDB. Session.withTransaction, mongosh method. [Tài liệu](https://www.mongodb.com/docs/manual/reference/method/session.withtransaction/)

[5] MongoDB. Read Concern snapshot. [Tài liệu](https://www.mongodb.com/docs/manual/reference/read-concern-snapshot/)

[6] Slide môn học. Chapter 6 – Concurrency Control Techniques, trang 3, 10–34, 41–50; Chapter 7 – Database Recovery Techniques, phần Recovery Concepts.

[7] DBMS Assignment – Semester 261, mục 1.2 và 2–3, trang 1–3. Chủ đề được nghiên cứu trên hai DBMS, có demo, so sánh và kết luận theo bối cảnh.

Các nguồn web được đối chiếu ngày 28/11/2026.

Ghi chú bộ chạy: bước build gọi script build trong backend/package.json bằng npm, tương ứng lệnh đã chạy trên máy Hải. Lượt sau có thể tái hiện bằng cùng lệnh stock-ucs.
