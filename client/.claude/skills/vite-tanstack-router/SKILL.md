---
name: vite-tanstack-router
description: Conventions for this Vite 8 + TanStack Router (file-based, React) client — route files, loaders, type-safe search params and navigation, layouts, code splitting, env vars and project structure. Use whenever adding or changing routes, pages, navigation, links, loaders, search params, layouts, Vite config or environment variables.
---

# Vite + TanStack Router

Follow together with `typescript-engineering` and `react-best-practices`.

## Stack facts (don't fight them)

- Vite 8, `@vitejs/plugin-react`, Tailwind v4 via `@tailwindcss/vite`.
- TanStack Router **file-based routing** via `tanstackRouter({ target: 'react', autoCodeSplitting: true })`
  in `vite.config.ts`. Routes live in `src/routes/`.
- `src/routeTree.gen.ts` is **generated** — never edit it by hand. It regenerates on `npm run dev`
  or `npm run generate-routes`.
- The router is created in `src/router.tsx` (`defaultPreload: 'intent'`, scroll restoration) and
  registered with `declare module '@tanstack/react-router' { interface Register { … } }` — this
  is what makes every `Link`, `navigate`, `useParams` and `useSearch` type-safe. Keep it.
- Import alias: `#/` → `src/`.
- Dev server: `npm run dev` (port 3000). Build: `npm run build`.

## Project structure

```
src/
  routes/                 # file-based routes only (thin: wire loader + component)
    __root.tsx            # root layout, devtools, global error/not-found
    index.tsx             # "/"
    _app.tsx              # pathless layout (e.g. authenticated shell)
    _app/dashboard.tsx    # "/dashboard" inside _app layout
    recipients/
      index.tsx           # "/recipients"
      $recipientId.tsx    # "/recipients/:recipientId"
  features/<feature>/     # feature code: components, hooks, api, types
  components/ui/          # shared UI primitives
  hooks/                  # shared hooks
  lib/                    # pure helpers, api client, cn()
  types/                  # shared domain types
```

Route files stay **thin**: define the route, its loader, search schema and which component renders.
Put the actual UI and logic in `src/features/<feature>/`.

## File-naming rules

- `index.tsx` → index of a segment. `$param.tsx` → dynamic segment. `$.tsx` → splat.
- `_name.tsx` + `_name/` → **pathless layout** (wraps children, adds no URL segment).
- `name.tsx` + `name/` → layout route with a URL segment; render `<Outlet />` for children.
- `(group)/` → folder for organisation only, no URL segment.
- `-name.tsx` or `-components/` → ignored by the router (co-located private files).
- `posts_.$id.tsx` → trailing `_` un-nests from the parent layout.

## Writing a route (arrow functions, declared before use)

Because components are `const` arrow functions, **declare the component above `export const Route`**
(a `const` used before its declaration throws at module load). Or import it from the feature folder,
which is preferred.

```tsx
// src/routes/recipients/$recipientId.tsx
import { createFileRoute } from '@tanstack/react-router'
import { getRecipient } from '#/features/recipients/api'
import { RecipientDetails } from '#/features/recipients/components/recipient-details'

export const Route = createFileRoute('/recipients/$recipientId')({
  loader: ({ params }) => getRecipient(params.recipientId),
  component: () => <RecipientDetails recipient={Route.useLoaderData()} />,
  pendingComponent: () => <PageSpinner />,
  errorComponent: ({ error }) => <ErrorMessage error={error} />,
})
```

- The string passed to `createFileRoute` must match the file path; the generator maintains it.
- Inside the route's own tree use `Route.useParams()`, `Route.useSearch()`, `Route.useLoaderData()`,
  `Route.useNavigate()`. In shared components use `getRouteApi('/path')` instead of importing `Route`
  (avoids circular imports and keeps code splitting).
- Existing `function` components in the starter files (`__root.tsx`, `router.tsx`) should be
  converted to arrow functions when you touch them.

## Data loading

- Fetch route data in `loader`, not in `useEffect`. Loaders run in parallel and before render, and
  `defaultPreload: 'intent'` preloads them on link hover.
- Use `beforeLoad` for guards and to add context (e.g. auth): throw `redirect({ to: '/login', search: { redirect: location.href } })`.
- Use `loaderDeps` to make a loader depend on search params:

```tsx
loaderDeps: ({ search }) => ({ page: search.page }),
loader: ({ deps }) => listTransfers(deps),
```

- Share dependencies (API client, auth) through router `context` (`createRootRouteWithContext<RouterContext>()`),
  not module-level singletons imported everywhere.
- All API calls go through one typed client in `src/lib/api.ts` (DRY); loaders call feature API
  functions, never raw `fetch`.
- Throw `notFound()` from a loader for missing resources; handle it with `notFoundComponent`.

## Search params are state

Put filters, tabs, pagination, sort and modal-open state in the URL. Always validate:

```tsx
const TABS = ['all', 'pending', 'settled'] as const
type Tab = (typeof TABS)[number]
type TransfersSearch = { tab: Tab; page: number }

const isTab = (value: unknown): value is Tab =>
  TABS.some((tab) => tab === value)

export const Route = createFileRoute('/transfers/')({
  validateSearch: (search: Record<string, unknown>): TransfersSearch => ({
    tab: isTab(search.tab) ? search.tab : 'all',
    page: Number(search.page) > 0 ? Number(search.page) : 1,
  }),
})
```

(If a schema library such as Zod is added, use it with `validateSearch` instead of hand parsing.)

Update search params with functional updates so other params are kept:

```tsx
const navigate = Route.useNavigate()
const setTab = (tab: TransfersSearch['tab']) =>
  navigate({ search: (prev) => ({ ...prev, tab, page: 1 }) })
```

## Navigation

- Use `<Link to="/recipients/$recipientId" params={{ recipientId }}>` — never hand-built strings
  like `` `/recipients/${id}` ``, never `<a href>` for internal routes.
- Use `activeProps` / `activeOptions` for active nav styling instead of comparing pathnames.
- Programmatic navigation: `useNavigate()` / `Route.useNavigate()`; `router.invalidate()` to reload
  loader data after a mutation.
- Typos in `to`, `params` or `search` must be compile errors — if they aren't, the router
  registration is broken; fix it rather than casting.

## Layouts and errors

- `__root.tsx` holds the app shell, `<Outlet />`, global `errorComponent` and `notFoundComponent`,
  and devtools (devtools are dev-only; gate with `import.meta.env.DEV` if they ship in prod).
- Shared shells (sidebar, auth gate) are pathless `_layout.tsx` routes, not wrappers repeated in
  every page (DRY).

## Code splitting

- `autoCodeSplitting` already splits each route's component; keep heavy imports inside route
  components/features so they land in the route chunk.
- Don't import from one route file into another.

## Vite and env

- Public env vars must be prefixed `VITE_` and are read via `import.meta.env.VITE_X`. Never put
  secrets in them — they ship to the browser.
- Type them once in `src/vite-env.d.ts`:

```ts
interface ImportMetaEnv {
  readonly VITE_API_URL: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
```

- Read env in one module (`src/lib/env.ts`) that validates and exports typed values; the rest of the
  app imports from there.
- Static assets: `public/` for files served as-is; import from `src/` for hashed, bundled assets.
- Don't add Vite plugins or change `vite.config.ts` unless the task needs it; keep `tanstackRouter()`
  **before** `viteReact()` in the plugin list.

## Checklist before finishing

- [ ] Route files thin; UI/logic in `src/features/`
- [ ] Data via `loader`, guards via `beforeLoad`, no fetching in effects
- [ ] Search params validated and used for URL-worthy state
- [ ] Type-safe `Link`/`navigate` with `params`/`search` objects, no string URLs
- [ ] `routeTree.gen.ts` untouched by hand; `npm run build` passes
