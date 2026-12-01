# Demo sao lưu và phục hồi trên MySQL và MongoDB

**Phụ trách** Nguyễn Công Tuấn (B) và Đào Văn Thanh Hải (E)

## Mục tiêu

> Nếu chỉ còn bản sao lưu, mình có khôi phục được dữ liệu PartStock vào một database trống không? Em sẽ sao lưu cùng một bộ dữ liệu trên MySQL và MongoDB, phục hồi vào đích mới rồi đối chiếu số lượng, tổng tồn và tổng tiền bán.

## Chuẩn bị

Mở PowerShell ở gốc repo. Bật Docker Desktop và dùng `.env.docker` đã chuẩn bị. Xác nhận `mysql-lab` ở cổng `3308` và `mongo-lab` ở cổng `27018` đều `healthy`. MongoDB cần replica set `rs0` ở trạng thái `PRIMARY`. Chạy các khối PowerShell trong cùng cửa sổ. [Hướng dẫn Docker và khởi tạo MongoDB](../../setup-local-docker.md)

```powershell
$backupCompose = @('compose', '--env-file', '.env.docker', '-f', 'compose.local.yaml')
docker @backupCompose up -d --wait mysql-lab mongo-lab
if ($LASTEXITCODE -ne 0) { throw 'Không khởi động được hai lab.' }
docker @backupCompose ps mysql-lab mongo-lab
```

Mỗi script tự tạo nguồn `ps_br_src_*` và phục hồi vào đích mới `ps_br_dst_*` trên container lab tương ứng. Dữ liệu nguồn giữ nguyên trong khi sao lưu. Script giữ cả nguồn, đích và các file của lượt chạy để đối chiếu.

**Dữ liệu demo.** Hai hệ có cùng hai sản phẩm `RAM-KIN-08` và `SSD-KIN-500`, một đơn đã xác nhận với hai dòng và hai bản ghi tồn. Đơn gồm 2 RAM giá 420.000 VND mỗi chiếc và 1 SSD giá 990.000 VND, tổng **1.830.000 VND**. Tồn tương ứng là 7 và 4, tổng **11 linh kiện**. [Fixture MySQL](mysql.sh) · [Fixture MongoDB](mongodb.sh)

## Case 1 · MySQL xuất file SQL và nạp vào schema trống

**Chạy demo.** Script tạo bốn bảng InnoDB, nạp dữ liệu mẫu, lấy số liệu nguồn, dump rồi nạp vào schema đích mới. [Script MySQL](mysql.sh)

```powershell
Get-Content -Raw -Encoding utf8 -LiteralPath 'experiments/backup-restore/mysql.sh' |
    docker @backupCompose exec -T mysql-lab bash -o pipefail -c "tr -d '\r' | bash"
if ($LASTEXITCODE -ne 0) { throw 'Demo MySQL Backup/Restore thất bại.' }
```

**Thao tác chính trong script.** `$src` và `$dst` là tên nguồn và đích của lượt chạy, `$work` là thư mục chứa bản sao lưu bên trong container.

```bash
mysqldump --user=root --single-transaction --skip-lock-tables \
    --skip-add-drop-table --no-tablespaces --set-gtid-purged=OFF \
    --result-file="$work/mysql.sql" "$src"
mysql --user=root -e "CREATE DATABASE \`$dst\`"
mysql --user=root "$dst" < "$work/mysql.sql"
```

**Khi chiếu.** Chỉ `Source=` và `Target=` để thấy hai schema tách biệt. Dòng `2  1  2  2  11  1830000` xuất hiện trước và sau restore, theo thứ tự sáu chỉ số ở bảng bên dưới. Dòng cuối là `PASS: MySQL before and after restore match.`

**Giải thích.** `mysqldump --single-transaction` đọc dữ liệu InnoDB từ một trạng thái nhất quán trong phiên dump. File `mysql.sql` chứa các lệnh tạo bảng và nạp dữ liệu. Khi MySQL thực thi file này trong schema trống, các bảng và dữ liệu được dựng lại. Tổng tiền được kiểm tra bằng cách nối đơn đã xác nhận với bảng dòng đơn và cộng `quantity × unit_price`. [Tài liệu mysqldump](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html)

## Case 2 · MongoDB xuất archive và phục hồi sang database mới

**Chạy demo.** Script tạo ba collection, nạp cùng dữ liệu mẫu, lấy số liệu nguồn, dump thành archive rồi kiểm tra đích trống trước khi phục hồi. [Script MongoDB](mongodb.sh)

```powershell
Get-Content -Raw -Encoding utf8 -LiteralPath 'experiments/backup-restore/mongodb.sh' |
    docker @backupCompose exec -T mongo-lab bash -o pipefail -c "tr -d '\r' | bash"
if ($LASTEXITCODE -ne 0) { throw 'Demo MongoDB Backup/Restore thất bại.' }
```

**Thao tác chính trong script.** `BR_SRC` và `BR_DST` là tên database của lượt chạy. `tool_args` chứa cấu hình kết nối lab mà script lấy từ container.

```bash
mongodump "${tool_args[@]}" --db "$BR_SRC" --archive="$work/mongo.archive"
mongorestore "${tool_args[@]}" --stopOnError --archive="$work/mongo.archive" \
    --nsInclude="$BR_SRC.*" --nsFrom="$BR_SRC.*" --nsTo="$BR_DST.*"
```

**Khi chiếu.** Tìm `Target is empty`, sau đó chỉ dòng `5 document(s) restored successfully. 0 document(s) failed to restore.` Hai dòng JSON trước và sau trùng sáu giá trị trong bảng. Dòng cuối là `PASS: MongoDB before and after restore match.`

**Giải thích.** `mongodump --archive` ghi bản sao lưu dạng nhị phân. `--nsInclude` chọn các collection của nguồn, còn `--nsFrom` và `--nsTo` chuyển tên database khi phục hồi. MongoDB báo 5 document vì có 2 sản phẩm, 2 bản ghi tồn và 1 document đơn bán. Hai dòng đơn nằm trong mảng `lines` của document đó và vẫn được đếm khi đối chiếu. [Tài liệu mongodump](https://www.mongodb.com/docs/database-tools/mongodump/) · [Tài liệu mongorestore](https://www.mongodb.com/docs/database-tools/mongorestore/)

## Đối chiếu kết quả

| Chỉ số | Trước backup | Sau restore |
| --- | ---: | ---: |
| Sản phẩm | 2 | 2 |
| Đơn đã xác nhận | 1 | 1 |
| Dòng đơn | 2 | 2 |
| Bản ghi tồn | 2 | 2 |
| Tổng tồn (linh kiện) | 11 | 11 |
| Tổng tiền đơn đã xác nhận (VND) | 1.830.000 | 1.830.000 |

Cả hai script dùng cùng bảng kỳ vọng cho nguồn lẫn đích. Dòng `PASS` chỉ xuất hiện sau khi kiểm tra đủ sáu giá trị. `Files=` trỏ đến thư mục trong container. MySQL lưu `before.tsv` và `after.tsv`, còn MongoDB lưu `before.json` và `after.json`. Cả hai giữ `backup.log`, `restore.log`, `tool-version.txt` và `dump-bytes.txt`.

| Lượt kiểm chứng của Hải ngày 16/11/2026 | Backup (giây) | Restore (giây) | Dung lượng (byte) |
| --- | ---: | ---: | ---: |
| MySQL 8.4.13, InnoDB | 0,033 | 0,077 | 4.437 |
| MongoDB 8.0.34, `rs0` một node, Database Tools 100.20.0 | 0,028 | 0,096 | 1.781 |

Số đo trên lấy từ một lượt chạy với dữ liệu mẫu nhỏ. Khi demo, đọc thời gian và dung lượng của lượt vừa chạy. Tiêu chí chính là phục hồi thành công vào đích trống và khớp các chỉ số nghiệp vụ. [Log MySQL](../concurrency/evidence/restore-mysql.log) · [Log MongoDB](../concurrency/evidence/restore-mongodb.log)

## Kết thúc demo

> Cả hai bản sao lưu đều phục hồi được vào đích mới. Sau khi khôi phục, mình mở dữ liệu đích để kiểm tra lại đủ hai sản phẩm, một đơn bán có hai dòng, tồn 11 và tổng tiền 1.830.000 VND.

[README lab](README.md) · [Báo cáo Backup/Restore](../../docs/report/3-7-backup-restore.md)
