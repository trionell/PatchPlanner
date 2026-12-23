## Context

See proposal.md for the motivation. Everything except Tailwind was tried together in a scratch copy on 2026-12-23, and Tailwind on top of that with its upgrade tool:

- All 1083 Vitest tests pass on React 19, Router 8 and Vitest 5.
- `tsc -b` on TypeScript 7.1.2 reports 14 errors, on the same lines as 6.0. Ten are in seven component files (strict null checks and the removed global `JSX` namespace). The other four are one narrowing problem in `lib/stagePlot.ts`.
- Vite 8 fails to build with Tailwind 3. Tailwind reads the text `pb-[env(...)]` in a comment in `Sheet.test.tsx` as a class, and Vite 8's CSS minifier rejects the result.
- With Tailwind 4 the build passes. No screen has been compared yet.

The tests render to strings and see no CSS, so they cannot catch a visual regression.

## Goals / Non-Goals

**Goals:** every package in the proposal at its latest version; no pixel moved except the approved icons; each bump revertible on its own.

**Non-Goals:** adopting new features (React Compiler, Actions, code splitting, container queries); removing `forwardRef`, which still works in React 19; renaming Tailwind classes to v4 style.

## Decisions

**1. One change and one branch, one commit per bump.** Separate changes would repeat the same checks and deploys. Separate commits keep each bump revertible. Order: React and Router, lucide, Vite and Vitest and Node, TypeScript, Tailwind. Tailwind is last so its pixel comparison runs against a build that differs only in Tailwind.

**2. Pin Tailwind 3's values in `@theme` and do not run the upgrade tool.** `design/` names `rounded-sm` as 2 px. In v4 that class is 4 px, and the tool would rename our uses to `rounded-xs`, which would make `design/` wrong. Pinning the values keeps the class names, the code and `design/` in agreement. Pinned: the colours in use as v3 hex values (v4 ships different `oklch` ones), and the radius, shadow and blur scales.

**3. Restore the v3 defaults that v4 changed**, in `@layer base` or as a variant:

| v4 default | Restored to |
|---|---|
| border colour is `currentcolor` | v3 `gray-200` |
| buttons have the default cursor | `pointer` |
| placeholder is the text colour at 50 % | v3 `gray-400` |
| `hover:` applies only on devices that can hover | always, as now |
| `outline-none` removes the outline fully | v3's transparent outline, which keeps focus visible in forced-colours mode |

**4. Move the element rules in `index.css` into `@layer base`.** v4 uses real CSS layers, and unlayered CSS beats every layered utility. The unlayered `button, input, select, textarea { font: inherit }` would override `text-xs` and `font-medium` on every control. The print rules use `!important`, where layer order reverses, so the print sheet gets its own check.

**5. `@tailwindcss/vite` instead of PostCSS.** Tailwind was the only reason for PostCSS, so `postcss`, `autoprefixer` and `postcss.config.js` go.

**6. TypeScript 7 and 6 side by side.** `@typescript/native` is an alias for `typescript@7` and provides `tsc`. `typescript` is an alias for `@typescript/typescript6`, which eslint imports. Tested: `tsc -v` prints 7.1.2, `tsc -b` exits 2 on errors, eslint exits 0. Alternative: stay on 6, rejected by the user.

**7. Fix the strict errors instead of setting `strict: false`.** There are only 14, and each is a place where a missing value is not handled in the types. `strict: true` is written out in both configs, so a later default cannot change it silently.

**8. Pixel comparison as the Tailwind gate.** The same database copy, screens and viewport, before and after, in headless Chromium with animations off. Every main screen at 1440 and 390 px, plus open drawers, dialogs, menus, focus and hover states, and the print sheet. The target is zero differing pixels. Any difference is fixed or taken to the user.

## Risks / Trade-offs

- [A state the screenshots miss looks different] → also compare the computed styles of every element on each captured screen, which catches differences that do not show in a picture.
- [Screenshots vary between runs] → first compare the old build with itself. That result must be zero before the comparison counts.
- [Chromium is the only engine tested] → the user checks the phone after the deploy.
- [An old phone or tablet falls below the browser floor] → no mitigation in code. Named in the proposal.
- [React 19 changes ref and effect timing] → walk the canvases, drag and drop, drawers and forms in the browser.
- [The production CSP blocks something new] → walk the embedded build with its real headers and an open console.
- [Dependabot may not follow the TypeScript aliases] → record in `ROADMAP.md` that the pair is updated by hand until typescript-eslint supports 7.

## Migration Plan

Merge and push deploy it, on the user's word. There is no data migration. Rollback is reverting the bump's commit and pushing. Because Tailwind is last, it can be reverted alone.
