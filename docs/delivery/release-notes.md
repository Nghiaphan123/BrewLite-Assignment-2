# Release notes

**Status:** v1.2.0 released to production on Render (2026-11-30).  
**Related:** [ADR 0007](../architecture/adr/0007-hosting-platform.md), [deployment guide](../deployment.md), [CI evidence](ci-evidence.md)

This file records real releases only. Do not add a fake version here to satisfy the handover checklist.

## v1.2.0 — 2026-11-30

- Commit SHA: `24cf2933c8b56b45ff061415b718110ab3c81e0a` (merge of pull request #8 into `main`)
- Release images on GHCR: `ghcr.io/nghiaphan123/brewlite-api:24cf2933c8b56b45ff061415b718110ab3c81e0a`, `ghcr.io/nghiaphan123/brewlite-web:24cf2933c8b56b45ff061415b718110ab3c81e0a`
- Running services: `brewlite-api-build` and `brewlite-web-build`, built by Render from the same commit.
- Web URL: https://brewlite-web-build.onrender.com
- API URL: https://brewlite-api-build.onrender.com/api/v1
- Health URL: https://brewlite-api-build.onrender.com/api/v1/health → `200 {"status":"ok","version":"v1"}`
- Pipeline: `CI` then `CD` run [46453229217](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46453229217) on the merge commit: images pushed, API and web deploys `live` about one minute after the request, health check passed on the first attempt.
- Checked after release: `/login` returns `200`; `GET /products` returns 30 items with images on the web origin; CORS preflight from the web origin returns `204` with `access-control-allow-origin`, a foreign origin gets none.
- Migration: none pending. Database: the same `brewlite-db` as v1.0.0, data kept.
- Rollback: Render rollback on each service, or redeploy an older commit with a `v*` tag.
- What changed: Render builds the API and web from the repository; `cd.yml` waits until both deploys are live (a failed web deploy now fails the run); `push_only` removed. See the production change below.

## v1.0.0 — 2026-11-30

- Commit SHA: `40d8c7cbc610b236d3ea4ee31588e8a7e5417d26` (merge of pull request #1 into `main`)
- Web image: `ghcr.io/nghiaphan123/brewlite-web:40d8c7cbc610b236d3ea4ee31588e8a7e5417d26`
- API image: `ghcr.io/nghiaphan123/brewlite-api:40d8c7cbc610b236d3ea4ee31588e8a7e5417d26`
- Web URL: https://brewlite-web-nzn9.onrender.com
- API URL: https://brewlite-api-qana.onrender.com/api/v1
- Health URL: https://brewlite-api-qana.onrender.com/api/v1/health → `200 {"status":"ok","version":"v1"}`
- Pipeline: `CD` run [46390901203](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46390901203) on tag `v1.0.0`, all steps green (build, push, deploy API, deploy web, smoke test). The first images were pushed by a `push_only` run, [46374385876](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46374385876).
- Migration: succeeded (`prisma migrate deploy` on API start). Seed run once by hand: 30 products, 5 toppings, 11 users, 2 promotions.
- Checked after release: `GET /products` returns 30 items; `admin@brewlite.vn` logs in with role `ADMIN`; logging in with `admin` instead of an email returns `400`; CORS preflight from the web origin returns `204`.
- Platform: Render Free instances (sleep when idle, about 50 s cold start) and a Free PostgreSQL database that expires 30 days after creation.
- Rollback tag, if this release was rolled back: —
- What changed: email-only login, no startup admin, `JWT_SECRET` of 32+ characters required; Next.js 16.4.5; `cd.yml` `push_only` bootstrap; Render runbook in deployment.md §10.

## Production change — 2026-11-30, Render builds both services

Not a version: no tag. Recorded because both production URLs changed.

- Problem: after pull requests #6 and #7, four `brewlite-web` deploys (commits `a7e25a5`, `f4cf44f`) timed out on Render: the container started but Next.js never ran ("no open ports detected"). The image-backed `brewlite-api` showed the same symptom on three deploys, including one after an environment change, so production was down.
- Checked: the failing image `ghcr.io/nghiaphan123/brewlite-web:f4cf44f…` returns HTTP 200 locally in about 20 s with 512 MB and 0.1 CPU; its runtime config matches the last good image `00f361f`; every layer downloads from GHCR. The Postman collection in PR #7 is not in the web build context (`apps/web`).
- Change: new services that Render builds from the repository at commit `f4cf44f`:
  - Web: https://brewlite-web-build.onrender.com (`NEXT_PUBLIC_API_URL` = new API URL).
  - API: https://brewlite-api-build.onrender.com/api/v1, same database `brewlite-db`; migrations: no pending migrations; `GET /products` returns 30 items with images on the new web origin.
  - CORS: preflight from the web origin returns `204` with `access-control-allow-origin`; a foreign origin gets no allow-origin header.
- `cd.yml`: still pushes both images to GHCR by commit SHA, then deploys that `commitId` on both Render services and waits until both are live.
- Old services `brewlite-api` and `brewlite-web` are no longer used.

## When a release is real

A release note may be added only after all of these are true:

1. Git tag exists, and the tag name is recorded below.
2. GHCR has `brewlite-web` and `brewlite-api` images whose tag is that commit SHA.
3. Render is running those images.
4. `GET /api/v1/health` on the public API URL returns `200` with `{ "status": "ok", "version": "v1" }`.
5. The README URLs are the same URLs that were just checked.

## Unreleased

Nothing is listed. A new note should use this shape:

```text
## <tag> — <date>

- Commit SHA:
- Web image:
- API image:
- Web URL:
- API URL:
- Health URL:
- Migration: succeeded or failed
- Rollback tag, if this release was rolled back:
- What changed:
```

## Rollback

Rollback is not a second release note that pretends the bad release did not happen. Record the SHA that was redeployed, who did it, and whether the database migration was backward compatible. A migration that already ran is not undone by deploying an older image. See [deployment.md](../deployment.md) §10.6.
