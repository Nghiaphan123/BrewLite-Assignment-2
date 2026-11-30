# Task 2 — modeling notes

**Status:** Assignment 2, Task 2  
**Owner:** team  
**Related:** [UC-01](../requirements/use-case-uc01-place-and-pay.md), [SRS](../requirements/srs.md), [ADR 0004](../architecture/adr/0004-payment-mock-and-order-lifecycle.md), [schema](../../apps/api/prisma/schema.prisma)

These notes say how to read the Task 2 diagrams. Every diagram is a Mermaid file (`.mmd`), the source. The SVG beside it is the export, made with `@mermaid-js/mermaid-cli` by [export_svg.py](export_svg.py). If they disagree, the `.mmd` wins. GitHub and the VS Code Markdown preview also draw Mermaid directly. The ERD follows `apps/api/prisma/schema.prisma`. The diagrams moved from PlantUML to Mermaid on 2026-12-01. The previous ERD (v1, before ingredients) is in `archive/erd`.

| Diagram | Source | Export | Task |
| --- | --- | --- | --- |
| Activity, end-to-end order | [activity-order-flow.mmd](activity-order-flow.mmd) | [activity-order-flow.svg](activity-order-flow.svg) | 2.1 |
| Sequence, UC-01 | [sequence-checkout.mmd](sequence/sequence-checkout.mmd) | [sequence-checkout.svg](sequence/sequence-checkout.svg) | 2.2 |
| Domain classes | [class-domain.mmd](class-domain.mmd) | [class-domain.svg](class-domain.svg) | 2.3 |
| ERD, ingredient-based stock | [erd/erd-core-v3.mmd](erd/erd-core-v3.mmd) | [erd/erd-core-v3.svg](erd/erd-core-v3.svg) | 2.3 |
| Flow, buying a drink with ingredient stock | [flows/flow-buy-drink-ingredients.mmd](flows/flow-buy-drink-ingredients.mmd) | [flows/flow-buy-drink-ingredients.svg](flows/flow-buy-drink-ingredients.svg) | 2.1 |
| Use cases, whole system | [usecase/use-case-system.mmd](usecase/use-case-system.mmd) | [usecase/use-case-system.svg](usecase/use-case-system.svg) | 1.2 |
| Use cases, UC-01 | [usecase/use-case-checkout.mmd](usecase/use-case-checkout.mmd) | [usecase/use-case-checkout.svg](usecase/use-case-checkout.svg) | 1.3 |
| Deployment, production on Render | [deployment-production.mmd](deployment-production.mmd) | [deployment-production.svg](deployment-production.svg) | 3.2 |
| Sequence, one per feature (16) | [sequence/README.md](sequence/README.md) | `sequence/*.svg` | 2.2 |

## Rules these diagrams follow

- Wallet and Card are the payment methods. A demo QR is not a step.
- A new order is `PENDING` and does not reserve stock. Stock decreases only inside the payment transaction that reaches `PAID` (ADR 0004, UC-01, FR-11).
- The PDF asks for a transaction when the order is created and when stock is updated. Those are two transactions, not one. Combining them would contradict the rule that a failed or abandoned payment must not hold stock.
- Payment failure sets `PAYMENT_FAILED`, keeps the cart, and does not change stock or points.
- Not logged in stops the flow before an order is created, unless the customer signs in and returns.
- Out of stock is checked again at payment time. Stock must not go below zero.
- Drinks have no stock of their own. Each drink has a recipe (ingredients per size S cup; M and L use 125 % and 150 % of grams and millilitres). The payment takes the whole order's ingredients out of stock, and the menu's "cups left" is computed from ingredient stock.
- The same `Idempotency-Key` and the same body return the original payment result. A different body with that key is a conflict.
- Money is an integer number of VND. The server total is the one stored.

## Class diagram and the database

The class diagram includes every class the PDF names: `User`, `Product`, `Order`, `OrderItem`, `Payment`, `Promotion`, and `LoyaltyTransaction`. It also includes `Topping` and `OrderItemTopping`, because those tables exist and an order line is not complete without them, and the ingredient inventory: `Ingredient`, `RecipeItem` (a drink's recipe), `IngredientReceipt` (goods receipts) and `OrderIngredient` (what a paid order took, given back on cancel).

`LoyaltyTransaction` matches `loyalty_transactions` in the init migration and `schema.prisma`. A paid order with points above zero writes one `EARN` row in the same transaction as the balance update. When a `PAID` order is cancelled (by the customer before preparation, or by staff), one `REVERSAL` row with negative points is written in the same transaction as the refund, so the history always matches the balance.

Enums match `schema.prisma`: `OrderStatus`, `Size`, `PaymentMethod`, `PaymentStatus`, `PromotionType`.
