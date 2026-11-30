/**
 * Demo race condition: nhiều khách cùng thanh toán ly cuối cùng, chỉ một người mua được.
 *
 * Kịch bản (chạy thật qua HTTP, không giả lập):
 *   1. Admin kiểm kê "Cà phê phin đặc biệt" về đúng lượng cho 1 ly
 *      ("Cà phê phin giới hạn" size S cần 25 g, xem prisma/seed.ts).
 *   2. Tạo BUYERS khách mới, mỗi khách đặt 1 ly "Cà phê phin giới hạn" (đơn PENDING, chưa trừ kho).
 *   3. Tất cả cùng bấm "Thanh toán" một lúc (Promise.all). STAGGER_MS > 0 thì khách thứ i
 *      bấm trễ hơn khách đầu i × STAGGER_MS mili giây, để thấy người bấm sớm hơn thắng.
 *   4. In bảng: ai gửi lúc nào, nhận lúc nào, kết quả gì. Kiểm tra đúng 1 người PAID,
 *      những người còn lại 409 OUT_OF_STOCK, kho về 0 và không bao giờ âm.
 *   5. Dọn dẹp: hủy các đơn vừa tạo (đơn PAID được hoàn tiền, trả lại nguyên liệu) và
 *      kiểm kê nguyên liệu về đúng số ban đầu. KEEP=1 thì giữ nguyên để xem trên trang admin.
 *
 * Vì sao chỉ một người mua được (apps/api/src/modules/payments/payments.service.ts):
 *   UPDATE ingredients SET stock = stock - 25 WHERE id = ? AND stock >= 25
 *   Kiểm tra và trừ kho là MỘT câu lệnh. Postgres khoá dòng nguyên liệu khi UPDATE: transaction
 *   tới trước trừ được và giữ khoá tới lúc COMMIT; transaction tới sau phải chờ, rồi đọc lại
 *   stock = 0, điều kiện stock >= 25 sai, không dòng nào bị sửa → 409 OUT_OF_STOCK và rollback.
 *   "Nhanh hơn" nghĩa là UPDATE của ai tới database trước, không phải ai bấm trước trên máy mình.
 *
 * Cách chạy (API và DB đang chạy ở máy, đã seed):
 *   cd apps/api
 *   npm run demo:race                      # 2 khách, bấm cùng lúc
 *   BUYERS=10 npm run demo:race            # 10 khách tranh 1 ly
 *   STAGGER_MS=20 npm run demo:race        # khách 2 bấm trễ 20 ms
 *
 * Biến môi trường (tuỳ chọn):
 *   API_URL         mặc định http://localhost:3001/api/v1. Không chạy lên production (script ghi dữ liệu).
 *   BUYERS          số khách, mặc định 2
 *   STAGGER_MS      độ trễ giữa hai khách liên tiếp, mặc định 0
 *   KEEP            1 = không dọn dẹp
 *   ADMIN_EMAIL     mặc định admin@brewlite.vn (tài khoản seed)
 *   ADMIN_PASSWORD  mặc định 123456 (tài khoản seed)
 *
 * Thoát với mã 1 nếu kết quả sai (không đúng 1 người mua được, hoặc kho âm / lệch).
 */
import { performance } from 'node:perf_hooks';

const API_URL = (process.env.API_URL ?? 'http://localhost:3001/api/v1').replace(/\/+$/, '');
const BUYERS = Math.max(2, Number(process.env.BUYERS ?? 2));
const STAGGER_MS = Math.max(0, Number(process.env.STAGGER_MS ?? 0));
const KEEP = process.env.KEEP === '1';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@brewlite.vn';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '123456';
const PRODUCT_NAME = 'Cà phê phin giới hạn';
const PASSWORD = 'RaceDemo123';

if (/onrender\.com/i.test(API_URL)) {
  console.error('Script này tạo tài khoản, đơn hàng và sửa tồn kho. Không chạy lên production.');
  process.exit(2);
}

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function must(label, promise, expected) {
  const res = await promise;
  if (res.status !== expected) {
    throw new Error(`${label}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pad = (value, width) => String(value).padEnd(width);
const ms = (value) => `${value.toFixed(1)} ms`;

async function main() {
  console.log(`API: ${API_URL}`);
  console.log(`${BUYERS} khách cùng mua 1 ly "${PRODUCT_NAME}", kho chỉ đủ cho đúng 1 ly.\n`);

  // ------------------------------------------------------------ 1. Chuẩn bị kho
  const admin = (await must('Đăng nhập admin', call('POST', '/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  }), 200)).accessToken;

  const products = await must('Danh sách món', call('GET', '/admin/products', { token: admin }), 200);
  const product = products.find((p) => p.name === PRODUCT_NAME);
  if (!product) throw new Error(`Không thấy món "${PRODUCT_NAME}". Hãy chạy npm run db:seed.`);

  // Nguyên liệu chỉ món này dùng: giới hạn nó về đúng 1 ly mà không ảnh hưởng món khác.
  const ingredients = await must('Danh sách nguyên liệu', call('GET', '/admin/ingredients', { token: admin }), 200);
  const limiting = product.recipe
    .map((line) => ({ line, ingredient: ingredients.find((i) => i.id === line.ingredientId) }))
    .find(({ ingredient }) => ingredient && ingredient.usedInProducts === 1);
  if (!limiting) throw new Error(`"${PRODUCT_NAME}" không có nguyên liệu riêng để giới hạn.`);
  const { line, ingredient } = limiting;
  const originalStock = ingredient.stock;
  const unit = { GRAM: 'g', MILLILITER: 'ml', PIECE: 'cái' }[ingredient.unit];

  await must('Kiểm kê về đúng 1 ly', call('PATCH', `/admin/ingredients/${ingredient.id}`, {
    token: admin,
    body: { stock: line.amount },
  }), 200);
  console.log(`Kho "${ingredient.name}": ${line.amount} ${unit} (1 ly size S cần ${line.amount} ${unit}).`);

  const buyers = [];
  try {
    // ---------------------------------------------------------- 2. Khách đặt đơn
    const stamp = Date.now();
    for (let i = 1; i <= BUYERS; i++) {
      const email = `race-${stamp}-${i}@brewlite.test`;
      await must(`Đăng ký khách ${i}`, call('POST', '/auth/register', {
        body: { name: `Khach Race ${i}`, email, password: PASSWORD },
      }), 201);
      const token = (await must(`Đăng nhập khách ${i}`, call('POST', '/auth/login', {
        body: { email, password: PASSWORD },
      }), 200)).accessToken;
      const order = await must(`Khách ${i} đặt đơn`, call('POST', '/orders', {
        token,
        body: { items: [{ productId: product.id, size: 'S', qty: 1, toppingIds: [] }] },
      }), 201);
      buyers.push({ name: `Khách ${i}`, token, order });
    }
    const menuBefore = await must('Menu', call('GET', `/products/${product.id}`), 200);
    console.log(`${BUYERS} đơn PENDING đã tạo. Menu đang hiện: còn ${menuBefore.stock} ly.\n`);

    // ---------------------------------------------------------- 3. Cùng bấm thanh toán
    console.log(STAGGER_MS > 0
      ? `Thanh toán: khách thứ i bấm trễ (i - 1) × ${STAGGER_MS} ms...`
      : 'Thanh toán: tất cả bấm cùng một lúc...');
    const t0 = performance.now();
    const results = await Promise.all(
      buyers.map(async (buyer, index) => {
        if (STAGGER_MS > 0) await sleep(index * STAGGER_MS);
        const sentAt = performance.now() - t0;
        const res = await call('POST', '/payments', {
          token: buyer.token,
          headers: { 'Idempotency-Key': `race-${buyer.order.id}` },
          body: { orderId: buyer.order.id, method: 'WALLET' },
        });
        const receivedAt = performance.now() - t0;
        return { ...buyer, sentAt, receivedAt, res };
      }),
    );

    // ---------------------------------------------------------- 4. Kết quả
    console.log('');
    console.log(`${pad('Khách', 10)}${pad('Gửi lúc', 12)}${pad('Nhận lúc', 12)}${pad('Chờ', 12)}Kết quả`);
    for (const r of [...results].sort((a, b) => a.receivedAt - b.receivedAt)) {
      const outcome = r.res.status === 200 && r.res.body.status === 'PAID'
        ? `✅ PAID, mua được (đơn ${r.order.code})`
        : `❌ HTTP ${r.res.status} ${r.res.body.code ?? r.res.body.status ?? ''}`;
      console.log(`${pad(r.name, 10)}${pad(ms(r.sentAt), 12)}${pad(ms(r.receivedAt), 12)}${pad(ms(r.receivedAt - r.sentAt), 12)}${outcome}`);
    }

    const paid = results.filter((r) => r.res.status === 200 && r.res.body.status === 'PAID');
    const rejected = results.filter((r) => r.res.status === 409 && r.res.body.code === 'OUT_OF_STOCK');
    const stockAfter = (await must('Nguyên liệu', call('GET', '/admin/ingredients', { token: admin }), 200))
      .find((i) => i.id === ingredient.id).stock;
    const menuAfter = await must('Menu', call('GET', `/products/${product.id}`), 200);

    console.log('');
    console.log(`Người mua được: ${paid.map((r) => r.name).join(', ') || 'không ai'}`);
    console.log(`Bị từ chối (409 OUT_OF_STOCK): ${rejected.length}/${BUYERS - 1}`);
    console.log(`Kho "${ingredient.name}" sau đó: ${stockAfter} ${unit}. Menu: còn ${menuAfter.stock} ly.`);

    const ok = paid.length === 1 && rejected.length === BUYERS - 1 && stockAfter === 0 && menuAfter.stock === 0;
    console.log(ok
      ? '\nĐÚNG: chỉ một người mua được ly cuối, kho không bao giờ âm.'
      : '\nSAI: kết quả không như mong đợi.');
    process.exitCode = ok ? 0 : 1;
  } finally {
    // ---------------------------------------------------------- 5. Dọn dẹp
    if (KEEP) {
      console.log('\nKEEP=1: giữ nguyên đơn và tồn kho để xem trên trang admin.');
    } else {
      for (const buyer of buyers) {
        // Đơn PAID được hoàn tiền và trả nguyên liệu; đơn PENDING chỉ chuyển sang CANCELLED.
        await call('POST', `/orders/${buyer.order.code}/cancel`, { token: buyer.token });
      }
      await call('PATCH', `/admin/ingredients/${ingredient.id}`, {
        token: admin,
        body: { stock: originalStock },
      });
      console.log(`\nĐã dọn dẹp: hủy ${buyers.length} đơn demo, kho "${ingredient.name}" về ${originalStock} ${unit}.`);
    }
  }
}

main().catch((error) => {
  console.error(`\nLỗi: ${error.message}`);
  process.exitCode = 1;
});
