## Context

See proposal.md for why. The page is exempt from the design language
(`design/audit.md` Part 2b). Production serves a CSP of `style-src 'self'` and
`default-src 'self'`: no style attributes in markup strings, no font from Google.

## Goals / Non-Goals

**Goals:** match the approved mockup; keep every example's numbers computed, so a
drawing cannot disagree with its own text; stand still when asked to.

**Non-Goals:** sharing components with the application's real flow canvas or matrix.
Those carry data loading, editing rules and history a six-line example has no use for.

## Decisions

- **The example's rules are pure functions in `lib/startPage.ts`**: plugging and
  unplugging, order lines, DMX addresses, prices, cable paths, the line drawings.
  They are testable without a DOM.
- **Stage plot symbols come from `lib/stagePlotIcons`**, the registry the app itself
  draws from, so a redrawn icon changes here too.
- **A plain stylesheet, every class prefixed `sp-`,** beside the components. The page
  is mostly keyframes, masks and one-off sizes, which read worse as utilities. The
  prefix keeps it out of the application, since the app ships as one bundle.
- **The travelling dot stays `.pp-pulse-dot`**, on CSS `offset-path`. The mockup used
  SMIL, which `animation-play-state` cannot pause.
- **A cable is keyed by source and input,** so plugging mounts a new path and its
  draw-in plays by itself.
- **Pausing freezes loops and skips one-shots.** Freezing a draw-in at its first
  frame would leave a new cable invisible. The mockup had that fault.
- **One observer per section** stops motion off screen and starts the lights and
  faders the first time their section is seen. The unlit state exists only under
  `prefers-reduced-motion: no-preference`.
- **The font is an npm package**, so it is served by us and updated with the rest.

## Risks / Trade-offs

- [The page's code ships to signed-in users too, in the one bundle] → it is small,
  has no library, and the font file is only fetched when a heading uses it.
- ["Free right now" goes stale if a paid plan arrives] → terms §7 needs a new version
  then anyway; the spec ties the two together.
