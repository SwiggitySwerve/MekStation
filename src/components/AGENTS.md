# Components

- Presentational components must not fetch or run route parsing/API orchestration; keep network/orchestration in page modules, hooks, or client helpers.
- Reuse primitives in `ui/` and app shell pieces in `common/`; preserve 44px minimum touch targets, visible focus rings, and explicit `aria-*` / keyboard accessibility.
- Theme and appearance state flow through `GlobalStyleProvider.tsx` and semantic Tailwind v4 tokens in `../styles/globals.css` (`bg-surface-*`, `text-text-theme-*`, `border-border-theme*`). Do not hard-code theme colors or add a second theme mechanism.
- Keep shared customizer class bundles in `customizer/styles.ts` or local style helpers; avoid broad abstractions solely to trim a few lines across unit-type editors.
