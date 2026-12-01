# Demo Indexing trên MySQL và MongoDB

**Phụ trách** Nguyễn Công Tuấn (B)

## Mục tiêu

> Trên cùng 10.000 linh kiện, em sẽ tìm một sản phẩm theo mã rồi lọc sản phẩm theo hãng và khoảng giá. Em so cách hai hệ tìm dữ liệu trước và sau khi thêm chỉ mục, sau đó đo dung lượng tăng thêm và chi phí cập nhật giá.

Dữ liệu gồm 20 hãng, mỗi hãng có 500 linh kiện với giá từ 100.000 VND, tăng 2.000 VND mỗi mức. Hai hệ cùng trả bốn trường `sku`, `name`, `brand_id` và `selling_price`. Pha **trước** chỉ có chỉ mục mặc định `PRIMARY` trên MySQL và `_id_` trên MongoDB. Pha **sau** thêm `idx_sku` cho mã linh kiện và `idx_brand_price` cho cặp hãng–giá.

## Chuẩn bị và chạy

Dùng PowerShell từ thư mục gốc repo. Bật Docker Desktop, dùng cấu hình `.env.docker` đã chuẩn bị và kiểm tra hai dịch vụ lab dưới đây. MongoDB cần `rs0` ở trạng thái `PRIMARY` và tài khoản lab đã được tạo. [Hướng dẫn chuẩn bị Docker và MongoDB](../../setup-local-docker.md#5-khởi-tạo-mongodb-replica-set-và-user-lab)

```powershell
docker compose --env-file .env.docker -f compose.local.yaml up -d --wait mysql-lab mongo-lab
docker compose --env-file .env.docker -f compose.local.yaml ps mysql-lab mongo-lab
```

Trong cấu hình mặc định, `mysql-lab` dùng cổng `3308` và `mongo-lab` dùng cổng `27018` trên máy. Chạy demo qua các khối PowerShell trong từng case. `run.cjs` tự sinh và nạp dữ liệu, đo hai hệ rồi in JSON. Case 1–2 dùng bảng tạm MySQL. Case 3–4 dùng schema MySQL riêng cho từng lượt. MongoDB tạo một collection riêng cho mỗi lượt. Runner dọn các đối tượng thử nghiệm do nó tạo. Các đoạn SQL và JavaScript bên dưới trích thao tác chính để đọc khi trình bày. [Runner](run.cjs) · [Mẫu MySQL](mysql.sql) · [Kịch bản MongoDB](mongodb.js)

## Case 1 và 2 · Chạy truy vấn trước và sau khi thêm chỉ mục

Chạy một lần cho cả hai case. Khối lệnh in kế hoạch và các bộ đếm của mẫu đầu tiên, kèm trung vị của cả 5 mẫu trong mỗi pha. `sku` ứng với Case 1 và `brand_price` ứng với Case 2.

```powershell
$queryJson = node experiments/indexing/run.cjs
if ($LASTEXITCODE -ne 0) { throw 'Lab Indexing chạy truy vấn thất bại.' }
$queryDemo = ($queryJson -join "`n") | ConvertFrom-Json
"Dataset: $($queryDemo.rows) | Làm nóng: $($queryDemo.warmupRuns) | Mẫu đo: $($queryDemo.measuredRuns)"

foreach ($case in 'sku', 'brand_price') {
    foreach ($phase in 'before', 'after') {
        $key = "${case}_${phase}"
        $mysql = $queryDemo.mysql.$key
        $mongo = $queryDemo.mongodb.$key
        $sample = $mongo.samples[0]
        $plan = $sample.winningPlan
        if ($plan.queryPlan) { $plan = $plan.queryPlan }
        $stages = while ($plan) {
            if ($plan.indexName) { "$($plan.stage) ($($plan.indexName))" }
            else { $plan.stage }
            $plan = $plan.inputStage
        }

        "`n$key"
        "MySQL | medianMs=$($mysql.medianMs)"
        $mysql.samples[0].plan
        "MongoDB | $($stages -join ' -> ') | medianMs=$($mongo.medianMs)"
        "nReturned=$($sample.nReturned), totalKeysExamined=$($sample.totalKeysExamined), totalDocsExamined=$($sample.totalDocsExamined)"
    }
}
```

Trên MySQL, đọc `rows` trong phần `actual time=… rows=… loops=…` tại bước quét hoặc tra chỉ mục. Trên MongoDB, khối lệnh in `winningPlan` từ gốc đến lá. Để theo dõi cách lấy dữ liệu, đọc từ cuối cây, bắt đầu ở `COLLSCAN` hoặc `IXSCAN`. Đối chiếu `totalKeysExamined` (số khóa chỉ mục đã xét), `totalDocsExamined` (số tài liệu đã xét) và `nReturned` (số kết quả). [MySQL EXPLAIN ANALYZE](https://dev.mysql.com/doc/refman/8.4/en/explain.html) · [MongoDB Explain Results](https://www.mongodb.com/docs/v8.0/reference/explain-results/)

### Case 1 · Tìm đúng một linh kiện bằng SKU

**Thao tác.** Chạy cùng truy vấn tìm `IDX-0004201` trước và sau khi tạo `idx_sku`. Hai hệ trả về `IDX-0004201`, tên `Part 4201`, hãng `1`, giá `520.000 VND`.

```sql
-- MySQL: chạy EXPLAIN ANALYZE trước và lặp lại sau khi thêm chỉ mục.
EXPLAIN ANALYZE FORMAT=TREE
SELECT sku, name, brand_id, selling_price
FROM indexing_products
WHERE sku = 'IDX-0004201';

ALTER TABLE indexing_products ADD INDEX idx_sku (sku);
```

```javascript
// MongoDB: products là collection lab do runner tạo.
const projection = { _id: 0, sku: 1, name: 1, brand_id: 1, selling_price: 1 };
products.find({ sku: 'IDX-0004201' }, projection).explain('executionStats');
products.createIndex({ sku: 1 }, { name: 'idx_sku' });
// Runner lặp lại lệnh explain sau khi tạo chỉ mục.
```

| Hệ | Trước | Sau | Số kết quả ở mỗi pha |
| --- | --- | --- | ---: |
| MySQL | `Table scan`, xét 10.000 dòng | `Index lookup` qua `idx_sku`, trả 1 dòng tại bước tra | 1 |
| MongoDB | `COLLSCAN`, xét 10.000 tài liệu | `IXSCAN` qua `idx_sku` rồi `FETCH`, xét 1 khóa và 1 tài liệu | 1 |

**Giải thích khi chiếu.** Trước khi có chỉ mục SKU, hai hệ phải duyệt dữ liệu để thử điều kiện trên từng bản ghi. Sau khi có chỉ mục, hai hệ tra theo giá trị SKU. MongoDB dùng `FETCH` để đọc các trường ngoài chỉ mục, chẳng hạn `name`.

### Case 2 · Lọc theo hãng và khoảng giá

**Thao tác.** Lọc `brand_id = 7`, giá từ `500.000` đến `520.000 VND` tính cả hai đầu mút. Theo bước giá 2.000 VND, hãng 7 có 11 linh kiện thỏa điều kiện. So `brand_price_before` với `brand_price_after` trong kết quả vừa chạy.

```sql
-- MySQL: chạy EXPLAIN ANALYZE trước và lặp lại sau khi thêm chỉ mục.
EXPLAIN ANALYZE FORMAT=TREE
SELECT sku, name, brand_id, selling_price
FROM indexing_products
WHERE brand_id = 7 AND selling_price BETWEEN 500000 AND 520000;

ALTER TABLE indexing_products ADD INDEX idx_brand_price (brand_id, selling_price);
```

```javascript
// MongoDB: dùng cùng projection ở Case 1.
products.find(
    { brand_id: 7, selling_price: { $gte: 500000, $lte: 520000 } },
    projection
).explain('executionStats');
products.createIndex({ brand_id: 1, selling_price: 1 }, { name: 'idx_brand_price' });
// Runner lặp lại lệnh explain sau khi tạo chỉ mục.
```

| Hệ | Trước | Sau | Số kết quả ở mỗi pha |
| --- | --- | --- | ---: |
| MySQL | `Table scan`, xét 10.000 dòng | `Index range scan` qua `idx_brand_price`, trả 11 dòng tại bước quét khoảng | 11 |
| MongoDB | `COLLSCAN`, xét 10.000 tài liệu | `IXSCAN` qua `idx_brand_price` rồi `FETCH`, xét 11 khóa và 11 tài liệu | 11 |

**Giải thích khi chiếu.** Chỉ mục ghép sắp theo hãng trước, rồi theo giá trong từng hãng. Nhờ điều kiện bằng `brand_id = 7`, hệ quản trị đi thẳng đến nhóm hãng 7 và chỉ quét đoạn giá từ 500.000 đến 520.000 VND. [MySQL Multiple-Column Indexes](https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html) · [MongoDB Compound Indexes](https://www.mongodb.com/docs/v8.0/core/indexes/index-types/index-compound/)

**Đọc thời gian của hai case.** Mỗi truy vấn ở mỗi pha có 1 lượt làm nóng và 5 mẫu để lấy trung vị, dùng cache sẵn có trong suốt lượt chạy. Runner kiểm tra `nReturned` ở từng mẫu, rồi đối chiếu bốn trường của kết quả cuối với dữ liệu sinh. Lượt lưu ngày 14/11/2026 dùng InnoDB với buffer pool 128 MiB và MongoDB `rs0` một node. [JSON kết quả đo lặp](results-repeated.json) · [Cấu hình đầy đủ](../../docs/report/3-3-indexing.md)

| Hệ | Case 1 trước → sau (ms) | Case 2 trước → sau (ms) |
| --- | ---: | ---: |
| MySQL 8.4.13 | 1,68 → 0,00527 | 1,26 → 0,0118 |
| MongoDB 8.0.34 | 2 → 0 | 2 → 0 |

MySQL lấy thời gian hoàn tất ở bước gốc của `EXPLAIN ANALYZE`. MongoDB dùng `executionTimeMillis` với độ phân giải mili giây, nên một lượt rất ngắn có thể hiện `0 ms`. Khi trình bày, dùng thời gian để so trước và sau trong từng hệ, và dùng kế hoạch cùng số bản ghi đã xét để giải thích thay đổi. [MySQL EXPLAIN ANALYZE](https://dev.mysql.com/doc/refman/8.4/en/explain.html) · [MongoDB Explain Results](https://www.mongodb.com/docs/v8.0/reference/explain-results/)

## Case 3 · Đo dung lượng của hai chỉ mục thêm vào

**Thao tác.** Nạp lại 10.000 linh kiện và lấy thống kê một lần trước và một lần sau khi tạo hai chỉ mục, trước khi chạy các batch đổi giá.

```powershell
$sizeJson = node experiments/indexing/run.cjs --index-size
if ($LASTEXITCODE -ne 0) { throw 'Lab Indexing đo dung lượng thất bại.' }
$sizeDemo = ($sizeJson -join "`n") | ConvertFrom-Json

foreach ($phase in 'before', 'after') {
    $key = "index_size_$phase"
    "`n$phase"
    $sizeDemo.mysql.$key | Format-Table index, pages, pageSizeBytes, sizeBytes | Out-String
    $sizeDemo.mongodb.$key | ConvertTo-Json -Depth 5
}
```

**Cách script đo.** MySQL chạy `ANALYZE TABLE indexing_products`, đọc số page của từng chỉ mục trong `mysql.innodb_index_stats` với `stat_name = 'size'`, rồi nhân với `@@innodb_page_size`. MongoDB đọc `indexSizes` và `totalIndexSize` từ `products.stats({ scale: 1 })` theo byte. Cả hai phép đo áp dụng cho đối tượng lab của lượt chạy. [Đo trên MySQL](run.cjs) · [Đo trên MongoDB](mongodb.js)

| Số liệu ngày 14/11/2026 | MySQL (byte) | MongoDB (byte) |
| --- | ---: | ---: |
| Chỉ mục mặc định, trước và sau | 1.589.248 (`PRIMARY`) | 4.096 (`_id_`) |
| `idx_sku` sau khi tạo | 245.760 | 135.168 |
| `idx_brand_price` sau khi tạo | 229.376 | 106.496 |
| **Tổng phần tăng thêm** | **475.136** | **241.664** |

**Giải thích khi chiếu.** Chỉ mục thêm cấu trúc lưu trữ đổi lấy khả năng tra cứu nhanh hơn. Đọc phần tăng thêm so với mốc ban đầu của từng hệ. `PRIMARY` của InnoDB là chỉ mục phân cụm, chứa cả dữ liệu dòng, còn `_id_` là chỉ mục trên trường `_id` của MongoDB. [JSON kết quả dung lượng](results-index-size.json) · [Phương pháp đo trong báo cáo](../../docs/report/3-3-indexing.md#333-index-size)

## Case 4 · Đo chi phí cập nhật cột nằm trong chỉ mục

**Thao tác.** Tăng `selling_price` thêm 1.000 VND cho đúng 1.000 linh kiện có ID từ 1 đến 1.000. Đo batch tăng giá, sau đó hoàn giá ngoài khoảng đo. Lặp 1 lượt làm nóng và 5 mẫu mỗi pha. Hai hệ đều tìm bản ghi theo khóa chính (`PRIMARY` hoặc `_id_`) để so tác động của việc duy trì chỉ mục sau khi giá thay đổi.

```powershell
$updateJson = node experiments/indexing/run.cjs --update-cost
if ($LASTEXITCODE -ne 0) { throw 'Lab Indexing đo cập nhật thất bại.' }
$updateDemo = ($updateJson -join "`n") | ConvertFrom-Json

foreach ($system in 'mysql', 'mongodb') {
    foreach ($phase in 'before', 'after') {
        $stats = $updateDemo.$system."update_cost_$phase"
        "`n$system $phase | medianMs = $($stats.medianMs)"
        $stats.samples | Format-Table elapsedMs, modified, reset, baselineMatches | Out-String
    }
}
```

```sql
-- MySQL: câu tăng giá được đo giữa hai mốc SYSDATE(6), với autocommit = 1.
UPDATE indexing_products FORCE INDEX (PRIMARY)
SET selling_price = selling_price + 1000
WHERE id BETWEEN 1 AND 1000;
```

```javascript
// MongoDB: đo thời gian gọi và chờ phản hồi của updateMany trong mongosh.
products.updateMany(
    { _id: { $gte: 1, $lte: 1000 } },
    { $inc: { selling_price: 1000 } },
    { hint: '_id_', writeConcern: { w: 'majority' } }
);
```

**Kết quả cần nhìn.** Mỗi mẫu có `modified = 1000` khi tăng giá, `reset = 1000` khi hoàn giá và `baselineMatches = 1000` khi đối chiếu giá gốc. Trong lượt lưu ngày 14/11/2026, trung vị MySQL tăng từ **8,389 lên 11,849 ms**, còn MongoDB tăng từ **21,755 lên 24,897 ms**. Dùng các số này để đối chiếu trước và sau trên từng hệ vì phạm vi đo thời gian khác nhau. [JSON kết quả cập nhật](results-update-cost.json)

**Giải thích khi chiếu.** Trong pha sau, giá mới làm thay đổi khóa `(brand_id, selling_price)` nên hệ quản trị phải duy trì thêm `idx_brand_price` khi ghi. Giá trị `sku` giữ nguyên, do đó khóa của `idx_sku` cũng giữ nguyên.

Lượt kiểm tra lệnh ngày 02/12/2026 ghi nhận trung vị MySQL **7,661 → 13,403 ms** và MongoDB **25,914 → 23,839 ms**. Cả hai hệ vẫn đạt đủ ba bộ đếm trong từng mẫu. Chỉ mục phát sinh công việc khi ghi, còn thời gian đo được có thể dao động giữa các lượt.

## Kết thúc demo

> Hai truy vấn vẫn trả 1 và 11 kết quả. Điểm khác nhau là cách tìm. Chỉ mục giúp thu hẹp số bản ghi phải xét nhưng tốn thêm dung lượng và có chi phí duy trì khi cập nhật cột được đánh chỉ mục.

Khi đọc lại ngoài buổi demo, dùng các JSON đã lưu ở từng case để xem kế hoạch đầy đủ, từng mẫu đo và kết quả đối chiếu. [README của lab](README.md) · [Báo cáo Indexing](../../docs/report/3-3-indexing.md)
