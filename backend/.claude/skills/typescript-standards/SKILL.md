---
name: typescript-standards
description: TypeScript coding rules for this repo — arrow functions, strict types, Zod at the edge, DRY without premature abstraction, small functions. Use when writing or reviewing any TS here.
---

# TypeScript standards

- **Arrow functions everywhere** (`func-style: expression` is linted).
  ```ts
  export const findUserByEmail = async (db: DbOrTx, email: string): Promise<User | undefined> => { … };
  ```
- **Strict TS**, no `any` (use `unknown` + narrowing). Explicit return types on exported functions.
- **Validate at the edge** with Zod in controllers (`parse(schema, req.body)` from `utils/validation.ts`). Services receive typed, validated input.
- **Money is bigint** in smallest units. No floats, no `Number(amount)`. Never mix assets in one calculation.
- **Small functions, early returns.** Guard clauses first, happy path last.
  ```ts
  if (!user) throw notFound('User not found');
  if (user.kycStatus !== 'verified') throw kycRequired();
  return doTheThing(user);
  ```
- **DRY, but no premature abstraction**: repeated logic (2+ uses) goes to `utils/`; one-off code stays where it is used. No factories, base classes or "for the future" layers.
- **Comments only for the why.** No comments that restate the code, no TODO stubs.
- ESM with `.js` import suffixes; `import type` for type-only imports.
- Never log secrets, OTPs, full invoices or KYC personal data.
