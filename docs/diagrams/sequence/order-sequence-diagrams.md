# Order sequence diagrams

Mermaid versions of the order creation, order history/detail, and order confirmation diagrams, with code references for tracing each flow.

## Create an order

Source: [create-order-sequence-diagram.puml](./create-order-sequence-diagram.puml)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    participant Checkout as Checkout page
    participant ApiClient as Web API client
    participant Controller as Orders controller
    participant Service as Orders service
    participant DB as PostgreSQL

    Customer->>Checkout: Choose payment method and confirm
    alt QR selected with no pending order
        Checkout->>Checkout: createQr() calls createOrderFromCart()
    else Wallet or card selected with no pending order
        Checkout->>Checkout: handleConfirmPayment() calls createOrderFromCart()
    end
    Checkout->>ApiClient: createOrder(items, promoCode)
    ApiClient->>Controller: POST /api/v1/orders with Bearer token
    Controller->>Controller: JwtAuthGuard authenticates user and validate DTO
    alt Token invalid or request invalid
        Controller-->>ApiClient: 401 authentication error or 400 validation error
        ApiClient-->>Checkout: Reject request with API error
        Checkout-->>Customer: Show error and keep cart
    else Request valid
        Controller->>Service: create(userId, items, promoCode)
        Service->>DB: BEGIN transaction
        Service->>DB: Load products and topping prices
        DB-->>Service: Product and topping records
        Service->>Service: Validate products and toppings
        Service->>DB: Read recipes and current ingredient stock
        Service->>Service: Check ingredient and topping availability
        alt Product or topping invalid, no recipe, or insufficient stock
            Service-->>DB: Roll back transaction
            Service-->>Controller: 4xx or 409 error
            Controller-->>ApiClient: Error response
            ApiClient-->>Checkout: Reject request with API error
            Checkout-->>Customer: Show error and keep cart
        else Order can be created
            Service->>Service: Calculate server-side prices and subtotal
            opt Promo code provided
                Service->>DB: Validate promo and update usage
                DB-->>Service: Discount amount
            end
            Service->>DB: Generate BL order code
            Service->>DB: Insert PENDING order, items, and toppings
            DB-->>Service: Created order
            Service-->>Controller: Order with id, code, totals, and items
            Controller-->>ApiClient: 201 Created
            ApiClient-->>Checkout: Created order
            alt QR selected
                Checkout->>Checkout: Build QR and save pending payment in sessionStorage
                Checkout-->>Customer: Display QR and wait for payment confirmation
            else Wallet or card selected
                Checkout-->>Customer: Continue to payment in the same confirmation flow
            end
        end
    end
    Note over Service,DB: This step checks stock but does not decrement it. Stock is deducted only after payment succeeds
```

### Trace the create-order flow

| Flow step | File and functions |
| --- | --- |
| Build order request from cart; create QR or submit order during checkout | [checkout/page.tsx — `CheckoutPage`, `createOrderFromCart`, `createQr`, `handleConfirmPayment`](../../../apps/web/src/app/checkout/page.tsx#L396) |
| Send `POST /orders` | [api.ts — `apiClient.createOrder`](../../../apps/web/src/lib/api.ts#L135) |
| Authenticate, validate request, and map response | [orders.controller.ts — `OrdersController.createOrder`](../../../apps/api/src/modules/orders/orders.controller.ts#L65); [create-order.dto.ts — `CreateOrderDto`](../../../apps/api/src/modules/orders/dto/create-order.dto.ts#L37) |
| Create the order transaction and calculate prices | [orders.service.ts — `OrdersService.create`](../../../apps/api/src/modules/orders/orders.service.ts#L126); [pricing.ts — `calculateUnitPrice`](../../../apps/api/src/modules/orders/pricing.ts) |
| Check recipe ingredients and topping availability without reserving stock | [orders.service.ts — `assertStockCovers`](../../../apps/api/src/modules/orders/orders.service.ts#L244); [recipe.ts — `ingredientUsage`, `findShortages`](../../../apps/api/src/modules/inventory/recipe.ts); [topping-usage.ts — `toppingUsage`](../../../apps/api/src/modules/orders/topping-usage.ts) |
| Apply promo and generate the public order code | [promotions.service.ts — `applyToOrder`](../../../apps/api/src/modules/promotions/promotions.service.ts); [orders.service.ts — `generateOrderCode`](../../../apps/api/src/modules/orders/orders.service.ts#L320) |

## Order history and detail

Source: [order-history-sequence-diagram.puml](./order-history-sequence-diagram.puml)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    participant HistoryPage as Order history page
    participant DetailPage as Order detail page
    participant ApiClient as Web API client
    participant Controller as Orders controller
    participant Service as Orders service
    participant DB as PostgreSQL

    Customer->>HistoryPage: Open /orders
    HistoryPage->>HistoryPage: Show loading skeleton
    HistoryPage->>ApiClient: getMyOrders()
    ApiClient->>Controller: GET /api/v1/orders/me with Bearer token
    Controller->>Controller: JwtAuthGuard sets req.user.id
    Controller->>Service: listMine(userId)
    Service->>DB: Select caller's orders, newest first, with items and toppings
    DB-->>Service: Order list
    Service-->>Controller: { items, total }
    Controller-->>ApiClient: 200 order list
    ApiClient-->>HistoryPage: Orders
    alt No orders
        HistoryPage-->>Customer: Show empty state and menu link
    else Orders exist
        HistoryPage-->>Customer: Show order list
        Customer->>HistoryPage: Select an order
        HistoryPage->>DetailPage: Navigate to /orders/{id}
        DetailPage->>ApiClient: getMyOrders()
        ApiClient->>Controller: GET /api/v1/orders/me
        Controller->>Service: listMine(userId)
        Service->>DB: Select caller's orders with items and toppings
        DB-->>Service: Order list
        Service-->>Controller: { items, total }
        Controller-->>ApiClient: 200 order list
        ApiClient-->>DetailPage: Orders
        DetailPage->>DetailPage: Find order by id or code
        alt Order not found
            DetailPage-->>Customer: Show not-found state
        else Order found
            DetailPage-->>Customer: Show items, sizes, toppings, discount, total, and server status
        end
    end
```

### Trace the order-history flow

| Flow step | File and functions |
| --- | --- |
| Load history, display empty/list states, and link each order to its detail page | [orders/page.tsx — `OrderHistoryPage`](../../../apps/web/src/app/orders/page.tsx#L11) |
| Load detail by retrieving the caller's orders and matching the route id/code | [orders/[id]/page.tsx — `OrderConfirmationContent`](../../../apps/web/src/app/orders/%5Bid%5D/page.tsx#L21) |
| Send `GET /orders/me` | [api.ts — `apiClient.getMyOrders`](../../../apps/web/src/lib/api.ts#L172) |
| Authenticate and route history request | [orders.controller.ts — `OrdersController.listMine`](../../../apps/api/src/modules/orders/orders.controller.ts#L89) |
| Query and shape the caller's order history | [orders.service.ts — `OrdersService.listMine`](../../../apps/api/src/modules/orders/orders.service.ts#L345) |

## Order confirmation

Source: [order-confirmation-sequence-diagram.puml](./order-confirmation-sequence-diagram.puml)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    participant ConfirmationPage as Confirmation page
    participant Loader as Order loader
    participant ApiClient as Web API client
    participant Controller as Orders controller
    participant Service as Orders service
    participant DB as PostgreSQL

    Customer->>ConfirmationPage: Open /orders/{id-or-code}/confirmation
    alt No authenticated user
        ConfirmationPage-->>Customer: Redirect to login with return URL
    else Authenticated user
        ConfirmationPage->>Loader: loadOwnOrder(idOrCode)
        alt URL contains a BL order code
            Loader->>ApiClient: getOrderByCode(code)
        else URL contains an order id
            Loader->>ApiClient: getMyOrders()
            ApiClient->>Controller: GET /api/v1/orders/me
            Controller->>Service: listMine(userId)
            Service->>DB: Select caller's orders
            DB-->>Service: Order list
            Service-->>Controller: { items, total }
            Controller-->>ApiClient: 200 order list
            ApiClient-->>Loader: Orders
            Loader->>Loader: Find matching id and read its code
            alt No matching order
                Loader-->>ConfirmationPage: null
            else Order found
                Loader->>ApiClient: getOrderByCode(code)
            end
        end

        opt Code lookup requested
            ApiClient->>Controller: GET /api/v1/orders/{code}
            Controller->>Controller: JwtAuthGuard sets req.user.id
            Controller->>Service: findByCode(userId, code)
            Service->>DB: Read order, items, toppings, and successful payment
            DB-->>Service: Order detail
            alt Missing order or order belongs to another user
                Service-->>Controller: 404 ORDER_NOT_FOUND
                Controller-->>ApiClient: 404 error
                ApiClient-->>Loader: Not found
                Loader-->>ConfirmationPage: null
            else Order belongs to user
                Service-->>Controller: Order detail with status and earned points
                Controller-->>ApiClient: 200 order detail
                ApiClient-->>Loader: Order detail
                Loader-->>ConfirmationPage: Order
            end
        end

        alt Order not found
            ConfirmationPage-->>Customer: Show not-found message
        else Order loaded
            ConfirmationPage->>ConfirmationPage: Derive subtotal and discount from returned order
            ConfirmationPage-->>Customer: Show order code, status, total, items, and points
        end
    end
```

### Trace the confirmation flow

| Flow step | File and functions |
| --- | --- |
| Protect route, load order, show loading/error/not-found/ready states | [orders/[id]/confirmation/page.tsx — `OrderConfirmationContent`, `StatusBanner`, `ConfirmedOrder`](../../../apps/web/src/app/orders/%5Bid%5D/confirmation/page.tsx#L27) |
| Resolve either a public order code or a legacy order id | [load-order.ts — `isOrderCode`, `loadOwnOrder`](../../../apps/web/src/features/orders/load-order.ts#L21) |
| Request history or an owner-scoped order detail | [api.ts — `apiClient.getMyOrders`](../../../apps/web/src/lib/api.ts#L172); [`apiClient.getOrderByCode`](../../../apps/web/src/lib/api.ts#L183) |
| Authenticate and route detail request | [orders.controller.ts — `OrdersController.findByCode`](../../../apps/api/src/modules/orders/orders.controller.ts#L94) |
| Return owner-scoped order and payment details | [orders.service.ts — `OrdersService.findByCode`](../../../apps/api/src/modules/orders/orders.service.ts#L371) |
| Format totals and status for the page | [order-display.ts — `getOrderSubtotal`, `getOrderDiscount`, `isPaidStatus`](../../../apps/web/src/features/orders/order-display.ts) |

## Shared references

- API prefix: [main.ts](../../../apps/api/src/main.ts#L15) configures `/api/v1`.
- Auth guard: [jwt-auth.guard.ts](../../../apps/api/src/common/guards/jwt-auth.guard.ts) protects the order endpoints.
- The displayed order data and status come from the API; the confirmation page derives display totals and does not infer a successful payment from the URL.
