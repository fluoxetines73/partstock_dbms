# Hướng dẫn chạy và demo PartStock

Chạy các lệnh từ thư mục chứa `compose.local.yaml`. Làm **mục 1–3** để mở ứng dụng, rồi **mục 4–7** để demo và kiểm thử.

## Mục lục

1. [Chuẩn bị máy](#chuan-bi)
2. [Bật MySQL và MongoDB](#bat-database)
3. [Mở ứng dụng](#mo-app)
4. [Demo trên giao diện](#demo-app)
5. [Chạy năm bài lab](#chay-lab)
6. [Demo sao lưu và khôi phục](#backup-restore)
7. [Chạy kiểm thử tự động](#kiem-thu)
8. [Tắt dịch vụ và xử lý lỗi](#xu-ly-loi)

<a name="chuan-bi"></a>

## 1. Chuẩn bị máy

Bật Docker Desktop hoặc Docker Engine. Máy cần Git nếu clone từ GitHub, Docker Compose v2 và Node.js 26.x kèm npm.

```bash
docker version
docker compose version
node --version
npm --version
```

**Kết quả mong đợi.** Docker hiện cả `Client` và `Server`. Ba lệnh còn lại hiện phiên bản.

Nếu lấy mã nguồn từ GitHub, chạy hai lệnh sau. Nếu đã clone hoặc giải nén bản nộp, mở terminal ngay trong thư mục đó.

```bash
git clone --branch main https://github.com/fluoxetines73/partstock_dbms.git
cd partstock_dbms
```

**Linux hoặc macOS.** Dán nguyên khối sau vào terminal, đến hết dòng `PARTSTOCK_SETUP` cuối cùng. Khối lệnh dùng Bash và OpenSSL.

```bash
bash <<'PARTSTOCK_SETUP'
set -euo pipefail
umask 077
test -f compose.local.yaml
test -f .env.docker.example

temp_dir=$(mktemp -d ./.partstock-setup.XXXXXX)
trap 'rm -rf "$temp_dir"' EXIT

if [[ ! -e .env.docker ]]; then
  cp .env.docker.example "$temp_dir/env"
  chmod 600 "$temp_dir/env"
  for name in APP_MYSQL_PASSWORD APP_MYSQL_ROOT_PASSWORD \
    LAB_MYSQL_PASSWORD LAB_MYSQL_ROOT_PASSWORD MONGO_ROOT_PASSWORD MONGO_LAB_PASSWORD
  do
    marker="__${name}__"
    if ! grep -qx "${name}=${marker}" "$temp_dir/env"; then
      printf 'Thiếu biến mẫu %s trong .env.docker.example\n' "$name" >&2
      exit 1
    fi
    password=$(openssl rand -hex 24)
    sed "s/${marker}/${password}/g" "$temp_dir/env" > "$temp_dir/env.next"
    mv "$temp_dir/env.next" "$temp_dir/env"
  done
  ln "$temp_dir/env" .env.docker
  printf '%s\n' 'Đã tạo .env.docker'
else
  printf '%s\n' 'Giữ .env.docker hiện có'
fi

if [[ ! -e .mongodb/keyfile ]]; then
  mkdir -p .mongodb
  openssl rand -base64 756 | tr -d '\r\n' > "$temp_dir/keyfile"
  test -s "$temp_dir/keyfile"
  ln "$temp_dir/keyfile" .mongodb/keyfile
  printf '%s\n' 'Đã tạo .mongodb/keyfile'
else
  printf '%s\n' 'Giữ .mongodb/keyfile hiện có'
fi
PARTSTOCK_SETUP
```

**Kết quả mong đợi.** Lần đầu hiện `Đã tạo .env.docker` và `Đã tạo .mongodb/keyfile`. Lần sau hiện `Giữ … hiện có` cho những file đã tạo.

Trên Mac Apple silicon, chạy `export DOCKER_DEFAULT_PLATFORM=linux/amd64` trong terminal dùng Docker hoặc runner lab. [Thiết lập Docker trên macOS](../../setup-local-docker-macos.md)

**Windows.** Dùng PowerShell và chạy lệnh sau. Nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` thay cho `npm` trong các mục sau.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\database\local\prepare.ps1
```

**Kết quả mong đợi.** Script tạo hoặc giữ lại hai file cấu hình và in `Preparation complete.` ở đầu thông báo cuối. [Thiết lập Docker trên Windows](../../setup-local-docker.md)

<a name="bat-database"></a>

## 2. Bật MySQL và MongoDB

Nếu máy từng chạy một bản PartStock khác và đây là bản clone mới, mở `.env.docker`
của bản mới và thêm dòng sau. Compose dùng tên này cho cả lệnh bật, xem trạng thái,
chạy lab và tắt dịch vụ.

```dotenv
COMPOSE_PROJECT_NAME=partstock-demo
```

Nếu `partstock-demo` cũng đã thuộc một bản clone khác, chọn tên riêng chưa dùng.
Dừng bản cũ trong thư mục của nó nếu bản đó đang chiếm cổng `3307`, `3308` hoặc `27018`.
Giữ cùng `.env.docker` và `.mongodb/keyfile` khi mở lại dữ liệu của một project.

**Linux và macOS.** Dán nguyên khối này một lần. Lần đầu Docker tải image nên có thể mất vài phút. **Windows PowerShell.** Chạy từng dòng sau khi bỏ `&& ` ở cuối dòng và dừng nếu một lệnh lỗi.

```bash
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait && \
docker compose --env-file .env.docker -f compose.local.yaml ps && \
docker compose --env-file .env.docker -f compose.local.yaml exec mongo-lab mongosh 'mongodb://127.0.0.1:27017/admin?directConnection=true' --username admin --authenticationDatabase admin --file /opt/partstock/init-mongo.js --password
```

**Kết quả mong đợi.** Bảng `ps` có ba dòng `mysql-app`, `mysql-lab` và `mongo-lab`, đều `healthy`. Khi thấy `Enter password:`, mở `.env.docker`, lấy phần sau dấu `=` ở dòng **`MONGO_ROOT_PASSWORD`**, dán vào terminal rồi nhấn Enter. Khi khởi tạo xong, terminal in:

```text
Replica set rs0 is PRIMARY. Run check-mongo.js with the lab user next.
```

Nếu chỉ cần mở ứng dụng, có thể chạy lệnh ngắn dưới đây để bật riêng MySQL app rồi sang mục 3. Trạng thái mong đợi là `mysql-app` `Healthy`.

```bash
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-app
```

<a name="mo-app"></a>

## 3. Mở ứng dụng

Chạy lần lượt bốn lệnh sau và dừng nếu có lỗi.

```bash
npm ci --prefix backend
npm ci --prefix frontend
npm run db:setup --prefix backend
npm run token:manager --prefix backend
```

**Kết quả mong đợi.** Migration in `PASS: applied ...` khi áp dụng các tệp còn thiếu từ 001 đến 004, hoặc `PASS: migrations 001–004 already applied` nếu đã có đủ. Lệnh cuối báo đã lưu hoặc đã có `APP_MANAGER_TOKEN` trong `.env.docker`.

**Terminal 1**, giữ backend chạy.

```bash
npm start --prefix backend
```

**Kết quả mong đợi.** Terminal in `PartStock backend: http://127.0.0.1:3000`. Mở <http://127.0.0.1:3000/ready> trong trình duyệt để kiểm tra kết nối MySQL. Kết quả là `{"status":"ready"}`.

**Terminal 2**, mở tại gốc repo và chạy frontend.

```bash
npm run dev --prefix frontend
```

**Kết quả mong đợi.** Vite in dòng `Local:` kèm địa chỉ, thường là <http://127.0.0.1:5173>. Mở địa chỉ thực tế terminal in ra. Vào **Danh mục** và nhập giá trị **`APP_MANAGER_TOKEN`** từ `.env.docker` vào ô kết nối. Khi vào **Tra cứu**, tắt **Dùng dữ liệu mẫu** để đọc dữ liệu MySQL.

<a name="demo-app"></a>

## 4. Demo trên giao diện

Trên database mới, tạo dữ liệu theo thứ tự dưới đây. Khi chạy lại, dùng tên và SKU mới ở các bước tạo.

| Bước và use case | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 · UC01 — Quản lý danh mục và thương hiệu | Tạo danh mục `RAM Demo` và hãng `Hãng Demo`. Thêm một danh mục tạm, đổi tên rồi xóa. | Danh mục tạm biến mất. Sau bước 2, thử xóa hãng đang được dùng để thấy thao tác bị từ chối. |
| 2 · UC02 — Quản lý linh kiện, thông số, giá bán<br>UC03 — Quản lý nhà cung cấp | Tạo nhà cung cấp `NCC Demo` rồi sửa thông tin liên hệ. Bấm **Thêm linh kiện** và nhập **Tên** là `RAM demo 8 GB`, **SKU** là `RAM-DEMO-01`, **Danh mục** là `RAM Demo`, **Thương hiệu** là `Hãng Demo`, **Giá bán** là `450000`. Ô **Thông số** có thể để trống. Bấm **Lưu**, sau đó sửa giá thành `470000`. | Danh sách hiện giá **470.000 VND**. |
| 3 · UC04 — Tạo/xác nhận phiếu nhập và tăng tồn kho<br>UC05 — Tra cứu sản phẩm theo mã/tên<br>UC06 — Lọc sản phẩm theo loại, hãng, giá, tồn kho | Tra cứu SKU, rồi tạo phiếu nhập cho `NCC Demo` với 5 linh kiện, giá nhập `300000`. Lưu nháp rồi xác nhận nhập. Lọc lại theo danh mục, hãng, giá 450.000–500.000 và **Còn hàng**. | Tồn giữ **0** khi lưu nháp, tăng lên **5** khi xác nhận. Mã hàng xuất hiện trong kết quả lọc. Trong **Nhập kho**, chọn **Đã xác nhận** để xem các phiếu đã xác nhận. |
| 4 · UC07 — Tạo/xác nhận đơn bán và trừ tồn kho | Tạo đơn bán 2 linh kiện, lưu nháp rồi xác nhận. Tạo thêm một đơn nháp 4 linh kiện, thử xác nhận rồi xóa nháp. | Tồn giữ **5** khi lưu nháp, giảm xuống **3** khi xác nhận đơn đầu. Đơn 4 linh kiện bị từ chối do thiếu tồn. |
| 5 · UC10 — Cảnh báo tồn kho dưới ngưỡng | Vào **Cảnh báo tồn kho**, chọn SKU vừa bán, nhập ngưỡng **4** rồi bấm **Lưu ngưỡng**. | SKU xuất hiện trong **Dưới ngưỡng** khi tồn là **3**. |
| 6 · UC11 — Báo cáo doanh thu theo thời gian<br>UC08 — Hủy đơn theo quy tắc và hoàn tồn kho | Vào **Doanh thu**, chọn khoảng ngày chứa ngày xác nhận đơn bán. Quay lại đơn bán, điền lý do rồi bấm **Hủy đơn và hoàn kho**. | Kết quả ghi rõ ngày bắt đầu và ngày kết thúc loại trừ. Sửa ô ngày mà chưa bấm **Xem báo cáo** thì số tiền vẫn đi cùng kỳ đã truy vấn. Trên DB mới, doanh thu từ **940.000 VND** về **0**. Đơn chuyển sang **Đã hủy**, tồn về **5**. Tải lại **Cảnh báo tồn kho** để thấy SKU rời danh sách **Dưới ngưỡng**. |

Để demo tám dạng thao tác của đề, dùng các bước thêm linh kiện, xóa nháp, đổi giá
và lọc kết hợp trong bảng. Lọc phiếu **Đã xác nhận** minh họa điều kiện đơn,
mở chi tiết chứng từ để minh họa join và xem doanh thu theo kỳ cho aggregate.
Demo truy vấn con `never_sold=true` qua HTTP theo ví dụ của Khánh. [Bàn giao gói C](../handoffs/c-sprint1-2.md#demo-phần-c)

Để thử quyền Nhân viên, đặt `APP_STAFF_TOKEN` riêng trong `.env.docker` trước khi bật backend. Gọi API hủy đơn bằng mã này sẽ nhận `403`. [Kiểm thử phân quyền](../../backend/tests-db/uc04-07-08.cjs) UC09 — Tra cứu lịch sử nhập/xuất/tồn và UC12 — Kiểm kê và điều chỉnh tồn kho có lý do được trình diễn trong bài Concurrency ở mục 5.

<a name="chay-lab"></a>

## 5. Chạy năm bài lab

Bật đủ ba dịch vụ và khởi tạo MongoDB theo mục 2. Các script tự tạo dữ liệu lab. Nếu bỏ qua mục mở ứng dụng, chuẩn bị backend bằng hai lệnh sau.

```bash
npm ci --prefix backend
npm run build --prefix backend
```

Chạy từng khối dưới đây tại gốc repo. Các bài in kết quả JSON chứa phần MySQL và MongoDB.

### 5.1 Storage · A

```bash
node experiments/storage/run.cjs
```

**Kết quả mong đợi.** Trường `validation` bắt đầu bằng `PASS` sau năm pha. [Báo cáo Storage](3-2-storage.md)

### 5.2 Indexing · B

```bash
node experiments/indexing/run.cjs
node experiments/indexing/run.cjs --index-size
node experiments/indexing/run.cjs --update-cost
```

**Kết quả mong đợi.** Dataset có **10.000 sản phẩm**. Truy vấn SKU trả **1** dòng, bộ lọc hãng và giá trả **11** dòng. Hai lệnh sau in kích thước chỉ mục và số liệu cập nhật giá. [Báo cáo Indexing](3-3-indexing.md) · [Kết quả mẫu](../../experiments/indexing/results-repeated.json)

### 5.3 Query processing · C

```bash
node experiments/query-processing/run.cjs
```

**Kết quả mong đợi.** Trong `evidence`, kết quả lọc có **26** SKU, số SKU chưa từng bán là **600**, doanh thu mẫu là **599.942.000 VND**. So sánh kế hoạch truy vấn và số dòng xử lý trên hai hệ. [Báo cáo Query processing](3-4-query-processing.md) · [Kết quả mẫu](../../experiments/query-processing/results-local.json)

### 5.4 Transaction · D

```bash
node --env-file=.env.docker experiments/transactions/run.cjs
```

**Kết quả mong đợi.** JSON liệt kê **10 tình huống** và `"checks_passed": 38`. Xem ca lỗi giữa giao dịch để đối chiếu rollback. [Báo cáo Transaction](3-5-transaction.md) · [Kết quả mẫu](../../experiments/transactions/results-local.json) · [Kịch bản giao dịch bằng DBeaver và mongosh](../../experiments/transactions/dbeaver/README.md)

### 5.5 Concurrency control · E

```bash
node experiments/concurrency/stock-ucs/run.cjs all --save
```

**Kết quả mong đợi.** Trạng thái chung và từng mục trong `runs` là `PASS`, MySQL có **38 kiểm tra** và MongoDB có **32 kiểm tra**. Kết quả mới được lưu trong `role-e-results/`. Xem các ca tranh món cuối, đọc lịch sử trong lúc có giao dịch khác và xác nhận kiểm kê đồng thời. [Báo cáo Concurrency](../../experiments/concurrency/Bao_cao_concurrency.md) · [Kết quả ngày 28/11](../../experiments/concurrency/evidence/2026-11-28/uc-all-2026-11-28T12-02-27-877Z-0f2e20.json)

<a name="backup-restore"></a>

## 6. Demo sao lưu và khôi phục

Bật lab theo mục 2. Hai lệnh dưới đây tạo dữ liệu mẫu, sao lưu, phục hồi vào database lab mới rồi đối chiếu kết quả.

**Linux và macOS**

```bash
docker compose --env-file .env.docker -f compose.local.yaml exec -T mysql-lab bash -o pipefail -c "tr -d '\r' | bash" < experiments/backup-restore/mysql.sh
docker compose --env-file .env.docker -f compose.local.yaml exec -T mongo-lab bash -o pipefail -c "tr -d '\r' | bash" < experiments/backup-restore/mongodb.sh
```

**Windows PowerShell**

```powershell
$compose = @('compose','--env-file','.env.docker','-f','compose.local.yaml')
Get-Content -Raw ./experiments/backup-restore/mysql.sh | docker @compose exec -T mysql-lab bash -o pipefail -c "tr -d '\r' | bash"
Get-Content -Raw ./experiments/backup-restore/mongodb.sh | docker @compose exec -T mongo-lab bash -o pipefail -c "tr -d '\r' | bash"
```

**Kết quả mong đợi.** Mỗi hệ in một dòng `PASS` như dưới đây. Dòng `Files=` cho biết vị trí tệp đối chiếu trong container. Cả hai hệ có cùng sáu chỉ số, gồm tổng tồn **11** và tổng tiền đơn xác nhận **1.830.000 VND**. [Báo cáo backup/restore](3-7-backup-restore.md) · [Log MySQL](../../experiments/concurrency/evidence/restore-mysql.log) · [Log MongoDB](../../experiments/concurrency/evidence/restore-mongodb.log)

```text
PASS: MySQL before and after restore match.
PASS: MongoDB before and after restore match.
```

<a name="kiem-thu"></a>

## 7. Chạy kiểm thử tự động

Bật `mysql-lab` và cài dependency theo mục 3. Giữ cổng `3101` và `5174` rảnh để Playwright tự mở backend và frontend kiểm thử.

```bash
npm test --prefix backend
npm run test:db --prefix backend
node --env-file=.env.docker backend/tests-db/uc02-03.cjs
node --env-file=.env.docker backend/tests-db/queries.cjs
npm run test:db:documents --prefix backend
npm run build --prefix frontend
npm exec --prefix frontend -- playwright install chromium
npm test --prefix frontend
```

**Kết quả mong đợi.** Backend báo **11 test đạt**, các bài HTTP/MySQL lab in `PASS`, Playwright báo **19 passed**. Nếu Playwright báo thiếu thư viện Linux để chạy Chromium, xem hướng dẫn chi tiết. [Kiểm thử frontend](../../frontend/README.md)

<a name="xu-ly-loi"></a>

## 8. Tắt dịch vụ và xử lý lỗi

**Tắt sau khi demo.** Nhấn `Ctrl+C` ở hai terminal của app, rồi chạy lệnh dưới đây. `stop` giữ dữ liệu trong volume.

```bash
docker compose --env-file .env.docker -f compose.local.yaml stop
```

**Báo `port is already allocated`.** Kiểm tra container đang chiếm cổng `3307`, `3308` hoặc `27018`. Nếu đó là bản PartStock đang chạy, dừng Compose bằng lệnh trên trong thư mục của bản đó trước.

```bash
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

**Báo `Authentication failed`, `Access denied` hoặc `unhealthy` sau khi clone sang thư mục khác.** Cả hai bản clone mặc định dùng project Compose `partstock-local` và có thể dùng chung volume. Nếu muốn mở lại dữ liệu cũ, dùng `.env.docker` và `.mongodb/keyfile` đã đi cùng volume đó. Nếu muốn thử trên database riêng, đặt tên project ở mục 2 rồi chạy lại.
Nếu đã bật bằng `-p partstock-demo`, thêm cùng tham số đó vào lệnh tắt:

```bash
docker compose -p partstock-demo --env-file .env.docker -f compose.local.yaml stop
```

`down -v` xóa volume cùng dữ liệu bên trong.

**Kết nối bằng DBeaver.** Cổng mặc định là `127.0.0.1:3307` cho MySQL app, `127.0.0.1:3308` cho MySQL lab, và `127.0.0.1:27018` cho MongoDB lab. [Hướng dẫn cấu hình kết nối](../../setup-local-docker.md#7-kết-nối-dbeaver)
