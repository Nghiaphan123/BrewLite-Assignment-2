# CI evidence

**Status:** CI and CD runs are recorded (2026-11-30). A failed run that blocked a merge is still missing.  
**Related:** [ADR 0007](../architecture/adr/0007-hosting-platform.md), [NFR-05](../requirements/srs.md), [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), [`.github/workflows/cd.yml`](../../.github/workflows/cd.yml), [release notes](release-notes.md)

Assignment 2 Task 4.4 asks for a pull request that ran CI, plus proof of one successful pipeline and one pipeline that caught a failure. Every link below is a real run in this repository. Do not paste a run that has not happened.

Do not add a screenshot of another project, a cropped log, or a made-up Actions URL.

## Recorded evidence

| Evidence | Link or path | Status |
| --- | --- | --- |
| Workflow files | `.github/workflows/ci.yml`, `.github/workflows/cd.yml` | Present |
| Pull request whose checks ran | [PR #1](https://github.com/Nghiaphan123/BrewLite-Assignment-2/pull/1) (auth fix, Next.js 16.4.5, `cd.yml` `push_only`): CI run [46374447634](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46374447634). [PR #2](https://github.com/Nghiaphan123/BrewLite-Assignment-2/pull/2) (release documentation): CI runs [46394939237](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46394939237) and [46396021184](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46396021184) | Recorded |
| Successful run: install, lint, unit test, build, API integration, browser E2E | CI on `main` after the PR #1 merge: [46389896079](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46389896079), commit `40d8c7c`. All three jobs (`api`, `web`, `browser-e2e`) passed. | Recorded |
| Playwright E2E job | `browser-e2e` passed in each CI run above (menu → cart → payment → confirmation) | Recorded |
| CD first image push (`push_only`) | [46374385876](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46374385876): built and pushed `brewlite-api` and `brewlite-web` to GHCR; Render steps skipped by design | Recorded |
| CD production release | [46390901203](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46390901203) on tag `v1.0.0`: build, push, deploy API, deploy web, smoke `GET /api/v1/health` all green | Recorded |
| Failed run that blocked merge | [PR #7](https://github.com/Nghiaphan123/BrewLite-Assignment-2/pull/7), CI run [46415803860](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46415803860) (2026-11-30): job `API install, lint, test, build` failed in the API integration test `orders-concurrent-stock.e2e-spec.ts` (graded test c, "expected … length of 2 but got 1"). Branch protection kept the Merge button closed until a later run on the updated branch passed. | Recorded. The failure comes from the optimistic stock lock having no retry, so this test is flaky; see release notes, known limitations. |
| Branch protection that requires CI | GitHub → Settings → Branches → `main` | **Set (2026-11-30).** Pull request required; `API install, lint, test, build`, `Web install, lint, test, build` and `Browser E2E` must pass on a branch that is up to date with `main`; admins are included; force-push and deletion are blocked. |
| Deploy after CI on `main` | `.github/workflows/cd.yml` (`workflow_run` on `CI`) | Recorded. [PR #4](https://github.com/Nghiaphan123/BrewLite-Assignment-2/pull/4) merged as `d926746`. CI on `main` ([46405456200](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46405456200)) passed, then CD started by itself ([46405676675](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46405676675), event `workflow_run`). It deployed commit `d9267466…` to both Render services, and the smoke test passed on attempt 3. No tag or manual step was used. |
| CD after Render builds both services | [PR #8](https://github.com/Nghiaphan123/BrewLite-Assignment-2/pull/8) merged as `24cf293`. CD [46453229217](https://github.com/Nghiaphan123/BrewLite-Assignment-2/actions/runs/46453229217) pushed both images to GHCR, asked Render to build and deploy that commit on `brewlite-api-build` and `brewlite-web-build`, waited until both were `live` (about one minute), and the smoke test passed on attempt 1. Released as `v1.2.0`. | Recorded |

The failed run must be a real failure of lint, test, or build. A cancelled run does not count. The log must not contain `JWT_SECRET` or `DATABASE_URL`.

## Local commands the pipeline is expected to run

These commands exist today. They are not a substitute for the Actions evidence. The `browser-e2e` workflow job additionally installs Chromium, seeds its temporary database, and runs the Playwright journey.

```powershell
cd apps/api
npm test
npm run test:e2e
npm run lint
npm run build

cd ../web
npm test
npm run lint
npm run build
```

`apps/web` has `npm test` (Vitest). The `browser-e2e` job installs Chromium, migrates and seeds its temporary Postgres service, then Playwright starts the API and web servers and runs `tests/e2e/menu-to-confirmation.spec.ts`. This job is not evidence of a passing run until it has completed successfully in GitHub Actions.
