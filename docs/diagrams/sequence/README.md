# BrewLite – Sequence diagrams

Sơ đồ tuần tự cho từng chức năng, vẽ lại từ code nhánh `Assignment-2` (10/11/2026) sau khi chạy test:
API unit 124/124, API e2e 87/87, web 115/115.
Cập nhật ngày 01/12/2026 cho tồn kho theo nguyên liệu (xem menu, thanh toán, đổi trạng thái đơn, nhập hàng, sửa công thức):
API unit 138/138, API e2e 94/94, web 127/127.

Mỗi sơ đồ có hai file cùng tên: `.mmd` là nguồn (Mermaid), `.svg` là hình xuất ra để chèn vào báo cáo. GitHub và VS Code (xem trước Markdown) vẽ được Mermaid trực tiếp.

Ngày 01/12/2026 toàn bộ sơ đồ chuyển từ PlantUML sang Mermaid. Cùng lúc, sơ đồ đăng nhập sửa lại cho đúng code: chỉ đăng nhập bằng email.

| Chức năng | Hình | Nguồn | Code chính |
|---|---|---|---|
| Đăng ký | [register-sequence-diagram.svg](register-sequence-diagram.svg) | [.mmd](register-sequence-diagram.mmd) | `auth.service.ts` `register`, `app/login/page.tsx` |
| Đăng nhập | [login-sequence-diagram.svg](login-sequence-diagram.svg) | [.mmd](login-sequence-diagram.mmd) | `auth.service.ts` `login`, `store/auth.store.ts` |
| Xem menu | [view-menu-sequence-diagram.svg](view-menu-sequence-diagram.svg) | [.mmd](view-menu-sequence-diagram.mmd) | `products.service.ts` `list`, `features/menu/menu-page.tsx` |
| Chi tiết món, thêm vào giỏ | [product-detail-sequence-diagram.svg](product-detail-sequence-diagram.svg) | [.mmd](product-detail-sequence-diagram.mmd) | `products.service.ts` `findOne`, `store/cart.store.ts` |
| Đồng bộ giỏ hàng | [cart-sync-sequence-diagram.svg](cart-sync-sequence-diagram.svg) | [.mmd](cart-sync-sequence-diagram.mmd) | `cart.service.ts`, `features/cart/cart-sync.ts`, `components/CartSync.tsx` |
| Áp mã khuyến mãi | [apply-promo-sequence-diagram.svg](apply-promo-sequence-diagram.svg) | [.mmd](apply-promo-sequence-diagram.mmd) | `promotions.service.ts` `validate`, `promotion.ts` |
| Tạo đơn hàng | [create-order-sequence-diagram.svg](create-order-sequence-diagram.svg) | [.mmd](create-order-sequence-diagram.mmd) | `orders.service.ts` `create`, `pricing.ts` |
| Thanh toán (idempotent) | [payment-sequence-diagram.svg](payment-sequence-diagram.svg) | [.mmd](payment-sequence-diagram.mmd) | `payments.service.ts`, `app/checkout/page.tsx` |
| Xác nhận đơn | [order-confirmation-sequence-diagram.svg](order-confirmation-sequence-diagram.svg) | [.mmd](order-confirmation-sequence-diagram.mmd) | `orders.service.ts` `findByCode`, `features/orders/load-order.ts` |
| Lịch sử, chi tiết đơn | [order-history-sequence-diagram.svg](order-history-sequence-diagram.svg) | [.mmd](order-history-sequence-diagram.mmd) | `orders.service.ts` `listMine`, `app/orders/` |
| Khách tự hủy đơn, hoàn tiền | [customer-cancel-order-sequence-diagram.svg](customer-cancel-order-sequence-diagram.svg) | [.mmd](customer-cancel-order-sequence-diagram.mmd) | `orders.service.ts` `cancelByCustomer`, `app/orders/[id]/page.tsx` |
| Đổi mật khẩu | [change-password-sequence-diagram.svg](change-password-sequence-diagram.svg) | [.mmd](change-password-sequence-diagram.mmd) | `auth.service.ts` `changePassword`, `app/profile/page.tsx` |
| Admin đổi trạng thái đơn | [admin-update-order-status-sequence-diagram.svg](admin-update-order-status-sequence-diagram.svg) | [.mmd](admin-update-order-status-sequence-diagram.mmd) | `orders.service.ts` `transition`, `order-state-machine.ts` |
| Admin nhập hàng, kiểm kê nguyên liệu | [admin-update-stock-sequence-diagram.svg](admin-update-stock-sequence-diagram.svg) | [.mmd](admin-update-stock-sequence-diagram.mmd) | `inventory.service.ts` `receiveIngredient`, `updateIngredient`, `features/admin/IngredientPanel.tsx` |
| Admin sửa công thức món | [admin-update-recipe-sequence-diagram.svg](admin-update-recipe-sequence-diagram.svg) | [.mmd](admin-update-recipe-sequence-diagram.mmd) | `inventory.service.ts` `replaceRecipe`, `features/admin/RecipeTable.tsx` |
| Admin khoá tài khoản | [admin-block-user-sequence-diagram.svg](admin-block-user-sequence-diagram.svg) | [.mmd](admin-block-user-sequence-diagram.mmd) | `admin.service.ts` `setUserBlocked`, `jwt-auth.guard.ts` |

Sơ đồ UC-01 tổng hợp (đặt hàng + thanh toán) của Assignment 2 là [sequence-checkout.mmd](sequence-checkout.mmd) (hình: [sequence-checkout.svg](sequence-checkout.svg)). File này viết tay, không sinh từ `src/diagrams.py`.

## Sửa và xuất lại

Các file `*-sequence-diagram.mmd` được sinh từ cùng một mô tả trong [src/diagrams.py](src/diagrams.py) bằng [src/seqgen.py](src/seqgen.py). Sửa nội dung trong `diagrams.py`, không sửa tay file `.mmd`.

Xuất lại toàn bộ sơ đồ (cần Node.js; lệnh tự sinh lại các sequence trước rồi gọi mermaid-cli):

```powershell
python docs/diagrams/export_svg.py
```

Chỉ xuất sequence: `python docs/diagrams/export_svg.py sequence`.
