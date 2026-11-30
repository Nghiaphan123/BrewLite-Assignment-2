# BrewLite — Assignment 2 traceability matrix

**Status:** Assignment 2 requirements and deliverables. Evidence links identify repository sources; they do not claim that tests or deployment have passed.

**Related:** [Assignment 2 context and scope](requirements/context-and-scope.md), [SRS](requirements/srs.md), [UC-01](requirements/use-case-uc01-place-and-pay.md), [Task 2 modeling](diagrams/task2-modeling.md), [architecture overview](architecture/overview.md), [ADR 0007](architecture/adr/0007-hosting-platform.md)

The requirement IDs and task numbers below follow Assignment 2. Assignment 1 task numbers and sprint records are not used as Assignment 2 acceptance evidence. The code and test paths show where to verify an implementation; a source file alone does not prove a passing test.

## 1. Functional requirements

| Requirement | Use case / design | Implementation and test sources |
| --- | --- | --- |
| FR-01 — View the menu | SRS; `UC-MENU`; [product-list endpoint](architecture/api-contract.md) | `apps/api/src/modules/products/products.controller.ts`; `apps/api/test/products.e2e-spec.ts` |
| FR-02 — View a product and choose size and toppings | SRS; `UC-DETAIL`; [product-detail endpoint](architecture/api-contract.md) | `apps/api/src/modules/products/products.controller.ts`; `apps/web/src/app/products/[id]/page.tsx`; product API tests |
| FR-03 — Maintain a cart and see its total | SRS; `UC-CART`; [cart scenarios](requirements/scenarios.md) (carry-forward reference) | `apps/api/src/modules/cart/cart.controller.ts`; `apps/api/test/cart.e2e-spec.ts` |
| FR-04 — Register, sign in, and use JWT authentication | SRS; `UC-AUTH`; [auth endpoints](architecture/api-contract.md) | `apps/api/src/modules/auth/auth.controller.ts`; `apps/api/test/auth.e2e-spec.ts` |
| FR-05 — Place an order from the cart | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); [order endpoint](architecture/api-contract.md) | `apps/api/src/modules/orders/orders.controller.ts`; `apps/api/src/modules/orders/pricing.ts` |
| FR-06 — Pay with the mock Wallet or Card | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); [checkout sequence](diagrams/sequence/sequence-checkout.mmd) | `apps/api/src/modules/payments/payments.service.ts`; `apps/api/test/payments.e2e-spec.ts` |
| FR-07 — Show confirmation and customer order history | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md) | `apps/web/src/app/orders/[id]/confirmation/page.tsx`; `apps/api/test/orders-read.e2e-spec.ts` |
| FR-08 — Enforce legal order-state transitions | SRS; [order-state flow](../archive/flows/flow-order-state-v1.mmd); ADR 0004 | `apps/api/test/order-state-machine.e2e-spec.ts`; `apps/api/src/modules/orders/` |
| FR-09 — Validate input on the client and server | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md) | API DTO validation and the relevant order/payment request tests |
| FR-10 — Make payment retries idempotent | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); ADR 0004 | `apps/api/src/modules/payments/payments.service.ts`; `apps/api/test/payments.e2e-spec.ts` |
| FR-11 — Prevent concurrent orders from overselling stock | SRS; [payment flow](../archive/flows/flow-payment-v1.mmd); ADR 0004 | `apps/api/test/orders-concurrent-stock.e2e-spec.ts` |
| FR-12 — Apply valid promotion codes | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); API contract | Promotions and order API modules; `apps/api/test/payments.e2e-spec.ts` |
| FR-13 — Accrue loyalty points after successful payment | SRS; [domain model](diagrams/class-domain.mmd); ADR 0004 | `apps/api/prisma/schema.prisma`; `apps/api/src/modules/payments/payments.service.ts` |
| FR-14 — Retry a failed payment on the same order | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); [checkout sequence](diagrams/sequence/sequence-checkout.mmd) | `apps/api/src/modules/payments/payments.service.ts`; `apps/api/test/payments.e2e-spec.ts` |

## 2. Non-functional requirements

| Requirement | Assignment 2 design / acceptance source | Evidence and remaining verification |
| --- | --- | --- |
| NFR-01 — Menu and order response time under 500 ms | SRS; [context and scope](requirements/context-and-scope.md) | Re-measure against the Assignment 2 implementation using `apps/api/scripts/measure-response-time.mjs`. The archived Assignment 1 measurement is historical only and does not establish this criterion for Assignment 2. |
| NFR-02 — Protect credentials, orders, and secrets | SRS; [architecture overview](architecture/overview.md) §5 | Auth implementation and `apps/api/test/auth.e2e-spec.ts`; verify deployment and CI secret handling separately. |
| NFR-03 — Usable mobile-first customer UI | SRS; [wireframes](design/wireframes.md) (carry-forward reference) | `apps/web` screens and `tests/e2e/menu-to-confirmation.spec.ts`; a recorded responsive/browser run is still required. |
| NFR-04 — Provide an installable PWA shell | SRS; [architecture overview](architecture/overview.md) §2 | `apps/web/src/app/manifest.ts`; `apps/web/public/sw.js`. |
| NFR-05 — Run, check, and deploy the stack | SRS; [architecture overview](architecture/overview.md) §§5–6; [deployment diagram](diagrams/deployment-production.mmd) | `docker-compose.yml`, `apps/api/src/health/health.controller.ts`, `.github/workflows/ci.yml`. CI run, production deployment, health check, and public URL evidence remain open. |
| NFR-06 — Keep money and prices consistent | SRS; [UC-01](requirements/use-case-uc01-place-and-pay.md); [domain model](diagrams/class-domain.mmd) | `apps/api/src/modules/orders/pricing.ts`; order and payment implementation. |
| NFR-07 — Log failures without leaking secrets | SRS; [architecture overview](architecture/overview.md) §5 | API logging implementation; verify against the SRS acceptance criteria and recorded runtime logs. |
| NFR-08 — Keep diagrams consistent with the SRS | SRS; Task 2 activity, sequence, and class diagrams | [Task 2 modeling index](diagrams/task2-modeling.md) and its linked diagrams. |

## 3. Assignment 2 task deliverables

| Assignment 2 task | Primary documents / evidence |
| --- | --- |
| Task 1 — Requirements | [Context and scope](requirements/context-and-scope.md), [SRS](requirements/srs.md), [UC-01](requirements/use-case-uc01-place-and-pay.md), system and checkout use-case diagrams |
| Task 2 — Modeling | [Activity](diagrams/activity-order-flow.mmd), [checkout sequence](diagrams/sequence/sequence-checkout.mmd), and [domain class](diagrams/class-domain.mmd) diagrams |
| Task 3 — Architecture and deployment design | [Architecture overview](architecture/overview.md), [ADR 0007](architecture/adr/0007-hosting-platform.md), [production deployment diagram](diagrams/deployment-production.mmd) |
| Task 4 — Implementation and CI | Application under `apps/`, Docker Compose, and [CI evidence record](delivery/ci-evidence.md). Workflow files exist; recorded CI results remain open. |
| Task 5 — Verification, deployment, and handover | API and browser test sources, [deployment guide](deployment.md), [release notes](delivery/release-notes.md), [Sprint Review](delivery/sprint-review.md), and [Sprint Retrospective](delivery/sprint-retrospective.md). Production and review evidence remain open. |

## 4. Carried-forward Assignment 1 references

The [product backlog](requirements/product-backlog.md), [scenarios](requirements/scenarios.md), [wireframes](design/wireframes.md), [UI decisions](design/ui-decisions.md), [API contract](architecture/api-contract.md), and ADRs 0001–0006 contain Assignment 1 history or numbering. They remain useful context for the same BrewLite product and implementation, but they are not substitutes for Assignment 2's SRS, task deliverables, or verification evidence. Where scope differs, the Assignment 2 [context and scope](requirements/context-and-scope.md) and [SRS](requirements/srs.md) take precedence.

## 5. Updating evidence

Update this matrix with the code or documentation change it traces. Record test results, CI runs, deployment URLs, and review outcomes only after they have actually occurred. In particular, do not treat the archived Assignment 1 response-time report as an Assignment 2 performance result.
