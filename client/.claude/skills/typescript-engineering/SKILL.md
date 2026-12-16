---
name: typescript-engineering
description: TypeScript coding rules for this client — arrow functions only, DRY, strict typing, type-safe modelling, and naming/import conventions. Use whenever writing, editing, refactoring or reviewing any .ts or .tsx file in this project.
---

# TypeScript engineering

Apply these rules to every `.ts` / `.tsx` file. The project runs TypeScript 6 in `strict` mode with
`verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters` and bundler resolution. Code must
compile with zero errors and zero `@ts-ignore`.

## 1. Arrow functions only

- Declare every function as a `const` arrow function. No `function` declarations or expressions.
- This covers components, hooks, helpers, callbacks, handlers and module-level utilities.
- Exceptions (the only ones): generator functions (`function*`), and a type-assertion function
  whose signature needs `asserts x is T` (write it as an arrow with an explicit type annotation if
  possible, otherwise `function` is allowed).

```ts
// ✅
export const formatAmount = (value: number, currency: Currency): string =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(value)

// ❌
export function formatAmount(value: number, currency: Currency) { ... }
```

- Use implicit return for single-expression bodies; use a block body when there are statements.
- Give exported functions an explicit return type when it isn't obvious from one line, so the
  public contract can't drift by accident.

## 2. DRY — never repeat reusable logic

Before writing code, search the codebase (`src/lib`, `src/hooks`, `src/components`, `src/types`)
for something that already does it. Reuse or extend it instead of writing a copy.

- **Rule of two:** the second time a piece of logic, markup or type shape appears, extract it.
- Logic → a pure helper in `src/lib/<domain>.ts`.
- Stateful React logic → a custom hook in `src/hooks/use-<name>.ts`.
- Repeated markup → a component in `src/components/`.
- Repeated type shapes → derive them (see §4) instead of re-declaring fields.
- Magic strings/numbers used more than once → a named `as const` object in one module.
- Repeated `fetch` / error handling → one typed API client wrapper, not per-call boilerplate.
- Do not over-abstract: extract only code that is genuinely the same concept, not code that merely
  looks alike today. Prefer a small, well-named function over a configurable mega-helper.

## 3. Strict typing

- **No `any`.** Use `unknown` for untrusted data and narrow it. If a library forces `any`, contain
  it at the boundary and expose a typed result.
- **No non-null assertions (`!`)** except where the invariant is truly guaranteed (e.g. the root DOM
  element in `main.tsx`). Prefer narrowing or an early throw with a clear message.
- **No `as` casts** to silence errors. Allowed: `as const`, and `satisfies` (preferred) to check a
  value against a type while keeping its literal type.
- Validate external data (API responses, `localStorage`, URL params) at the boundary with a schema
  or a type guard; inside the app, trust the types.
- Prefer `readonly` for props, arrays and objects that must not be mutated.
- Handle every case: exhaustive `switch` with a `never` check.

```ts
const assertNever = (value: never): never => {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`)
}

const statusLabel = (status: TransferStatus): string => {
  switch (status) {
    case 'pending': return 'Pending'
    case 'settled': return 'Settled'
    case 'failed': return 'Failed'
    default: return assertNever(status)
  }
}
```

## 4. Model types well

- `type` for unions, intersections, function types and mapped types; `interface` only when
  declaration merging is needed (e.g. `Register` for TanStack Router).
- Model states as **discriminated unions**, not bags of optional fields:

```ts
type RequestState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: Error }
```

- Use string-literal unions or `as const` objects instead of `enum`:

```ts
export const CURRENCIES = ['NGN', 'USD', 'USDC'] as const
export type Currency = (typeof CURRENCIES)[number]
```

- Derive types rather than duplicate them: `Pick`, `Omit`, `Partial`, `Required`, `ReturnType`,
  `Parameters`, `Awaited`, indexed access (`User['id']`), `typeof`, `keyof`.
- Use branded types for IDs and amounts that must not be mixed up:
  `type RecipientId = string & { readonly __brand: 'RecipientId' }`.
- Write generics only when they relate two or more positions (input ↔ output); constrain them
  (`<T extends object>`).
- Keep shared domain types in `src/types/<domain>.ts`; keep component-only types next to the
  component.

## 5. Imports and modules

- Use `import type { … }` for type-only imports (required by `verbatimModuleSyntax`).
- Use the `#/` alias for anything under `src/` (`import { cn } from '#/lib/cn'`); relative imports
  only for siblings in the same folder.
- Named exports only, except where a tool requires a default (e.g. config files).
- No barrel files that re-export whole folders — they hurt tree-shaking and cause cycles.
- One concept per module; keep files small (≈200 lines is a signal to split).

## 6. Naming and style

- Files: `kebab-case.ts` / `kebab-case.tsx`. Components: `PascalCase`. Functions, variables:
  `camelCase`. Module constants: `SCREAMING_SNAKE_CASE`. Types: `PascalCase`, no `I`/`T` prefixes.
- Booleans read as questions: `isLoading`, `hasError`, `canSubmit`.
- Prefer `const`; never `var`; use `let` only when reassignment is real.
- Prefer early returns over nested `if`/`else`.
- Prefer immutable operations (`map`, `filter`, spread, `toSorted`, `structuredClone`) over mutation.
- Use `async`/`await` with `try`/`catch` at the boundary; never leave a floating promise — `await`
  it or mark it `void`.
- Throw `Error` objects (or subclasses), never strings. Narrow caught errors:
  `error instanceof Error ? error.message : String(error)`.
- Comments explain *why*, not *what*. Delete dead code; don't comment it out.
- Formatting is Prettier's job (no semicolons, single quotes, trailing commas). Run
  `npm run format` and `npm run lint` before finishing.

## Checklist before finishing

- [ ] No `function` keyword (except allowed exceptions), no `any`, no stray `as` or `!`
- [ ] No duplicated logic, markup or type shape — searched for an existing helper first
- [ ] Discriminated unions and exhaustive switches for state
- [ ] `import type` for types, `#/` alias for `src/` imports
- [ ] `npx tsc --noEmit` and `npm run lint` pass
