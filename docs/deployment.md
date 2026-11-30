# BrewLite - Hướng dẫn Triển khai (cục bộ và production)

Mục 1–8 mô tả việc triển khai Docker Compose cục bộ cho phát triển và demo trên lớp. Mục 10 mô tả production trên Render.

## Đường dẫn: bản deploy (production) và bản chạy trên máy (local)

**Dùng để demo, nộp bài hoặc gửi cho người khác: luôn dùng link production.**

| | **Production (Render)** | Local (Docker trên máy bạn) |
|---|---|---|
| Web | **https://brewlite-web-build.onrender.com** | `http://localhost:3000` |
| API | **https://brewlite-api-build.onrender.com/api/v1** | `http://localhost:3001/api/v1` |
| Health check | **https://brewlite-api-build.onrender.com/api/v1/health** | `http://localhost:3001/api/v1/health` |
| Database | `brewlite-db` trên Render (PostgreSQL 17, Singapore) | PostgreSQL trong Docker (`db`, volume `db-data`) |
| Ai truy cập được | Bất kỳ ai có Internet | Chỉ máy đang chạy `docker compose up` |
| Cập nhật khi nào | Tự động khi merge PR vào `main` và CI xanh (mục 10) | Khi bạn chạy `docker compose up --build -d` |
| Dùng khi nào | Demo, nộp bài, vấn đáp | Viết code và thử trước khi mở PR |

- `localhost` nghĩa là "chính máy đang mở trình duyệt", nên link local chỉ mở được khi Docker đang chạy trên máy đó.
- Hai bản dùng **cùng một code** nhưng **khác database**: dữ liệu tạo ở local không xuất hiện trên production và ngược lại.
- Code không viết cứng URL nào. Mỗi môi trường đặt URL qua biến `NEXT_PUBLIC_API_URL`, `CORS_ORIGIN`, `WEB_ORIGIN`: ở local là `localhost`, trên Render là các URL `onrender.com`.
- Production chạy gói Free nên ngủ khi không ai truy cập. Trước buổi demo khoảng 1 phút, mở link web và link health để đánh thức. Stack được định nghĩa trong [`docker-compose.yml`](../docker-compose.yml) (`S-04`) với các image trong `apps/api/Dockerfile` và `apps/web/Dockerfile`. Phần production và rollback được thêm trong `D-15` (P7).

## 1. Yêu cầu tiên quyết

- Docker Desktop với Docker Compose v2, chạy trên Windows/macOS/Linux.
- Git.
- Node.js là tùy chọn cho việc chỉ dùng container; cài nó nếu chạy ứng dụng ngoài container.
- PostgreSQL được cung cấp bởi Compose; không cần cài đặt PostgreSQL cục bộ riêng.

## 2. Các dịch vụ và cổng kỳ vọng

| Dịch vụ | Cổng container |                       Cổng host | Mục đích              |
| ------- | -------------: | ------------------------------: | --------------------- |
| `web`   |           3000 |                            3000 | Giao diện web Next.js |
| `api`   |           3001 |                            3001 | REST API NestJS       |
| `db`    |           5432 | `POSTGRES_PORT` (mặc định 5432) | PostgreSQL            |

Bên trong Compose, API kết nối đến host `db`, không phải `localhost`. Yêu cầu từ trình duyệt dùng URL API hiển thị trên host; cấu hình nó riêng biệt với URL cơ sở dữ liệu nội bộ của backend.

## 3. Cấu hình

1. Sao chép `.env.example` thành `.env` ở thư mục gốc repository.
2. Đặt giá trị phát triển cục bộ. Không bao giờ commit `.env` hoặc bí mật thật.
3. Cài đặt trong `.env.example`:

```dotenv
POSTGRES_DB=brewlite
POSTGRES_USER=brewlite
POSTGRES_PASSWORD=change-me-local
POSTGRES_PORT=5432
DATABASE_URL=postgresql://brewlite:change-me-local@localhost:5432/brewlite?schema=public
JWT_SECRET=<chuỗi ngẫu nhiên từ 32 ký tự trở lên>
API_PORT=3001
CORS_ORIGIN=http://localhost:3000
WEB_ORIGIN=http://localhost:3000
PAYMENT_PROVIDER=mock
PAYMENT_MOCK_MODE=success
NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
```

`JWT_SECRET` phải dài **từ 32 ký tự trở lên**. API từ chối khởi động nếu thiếu hoặc ngắn hơn ([`common/jwt-secret.ts`](../apps/api/src/common/jwt-secret.ts)). `NEXT_PUBLIC_API_URL` phải kết thúc bằng `/api/v1` (global prefix của Nest, ADR 0005).

`DATABASE_URL` trong `.env` dành cho các lệnh Prisma chạy trên máy của bạn (host `localhost`). Docker Compose xây dựng `DATABASE_URL` riêng của container API từ các giá trị `POSTGRES_*` với host `db`, nên bạn không chỉnh sửa nó cho Compose. Prisma (ADR 002) đọc nó qua `apps/api/prisma.config.ts`. `CORS_ORIGIN` phải khớp với URL mà trình duyệt dùng cho frontend, vì trình duyệt gọi API trực tiếp. Dùng thông tin đăng nhập được mã hóa URL trong `DATABASE_URL` nếu mật khẩu chứa ký tự dành riêng cho URL; Compose chèn `POSTGRES_PASSWORD` vào URL của nó nguyên trạng, nên hãy chọn mật khẩu cục bộ không có chúng. Bí mật production phải đến từ môi trường triển khai hoặc kho bí mật.

## 4. Khởi động stack

Từ thư mục gốc repository:

```powershell
docker compose up --build -d
```

Kiểm tra trạng thái và log:

```powershell
docker compose ps
docker compose logs -f api
```

Container API áp dụng các migration đang chờ (`prisma migrate deploy`) mỗi lần khởi động. Nạp dữ liệu mẫu một lần (30 sản phẩm, 5 topping, 10 khách hàng demo, tài khoản admin `admin@brewlite.vn`, khuyến mãi `BREW10` và `WELCOME20K`); seed an toàn khi chạy lại:

```powershell
docker compose exec api npm run db:seed
```

Các script Prisma trong `apps/api` (chạy chúng trong container, hoặc trên máy của bạn với cơ sở dữ liệu Compose và `DATABASE_URL` trỏ đến `localhost`):

| Script                | Lệnh Prisma             | Công dụng                                        |
| --------------------- | ----------------------- | ------------------------------------------------ |
| `npm run db:generate` | `prisma generate`       | Sinh client vào `src/generated/`                 |
| `npm run db:validate` | `prisma validate`       | Kiểm tra `prisma/schema.prisma`                  |
| `npm run db:migrate`  | `prisma migrate dev`    | Tạo và áp dụng migration trong phát triển        |
| `npm run db:deploy`   | `prisma migrate deploy` | Áp dụng các migration đã commit (CI, production) |
| `npm run db:seed`     | `prisma db seed`        | Nạp dữ liệu mẫu                                  |
| `npm run db:reset`    | `prisma migrate reset`  | Xóa và xây dựng lại cơ sở dữ liệu cục bộ         |

Mở UI tại `http://localhost:3000`; nó hiển thị đăng nhập/đăng ký trước và mở menu tại `/menu` sau khi xác thực thành công. Tiêu đề menu hiển thị tên khách hàng bên cạnh giỏ hàng; dropdown tài khoản cung cấp chi tiết hồ sơ, đổi mật khẩu, và đăng xuất. Cơ sở API là `http://localhost:3001/api/v1` (health: `http://localhost:3001/api/v1/health`).

## 5. Luồng smoke demo

1. Đăng ký hoặc đăng nhập.
2. Xác minh `GET /products` trả về menu mẫu và duyệt một đồ uống.
3. Chọn kích cỡ/topping và thêm vào giỏ hàng.
4. Tạo đơn hàng và xác minh `PENDING` cùng một định danh đơn hàng.
5. Thanh toán bằng Wallet/Card giả lập; xác minh xác nhận và `PAID`.
6. Mô phỏng thanh toán thất bại và thử lại; xác minh giỏ hàng vẫn khả dụng và hành vi idempotency đúng.
7. Xem `GET /orders/me` và xác nhận chỉ đơn hàng của người dùng đã đăng nhập xuất hiện.

## 6. Dừng và đặt lại

Dừng container trong khi giữ dữ liệu cơ sở dữ liệu:

```powershell
docker compose down
```

Để có cơ sở dữ liệu cục bộ mới, xóa volume Compose (thao tác này xóa nội dung DB cục bộ):

```powershell
docker compose down -v
```

Xây dựng lại sau khi thay đổi code hoặc phụ thuộc:

```powershell
docker compose up --build -d
```

## 7. Manifest Compose

- `db` có health check `pg_isready` và giữ dữ liệu trong volume có tên `db-data`.
- `api` chỉ khởi động sau khi `db` khỏe mạnh, chạy `prisma migrate deploy`, rồi khởi động NestJS. Health check của nó gọi `GET /api/v1/health` bên trong container. Trong lúc chạy migration, `docker compose ps` hiển thị `health: starting` (máy chậm có thể hiện `unhealthy` vài phút); khi NestJS đã khởi động xong thì chuyển sang `healthy`.
- `web` được build với `NEXT_PUBLIC_API_URL` như một build argument, vì Next.js nhúng nó tại thời điểm build. Build lại image web sau khi thay đổi nó.
- Tất cả dịch vụ chia sẻ mạng Compose riêng mặc định; chỉ cổng 3000, 3001, và cổng cơ sở dữ liệu được publish cho sử dụng cục bộ.
- Nhà cung cấp thanh toán là mock (`PAYMENT_PROVIDER=mock`); thông tin đăng nhập cục bộ là placeholder.
- `.env`, tệp cơ sở dữ liệu, và bí mật nằm ngoài Git (`.gitignore`, `.dockerignore`).

## 8. Xử lý sự cố

- **Docker daemon không khả dụng:** khởi động Docker Desktop và thử lại `docker compose ps`.
- **Cổng đã được dùng:** dừng dịch vụ xung đột hoặc thay đổi ánh xạ cổng host và URL API frontend cùng nhau.
- **API không thể đến DB:** dùng `db` làm hostname bên trong Compose; xác nhận sức khỏe DB và thông tin đăng nhập.
- **Thiếu schema/bảng:** kiểm tra `docker compose logs api` cho bước migration, sau đó chạy `docker compose exec api npm run db:seed`.
- **Trình duyệt không thể đến API:** publish cổng host API và đặt `NEXT_PUBLIC_API_URL` thành `localhost`, không phải tên dịch vụ chỉ có trong Compose.
- **Trình duyệt báo lỗi CORS:** đặt `CORS_ORIGIN` thành origin frontend chính xác (giao thức, host, và cổng), sau đó khởi động lại API (`docker compose up -d api`).
- **Web hiển thị menu trống:** kiểm tra log API, seed sản phẩm, và xác minh URL API.

## 9. Ghi chú production

Mục 1–8 chỉ nhắm đến phát triển cục bộ và demo học thuật. Triển khai công khai được mô tả ở mục 10, theo [ADR 0007](architecture/adr/0007-hosting-platform.md).

## 10. Triển khai production trên Render (web, API, PostgreSQL)

Cả ba thành phần chạy trên **một tài khoản Render**, region Singapore, gói Free. Với mỗi commit được phát hành, GitHub Actions ([`cd.yml`](../.github/workflows/cd.yml)):

1. Build image API và web, đẩy lên **GHCR** với tag là SHA của commit. Đây là bản lưu trữ của mỗi lần phát hành (đề yêu cầu đẩy image lên registry và gắn tag theo SHA).
2. Yêu cầu Render **build và deploy đúng commit đó** (`commitId`) cho cả hai service. Render tự build từ Dockerfile trong repo public này.
3. Chờ đến khi cả hai lần deploy trên Render ở trạng thái `live`, rồi gọi `/api/v1/health`.

| Thành phần | Loại trên Render | Nguồn |
| --- | --- | --- |
| `brewlite-db` | PostgreSQL 17 | Do Render quản lý; API chỉ dùng URL nội bộ |
| `brewlite-api-build` | Web Service (Public Git Repository, Docker) | Repo này, thư mục `apps/api` |
| `brewlite-web-build` | Web Service (Public Git Repository, Docker) | Repo này, thư mục `apps/web` |

Vì sao Render tự build thay vì chạy image từ GHCR: ngày 30/11/2026, các service dạng image (`brewlite-api`, `brewlite-web`) nhiều lần không khởi động được image mới trên Render, trong khi cùng image đó chạy bình thường trên máy. Chi tiết ở §10.6.

**Quy trình phát hành hằng ngày** (sau khi đã cài đặt xong 10.1–10.5):

1. Tạo nhánh mới, sửa code, mở **Pull Request** vào `main`.
2. CI chạy trên PR. Nhánh `main` được bảo vệ: cả 3 check (`API install, lint, test, build`, `Web install, lint, test, build`, `Browser E2E`) phải xanh thì nút Merge mới mở. Không ai push thẳng lên `main` được, kể cả admin.
3. **Merge PR.** CI chạy lại trên `main`. Nếu xanh, `cd.yml` **tự chạy** (`workflow_run`) cho đúng commit vừa được test.
4. Khoảng 8–12 phút sau, onrender.com chạy bản mới. Xem tiến trình ở tab **Actions → CD**. Run xanh nghĩa là cả API và web đã `live` và health check đạt.

Gắn tag `v*` vẫn dùng được để đánh dấu một phiên bản, hoặc để **deploy lại một commit cũ** khi cần rollback.

### 10.1. Tạo database

1. Render → **New → Postgres**:
   - **Name:** `brewlite-db`.
   - **Database:** `brewlite`.
   - **Region:** Singapore.
   - **PostgreSQL Version:** 17.
2. Chọn gói:
   - **Free** hết hạn **30 ngày** sau khi tạo. Có thêm 14 ngày để nâng cấp, sau đó Render xóa database cùng toàn bộ dữ liệu. Nếu dùng gói Free, hãy tạo database **trong vòng 30 ngày trước buổi chấm**, hoặc nâng lên gói trả phí nhỏ nhất. Database hiện tại tạo ngày 30/11/2026, nên **hết hạn ngày 30/12/2026**.
3. Sau khi tạo xong, copy **Internal Database URL** (dùng ở bước 10.2). Không dùng External URL cho API.

### 10.2. Tạo service API (Render tự build từ repo)

1. Render → **New → Web Service** → tab **Public Git Repository** → dán `https://github.com/<owner>/BrewLite-Assignment-2` → **Connect**. Repo public nên không cần cấp quyền GitHub cho Render.
2. Cấu hình:
   - **Name:** `brewlite-api-build`.
   - **Language:** Docker. **Branch:** `main`. **Region:** Singapore, cùng vùng với database thì mới dùng được URL nội bộ.
   - **Root Directory:** `apps/api`. **Dockerfile Path:** `./Dockerfile` (form tự ghép thành `apps/api/./Dockerfile`).
   - **Instance type:** Free ($0). Form mặc định chọn gói $7, nhớ đổi.
3. **Environment Variables:**
   - `DATABASE_URL`: Internal Database URL ở bước 10.1.
   - `JWT_SECRET`: chuỗi ngẫu nhiên **từ 32 ký tự trở lên** (nút **Generate** của Render là đủ). API từ chối khởi động nếu thiếu hoặc ngắn hơn.
   - `PAYMENT_MOCK_MODE`: `success`.
   - `CORS_ORIGIN` và `WEB_ORIGIN`: URL web (bước 10.3). Nếu chưa có, tạm để trống rồi điền sau.
4. **Advanced:**
   - **Health Check Path:** `/api/v1/health`.
   - **Auto-Deploy:** **Off**. Chỉ `cd.yml` được deploy, sau khi CI xanh.
5. **Deploy web service.** Render clone repo, build image (khoảng 1–2 phút), rồi chạy container. Container tự chạy `prisma migrate deploy` để tạo bảng, rồi mới chạy API.
6. Ghi lại URL công khai của API, dạng `https://brewlite-api-build.onrender.com`. Mở `<URL>/api/v1/health` để kiểm tra: kết quả phải là `{"status":"ok","version":"v1"}`.

### 10.3. Tạo service web (Render tự build từ repo)

1. Như bước 10.2.1: **New → Web Service → Public Git Repository**, cùng repo.
2. Cấu hình:
   - **Name:** `brewlite-web-build`.
   - **Language:** Docker. **Branch:** `main`. **Region:** Singapore.
   - **Root Directory:** `apps/web`. **Dockerfile Path:** `./Dockerfile`.
   - **Instance type:** Free ($0).
3. **Environment Variables:** `NEXT_PUBLIC_API_URL` = URL API ở bước 10.2.6 **kèm** `/api/v1`, ví dụ `https://brewlite-api-build.onrender.com/api/v1`. Render tự chuyển biến môi trường thành build argument của `docker build`, nên Next.js gắn được URL này vào JavaScript lúc build. Phải đặt biến **trước** lần build đầu, nếu không web sẽ gọi `http://localhost:3001`. Đổi biến này sau đó thì chọn **Save, rebuild, and deploy**.
4. **Advanced → Auto-Deploy:** **Off**.
5. **Deploy web service** (build khoảng 1,5 phút). Ghi lại URL web, dạng `https://brewlite-web-build.onrender.com`.

### 10.4. Nối web với API, thêm secrets

1. Trên `brewlite-api-build`, mục **Environment**: đặt **cả hai** biến bằng URL web ở bước 10.3.5, không có dấu `/` ở cuối:
   - `CORS_ORIGIN`: cho phép trình duyệt từ web gọi API. Nhận nhiều origin, cách nhau bằng dấu phẩy.
   - `WEB_ORIGIN`: API ghép biến này vào trước đường dẫn ảnh (`/images/products/1.jpg`) khi trả dữ liệu món ([`toAbsoluteImageUrl`](../apps/api/src/modules/products/products.service.ts)). Thiếu biến này thì API trả ảnh dạng `http://localhost:3000/...` và trên production ảnh không hiện.

   Gói Free không có zero-downtime: lưu biến làm API khởi động lại, mất khoảng 1 phút.
2. GitHub → repo → **Settings → Secrets and variables → Actions**, tạo hoặc sửa 4 secret:

   | Tên | Giá trị |
   | --- | --- |
   | `RENDER_API_KEY` | Render → Account Settings → **API Keys** → Create API Key |
   | `RENDER_API_SERVICE_ID` | ID của `brewlite-api-build` (dạng `srv-…`, nằm trong URL dashboard của service) |
   | `RENDER_WEB_SERVICE_ID` | ID của `brewlite-web-build` |
   | `API_PUBLIC_ORIGIN` | URL công khai của API ở bước 10.2.6, **không** có `/api/v1` |

### 10.5. Phát hành và nạp dữ liệu

1. Chạy CD đầy đủ một lần. Chọn **một** trong các cách:
   - Merge một PR bất kỳ vào `main`: CI xanh thì CD tự chạy (cách dùng hằng ngày).
   - Hoặc **Actions → CD → Run workflow** trên `main`.
   - Hoặc gắn tag (lần phát hành v1.0.0 đã làm theo cách này):

     ```powershell
     git tag v1.0.0
     git push origin v1.0.0
     ```

   `cd.yml` sẽ:
   1. Build image API và web, đẩy lên GHCR với tag là SHA.
   2. Yêu cầu Render build và deploy API rồi web, tại đúng commit đó (`commitId`).
   3. Hỏi Render trạng thái hai lần deploy, mỗi service tối đa 30 phút. Một trong hai lỗi thì run CD đỏ, và Render vẫn giữ bản cũ của service đó.
   4. Gọi `/api/v1/health` tối đa 12 lần.

2. Nạp dữ liệu mẫu một lần, chạy từ máy cá nhân trong `apps/api` (cần `npm ci` trước). Dùng **External Database URL** của `brewlite-db` (Render → database → **Connect** → tab External), và **thêm `?sslmode=require` vào cuối**, vì kết nối từ ngoài Render bắt buộc SSL. Chạy **từng dòng một, trong cùng một tab terminal**:

   ```powershell
   $s = Read-Host -AsSecureString 'Render External DATABASE_URL'
   ```
   Khi terminal hiện dòng nhắc thì mới dán URL rồi nhấn Enter (màn hình chỉ hiện `*`). Đừng dán URL vào trong câu lệnh: `Read-Host` sẽ coi nó là lời nhắc chứ không phải giá trị nhập vào.

   ```powershell
   $s.Length          # phải lớn hơn 0
   $env:DATABASE_URL = [Net.NetworkCredential]::new('', $s).Password
   npm run db:seed    # thành công: "Seed done: 30 products, 5 toppings, 11 users, 2 promotions."
   Remove-Item Env:DATABASE_URL
   ```

   Lỗi `DATABASE_URL is not set` nghĩa là `$s` rỗng: chạy lại dòng `Read-Host` trong đúng tab đó. Cảnh báo `SECURITY WARNING … treated as aliases for 'verify-full'` chỉ là thông báo, không phải lỗi.

3. Mở URL web, đăng nhập `admin@brewlite.vn` hoặc một khách demo, rồi đi hết luồng từ menu đến xác nhận đơn.
4. Ghi URL web, URL API, tag và SHA vào [release-notes.md](delivery/release-notes.md) và README.

### 10.6. Rollback và xử lý sự cố

- **Rollback:**
  - Render → service (`brewlite-api-build` hoặc `brewlite-web-build`) → **Deploys** → bấm **Rollback** ở bản chạy tốt trước đó. Hoặc **Manual Deploy → Deploy a specific commit**.
  - Hoặc gắn tag `v*` vào commit cũ, hay tạo PR revert rồi merge (CD sẽ tự deploy bản đã revert).
  - Migration đã chạy thì không bị đảo ngược. Migration mới phải tương thích ngược.
- **Merge xong nhưng CD không chạy:** CI trên `main` bị đỏ (CD chỉ chạy khi CI xanh), hoặc thay đổi trigger trong `cd.yml` chưa nằm trên `main` (GitHub chỉ chạy `workflow_run` từ bản file trên nhánh mặc định).
- **`Missing GitHub secret: …`:** thiếu secret ở bước 10.4.2. Thêm xong, mở run → **Re-run jobs**.
- **CD đỏ ở bước chờ deploy, báo `build_failed`:** Render build lỗi. Xem log build ở Render → service → **Deploys** → lần deploy đó.
- **API không lên, log báo `JWT_SECRET must be set…`:** `JWT_SECRET` thiếu hoặc ngắn hơn 32 ký tự.
- **API không lên, log báo lỗi migrate hoặc `P1001`:** `DATABASE_URL` sai, hoặc database khác vùng với API (khi đó URL nội bộ không dùng được).
- **Menu hiện chữ nhưng không hiện ảnh món:** thiếu `WEB_ORIGIN` trên API (API trả ảnh dạng `http://localhost:3000/...`). Đặt `WEB_ORIGIN` = URL web rồi lưu; không cần deploy lại web.
- **Web mở được nhưng báo lỗi mạng hoặc CORS:** `CORS_ORIGIN` trên API không có URL web, hoặc `NEXT_PUBLIC_API_URL` trên `brewlite-web-build` sai. Sửa biến; với web phải chọn **Save, rebuild, and deploy** vì URL được gắn lúc build.
- **Lần mở đầu tiên rất chậm:** service gói Free ngủ sau một thời gian không có truy cập. Trước buổi demo, mở URL web và `/api/v1/health` trước vài phút.
- **Sự cố ngày 30/11/2026, service dạng image không khởi động được:**
  - Triệu chứng: sau PR #6 và #7, service web dạng image (`brewlite-web`) deploy 4 lần liên tiếp đều "Timed out" sau 15 phút, một lần báo "Image pull failed". Container được tạo nhưng Next.js không in ra dòng log nào, rồi Render báo "no open ports detected". Service API dạng image (`brewlite-api`) cũng bị y hệt: hai lần deploy `a7e25a5`, và một lần sau khi đổi biến môi trường, dù cùng image đó trước và sau vẫn chạy được.
  - Đã kiểm tra: cùng image đó chạy bình thường trên máy (HTTP 200 sau khoảng 20 giây, giới hạn 512 MB và 0,1 CPU); cấu hình chạy (lệnh, biến môi trường, cổng) của image lỗi và image tốt giống hệt nhau; mọi layer trên GHCR đều tải được. Postman collection của PR #7 không nằm trong thư mục build của web (`apps/web`).
  - Kết luận: lỗi nằm ở khâu Render khởi động service chạy từ image kéo về, lúc được lúc không, không nằm ở code. Gói Free không có zero-downtime, nên mỗi lần khởi động lỗi là một lần sập.
  - Cách sửa: tạo `brewlite-api-build` và `brewlite-web-build` cho Render tự build từ repo (bước 10.2–10.3). `cd.yml` deploy theo `commitId` và chờ cả hai service `live`. Trước đó smoke test chỉ gọi API, nên CD vẫn báo xanh dù web deploy lỗi. Hai service cũ `brewlite-api` và `brewlite-web` không còn được dùng.
