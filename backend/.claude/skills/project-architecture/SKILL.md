---
name: project-architecture
description: Folder structure, layer rules (route → controller → service → repository), where new code goes and naming conventions for this backend.
---

# Project architecture

```
src/
  config/        index.ts (Zod env), assets.ts (asset registry), markets.ts (countries/currencies)
  db/            client.ts, schema.ts, apply-sql.ts, sql/ledger-invariants.sql, seeds/
  repositories/  <entity>.repository.ts — the only place that runs Drizzle queries
  modules/<feature>/
    <feature>.routes.ts      Router: path + middleware + controller
    <feature>.controller.ts  HTTP only: parse/validate input, call service, shape response
    <feature>.service.ts     business logic; no req/res
    <feature>.schemas.ts     Zod request schemas (only if non-trivial)
  fiber/client.ts  the only module that calls the Fiber node
  middleware/    authenticate, idempotency, require-kyc, rate-limit, error-handler
  emails/        email templates (pure functions returning { subject, html, text })
  workers/       settlement.worker.ts (in-process poller)
  utils/         small shared helpers (errors, money, hash, jwt, validation, logger)
scripts/         reconcile.ts, verify/*.ts (HTTP checks against a running server)
```

## Layer rules

- Routes → controllers → services → repositories. Never skip down, never call up.
- Controllers never import `db` or repositories. Services never touch `req`/`res`.
- Repositories take `DbOrTx` as their first argument so services can compose them in one transaction.
- Services throw `AppError` (utils/errors.ts); the error handler formats `{ error: { code, message, details? } }`.

## Where things go

- New endpoint → `modules/<feature>/`, mounted in `src/app.ts` under `/v1/...`.
- New table/column → `db/schema.ts`, then `npm run db:push` (no migration files). A second push must say "No changes detected". Triggers/functions → `db/sql/ledger-invariants.sql`, written to be re-runnable.
- New asset → one entry in `config/assets.ts` (+ node whitelist). Nothing else.
- Shared helper used in 2+ places → `utils/`. Used once → keep it local.

## Naming

- Files kebab-case with a role suffix: `ledger.service.ts`, `accounts.repository.ts`.
- Exports are named arrow functions: `createDeposit`, `findUserByEmail`. Routers: `<feature>Router`.
- DB columns snake_case (Drizzle `casing: 'snake_case'`), TS camelCase.
- API JSON: camelCase; amounts as decimal strings in display units with an `asset` field.
