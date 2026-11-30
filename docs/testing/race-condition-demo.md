# Race condition: nhiều khách cùng mua ly cuối cùng

Đề yêu cầu "đặt đồng thời không vượt quá tồn kho" (bài test chấm (c)). Tài liệu này giải thích BrewLite xử lý việc đó thế nào khi kho chỉ còn nguyên liệu cho đúng **một ly** mà nhiều khách bấm thanh toán cùng lúc. Ngoài ra có hướng dẫn chạy demo thật.

## 1. Tình huống

- "Cà phê phin giới hạn" size S cần 25 g "Cà phê phin đặc biệt". Kho còn đúng 25 g, tức 1 ly.
- Khách A và khách B đều đã đặt đơn (đơn `PENDING`). Đặt đơn chưa trừ kho (ADR 0004 D1).
- Hai người bấm "Thanh toán" gần như cùng lúc.

Yêu cầu: chỉ một người được `PAID`, người kia nhận `409 OUT_OF_STOCK`. Kho về 0 và không bao giờ âm. Người thua không bị trừ tiền, không được cộng điểm, đơn vẫn `PENDING`.

## 2. Nếu code sai thì sao

Cách viết "đọc rồi mới trừ" có lỗ hổng:

```ts
const ingredient = await tx.ingredient.findUnique({ where: { id } });   // A đọc 25, B cũng đọc 25
if (ingredient.stock < 25) throw new ConflictException(...);           // cả hai đều qua
await tx.ingredient.update({ where: { id }, data: { stock: ingredient.stock - 25 } }); // cả hai ghi 0
```

Cả hai cùng đọc thấy 25 g trước khi ai kịp trừ, nên cả hai đều `PAID`. Quán bán 2 ly trong khi chỉ đủ nguyên liệu cho 1 ly. Đây chính là race condition.

## 3. BrewLite làm thế nào

Code nằm trong `apps/api/src/modules/payments/payments.service.ts`, bên trong một `prisma.$transaction`.

**Kiểm tra và trừ kho là một câu lệnh duy nhất** (UPDATE có điều kiện):

```ts
const taken = await tx.ingredient.updateMany({
  where: { id: ingredientId, stock: { gte: needed } },   // còn đủ thì mới trừ
  data: { stock: { decrement: needed } },
});
if (taken.count === 0) throw new ConflictException({ code: 'OUT_OF_STOCK', ... });
```

Câu SQL tương ứng:

```sql
UPDATE ingredients SET stock = stock - 25 WHERE id = $1 AND stock >= 25;
```

Postgres xử lý như sau:

```text
thời gian ──────────────────────────────────────────────────────────────►
A: BEGIN ─ UPDATE … stock >= 25 → khoá dòng, 25 → 0 (1 dòng) ─ … ─ COMMIT
B: BEGIN ─ UPDATE … stock >= 25 → chờ khoá của A ·········· → đọc lại stock = 0,
                                                              điều kiện sai, 0 dòng
                                                              → 409 OUT_OF_STOCK, ROLLBACK
```

1. Transaction nào chạy UPDATE tới dòng nguyên liệu trước thì khoá dòng đó (row lock) và trừ kho.
2. Transaction tới sau phải **chờ** khoá đó tới khi transaction trước `COMMIT`.
3. Sau khi được chạy, Postgres **đọc lại** giá trị mới nhất (`stock = 0`) và kiểm tra lại `stock >= 25`. Điều kiện sai nên không dòng nào bị sửa (`count = 0`).
4. API ném `409 OUT_OF_STOCK`, transaction rollback. Người thua không bị tạo payment, không được cộng điểm, đơn giữ `PENDING`.

Thêm vài chi tiết:

- **Cả đơn là một khối.** Đơn có nhiều nguyên liệu thì từng nguyên liệu được trừ theo cách trên; thiếu bất kỳ nguyên liệu nào là rollback cả đơn, không có chuyện trừ được một nửa.
- **Trừ theo thứ tự id nguyên liệu** (`ingredientUsage` trong `modules/inventory/recipe.ts` sắp xếp sẵn). Hai đơn cần cùng các nguyên liệu sẽ khoá theo cùng một thứ tự, nên không bị deadlock.
- **Khoá dòng đơn hàng** (`SELECT … FROM orders … FOR UPDATE`) trước khi xử lý. Cùng một đơn bị thanh toán hai lần (bấm đúp, gửi lại) thì hai lần chạy lần lượt, không trừ kho hai lần. Phần này kết hợp với `Idempotency-Key` (bài test chấm (b)).
- **"Nhanh hơn" là nhanh hơn ở database**, không phải ai bấm trước trên máy mình. Request còn đi qua mạng, xác thực JWT, đọc đơn... nên người gửi sau vài mili giây vẫn có thể tới câu UPDATE trước. Lần chạy demo ở mục 5 cho thấy đúng điều đó: Khách 1 gửi lúc 0.1 ms nhưng Khách 2 (gửi lúc 0.6 ms) mua được.

Cách này gọi là cập nhật nguyên tử có điều kiện (atomic conditional update). Nó không cần khoá cả bảng và không cần mức cô lập `SERIALIZABLE`, nên các khách mua món khác vẫn thanh toán song song bình thường.

## 4. Test tự động (chạy trong CI)

`apps/api/test/orders-concurrent-stock.e2e-spec.ts` (bài test chấm (c)) gửi các request HTTP thật song song bằng `Promise.all`, không gói chúng vào một transaction:

| Ca | Tình huống | Kết quả mong đợi |
| --- | --- | --- |
| 1 | 2 khách, kho đủ 1 ly | 1 `PAID`, 1 `409`, kho 0 |
| 2 | 3 khách, kho đủ 2 ly | 2 `PAID`, 1 `409`, kho 0 |
| 3 | 2 **món khác nhau** dùng chung cà phê, kho chỉ đủ 1 ly | 1 `PAID`, 1 `409`, kho không âm |
| 4 | 10 khách, kho đủ 1 ly | 1 `PAID`, 9 `409`, 9 đơn vẫn `PENDING`, 1 dòng payment, kho 0 |

```bash
cd apps/api
npx vitest run --config ./vitest.config.e2e.ts test/orders-concurrent-stock.e2e-spec.ts
```

## 5. Demo chạy thật

Script `apps/api/scripts/race-last-cup.mjs` gọi API thật qua HTTP:

1. Kiểm kê "Cà phê phin đặc biệt" về đúng 25 g (1 ly).
2. Tạo N khách, mỗi khách đặt 1 ly "Cà phê phin giới hạn".
3. Tất cả cùng bấm thanh toán, in ra ai gửi và nhận lúc mấy mili giây, ai mua được.
4. Kiểm tra đúng 1 người mua được và kho về 0.
5. Dọn dẹp: hủy các đơn demo (đơn `PAID` được hoàn tiền) và đưa kho về số ban đầu.

Cần API và database đang chạy ở máy và đã seed (README, mục chạy ở máy).

```bash
cd apps/api
npm run demo:race                    # 2 khách bấm cùng lúc
BUYERS=10 npm run demo:race          # 10 khách tranh 1 ly
STAGGER_MS=30 npm run demo:race      # khách 2 bấm trễ 30 ms: khách 1 mua được
KEEP=1 npm run demo:race             # không dọn dẹp, để xem đơn và kho trên trang admin
```

Trong PowerShell, đặt biến trước rồi chạy, ví dụ `$env:BUYERS=10; npm run demo:race`. Script từ chối chạy khi `API_URL` trỏ tới production, vì nó tạo tài khoản, đơn hàng và sửa tồn kho.

Kết quả chạy ở máy ngày 01/12/2026:

```text
2 khách cùng mua 1 ly "Cà phê phin giới hạn", kho chỉ đủ cho đúng 1 ly.

Kho "Cà phê phin đặc biệt": 25 g (1 ly size S cần 25 g).
2 đơn PENDING đã tạo. Menu đang hiện: còn 1 ly.

Thanh toán: tất cả bấm cùng một lúc...

Khách     Gửi lúc     Nhận lúc    Chờ         Kết quả
Khách 2   0.6 ms      458.9 ms    458.3 ms    ✅ PAID, mua được (đơn BL-2026-0015)
Khách 1   0.1 ms      488.4 ms    488.3 ms    ❌ HTTP 409 OUT_OF_STOCK

Người mua được: Khách 2
Bị từ chối (409 OUT_OF_STOCK): 1/1
Kho "Cà phê phin đặc biệt" sau đó: 0 g. Menu: còn 0 ly.

ĐÚNG: chỉ một người mua được ly cuối, kho không bao giờ âm.
```

Với `BUYERS=10`: 1 khách `PAID`, 9 khách `409 OUT_OF_STOCK`, kho 0. Với `STAGGER_MS=30`: khách bấm trước (khách 1) mua được.

## 6. Trên giao diện

Người thua thấy ở trang thanh toán: "Không còn đủ nguyên liệu hoặc topping cho đơn này (có thể khách khác vừa mua trước). Giỏ hàng vẫn được giữ nguyên." (`apps/web/src/lib/api-errors.ts`). Giỏ hàng chỉ bị xoá khi thanh toán thành công, và đơn `PENDING` được giữ lại. Khi admin nhập thêm nguyên liệu, khách bấm thanh toán lại thì chính đơn đó được dùng, không tạo đơn mới.
