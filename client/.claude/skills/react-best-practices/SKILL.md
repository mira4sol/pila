---
name: react-best-practices
description: React 19 engineering rules for this client — arrow-function components, composition, hooks, state placement, effects, performance, accessibility, error handling and Tailwind styling. Use whenever creating, editing, refactoring or reviewing React components or hooks (.tsx files, src/components, src/hooks, route components).
---

# React best practices (React 19)

Follow together with the `typescript-engineering` skill (arrow functions, DRY, strict types).

## 1. Components

- Every component is a `const` arrow function with typed props. Named export.

```tsx
type RecipientCardProps = {
  readonly recipient: Recipient
  readonly onSelect: (id: RecipientId) => void
}

export const RecipientCard = ({ recipient, onSelect }: RecipientCardProps) => (
  <button type="button" onClick={() => onSelect(recipient.id)} className="...">
    {recipient.name}
  </button>
)
```

- Don't use `React.FC`. Type props directly; add `children: React.ReactNode` only when needed.
- Extend native elements with `React.ComponentProps<'button'>` (and spread `...rest`) instead of
  re-declaring HTML attributes.
- One component per file; file name in kebab-case (`recipient-card.tsx`).
- Keep components small and focused. If a component renders several distinct sections or exceeds
  ~150 lines, split it.
- Separate **presentational** components (props in, JSX out, no data fetching) from **container**
  logic (hooks, route loaders). Presentational components go in `src/components/`; feature-specific
  ones in `src/features/<feature>/components/`.
- Prefer composition (`children`, slot props) over boolean-prop explosions
  (`<Card variant="danger">` over `<Card isRed isBig hasBorder>`).
- Never define a component inside another component's body — it remounts on every render.

## 2. DRY in React

- Repeated JSX → a component. Repeated stateful logic → a custom hook. Repeated class strings →
  a component or a variants map, not copy-paste.
- Build shared UI primitives once (`Button`, `Input`, `Card`, `Spinner`, `EmptyState`,
  `ErrorMessage`) in `src/components/ui/` and use them everywhere.
- Keep variant styles in one typed map:

```tsx
const VARIANT_CLASSES = {
  primary: 'bg-emerald-600 text-white hover:bg-emerald-700',
  secondary: 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200',
  danger: 'bg-red-600 text-white hover:bg-red-700',
} as const satisfies Record<string, string>

type ButtonProps = React.ComponentProps<'button'> & {
  readonly variant?: keyof typeof VARIANT_CLASSES
}

export const Button = ({ variant = 'primary', className, ...rest }: ButtonProps) => (
  <button className={cn('rounded-lg px-4 py-2', VARIANT_CLASSES[variant], className)} {...rest} />
)
```

- Use a single `cn()` helper (`src/lib/cn.ts`) for conditional class names.

## 3. Hooks

- Custom hooks are arrow functions named `useXxx`, in `src/hooks/use-xxx.ts` (or the feature folder).
- Obey the Rules of Hooks: top level only, never in conditions/loops.
- A hook returns a stable, typed shape — an object for 3+ values, a tuple `as const` for 2.
- Extract a hook as soon as a component mixes UI with non-trivial state/effect logic.

## 4. State

- Keep state as **local** as possible; lift only to the nearest common parent that needs it.
- **Derive, don't sync.** Compute values during render instead of storing them in state or copying
  props into state.

```tsx
// ✅
const total = items.reduce((sum, item) => sum + item.amount, 0)
// ❌ const [total, setTotal] = useState(0); useEffect(() => setTotal(...), [items])
```

- URL-worthy state (filters, tabs, pagination, selected IDs) lives in **route search params**
  (see `vite-tanstack-router` skill), not `useState`.
- Server data belongs in route loaders (or a query cache), not hand-rolled `useEffect` + `useState`.
- Use `useReducer` or a discriminated union when several pieces of state change together.
- Reach for Context only for truly app-wide, rarely-changing values (theme, auth session). Split
  contexts by concern and memoise the value. No global stores unless the need is proven.
- Update state immutably; use the functional updater when the next state depends on the previous.

## 5. Effects

`useEffect` is for synchronising with **external systems** (subscriptions, timers, DOM APIs,
non-React widgets). It is not for:

- deriving data (compute in render),
- responding to user events (do it in the event handler),
- fetching route data (use the route `loader`).

When you do use one: list every dependency (never silence the lint rule), return a cleanup, and
guard async work against stale results with an `AbortController` or an `ignore` flag.

## 6. React 19 features

- Forms: use `<form action={fn}>`, `useActionState` for submit state/errors and `useFormStatus` for
  pending buttons, instead of manual `isSubmitting` state.
- `useOptimistic` for optimistic UI.
- `use(promise)` / `use(context)` where it simplifies code.
- `ref` is a normal prop — don't use `forwardRef` in new code.
- Render `<title>` / `<meta>` directly in components when needed.

## 7. Performance

- Don't memoise by default. Add `useMemo` / `useCallback` / `memo` only for a measured problem, or
  when a stable reference is required (dependency of another hook, prop of a memoised child).
- Use stable, unique `key`s from data (IDs) — never array indexes for dynamic lists.
- Lazy-load heavy, rarely used UI with `React.lazy` + `<Suspense>`; routes are already code-split.
- Avoid creating large objects/arrays inline in props of memoised children.
- Virtualise very long lists.

## 8. Loading, empty and error states

- Every data-driven view handles loading, empty, error and success explicitly — model it as a
  discriminated union and render each branch.
- Use route `pendingComponent` / `errorComponent` / `notFoundComponent` and `<Suspense>` boundaries
  instead of ad-hoc spinners everywhere.
- Show user-friendly messages; never render raw error objects or stack traces.

## 9. Accessibility

- Semantic HTML first: `button` for actions, `Link`/`a` for navigation, `form`, `label`, `nav`,
  `main`, headings in order.
- Every `button` has `type`. Every input has an associated `<label>` (or `aria-label`).
- Every image has `alt` (empty `alt=""` for decorative).
- Interactive elements are keyboard reachable with a visible focus style (`focus-visible:` classes).
- Don't put click handlers on `div`/`span`.
- Respect colour contrast and `prefers-reduced-motion`.

## 10. Styling (Tailwind v4)

- Style with Tailwind utility classes; no inline `style` except for truly dynamic values.
- Define design tokens (colours, radius, fonts) once with `@theme` in `src/styles.css` and use them.
- Mobile-first responsive classes (`sm:`, `md:`, `lg:`).
- Long or repeated class lists → extract a component or variants map (§2), not `@apply` everywhere.

## 11. Security

- Never use `dangerouslySetInnerHTML` with unsanitised content.
- Never put secrets in client code; only `VITE_`-prefixed public values reach the browser.
- Never log tokens or personal data.

## Checklist before finishing

- [ ] Components and hooks are typed arrow functions, named exports, one per file
- [ ] No duplicated JSX/logic — shared UI primitives and hooks reused
- [ ] No derived state, no effect used for data flow or events
- [ ] Loading / empty / error states handled
- [ ] Semantic, keyboard-accessible markup
- [ ] `npm run lint` passes with no hook-dependency warnings
