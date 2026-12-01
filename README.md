# PartStock

PartStock là ứng dụng quản lý bán hàng và tồn kho cho một cửa hàng linh kiện máy tính có một kho. Đây là bài tập lớn môn Hệ quản trị cơ sở dữ liệu (CO3021), Trường Đại học Bách khoa, ĐHQG-HCM, học kỳ 261.

## Mục lục

1. [Giới thiệu](#gioi-thieu)
2. [Công nghệ và cấu trúc dự án](#cong-nghe)
3. [Thiết lập và chạy ứng dụng](#chay-ung-dung)
4. [Dữ liệu mẫu và demo web](#demo-web)
5. [Thực nghiệm trên MySQL và MongoDB](#thuc-nghiem)
6. [Thành viên và phân công](#phan-cong)
7. [Tài liệu kỹ thuật](#tai-lieu)

<a name="gioi-thieu"></a>

## 1. Giới thiệu

Nhân viên có thể tra cứu linh kiện, lập phiếu nhập và đơn bán, theo dõi cảnh báo tồn kho. Quản lý còn có thể cập nhật dữ liệu danh mục, linh kiện và nhà cung cấp, đặt ngưỡng cảnh báo, xem doanh thu và hủy đơn. Lưu nháp giữ nguyên tồn kho. Xác nhận phiếu nhập hoặc đơn bán mới cập nhật tồn và ghi biến động kho.

Ứng dụng lưu dữ liệu trên MySQL. Nhóm dùng cả MySQL và MongoDB để thực nghiệm về lưu trữ, chỉ mục, xử lý truy vấn, giao dịch và điều khiển tương tranh. Tra cứu lịch sử kho (UC09) và kiểm kê (UC12) được trình diễn trong lab tương tranh.

<a name="cong-nghe"></a>

## 2. Công nghệ và cấu trúc dự án

| Thư mục | Nội dung |
| --- | --- |
| [`frontend/`](frontend/) | Giao diện React, Vite và CSS |
| [`backend/`](backend/) | API Node.js, Express và TypeScript. Truy cập MySQL bằng `mysql2` và câu lệnh SQL |
| [`database/`](database/) | Migration, seed SQL, dữ liệu lab và script cấu hình |
| [`experiments/`](experiments/) | Script, dữ liệu và kết quả thực nghiệm trên hai DBMS |
| [`docs/`](docs/) | Đặc tả, thiết kế và hướng dẫn demo |

[Docker Compose](compose.local.yaml) chạy ba dịch vụ riêng: `mysql-app` cho ứng dụng, `mysql-lab` và `mongo-lab` cho thực nghiệm. MySQL dùng InnoDB. MongoDB lab dùng WiredTiger và replica set một nút.

<a name="chay-ung-dung"></a>

## 3. Thiết lập và chạy ứng dụng

### 3.1. Chuẩn bị máy

Cần Git, Docker Engine hoặc Docker Desktop có Compose v2, và Node.js 26.x kèm npm. Bật Docker trước khi chạy lệnh. `docker version` phải hiện cả phần Client và Server.

```bash
git clone --branch main https://github.com/fluoxetines73/partstock_dbms.git
cd partstock_dbms
```

Tạo `.env.docker` theo hệ điều hành bằng [mục Chuẩn bị máy](docs/report/demo-tich-hop.md#chuan-bi). Mục này có khối lệnh Bash cho Linux/macOS và lệnh PowerShell cho Windows. Trên Mac Apple silicon, đặt `DOCKER_DEFAULT_PLATFORM=linux/amd64` theo hướng dẫn trước khi chạy Docker hoặc lab.

Chạy các lệnh dưới đây từ thư mục gốc repo. Nếu đã có dữ liệu, dùng lại `.env.docker` và keyfile đi cùng volume đã tạo. Xem [cách đặt tên project Compose riêng](docs/report/demo-tich-hop.md#bat-database) nếu có nhiều bản clone trên cùng máy.

### 3.2. Bật MySQL và chuẩn bị backend

```bash
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-app
npm ci --prefix backend
npm ci --prefix frontend
npm run db:setup --prefix backend
npm run token:manager --prefix backend
```

Dừng tại lệnh báo lỗi. Khi thành công, MySQL ở trạng thái `healthy`, migration báo `PASS` và lệnh cuối tạo hoặc giữ lại `APP_MANAGER_TOKEN` trong `.env.docker`.

### 3.3. Mở backend và frontend

**Terminal 1**

```bash
npm start --prefix backend
```

Mở [http://127.0.0.1:3000/ready](http://127.0.0.1:3000/ready). Phản hồi `{"status":"ready"}` xác nhận backend đã kết nối được MySQL.

**Terminal 2**

```bash
npm run dev --prefix frontend
```

Mở địa chỉ Vite in ra, thường là [http://127.0.0.1:5173](http://127.0.0.1:5173). Vào **Danh mục** và nhập giá trị `APP_MANAGER_TOKEN` trong `.env.docker` để kết nối với quyền Quản lý. Khi dùng **Tra cứu** hoặc **Doanh thu** với MySQL, tắt **Dùng dữ liệu mẫu**.

[Cách dừng dịch vụ và xử lý lỗi](docs/report/demo-tich-hop.md#xu-ly-loi)

<a name="demo-web"></a>

## 4. Dữ liệu mẫu và demo web

| Nhu cầu | Cách làm |
| --- | --- |
| Xem nhanh giao diện | Chạy frontend, mở **Tra cứu** hoặc **Doanh thu**, rồi bật **Dùng dữ liệu mẫu**. Hai màn hình này dùng dữ liệu có sẵn ở frontend. [Hướng dẫn](frontend/README.md#tra-cứu-và-doanh-thu--c) |
| Demo nghiệp vụ với MySQL app | Sau khi chạy migration, tạo danh mục, thương hiệu, nhà cung cấp và một SKU trên web. Tiếp tục với phiếu nhập, đơn bán, cảnh báo tồn, doanh thu và hủy đơn. [Kịch bản demo trực tiếp](docs/report/demo-tich-hop.md#demo-app) |
| Tái tạo dữ liệu kiểm thử | Seed SQL `001`–`003` cung cấp 5 linh kiện, 2 nhà cung cấp, chứng từ và tồn kho cho lược đồ lab. `db:setup` áp migration. Các bộ kiểm thử phù hợp nạp seed vào lược đồ thử riêng. [Bộ seed SQL](database/seed/README.md) |

<a name="thuc-nghiem"></a>

## 5. Thực nghiệm trên MySQL và MongoDB

Chuẩn bị `.env.docker` và `.mongodb/keyfile` như ở mục 3. Khởi động hai dịch vụ lab từ gốc repo.

```bash
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-lab mongo-lab
```

Khi khởi tạo project Compose lần đầu, chạy lệnh sau. Tại lời nhắc `Enter password:`, nhập giá trị `MONGO_ROOT_PASSWORD` từ `.env.docker`. Sau khi khởi tạo, MongoDB báo `Replica set rs0 is PRIMARY`.

```bash
docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab mongosh 'mongodb://127.0.0.1:27017/admin?directConnection=true' --username admin --authenticationDatabase admin --file /opt/partstock/init-mongo.js --password
```

| Chủ đề | Phụ trách | Kịch bản riêng |
| --- | --- | --- |
| Lưu trữ và quản lý dữ liệu | Đạt | [Storage & management](experiments/storage/DEMO.md) |
| Chỉ mục | Tuấn | [Indexing](experiments/indexing/DEMO.md) |
| Xử lý truy vấn | Khánh | [Query processing](experiments/query-processing/DEMO.md) |
| Giao dịch | Nam | [Transaction](experiments/transactions/DEMO.md) |
| Điều khiển tương tranh | Hải | [Concurrency control](experiments/concurrency/DEMO.md) |

Lệnh chạy của cả năm bài cũng có trong [kịch bản tổng duyệt](docs/report/demo-tich-hop.md#chay-lab).

**Phần bổ sung: sao lưu và phục hồi.** Tuấn phụ trách script, Hải kiểm chứng độc lập. Bài thực nghiệm phục hồi dữ liệu vào đích mới và đối chiếu kết quả trên hai DBMS. Xem [file kịch bản riêng](experiments/backup-restore/DEMO.md) và [lệnh chạy trong kịch bản tổng duyệt](docs/report/demo-tich-hop.md#backup-restore).

<a name="phan-cong"></a>

## 6. Thành viên và phân công

| Thành viên | Thực nghiệm | Phần ứng dụng và nhiệm vụ chung |
| --- | --- | --- |
| A · Nguyễn Tấn Đạt | Lưu trữ và quản lý dữ liệu | UC01 danh mục và thương hiệu. Khung backend, hợp nhất ERD, tích hợp và báo cáo tổng thể |
| B · Nguyễn Công Tuấn | Chỉ mục | UC02–03 linh kiện và nhà cung cấp. Môi trường, migration, seed và script sao lưu/phục hồi |
| C · Trần Võ Đại Khánh | Xử lý truy vấn | UC05–06 tra cứu và lọc, UC11 doanh thu. Khung giao diện, tài liệu API và đối chiếu tám dạng thao tác |
| D · Phạm Hoàng Nam | Giao dịch | UC04 nhập kho, UC07 bán hàng, UC08 hủy đơn. Giao dịch chứng từ, cập nhật tồn và các ca lỗi |
| E · Đào Văn Thanh Hải | Điều khiển tương tranh | UC10 cảnh báo tồn, UC09 và UC12 trong lab. Kiểm thử tích hợp, tương tranh và kiểm chứng phục hồi |

[Phân công A–E](docs/ownership.md)

<a name="tai-lieu"></a>

## 7. Tài liệu kỹ thuật

- [Đặc tả use case](docs/architecture/use-cases.md), [ERD Chen](docs/architecture/erd-integrated-review.md) và [hợp đồng API](docs/architecture/api-contract.md).
- [Kiểm thử ứng dụng](docs/report/demo-tich-hop.md#kiem-thu) và [quy ước cộng tác](CONTRIBUTING.md).
