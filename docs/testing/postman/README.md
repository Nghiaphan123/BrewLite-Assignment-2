# Kiểm thử API bằng Postman (Assignment 2)

Collection `BrewLite.postman_collection.json` kiểm thử toàn bộ API của Assignment 2, đường dẫn cơ sở `/api/v1`: **79 request, 147 kiểm tra tự động, chia 9 nhóm.**

Collection lấy từ bộ Postman của Assignment 1. Hai bản có cùng các route, chỉ khác tiền tố (`/api` và `/api/v1`), và tiền tố này nằm trong biến `{{baseUrl}}`. AS2 có thêm request `GET /health`.

| Nhóm | Nội dung | Yêu cầu |
| --- | --- | --- |
| 00 Kiểm tra API | Gốc `/api/v1` trả lời; `GET /health` trả `{"status":"ok","version":"v1"}`; phản hồi dưới 500 ms | NFR-01 |
| 01 Sản phẩm | Danh sách, chi tiết, id không tồn tại, id sai định dạng | FR-01, FR-02 |
| 02 Tài khoản | Đăng ký, email trùng, mật khẩu yếu, tên ngắn, đăng nhập sai/đúng, `/auth/me`, đổi mật khẩu | FR-04, NFR-02 |
| 03 Khuyến mãi | Mã `BREW10` hợp lệ, mã chưa đủ đơn tối thiểu, mã không tồn tại | FR-12 |
| 04 Giỏ hàng | Lưu giỏ (gộp dòng trùng), đọc, món không tồn tại, xóa giỏ, gọi khi không có token | FR-03 |
| 05 Đặt đơn | Không có token, giỏ rỗng, size sai, số lượng 0, món lạ, đơn có mã giảm giá, giá client gửi lên bị bỏ qua | FR-05, FR-09, FR-12, NFR-06 |
| 06 Thanh toán | Thiếu `Idempotency-Key`, `orderId` sai định dạng, thanh toán bằng Ví, gửi lại cùng key, cùng key khác nội dung, thanh toán lại đơn đã PAID | FR-06, FR-10 |
| 07 Lịch sử đơn | Lịch sử, chi tiết theo mã, cộng điểm, chi tiết theo id trả 404, mã lạ, không có token; khách tự hủy đơn đã thanh toán và được hoàn tiền, hủy lại bị 409, hủy mã lạ bị 404; khách tự đổi trạng thái bị 403 | FR-07, FR-08, FR-13 |
| 08 Quản trị | Khách gọi bị 403; admin xem món kèm công thức và ghi lại công thức (công thức rỗng bị 400); xem nguyên liệu, nhập hàng, kiểm kê, lịch sử nhập, trùng tên nguyên liệu bị 409; giá và tồn kho topping; khóa/mở khóa tài khoản; tạo/tắt mã khuyến mãi; đổi trạng thái đơn PAID → PREPARING → READY → COMPLETED; chuyển sai bị 409; hủy đơn | Quản trị |

## Cách collection chạy

- Mọi request dùng **Bearer `{{token}}`**. Request công khai đặt *No Auth*, request quản trị dùng `{{adminToken}}`.
- Các request chạy nối tiếp và truyền dữ liệu cho nhau qua biến của collection (`productId`, `token`, `orderId`, `orderCode`…), nên phải **chạy cả collection theo đúng thứ tự**.
- Mỗi lần chạy tự đăng ký một tài khoản `postman_…@brewlite.test`, tạo 3 đơn hàng (một đơn được khách tự hủy và hoàn tiền) và 1 mã khuyến mãi `POSTMAN…` (sau đó tắt mã này).
  - Công thức, giá và tồn kho topping chỉ được ghi lại đúng giá trị cũ. Nguyên liệu được nhập thêm 1 đơn vị rồi kiểm kê về đúng số cũ, nên mỗi lần chạy để lại một phiếu nhập ghi chú `Postman` trong lịch sử nhập hàng.
  - Tài khoản test bị khóa rồi được mở khóa lại.
  - Chạy nhiều lần trên cùng một database vẫn đạt.
- Admin đăng nhập bằng `{{adminEmail}}` = `admin@brewlite.vn`. API chỉ chấp nhận đăng nhập bằng email.

## Chạy trong Postman

1. Chạy AS2 ở máy (từ thư mục `assignment-2`):

   ```powershell
   docker compose -p brewlite-a2 up --build -d --wait
   docker compose -p brewlite-a2 exec api npm run db:seed
   ```

   Nếu stack của Assignment 1 đang chạy, phải dừng nó trước, vì hai bản dùng chung cổng 3000/3001/5432.
2. Trong Postman → **Import** cả hai file `BrewLite.postman_collection.json` và `BrewLite.local.postman_environment.json`.
3. Chọn environment **BrewLite AS2 Local**. Biến `baseUrl` là `http://localhost:3001/api/v1`. `adminPassword` đã điền sẵn mật khẩu admin demo lấy từ `apps/api/prisma/seed.ts`.
4. Chuột phải vào collection → **Run collection**.

## Chạy bằng dòng lệnh (Newman)

Chạy từ thư mục `assignment-2`:

```powershell
npx -y newman@6 run docs/testing/postman/BrewLite.postman_collection.json -e docs/testing/postman/BrewLite.local.postman_environment.json
```

Kết quả ngày 01/12/2026 trên AS2 ở máy, sau khi chuyển sang tồn kho theo nguyên liệu: **79 request, 147/147 kiểm tra đạt** (đã gồm phần khách tự hủy đơn). Chạy lại lần hai trên cùng database vẫn đạt.

## Collection theo CSV: không đủ nguyên liệu thì không cho đặt đơn

`BrewLite.order-stock-check.postman_collection.json` chỉ có một request, `POST /orders`, chạy lặp theo từng dòng của [`order-stock-check.csv`](order-stock-check.csv) (data-driven). Mỗi dòng là một ca: món, size, số lượng, tồn kho nguyên liệu cần đặt trước, và kết quả mong đợi.

| Cột CSV | Ý nghĩa |
| --- | --- |
| `case`, `description` | Số thứ tự và mô tả ca, hiện trong tên các kiểm tra |
| `product`, `size`, `qty` | Món, size và số ly gửi lên `POST /orders` |
| `ingredient`, `set_stock` | Nguyên liệu cần kiểm kê về `set_stock` trước khi đặt; để trống thì giữ nguyên kho |
| `needed` | Lượng nguyên liệu đơn cần: công thức × size × số ly. "Cà phê phin giới hạn" cần 25 g cho size S, 32 g cho M, 38 g cho L |
| `expected_status`, `expected_code` | Mã HTTP và `code` mong đợi, ví dụ `201`, hoặc `409` + `OUT_OF_STOCK` |

**Trước request (pre-request script):**
1. Đăng nhập admin và tạo một khách test (chỉ ở dòng đầu).
2. Tìm món theo tên.
3. Kiểm kê nguyên liệu về `set_stock`, lưu lại số tồn gốc.
4. Chụp tồn kho các nguyên liệu trong công thức của món (biến `stockBefore`), in ra console dòng `TRƯỚC: …`.

**Sau request (tests):**
1. So mã HTTP, `code`, và với lỗi `409` thì so `details` (cần bao nhiêu, còn bao nhiêu) với CSV.
2. Chụp lại tồn kho và kiểm tra **đặt đơn không làm đổi kho**, kể cả khi đặt được.
3. Nếu đặt được (`201`):
   - thanh toán đơn rồi kiểm tra từng nguyên liệu bị trừ đúng công thức × size × số ly (`SAU THANH TOÁN: …`);
   - khách hủy đơn rồi kiểm tra kho trở về như trước (`SAU KHI HỦY: …`).
4. Ở dòng cuối: kiểm kê các nguyên liệu đã sửa về số tồn ban đầu.

Chạy trong Postman: **Import** collection, chọn environment **BrewLite AS2 Local**. Mở **Run collection**, ở mục **Data** chọn file `order-stock-check.csv`, rồi **Run**. Mở **Console** (View → Show Postman Console) để xem các dòng `TRƯỚC` / `SAU`.

Chạy bằng Newman (từ thư mục `assignment-2`):

```powershell
npx -y newman@6 run docs/testing/postman/BrewLite.order-stock-check.postman_collection.json -e docs/testing/postman/BrewLite.local.postman_environment.json -d docs/testing/postman/order-stock-check.csv
```

Kết quả ngày 01/12/2026 ở máy: **11 dòng CSV, 88 request (gồm các lệnh gọi trong script), 59/59 kiểm tra đạt**, chạy lại lần hai vẫn đạt. Trích hai dòng đầu:

```text
[1] TRƯỚC: Cà phê phin đặc biệt = 25 g, Ly giấy + nắp (ly nóng) = 300 cái | menu: còn 1 ly
√  [1] Vừa đủ 1 ly size S: HTTP 201
√  [1] Đặt đơn không đổi tồn kho: … 25 g … -> … 25 g …
√  [1] Thanh toán trừ Cà phê phin đặc biệt: 25 -> 0 g (trừ 25)
√  [1] Thanh toán trừ Ly giấy + nắp (ly nóng): 300 -> 299 cái (trừ 1)
√  [1] Hủy đơn trả kho về như trước: Cà phê phin đặc biệt = 25 g, Ly giấy + nắp (ly nóng) = 300 cái

[2] TRƯỚC: Cà phê phin đặc biệt = 24 g, Ly giấy + nắp (ly nóng) = 300 cái | menu: còn 0 ly
√  [2] Thiếu 1 g cho 1 ly size S: HTTP 409
√  [2] code = OUT_OF_STOCK
√  [2] details: "Cà phê phin đặc biệt" cần 25, còn 24
√  [2] Đặt đơn không đổi tồn kho: … 24 g … -> … 24 g …
```

## Lưu ý

- **Không chạy cả hai collection lên production** (`https://brewlite-api-build.onrender.com/api/v1`). Collection theo CSV kiểm kê lại tồn kho nguyên liệu. Collection chính ghi dữ liệu thật: tạo tài khoản, đơn hàng, mã khuyến mãi, và khóa rồi mở lại một tài khoản. Trên production chỉ nên gọi tay các request **chỉ đọc**, như `GET /health` hay `GET /products`.
- Các nhóm 06–08 giả định `PAYMENT_MOCK_MODE=success`. Nếu đặt `failure`, thanh toán vẫn trả `200` nhưng với `status: PAYMENT_FAILED`.
- Mật khẩu đăng ký phải có ít nhất 8 ký tự, gồm cả chữ và số. Các biến `password` và `newPassword` trong environment đã đáp ứng điều này.
