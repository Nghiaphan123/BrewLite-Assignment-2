# Thông tin hướng dẫn DEPLOY — BrewLite Assignment 2

Tài liệu ôn vấn đáp và bàn giao. Nội dung gồm: hệ thống chạy ở đâu, cài đặt thế nào, CI/CD hoạt động ra sao, và các **luồng truy vết** (một request hay một lần deploy đi qua những file và dòng code nào). Mọi sơ đồ vẽ bằng Mermaid.

- Quyết định nền tảng: [ADR 0007](architecture/adr/0007-hosting-platform.md)
- Các bước bấm chi tiết: [deployment.md §10](deployment.md)
- Bằng chứng: [release-notes.md](delivery/release-notes.md), [ci-evidence.md](delivery/ci-evidence.md)

---

## 1. Hệ thống đang chạy ở đâu

| Thành phần | Nền tảng | URL / vị trí |
|---|---|---|
| Web Next.js 16.4.5 (`apps/web`) | Render Web Service `brewlite-web-build` (Render tự build từ `apps/web/Dockerfile`, gói Free, Singapore) | https://brewlite-web-build.onrender.com |
| API NestJS (`apps/api`) | Render Web Service `brewlite-api-build` (Render tự build từ `apps/api/Dockerfile`, gói Free, Singapore) | https://brewlite-api-build.onrender.com/api/v1 |
| PostgreSQL 17 | Render PostgreSQL `brewlite-db` (gói Free, Singapore) | Chỉ API kết nối, qua **Internal URL** |
| Kho image | GitHub Container Registry (GHCR) | `ghcr.io/nghiaphan123/brewlite-api:<sha>`, `ghcr.io/nghiaphan123/brewlite-web:<sha>`: bản lưu của mỗi lần phát hành. Container đang chạy do Render tự build từ cùng commit. |
| CI/CD | GitHub Actions | `.github/workflows/ci.yml`, `.github/workflows/cd.yml` |

Bản phát hành đầu tiên là **v1.0.0** (commit `40d8c7c`, ngày 30/11/2026). Bản hiện tại là **v1.2.0** (commit `24cf293`): từ bản này Render tự build cả API và web. Mỗi PR được merge vào `main` với CI xanh sẽ tự deploy. Muốn biết production đang chạy commit nào: Render → service → commit đang Live, hoặc lần chạy mới nhất ở **Actions → CD**.

### Bản deploy (production) và bản chạy trên máy (local)

| | **Production (Render)** | Local (Docker trên máy bạn) |
|---|---|---|
| Web | **https://brewlite-web-build.onrender.com** | `http://localhost:3000` |
| API | **https://brewlite-api-build.onrender.com/api/v1** | `http://localhost:3001/api/v1` |
| Health check | **https://brewlite-api-build.onrender.com/api/v1/health** | `http://localhost:3001/api/v1/health` |
| Database | `brewlite-db` trên Render | PostgreSQL trong Docker |
| Ai truy cập được | Bất kỳ ai có Internet | Chỉ máy đang chạy `docker compose up` |
| Cập nhật khi nào | Merge PR vào `main`, CI xanh, CD tự deploy | `docker compose up --build -d` |
| Dùng khi nào | **Demo, nộp bài, vấn đáp** | Viết code và thử trước khi mở PR |

Cùng một code, khác database và khác URL. URL không viết cứng trong code mà đặt qua biến môi trường (`NEXT_PUBLIC_API_URL`, `CORS_ORIGIN`, `WEB_ORIGIN`). Đây là lý do cùng một image chạy được ở cả hai nơi.

### Sơ đồ kiến trúc production

```mermaid
flowchart LR
    U["Trình duyệt<br/>(khách / admin)"]

    subgraph GH["GitHub"]
        R["Repo BrewLite-Assignment-2"]
        CI["Actions: CI<br/>ci.yml"]
        CD["Actions: CD<br/>cd.yml"]
        G[("GHCR<br/>brewlite-api:sha<br/>brewlite-web:sha")]
    end

    subgraph RD["Render — Singapore"]
        W["brewlite-web-build<br/>Next.js :3000<br/>(Render tự build)"]
        A["brewlite-api-build<br/>NestJS :3001<br/>+ payment mock<br/>(Render tự build)"]
        D[("brewlite-db<br/>PostgreSQL 17")]
    end

    U -- "HTTPS: trang web" --> W
    U -- "HTTPS + JWT + CORS<br/>/api/v1/*" --> A
    A -- "Internal URL<br/>(mạng nội bộ)" --> D

    R -- "PR / push main" --> CI
    CI -- "xanh trên main<br/>(workflow_run)" --> CD
    R -- "tag v* / chạy tay" --> CD
    CD -- "docker push<br/>(bản lưu, tag SHA)" --> G
    CD -- "POST /deploys {commitId}<br/>(RENDER_API_KEY)" --> RD
    RD -. "clone repo tại commit đó,<br/>tự build Dockerfile" .-> R
```

Ý chính khi trình bày:
- **Trình duyệt gọi thẳng API.** Web không làm proxy. Vì vậy cần CORS, và URL của API phải được gắn vào web lúc build.
- **Database không có cổng công khai cho app.** API dùng Internal URL. External URL chỉ dùng một lần để seed từ máy cá nhân.
- **Payment là mock chạy ngay trong API**, không có dịch vụ thanh toán thứ ba.

---

## 2. Cài đặt lần đầu (tóm tắt, chi tiết ở deployment.md §10)

```mermaid
flowchart TD
    S1["10.1 Tạo brewlite-db<br/>PostgreSQL 17, Singapore"]
    S2["10.2 Tạo brewlite-api-build<br/>Render build từ apps/api<br/>DATABASE_URL, JWT_SECRET, PAYMENT_MOCK_MODE<br/>Health check /api/v1/health, Auto-Deploy Off"]
    S3["10.3 Tạo brewlite-web-build<br/>Render build từ apps/web<br/>NEXT_PUBLIC_API_URL, Auto-Deploy Off"]
    S4["10.4 Nối web ↔ API<br/>CORS_ORIGIN + WEB_ORIGIN trên API<br/>4 secret GitHub"]
    S5["10.5 Chạy CD đầy đủ một lần<br/>(merge PR, chạy tay hoặc gắn tag)"]
    S6["Seed dữ liệu một lần<br/>npm run db:seed với External URL"]

    S1 --> S2 --> S3 --> S4 --> S5 --> S6
```

| Bước | Vì sao phải làm theo thứ tự này |
|---|---|
| Database trước API | Khi container API khởi động, nó chạy `prisma migrate deploy` trước. Không có `DATABASE_URL` thì API không lên. |
| API trước web | Web cần URL công khai của API lúc build (`NEXT_PUBLIC_API_URL`). URL này chỉ biết sau khi tạo service API. |
| CD đầy đủ sau khi có secret | `cd.yml` cần 4 secret để deploy API và web. |
| Seed cuối cùng | Bảng do migrate tạo khi API khởi động. Production không tự seed. |

### Biến môi trường và secret

| Tên | Đặt ở đâu | Bí mật? | Dùng để |
|---|---|---|---|
| `DATABASE_URL` | Render → `brewlite-api-build` | Có | Prisma kết nối database (Internal URL) |
| `JWT_SECRET` | Render → `brewlite-api-build` | Có | Ký và kiểm tra JWT. **Phải dài từ 32 ký tự trở lên**, nếu không API từ chối khởi động (`common/jwt-secret.ts`) |
| `PAYMENT_MOCK_MODE` | Render → `brewlite-api-build` | Không | `success` / `failure` cho payment mock |
| `CORS_ORIGIN` | Render → `brewlite-api-build` | Không | Origin của web được phép gọi API |
| `WEB_ORIGIN` | Render → `brewlite-api-build` | Không | Cũng được cho phép CORS, **và** được ghép vào trước đường dẫn ảnh món (`toAbsoluteImageUrl`) |
| `NEXT_PUBLIC_API_URL` | Render → `brewlite-web-build` (Render truyền vào `docker build` làm build arg) | Không | URL API được gắn vào JavaScript của web lúc build |
| `RENDER_API_KEY` | GitHub secret | Có | `cd.yml` gọi API của Render để deploy |
| `RENDER_API_SERVICE_ID`, `RENDER_WEB_SERVICE_ID` | GitHub secret | Không hẳn | ID `srv-…` của hai service |
| `API_PUBLIC_ORIGIN` | GitHub secret | Không | `https://brewlite-api-build.onrender.com`, dùng cho smoke test và để build image web lưu trên GHCR |
| `GITHUB_TOKEN` | GitHub tự cấp cho mỗi lần chạy | Có | Đăng nhập GHCR để push image |

---

## 3. CI/CD hoạt động như thế nào

### 3.1 GitHub đọc workflow ra sao

GitHub Actions tự đọc mọi file `.yml` trong `.github/workflows/`. Mỗi file có các phần chính:
- **`on:`**: sự kiện kích hoạt (push, mở PR, tag, chạy tay).
- **`jobs:`**: mỗi job chạy trên một máy ảo sạch `runs-on: ubuntu-latest`, chạy xong là xóa.
- **`steps:`**:
  - `uses:` gọi một action có sẵn, ví dụ `actions/checkout@v4`.
  - `run:` chạy lệnh shell.
- **`secrets.X`**: GitHub chèn giá trị secret vào lúc chạy, và tự che thành `***` trong log.
- **`if:`**: điều kiện để chạy hay bỏ qua một step.

### 3.2 CI (`ci.yml`): kiểm tra mỗi thay đổi

Chạy khi có **pull request** và khi **push vào `main`**. Gồm 3 job chạy song song:

```mermaid
flowchart LR
    E(["PR hoặc push main"]) --> J1 & J2 & J3
    subgraph J1["job api"]
        a1[npm ci] --> a2[lint] --> a3[prisma generate] --> a4[unit test] --> a5[migrate DB tạm] --> a6[e2e API] --> a7[build]
    end
    subgraph J2["job web"]
        w1[npm ci] --> w2[lint] --> w3[unit test] --> w4[next build]
    end
    subgraph J3["job browser-e2e"]
        b1[npm ci x3] --> b2[cài Chromium] --> b3[migrate + seed DB tạm] --> b4["Playwright: menu → giỏ → thanh toán → xác nhận"]
    end
    J1 & J2 & J3 --> OK{"Tất cả xanh?"}
    OK -- có --> M["Được merge"]
    OK -- không --> X["Check đỏ trên PR"]
```

- Database dùng trong CI là PostgreSQL **tạm** (`services: postgres` trong workflow), không phải database production.
- `JWT_SECRET` trong CI là giá trị chỉ dùng cho CI, dài đủ 32 ký tự.

### 3.3 CD (`cd.yml`): đưa bản đã kiểm tra lên production

`cd.yml` chạy trong 3 trường hợp:

| Trigger | Dòng trong `cd.yml` | Khi nào dùng |
|---|---|---|
| **`workflow_run`**: CI trên `main` kết thúc **xanh**, và lần chạy CI đó do push vào `main` | dòng 27, điều kiện ở dòng 54 | **Cách deploy hằng ngày**: merge PR là deploy |
| **push tag `v*`** | dòng 32 | Đánh dấu một phiên bản, hoặc deploy lại commit cũ để rollback |
| **`workflow_dispatch`** (chạy tay) | dòng 33 | Deploy lại bằng tay commit đang chọn |

Ba chỗ bảo đảm an toàn:
- **Nhánh `main` được bảo vệ**: chỉ vào được qua PR có CI xanh, và admin cũng không bỏ qua được.
- **`RELEASE_SHA`** (dòng 48) = commit mà CI vừa test (`workflow_run.head_sha`). Dù `main` đã có commit mới hơn, CD vẫn build đúng commit đã test.
- **`concurrency: cd-production`** (dòng 40): các lần deploy xếp hàng lần lượt, không bao giờ hủy một lần deploy đang chạy dở.

```mermaid
flowchart TD
    M(["Merge PR vào main"]) --> CIm["CI chạy trên main"]
    CIm --> OK{"CI xanh<br/>và là push vào main?"}
    OK -- "không" --> STOP(["Không deploy"])
    OK -- "có (workflow_run)" --> C1
    T(["git push tag v*"]) --> C1
    P(["Chạy tay"]) --> C1
    C1["Kiểm tra đủ 4 secret<br/>RELEASE_SHA (dòng 48, 65)"] --> C2["checkout RELEASE_SHA,<br/>tên image tag = SHA (dòng 80–89)"]
    C2 --> C3["Đăng nhập GHCR bằng GITHUB_TOKEN<br/>(dòng 91)"]
    C3 --> C4["Build + push brewlite-api, brewlite-web<br/>lên GHCR (dòng 97–111)"]
    C4 --> C5["POST api.render.com/.../deploys<br/>commitId = RELEASE_SHA cho API<br/>(dòng 113)"]
    C5 --> C6["POST .../deploys<br/>commitId = RELEASE_SHA cho web<br/>(dòng 127)"]
    C6 --> C7["Chờ API rồi web ở trạng thái live<br/>mỗi service tối đa 30 phút (dòng 140)"]
    C7 -- "build_failed / update_failed" --> FAIL(["Run đỏ, Render giữ bản cũ"])
    C7 -- "live" --> C8["Smoke test: GET /api/v1/health<br/>tối đa 12 lần (dòng 166)"]
    C8 --> END2(["Production đã cập nhật"])
```

**CI khác CD:** CI trả lời câu hỏi "code có hỏng không" và không đưa gì lên mạng. CD lấy đúng commit vừa qua CI, lưu image lên GHCR, yêu cầu Render build và chạy commit đó, rồi kiểm tra bản mới còn sống. Repo đang làm **Continuous Deployment**: merge PR có CI xanh là tự lên production, không cần bấm thêm gì.

---

## 4. Luồng truy vết (dùng khi vấn đáp)

### 4.1 Truy vết một lần phát hành: từ commit đến lúc người dùng thấy bản mới

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant GH as GitHub repo
    participant CD as Actions (cd.yml)
    participant G as GHCR
    participant R as Render API
    participant A as brewlite-api-build
    participant D as PostgreSQL

    Dev->>GH: merge PR vào main (CI của PR đã xanh)
    GH->>GH: CI chạy lại trên main → xanh
    GH->>CD: event workflow_run (CI completed, success, push)
    CD->>CD: kiểm tra secret, RELEASE_SHA = commit CI vừa test (ví dụ 40d8c7c)
    CD->>G: docker push brewlite-api, brewlite-web (tag = SHA)
    CD->>R: POST /services/{api}/deploys {commitId}
    R->>R: clone repo, build apps/api/Dockerfile
    R->>A: khởi động container
    A->>D: npx prisma migrate deploy
    alt migrate lỗi
        A-->>R: container dừng → deploy fail, bản cũ vẫn chạy
    else migrate xong
        A->>A: node dist/main.js (listen PORT)
        R->>A: GET /api/v1/health (Render health check)
        A-->>R: 200 {"status":"ok","version":"v1"}
    end
    CD->>R: POST /services/{web}/deploys {commitId}
    R->>R: clone repo, build apps/web/Dockerfile (NEXT_PUBLIC_API_URL)
    CD->>R: GET trạng thái deploy API, rồi web, cho đến khi live
    R-->>CD: live
    CD->>A: smoke GET /api/v1/health (tối đa 12 lần)
    A-->>CD: 200 → run xanh
```

| Bước | File và dòng code |
|---|---|
| Container API chạy migrate trước rồi mới chạy app | `apps/api/Dockerfile` dòng 28: `npx prisma migrate deploy && node dist/main.js` |
| API nghe ở cổng Render cấp | `apps/api/src/main.ts` dòng 35: `API_PORT ?? PORT ?? 3001` |
| Đường dẫn gốc `/api/v1` | `main.ts` dòng 15: `setGlobalPrefix('api/v1')` |
| Health check | `apps/api/src/health/health.controller.ts` dòng 9–11 |
| URL API được gắn vào web lúc build | Biến `NEXT_PUBLIC_API_URL` trên Render → `apps/web/Dockerfile` dòng 8–9 (`ARG/ENV NEXT_PUBLIC_API_URL`), `apps/web/src/lib/api.ts` dòng 6 |

### 4.2 Truy vết một request: khách đăng nhập rồi xem menu

```mermaid
sequenceDiagram
    autonumber
    actor K as Khách
    participant W as brewlite-web-build (Render)
    participant B as Trình duyệt (JS của web)
    participant A as brewlite-api-build
    participant D as PostgreSQL

    K->>W: mở https://brewlite-web-build.onrender.com
    W-->>B: HTML + JS (đã chứa URL API)
    B->>A: OPTIONS /api/v1/auth/login (preflight CORS, Origin = web)
    A-->>B: 204, Access-Control-Allow-Origin = web
    B->>A: POST /api/v1/auth/login {email, password}
    A->>A: LoginDto: @IsEmail (gõ "admin" → 400)
    A->>D: findUnique User theo email
    A->>A: bcrypt.compare(password, passwordHash)
    alt sai email hoặc mật khẩu
        A-->>B: 401 AUTH_INVALID (cùng một lỗi cho cả hai trường hợp)
    else tài khoản bị khóa
        A-->>B: 403 ACCOUNT_BLOCKED
    else đúng
        A->>A: JWT {sub, email, role}, ký bằng JWT_SECRET
        A-->>B: 200 {accessToken, user}
    end
    B->>A: GET /api/v1/products
    A->>D: SELECT products
    A->>A: ảnh "/images/products/8.jpg" → WEB_ORIGIN + đường dẫn
    A-->>B: 30 món, imageUrl = https://brewlite-web-build.onrender.com/images/...
    B->>W: GET /images/products/8.jpg
    W-->>B: ảnh (file tĩnh của Next.js)
```

| Bước | File |
|---|---|
| CORS cho phép origin của web | `main.ts` dòng 25–29 (đọc `WEB_ORIGIN` và `CORS_ORIGIN`) |
| Chỉ đăng nhập bằng email | `modules/auth/dto/login.dto.ts` (`@IsEmail`), `auth.service.ts` hàm `login` |
| Khóa ký JWT bắt buộc, không có giá trị dự phòng | `common/jwt-secret.ts` |
| Guard kiểm tra token, user bị khóa, role lấy từ database | `common/guards/jwt-auth.guard.ts` |
| Ghép đường dẫn ảnh | `modules/products/products.service.ts` hàm `toAbsoluteImageUrl` |
| Log không lộ bí mật | `common/redact.ts` dòng 3–5 (che URL `postgres://`, mật khẩu, token) |

### 4.3 Truy vết đặt đơn và thanh toán (thầy hỏi kỹ nhất phần này)

```mermaid
sequenceDiagram
    autonumber
    participant B as Trình duyệt
    participant A as brewlite-api-build
    participant D as PostgreSQL

    B->>A: POST /api/v1/orders (Bearer JWT, items, promoCode?)
    A->>D: transaction: đọc giá từ Product/Topping, tính tổng ở server
    A-->>B: 201 {id, code BL-…, status PENDING, total}
    B->>A: POST /api/v1/payments (Idempotency-Key, orderId, method)
    alt thiếu Idempotency-Key
        A-->>B: 400 IDEMPOTENCY_KEY_REQUIRED
    else key đã dùng, cùng nội dung (cùng hash)
        A-->>B: 200, trả lại kết quả cũ, replayed: true
    else key đã dùng, khác nội dung
        A-->>B: 409 IDEMPOTENCY_CONFLICT
    else lần đầu
        A->>D: BEGIN transaction
        A->>D: đơn có thuộc user này không? (không → 404)
        A->>D: assertTransition(PENDING → PAID)
        A->>D: UPDATE Product SET stock-=qty, version+=1 WHERE version = cũ (optimistic lock)
        A->>D: UPDATE Topping SET stock-=n WHERE stock >= n
        A->>D: cộng điểm, đơn → PAID, tạo Payment
        A->>D: COMMIT (lỗi ở bất kỳ bước nào → ROLLBACK toàn bộ)
        A-->>B: 200 {status PAID, replayed: false}
    end
```

---

## 5. Rollback và xử lý sự cố

| Tình huống | Cách xử lý |
|---|---|
| Bản mới bị lỗi | Render → `brewlite-api-build` hoặc `brewlite-web-build` → **Deploys** → **Rollback** ở bản tốt trước đó. Hoặc gắn tag `v*` vào commit cũ để CD deploy lại. |
| Migrate đã chạy | Deploy image cũ **không** đảo ngược migration. Migration phải tương thích ngược. |
| `Missing GitHub secret` | Thêm secret, rồi **Re-run jobs** |
| `JWT_SECRET must be set…` | Đặt `JWT_SECRET` từ 32 ký tự trở lên trên Render |
| Menu có chữ nhưng không có ảnh | Thiếu `WEB_ORIGIN` trên API, nên ảnh trả về dạng `localhost:3000` |
| Lỗi CORS / lỗi mạng | `CORS_ORIGIN` trên API không có URL web, hoặc `NEXT_PUBLIC_API_URL` trên `brewlite-web-build` sai |
| Mở lần đầu rất chậm | Gói Free ngủ khi không ai truy cập (khoảng 50 giây để thức dậy). Mở web và `/api/v1/health` trước buổi demo |
| `next build` báo SecurityFatalError | Next.js có lỗ hổng đã biết. Đã nâng lên 16.4.5 |

### Những lỗi gặp thật khi deploy v1.0.0 (kể được khi vấn đáp)

1. **CI và build bị chặn vì Next.js 16.4.2 có lỗ hổng bảo mật.** Sửa bằng cách nâng lên 16.4.5.
2. **Không tạo được service Render khi chưa có image.** Lúc đó service chạy từ image GHCR, nên phải thêm chế độ `push_only` vào `cd.yml` để đẩy image trước. Từ ngày 30/11/2026, Render tự build nên không cần bước này nữa.
3. **Ảnh món không hiện.** API ghép ảnh với `WEB_ORIGIN` mặc định là `localhost:3000`. Sửa bằng cách đặt `WEB_ORIGIN` trên Render, không phải sửa code.
4. **Seed báo `DATABASE_URL is not set`.** `Read-Host` hiểu chuỗi dán vào là câu nhắc chứ không phải giá trị nhập. Phải chạy lệnh và dán chuỗi trong **cùng một tab terminal**, và URL bên ngoài phải có `?sslmode=require`.
5. **Web rồi API không lên sau PR #6 và #7 (30/11/2026).** Service dạng image deploy nhiều lần đều "Timed out": container được tạo nhưng ứng dụng không chạy, Render báo "no open ports detected". Cùng image đó chạy tốt trên máy, cấu hình giống hệt bản tốt, và GHCR vẫn tải được. Lỗi nằm ở khâu Render khởi động service chạy từ image (lúc được lúc không), không phải do code hay Postman collection (image web chỉ build từ `apps/web`). Sửa bằng cách tạo `brewlite-api-build` và `brewlite-web-build` cho Render tự build từ repo. `cd.yml` vẫn lưu image lên GHCR, rồi deploy theo `commitId` và chờ cả hai service `live`. Trước đó smoke test chỉ kiểm tra API, nên CD vẫn báo xanh dù web lỗi.

---

## 6. Câu hỏi vấn đáp thường gặp

- **Khi nào code mới lên onrender.com?** Khi PR được merge vào `main` và CI trên `main` xanh. Khi đó `cd.yml` tự chạy qua `workflow_run`. Push thẳng lên `main` bị chặn vì nhánh được bảo vệ. Lúc PR còn mở, CI chỉ kiểm tra chứ không deploy.
- **Vì sao không deploy ngay khi có push vào `main` mà phải chờ CI trên `main`?** Để kiểm tra thêm một lần nữa: dù PR đã xanh, code sau khi merge vẫn được test lại. Nếu đỏ thì không lên production.
- **Vì sao vừa đẩy image lên GHCR vừa để Render tự build?** Đề yêu cầu có bước đẩy image lên registry và gắn tag theo commit SHA, nên mỗi lần phát hành vẫn có image trên GHCR. Nhưng Render chạy service từ image GHCR không ổn định (sự cố 30/11/2026), nên Render tự build container đang chạy từ **cùng commit đó**. Cả hai đều truy về một SHA.
- **Vì sao tag là SHA mà không dùng `latest`?** Mỗi image ứng với đúng một commit, biết chính xác code nào đang chạy. `latest` thay đổi theo thời gian nên không truy vết được.
- **Migrate chạy lúc nào?** Khi container API khởi động, **trước** khi API nhận request (`Dockerfile` dòng 28). Migrate lỗi thì container không lên và bản cũ vẫn phục vụ.
- **Bí mật nằm ở đâu?** Trong Environment của Render và GitHub secrets. Không nằm trong repo, không nằm trong image, và log tự che (`redact.ts`).
- **Vì sao image public mà vẫn an toàn?** Image không chứa bí mật nào. `DATABASE_URL` và `JWT_SECRET` chỉ được đưa vào lúc chạy. Render có truyền mọi biến môi trường vào `docker build` dưới dạng build argument, nhưng Dockerfile của API không khai báo `ARG` cho hai biến này, nên chúng không bị ghi vào image.
- **CORS dùng để làm gì?** Trình duyệt chỉ cho JavaScript của `brewlite-web-…` gọi sang domain API khi API trả về `Access-Control-Allow-Origin` khớp với domain web. Origin lạ sẽ bị chặn.
- **Smoke test kiểm tra gì?** Gọi `GET /api/v1/health` sau khi deploy, tối đa 12 lần, vì gói Free khởi động chậm. Không ra `"status":"ok"` thì run đỏ.
- **Gói Free có hạn chế gì?** Service ngủ khi không ai truy cập. Database Free **hết hạn sau 30 ngày (30/12/2026)**, có thêm 14 ngày để nâng cấp, quá hạn thì bị xóa.

## 7. Tài khoản demo (dữ liệu seed, công khai trong `apps/api/prisma/seed.ts`)

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Admin | `admin@brewlite.vn` | `123456` |
| Khách | `customer01@brewlite.test` … `customer10@brewlite.test` | `Brewlite@123` |

Chỉ đăng nhập được bằng email. Mã khuyến mãi có sẵn: `BREW10`, `WELCOME20K`.
