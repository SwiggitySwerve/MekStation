# Coding Standards

## TypeScript

- Use concrete types, never `any` or `as any`. Narrow unknown data with a type guard.
- Compare against enum members and constants (`TechBase.INNER_SPHERE`), not string literals.
- Import through the `@/` paths, such as `@/types/enums` and `@/types/core`, not long relative paths.

### TypeScript setup

- `tsconfig.json` is the shared base and must not extend another file, because the packaged server ships only that one. The packages and `scripts/` extend it. `desktop/` is separate, with its own install, and is the only place where TypeScript writes the JavaScript we ship.
- Each package's `tsconfig.json` checks its own code, without tests, under stricter options than the base; the base still checks its tests. The engine's has no browser types: what it needs of a page is in `packages/engine/src/utils/browserPage.ts`. `scripts/qc/typecheck.mjs` lists every project and `npm run typecheck` checks them all at once.
- Package code reads lists and keys under `noUncheckedIndexedAccess`. Let the type say that a value is there (a tuple, a `Record` over an enum, `for...of`). Where it cannot, and a missing value is a fault in our own code, use `itemAt` or `entryAt` from `packages/engine/src/utils/indexed.ts`, which throw. Never use them for input.
- No project references: they need a build step and reject import cycles. No package-wide `index.ts`, which invites cycles and loads code nobody asked for.
- `tsrs` is the check and `typescript7` verifies it; see [the side-check](../ci/tsrs-side-check.md). `typescript` (version 6) is here only because scripts and tests read source code with its JavaScript API.
- Kept off on purpose: `noUnusedLocals` and `noUnusedParameters` (lint owns them), `erasableSyntaxOnly` (it bans enums), and `exactOptionalPropertyTypes` and `noPropertyAccessFromIndexSignature` (thousands of edits for few likely bugs).

## Names

| Type             | Convention                  | Example                 |
| ---------------- | --------------------------- | ----------------------- |
| Components       | PascalCase                  | `UnitCard.tsx`          |
| Utilities        | camelCase                   | `engineCalculations.ts` |
| Types/Interfaces | PascalCase with I prefix    | `IUnitConfiguration`    |
| Constants        | UPPER_SNAKE_CASE            | `MAX_TONNAGE`           |
| Hooks            | camelCase with `use` prefix | `useUnitData.ts`        |

## Formatting

`oxfmt` (`.oxfmtrc.json`) and `oxlint` (`.oxlintrc.json`) enforce it. Run `npm run format:check`, `npm run lint` and `npm run typecheck`.

## Shared styles

In customizer components use `customizerStyles` from [`styles.ts`](../../src/components/customizer/styles.ts) instead of repeating class strings:

```typescript
import { customizerStyles as cs } from '../styles';

<div className={cs.dialog.header}>
  <h3 className={cs.dialog.headerTitle}>Dialog Title</h3>
</div>;
```

### Available Style Modules

| Module      | Purpose           | Example                                    |
| ----------- | ----------------- | ------------------------------------------ |
| `cs.panel`  | Content panels    | `cs.panel.main`, `cs.panel.summary`        |
| `cs.text`   | Typography        | `cs.text.sectionTitle`, `cs.text.label`    |
| `cs.input`  | Input fields      | `cs.input.full`, `cs.input.compact`        |
| `cs.select` | Select dropdowns  | `cs.select.full`, `cs.select.inline`       |
| `cs.button` | Buttons           | `cs.button.stepper`, `cs.button.action`    |
| `cs.layout` | Layout utilities  | `cs.layout.twoColumn`, `cs.layout.field`   |
| `cs.dialog` | Dialog components | `cs.dialog.header`, `cs.dialog.btnPrimary` |
| `cs.filter` | Filter bars       | `cs.filter.bar`, `cs.filter.select`        |

### CSS Utilities in globals.css

Global CSS utilities are defined in `src/styles/globals.css`. Use these for:

- Page layouts: `.page-container`, `.card`, `.card-interactive`
- Buttons: `.btn-primary`, `.btn-secondary`, `.btn-ghost`
- Badges: `.badge-blue`, `.badge-amber`, `.badge-emerald`
- Tables: `.table-dark`
- Dialogs: `.dialog-header`, `.dialog-footer`, `.dialog-btn-primary`
- Filters: `.filter-bar`, `.filter-select`

Add a shared utility when a pattern with a clear meaning repeats three times or more: TypeScript ones in `styles.ts`, CSS ones in `globals.css`.
