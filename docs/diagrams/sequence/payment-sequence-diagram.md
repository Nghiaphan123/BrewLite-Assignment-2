# Payment sequence

This Mermaid sequence follows the idempotency and transaction flow in
[payment-sequence-diagram.puml](./payment-sequence-diagram.puml) and also shows
the QR/order-preparation step performed by the checkout page.

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    participant CheckoutPage as Checkout page
    participant ApiClient as Web API client
    participant OrdersAPI as Orders controller/service
    participant PaymentsController as Payments controller
    participant PaymentsService as Payments service
    participant DB as PostgreSQL

    Customer->>CheckoutPage: Click "Confirm payment"

    alt QR selected and no pending order
        CheckoutPage->>CheckoutPage: createQr() → createOrderFromCart()
        CheckoutPage->>ApiClient: createOrder(items, promoCode)
        ApiClient->>OrdersAPI: POST /api/v1/orders
        OrdersAPI->>DB: Create order and order items
        DB-->>OrdersAPI: Order id, code, total
        OrdersAPI-->>ApiClient: Created order
        ApiClient-->>CheckoutPage: Created order
        CheckoutPage->>CheckoutPage: buildPendingPayment() and save pending QR
        CheckoutPage-->>Customer: Display QR and wait for confirmation
        Customer->>CheckoutPage: Confirm after scanning
    else Wallet/card selected, or a pending order already exists
        opt No pending order matches the current cart
            CheckoutPage->>CheckoutPage: createOrderFromCart()
            CheckoutPage->>ApiClient: createOrder(items, promoCode)
            ApiClient->>OrdersAPI: POST /api/v1/orders
            OrdersAPI->>DB: Create order and order items
            DB-->>OrdersAPI: Order id, code, total
            OrdersAPI-->>ApiClient: Created order
            ApiClient-->>CheckoutPage: Created order
            CheckoutPage->>CheckoutPage: buildPendingPayment() and save pending payment
        end
    end

    CheckoutPage->>CheckoutPage: Map QR to WALLET and buildIdempotencyKey(orderId, paymentMethod, failedAttempts)
    CheckoutPage->>ApiClient: payOrder(orderId, paymentMethod, idempotencyKey)
    ApiClient->>PaymentsController: POST /api/v1/payments + Idempotency-Key
    PaymentsController->>PaymentsController: JwtAuthGuard supplies userId and validate request
    PaymentsController->>PaymentsService: processPayment(userId, orderId, method, key)

    alt Idempotency-Key is missing
        PaymentsService-->>PaymentsController: 400 IDEMPOTENCY_KEY_REQUIRED
        PaymentsController-->>ApiClient: 400 error
        ApiClient-->>CheckoutPage: Payment error
        CheckoutPage-->>Customer: Show error and keep cart
    else Key already exists for this user
        PaymentsService->>DB: Find payment by userId and idempotencyKey
        DB-->>PaymentsService: Stored payment and requestHash
        alt Request hash differs
            PaymentsService-->>PaymentsController: 409 IDEMPOTENCY_CONFLICT
            PaymentsController-->>ApiClient: 409 error
            ApiClient-->>CheckoutPage: Payment error
            CheckoutPage-->>Customer: Show error and keep cart
        else Same request hash
            PaymentsService-->>PaymentsController: Stored result, replayed: true
            PaymentsController-->>ApiClient: 200 previous result
            ApiClient-->>CheckoutPage: Previous payment status
        end
    else New idempotency key
        PaymentsService->>DB: BEGIN, lock order row, load order and items
        DB-->>PaymentsService: Order, items, toppings
        PaymentsService->>PaymentsService: Check ownership and allowed status transition
        opt Retrying a failed payment
            PaymentsService->>PaymentsService: PAYMENT_FAILED → PENDING
        end

        alt Mock payment succeeds
            PaymentsService->>DB: Load recipes for ordered products
            PaymentsService->>PaymentsService: Calculate ingredient usage by size and quantity
            loop Each ingredient, sorted by id
                PaymentsService->>DB: Decrement stock only if enough is available
            end
            PaymentsService->>DB: Record order_ingredients
            loop Each topping, sorted by id
                PaymentsService->>DB: Decrement topping stock if enough is available
            end
            alt Missing recipe or insufficient ingredient/topping stock
                Note over PaymentsService,DB: Error rolls back the transaction and no payment is committed
                PaymentsService-->>PaymentsController: 409 OUT_OF_STOCK
                PaymentsController-->>ApiClient: 409 error
                ApiClient-->>CheckoutPage: Payment error
                CheckoutPage-->>Customer: Show error and keep cart
            else Inventory is available
                PaymentsService->>DB: Add loyalty points and EARN transaction
                PaymentsService->>DB: Set order PAID and insert SUCCESS payment
                PaymentsService-->>PaymentsController: PAID result
                PaymentsController-->>ApiClient: 200 { status: PAID }
                ApiClient-->>CheckoutPage: Successful payment result
                CheckoutPage->>CheckoutPage: Update points and clear pending QR and cart
                CheckoutPage-->>Customer: Navigate to order confirmation
            end
        else Mock payment fails
            PaymentsService->>DB: Set order PAYMENT_FAILED and insert FAILED payment
            Note over PaymentsService,DB: No stock deduction or loyalty points
            PaymentsService-->>PaymentsController: PAYMENT_FAILED result
            PaymentsController-->>ApiClient: 200 { status: PAYMENT_FAILED }
            ApiClient-->>CheckoutPage: Failed payment result
            CheckoutPage->>CheckoutPage: Increment failedAttempts and persist retry order
            CheckoutPage-->>Customer: Show failure, keep cart, and retry same order with a new key
        end
    end
```

## Trace the implementation

| Flow step | File and functions |
| --- | --- |
| Checkout UI, QR creation/reuse, payment result handling, and redirect | [checkout/page.tsx — `CheckoutPage`, `createOrderFromCart`, `createQr`, `buildPendingPayment`, `readPendingQr`, `handleConfirmPayment`](../../../apps/web/src/app/checkout/page.tsx#L417) |
| Build a stable key for each attempt; append `_retryN` after failures | [idempotency-key.ts — `buildIdempotencyKey`](../../../apps/web/src/features/checkout/idempotency-key.ts#L11) |
| Send order and payment requests from the web app | [api.ts — `apiClient.createOrder`](../../../apps/web/src/lib/api.ts#L135); [`apiClient.payOrder`](../../../apps/web/src/lib/api.ts#L148) |
| Create the order used by a new checkout | [orders.controller.ts — `OrdersController.createOrder`](../../../apps/api/src/modules/orders/orders.controller.ts#L65); [orders.service.ts — `OrdersService.create`](../../../apps/api/src/modules/orders/orders.service.ts#L126) |
| Authenticate and route `POST /api/v1/payments` to the payment service | [payments.controller.ts — `PaymentsController.createPayment`](../../../apps/api/src/modules/payments/payments.controller.ts#L35); [create-payment.dto.ts — `CreatePaymentDto`](../../../apps/api/src/modules/payments/dto/create-payment.dto.ts) |
| Idempotency checks, transaction, stock updates, payment status, and points | [payments.service.ts — `PaymentsService.processPayment`](../../../apps/api/src/modules/payments/payments.service.ts#L75) |
| Request fingerprint used to distinguish replay from key conflict | [payment-hash.ts — `hashPaymentRequest`](../../../apps/api/src/modules/payments/payment-hash.ts#L29) |
| Validate legal order status transitions, including payment retries | [order-state-machine.ts — `assertTransition`](../../../apps/api/src/modules/orders/order-state-machine.ts) |
| Calculate ingredient, topping, and loyalty usage | [recipe.ts — `ingredientUsage`](../../../apps/api/src/modules/inventory/recipe.ts#L59); [topping-usage.ts — `toppingUsage`](../../../apps/api/src/modules/orders/topping-usage.ts#L26); [loyalty.ts — `loyaltyPointsFor`](../../../apps/api/src/modules/payments/loyalty.ts#L13) |
| API route prefix (`/api/v1`) | [main.ts](../../../apps/api/src/main.ts#L15) |
| Payment retry, replay, and failure behavior tests | [payments.e2e-spec.ts](../../../apps/api/test/payments.e2e-spec.ts); [frontend-api-flow.spec.tsx](../../../apps/web/src/__tests__/integration/frontend-api-flow.spec.tsx) |

## Notes

- The first click with QR selected and no pending order creates the order and QR; the customer confirms payment on the next click. Wallet/card checkout can submit payment immediately after creating an order.
- The QR option is sent to the API as `WALLET`; the payment DTO accepts `WALLET` or `CARD`.
- The API derives the amount from the stored order. `PAYMENT_FAILED` is a `200` response status; validation, ownership, idempotency-conflict, and stock errors use HTTP errors.
- Successful stock/loyalty updates and the order/payment records are committed in one transaction. An out-of-stock error rolls back that transaction.
