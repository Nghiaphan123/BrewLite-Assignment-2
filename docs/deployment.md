# BrewLite - Hướng dẫn Triển khai (cục bộ và production)

Mục 1–8 mô tả việc triển khai Docker Compose cục bộ cho phát triển và demo trên lớp. Mục 10 mô tả production trên Render.

## Đường dẫn: bản deploy (production) và bản chạy trên máy (local)

**Dùng để demo, nộp bài hoặc gửi cho người khác: luôn dùng link production.**

| | **Production (Render)** | Local (Docker trên máy bạn) |
|---|---|---|
| Web | **https://brewlite-web-nzn9.onrender.com** | `http://localhost:3000` |
| API | **https://brewlite-api-qana.onrender.com/api/v1** | `http://localhost:3001/api/v1` |
| Health check | **https://brewlite-api-qana.onrender.com/api/v1/health** | `http://localhost:3001/api/v1/health` |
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

Cả ba thành phần chạy trên **một tài khoản Render**. GitHub Actions ([`cd.yml`](../.github/workflows/cd.yml)) build image, đẩy lên GHCR với tag là SHA của commit, rồi yêu cầu Render chạy image đó.

| Thành phần | Loại trên Render | Image |
| --- | --- | --- |
| `brewlite-db` | PostgreSQL | Do Render quản lý; chỉ dùng URL nội bộ |
| `brewlite-api` | Web Service | `ghcr.io/<owner>/brewlite-api:<sha>` |
| `brewlite-web` | Web Service | `ghcr.io/<owner>/brewlite-web:<sha>` |

`<owner>` là tên tài khoản hoặc tổ chức GitHub chứa repo, viết thường (ví dụ `nghiaphan123`).

**Quy trình phát hành hằng ngày** (sau khi đã cài đặt xong 10.1–10.6):

1. Tạo nhánh mới, sửa code, mở **Pull Request** vào `main`.
2. CI chạy trên PR. Nhánh `main` được bảo vệ: cả 3 check (`API install, lint, test, build`, `Web install, lint, test, build`, `Browser E2E`) phải xanh thì nút Merge mới mở. Không ai push thẳng lên `main` được, kể cả admin.
3. **Merge PR.** CI chạy lại trên `main`. Nếu xanh, `cd.yml` **tự chạy** (`workflow_run`), build đúng commit vừa được test, deploy lên Render rồi chạy smoke test.
4. Khoảng 3–5 phút sau, onrender.com chạy bản mới. Xem tiến trình ở tab **Actions → CD**.

Gắn tag `v*` vẫn dùng được để đánh dấu một phiên bản, hoặc để **deploy lại một commit cũ** khi cần rollback.

### 10.1. Đẩy image lần đầu (bắt buộc trước khi tạo service)

Render chỉ tạo được service từ một image đã tồn tại, và các lần deploy sau chỉ được đổi tag. Vì vậy phải có image trên GHCR trước.

1. `cd.yml` phải có trên `main`. `main` được bảo vệ, nên mọi thay đổi phải đi qua PR. Với repo hiện tại, bước này đã làm xong ngày 30/11/2026.
2. GitHub → repo → tab **Actions** → **CD** → **Run workflow** → chọn nhánh `main` → tick **push_only** → **Run workflow**.
3. Run xanh nghĩa là GHCR đã có `brewlite-api:<sha>` và `brewlite-web:<sha>`. Xem ở repo → mục **Packages** bên phải trang chủ. Ghi lại `<sha>`: đó là commit đã chạy, hiện trong trang run.

### 10.2. Token GitHub để Render kéo image private

Repo `BrewLite-Assignment-2` đang public, nên package GHCR liên kết với nó cũng **public**. Khi đó Render kéo image được mà không cần credential, và ô *Credential* có thể bị mờ: cứ bỏ qua bước này. Image không chứa bí mật nào, vì `DATABASE_URL` và `JWT_SECRET` chỉ nằm trong Environment của Render.

Chỉ làm các bước dưới đây nếu repo hoặc package là private (Render báo `unauthorized` khi kéo image).

1. GitHub → avatar → **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)**.
2. Đặt tên `render-ghcr-pull`, chỉ tick quyền **`read:packages`**, chọn hạn dùng, rồi **Generate token**.
3. Render → **Workspace Settings → Container Registry Credentials → Add credential**:
   - **Registry:** GitHub.
   - **Username:** tên GitHub của bạn.
   - **Personal Access Token:** dán token vừa tạo.

   Token chỉ hiện một lần: dán thẳng vào Render, không lưu vào file hay chat.

### 10.3. Tạo database

1. Render → **New → Postgres**:
   - **Name:** `brewlite-db`.
   - **Database:** `brewlite`.
   - **Region:** Singapore.
   - **PostgreSQL Version:** 17.
2. Chọn gói:
   - **Free** hết hạn **30 ngày** sau khi tạo. Có thêm 14 ngày để nâng cấp, sau đó Render xóa database cùng toàn bộ dữ liệu. Nếu dùng gói Free, hãy tạo database **trong vòng 30 ngày trước buổi chấm**, hoặc nâng lên gói trả phí nhỏ nhất. Database hiện tại tạo ngày 30/11/2026, nên **hết hạn ngày 30/12/2026**.
3. Sau khi tạo xong, copy **Internal Database URL** (dùng ở bước 10.4). Không dùng External URL cho API.

### 10.4. Tạo service API

1. Render → **New → Web Service** → **Existing Image**:
   - **Image URL:** `ghcr.io/<owner>/brewlite-api:<sha>` (SHA từ bước 10.1).
   - **Credential:** chỉ chọn nếu image là private (xem bước 10.2). Image public thì ô này bị mờ, cứ bỏ qua.
2. Cấu hình service:
   - **Name:** `brewlite-api`.
   - **Region:** Singapore, cùng vùng với database thì mới dùng được URL nội bộ.
   - **Instance type:** Free hoặc trả phí.
3. **Environment Variables:**
   - `DATABASE_URL`: Internal Database URL ở bước 10.3.
   - `JWT_SECRET`: chuỗi ngẫu nhiên **từ 32 ký tự trở lên**. API từ chối khởi động nếu thiếu hoặc ngắn hơn.
   - `PAYMENT_MOCK_MODE`: `success`.
   - `CORS_ORIGIN` và `WEB_ORIGIN`: tạm để trống, điền ở bước 10.6.
4. **Advanced → Health Check Path:** `/api/v1/health`.
5. **Deploy Web Service.** Lúc khởi động, container tự chạy `prisma migrate deploy` để tạo bảng, rồi mới chạy API.
6. Ghi lại URL công khai của API, dạng `https://brewlite-api-xxxx.onrender.com`. Mở `<URL>/api/v1/health` để kiểm tra: kết quả phải là `{"status":"ok","version":"v1"}`.

### 10.5. Tạo service web

1. Render → **New → Web Service** → **Existing Image**:
   - **Image URL:** `ghcr.io/<owner>/brewlite-web:<sha>`.
   - **Credential:** như bước 10.4, chỉ cần khi image là private.
2. Cấu hình service:
   - **Name:** `brewlite-web`.
   - **Region:** Singapore.
3. Không cần biến môi trường nào. URL của API được gắn vào image lúc build (bước 10.6).
4. **Deploy Web Service**, rồi ghi lại URL web, dạng `https://brewlite-web-xxxx.onrender.com`.

Image tạo ở bước 10.1 chưa biết URL của API, nên trang web lúc này **chưa gọi được API**. Bước 10.6 sẽ sửa.

### 10.6. Nối web với API, thêm secrets, phát hành

1. Trên `brewlite-api`, mục **Environment**: đặt **cả hai** biến bằng URL web ở bước 10.5.4, không có dấu `/` ở cuối:
   - `CORS_ORIGIN`: cho phép trình duyệt từ web gọi API.
   - `WEB_ORIGIN`: API ghép biến này vào trước đường dẫn ảnh (`/images/products/1.jpg`) khi trả dữ liệu món ([`toAbsoluteImageUrl`](../apps/api/src/modules/products/products.service.ts)). Thiếu biến này thì API trả ảnh dạng `http://localhost:3000/...` và trên production ảnh không hiện.
2. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**, tạo 4 secret:

   | Tên | Giá trị |
   | --- | --- |
   | `RENDER_API_KEY` | Render → Account Settings → **API Keys** → Create API Key |
   | `RENDER_API_SERVICE_ID` | ID của `brewlite-api` (dạng `srv-…`, nằm trong URL dashboard của service) |
   | `RENDER_WEB_SERVICE_ID` | ID của `brewlite-web` |
   | `API_PUBLIC_ORIGIN` | URL công khai của API ở bước 10.4.6, **không** có `/api/v1` |

3. Phát hành lần đầu. Image web ở bước 10.1 chưa có URL của API, nên phải chạy CD đầy đủ một lần. Chọn **một** trong các cách:
   - Merge một PR bất kỳ vào `main`: CI xanh thì CD tự chạy (cách dùng hằng ngày).
   - Hoặc **Actions → CD → Run workflow** trên `main`, **không** tick `push_only`.
   - Hoặc gắn tag (lần phát hành v1.0.0 đã làm theo cách này):

     ```powershell
     git tag v1.0.0
     git push origin v1.0.0
     ```

   `cd.yml` sẽ:
   1. Build lại image web, gắn `NEXT_PUBLIC_API_URL = API_PUBLIC_ORIGIN/api/v1` vào lúc build.
   2. Đẩy cả hai image lên GHCR.
   3. Yêu cầu Render deploy hai image đó.
   4. Gọi `/api/v1/health` tối đa 12 lần.

4. Nạp dữ liệu mẫu một lần, chạy từ máy cá nhân trong `apps/api` (cần `npm ci` trước). Dùng **External Database URL** của `brewlite-db` (Render → database → **Connect** → tab External), và **thêm `?sslmode=require` vào cuối**, vì kết nối từ ngoài Render bắt buộc SSL. Chạy **từng dòng một, trong cùng một tab terminal**:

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

5. Mở URL web, đăng nhập `admin@brewlite.vn` hoặc một khách demo, rồi đi hết luồng từ menu đến xác nhận đơn.
6. Ghi URL web, URL API, tag và SHA vào [release-notes.md](delivery/release-notes.md) và README.

### 10.7. Rollback và xử lý sự cố

- **Rollback:** Render → service → **Manual Deploy → Deploy an existing image**, rồi nhập tag SHA trước đó. Cũng có thể gắn tag `v*` vào commit cũ, hoặc tạo PR revert rồi merge (CD sẽ tự deploy bản đã revert). Migration đã chạy thì không bị đảo ngược.
- **Merge xong nhưng CD không chạy:** CI trên `main` bị đỏ (CD chỉ chạy khi CI xanh), hoặc thay đổi trigger trong `cd.yml` chưa nằm trên `main` (GitHub chỉ chạy `workflow_run` từ bản file trên nhánh mặc định).
- **`Missing GitHub secret: …`:** thiếu secret ở bước 10.6.2. Thêm xong, mở run → **Re-run jobs**.
- **Render báo không kéo được image (`unauthorized`):** credential ở bước 10.2 sai, hoặc token thiếu quyền `read:packages` hay đã hết hạn.
- **Deploy báo lỗi `imageUrl`:** chỉ tag được phép khác. Host, owner và tên image phải giống hệt image lúc tạo service.
- **API không lên, log báo `JWT_SECRET must be set…`:** `JWT_SECRET` thiếu hoặc ngắn hơn 32 ký tự.
- **API không lên, log báo lỗi migrate hoặc `P1001`:** `DATABASE_URL` sai, hoặc database khác vùng với API (khi đó URL nội bộ không dùng được).
- **Menu hiện chữ nhưng không hiện ảnh món:** thiếu `WEB_ORIGIN` trên `brewlite-api` (API trả ảnh dạng `http://localhost:3000/...`). Đặt `WEB_ORIGIN` = URL web rồi lưu; không cần deploy lại web.
- **Web mở được nhưng báo lỗi mạng hoặc CORS:** `CORS_ORIGIN` khác URL web, hoặc image web được build khi `API_PUBLIC_ORIGIN` chưa đúng. Sửa secret rồi deploy lại (gắn tag mới, hoặc chạy tay **Actions → CD → Run workflow** trên `main`).
- **Lần mở đầu tiên rất chậm:** service gói free ngủ sau một thời gian không có truy cập. Trước buổi demo, mở URL web và `/api/v1/health` trước vài phút.