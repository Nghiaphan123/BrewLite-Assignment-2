# ADR 0006 — UI state and auth token storage (Rewrite)

- **Status:** Accepted (current implementation)
- **Date:** 2026-11-29 (documented from existing implementation; original decision date not recorded)
- **Deciders:** Not recorded
- **Related:** [ADR 0001](0001-record-architecture-decisions.md), [ADR 0005](0005-api-contract-conventions.md), [UI decisions](../../design/ui-decisions.md), [architecture overview](../overview.md), [auth store](../../../apps/web/src/store/auth.store.ts), [cart store](../../../apps/web/src/store/cart.store.ts), [API client](../../../apps/web/src/lib/api.ts)

## Context

The browser client needs cart state across page navigation and reloads, and an access token for protected API requests. The web app is server-rendered, so browser-only state must not cause the server and first client render to disagree. The API issues bearer access tokens; the current web client calls it directly.

The earlier UI notes proposed Zustand, but their storage keys and persistence details no longer match the implementation. This ADR records the existing behavior; it does not claim that the original decision date or individual approvers are known.

## Decision

Use Zustand for browser-side auth and cart state. Persist the access token and display profile in browser `localStorage`, and persist the cart through Zustand's `persist` middleware. The API remains authoritative for identity, authorization, prices, orders, and cart validation.

- Auth state uses `brewlite_token` and `brewlite_user`. The API client sends the token as `Authorization: Bearer <token>`. The API's default JWT lifetime is one day (`JWT_EXPIRES_IN=1d`); there is no refresh-token flow.
- Cart state uses the `brewlite-cart` key. The persisted subset is cart items and promotion selection. Hydration is skipped until the client explicitly hydrates the store to preserve server-render consistency.
- Values read from browser storage, including the cached user profile and role, are untrusted client data. API guards and ownership checks must enforce authorization on every protected operation.

## Consequences

### Positive

- Cart and sign-in state survive a page reload without adding a separate client-state library or server-side session.
- Bearer-token requests work with the existing direct browser-to-API architecture.
- Cart hydration can be controlled to avoid a server/client markup mismatch.

### Negative / costs

- JavaScript executing in the web origin can read the access token and cached profile. An XSS flaw could expose them; local storage is not an HttpOnly security boundary.
- A cached profile can be stale or modified by the user. It may support display decisions, but it must never authorize an API operation.
- There is no refresh flow. When an access token expires, the customer must authenticate again.

### Neutral

- Cart data in browser storage is convenience state, not trusted order data. The API recomputes prices and validates products, options, promotions, and ownership when processing requests.
- The API continues to own password handling, token issuance and validation, role enforcement, and order access control.

## Alternatives considered

| Alternative                                     | Why not selected                                                                                                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep auth state only in memory                  | Reloading the page would discard the customer's session and conflict with current behavior.                                                                                                                               |
| Store the access token in an HttpOnly cookie    | The current API uses bearer authorization and does not implement cookie-based authentication. Adding cookies would also require coordinated credentialed CORS and CSRF protections. Revisit if the auth boundary changes. |
| Treat cached user or cart data as authoritative | Browser storage is user-controlled; the API must validate and authorize every operation independently.                                                                                                                    |

Revisit this decision before adding refresh tokens, storing more sensitive client data, or changing the browser/API authentication boundary.
