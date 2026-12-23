## 1. Baseline

- [x] 1.1 Build `main` and run it on a scratch copy of the database, signed in through an inserted session
- [x] 1.2 Write the capture script: every main screen at 1440 and 390 px, open drawers, dialogs and menus, focus and hover states, the print sheet; screenshots and computed styles
- [x] 1.3 Capture the old build twice and confirm zero difference

## 2. React 19 and Router 8

- [x] 2.1 Bump `react`, `react-dom`, their types and `react-router`; replace the global `JSX` namespace in `StagePlotCanvas.tsx` and `StagePlotPalette.tsx`
- [x] 2.2 Take the minor updates: `@hookform/resolvers`, `globals`, `typescript-eslint`
- [x] 2.3 Run the frontend gates; walk both canvases, drag and drop, drawers and forms with the console open; compare with the baseline; commit

## 3. Icons

- [x] 3.1 Bump `lucide-react`; run the gates; confirm that only icons differ from the previous capture; commit

## 4. Vite 8, Vitest 5, Node 26

- [x] 4.1 Reword the `pb-[env(...)]` comment in `Sheet.test.tsx` so Tailwind 3 does not read it as a class
- [x] 4.2 Bump `vite`, `@vitejs/plugin-react`, `vitest` and `@types/node`; set Node 26 in `ci.yml` and `deploy.yml`
- [x] 4.3 Run the gates, under Node 26 as well if it can be had without changing the user's installation; check the dev server's proxy and `make build`; compare; commit

## 5. TypeScript 7

- [x] 5.1 Install the 7 and 6 aliases; set `strict: true` in both configs
- [x] 5.2 Fix the strict errors without casts or `!`; where one is a real missing-value bug, report it
- [x] 5.3 Prove the gate: plant a type error, confirm `tsc -b` fails, remove it; confirm eslint still reports a planted lint error; commit

## 6. Tailwind 4

- [x] 6.1 Bump `tailwindcss` and `tailwind-merge`; add `@tailwindcss/vite`; remove `postcss`, `autoprefixer`, `postcss.config.js` and `tailwind.config.ts`
- [x] 6.2 Write `@theme` with the v3 values, restore the v3 defaults, and move the element rules into `@layer base`
- [x] 6.3 Check that tailwind-merge 3 resolves our class conflicts as version 2 did, over every `cn()` input the captured screens produce
- [x] 6.4 Compare with the capture from group 5: zero differing pixels and computed styles, or take each difference to the user
- [x] 6.5 With the user's waiver, change the `tailwind.config.ts` reference in `design/tokens.md`, in the same commit

## 7. Close out

- [x] 7.1 Walk the embedded production build with its real CSP; no console violations
- [ ] 7.2 Update the versions in `CLAUDE.md`, `README.md` and `openspec/config.yaml`; with approval, the constitution's stack table (0.4.1)
- [ ] 7.3 Run all gates, backend included; `npm audit`; `npm outdated` shows only the TypeScript 6 alias
- [ ] 7.4 Review the diff against the proposal
- [ ] 7.5 Close Slice 64 in `ROADMAP.md`: outcome, the TypeScript pair and when to drop it, the browser floor
- [ ] 7.6 Merge and push on the user's word; confirm CI, the deploy and `/health`; the user checks the phone
