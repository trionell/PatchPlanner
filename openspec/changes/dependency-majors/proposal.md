## Why

Slice 59 left every frontend package at the latest version within its major. The next majors are migrations, so they were deferred to this slice (`ROADMAP.md`, Slice 64). None has an advisory. The reason to act now is the standing ruling to keep dependencies current, and that Dependabot will not offer the closed versions again.

## What Changes

- React and React DOM 18 → 19, with their types. React Router 7 → 8, which needs React ≥ 19.2.7.
- lucide-react 0.474 → 1. All 52 icons in use still exist. 21 have new drawing data; the user approved them from a before/after picture on 2026-12-23.
- Vite 6 → 8, `@vitejs/plugin-react` 4 → 6, Vitest 4 → 5.
- Node 24 → 26 in CI and the deploy build, with `@types/node` 26 (user decision, 2026-12-23).
- TypeScript 5 → 7 for the type check. TypeScript 6 stays installed for typescript-eslint, which does not support 7 yet (user decision, 2026-12-23).
- Strict type checking comes on, because TypeScript 6 and 7 make it the default. It was never on here. It reports 14 errors, which get fixed.
- Tailwind 3 → 4 with tailwind-merge 3. `tailwind.config.ts` is replaced by CSS. No pixel may move.
- The remaining minor updates (`@hookform/resolvers`, `globals`, `typescript-eslint`).

**Higher browser floor:** Tailwind 4 needs Safari 16.4, Chrome 111 or Firefox 128, or newer. Older browsers will show a broken layout.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No specified behaviour changes, so the change sets `skip_specs: true`.

## Impact

- **Frontend:** `package.json`, the build and TypeScript config, `index.css`, and the files with type errors.
- **CI and deploy:** the Node version in `.github/workflows/ci.yml` and `deploy.yml`. The server runs only the Go binary and is unaffected.
- **Developer machine:** Node 26 is needed to match CI. It has 24.1.0 now.
- **Documents:** version names in `CLAUDE.md`, `README.md`, `openspec/config.yaml` and the constitution's stack table. `design/tokens.md` names `tailwind.config.ts` as the home of `zinc-850`. That sentence must change, which is a `design/` edit that moves no pixels and needs the user's waiver.
- **Backend, API, database:** none.

## Constitution Check

- **I. Domain-First Data Model:** pass. No model or schema change.
- **II. Extensibility by Design:** pass. Not touched.
- **III. Full-Stack Monorepo Architecture:** pass. Still one Go binary with the frontend embedded.
- **IV. Inventory-Driven Rental Workflow:** pass. Not touched.
- **V. Pragmatic Simplicity:** one deviation. Two TypeScript versions are installed, because eslint crashes on 7. The second goes away when typescript-eslint supports 7. Build-time only; no new runtime dependency.
- **Stack table:** it names React 18. Correcting the version is a PATCH amendment (0.4.0 → 0.4.1), subject to the user's approval.
