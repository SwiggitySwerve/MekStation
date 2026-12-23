# Coding Standards

Essential coding standards for the MekStation project.

## TypeScript

### Use Concrete Types

```typescript
// ✅ Good - Concrete type
function processUnit(unit: ICompleteUnitConfiguration): void { ... }

// ❌ Bad - Using 'any'
function processUnit(unit: any): void { ... }
```

### Import from Core Types

```typescript
// ✅ Good - Import from established paths
import { TechBase, RulesLevel } from '@/types/enums';
import { IEntity, ITechBaseEntity } from '@/types/core';

// ❌ Bad - Relative deep imports
import { TechBase } from '../../types/enums/TechBase';
```

### Use Constants, Not Magic Strings

```typescript
// ✅ Good
if (mech.techBase === TechBase.INNER_SPHERE) { ... }

// ❌ Bad
if (mech.techBase === 'Inner Sphere') { ... }
```

### Use Type Guards

```typescript
// ✅ Good - Type guard for runtime validation
function isValidUnit(data: unknown): data is ICompleteUnitConfiguration {
  return (
    typeof data === 'object' &&
    data !== null &&
    'tonnage' in data &&
    'techBase' in data
  );
}

if (isValidUnit(response.data)) {
  processUnit(response.data); // TypeScript knows it's valid
}
```

### TypeScript setup

- `tsconfig.json` is the shared base and must not extend another file, because the packaged server ships only that one. `scripts/tsconfig.json` and `scripts/tsconfig.test.json` extend it. `desktop/` is separate, with its own install, and is the only place where TypeScript writes the JavaScript we ship.
- No project references: they need a build step and reject import cycles. No package-wide `index.ts`, which invites cycles and loads code nobody asked for.
- `tsrs` is the check and `typescript7` verifies it; see [the side-check](../ci/tsrs-side-check.md). `typescript` (version 6) is here only because scripts and tests read source code with its JavaScript API.
- Kept off on purpose: `noUnusedLocals` and `noUnusedParameters` (lint owns them), `erasableSyntaxOnly` (it bans enums), and `exactOptionalPropertyTypes` and `noPropertyAccessFromIndexSignature` (thousands of edits for few likely bugs).

## React Components

### Component Structure

```typescript
// 1. Imports
import React, { useState, useCallback } from 'react';
import { TechBase } from '@/types/enums';

// 2. Types
interface ComponentProps {
  unit: ICompleteUnitConfiguration;
  onEdit: (id: string) => void;
}

// 3. Component
export const Component: React.FC<ComponentProps> = ({ unit, onEdit }) => {
  const [value, setValue] = useState('');

  const handleClick = useCallback(() => {
    onEdit(unit.id);
  }, [unit.id, onEdit]);

  return <div onClick={handleClick}>{unit.name}</div>;
};
```

### Naming Conventions

| Type             | Convention                  | Example                 |
| ---------------- | --------------------------- | ----------------------- |
| Components       | PascalCase                  | `UnitCard.tsx`          |
| Utilities        | camelCase                   | `engineCalculations.ts` |
| Types/Interfaces | PascalCase with I prefix    | `IUnitConfiguration`    |
| Constants        | UPPER_SNAKE_CASE            | `MAX_TONNAGE`           |
| Hooks            | camelCase with `use` prefix | `useUnitData.ts`        |

## Formatting

Enforced automatically by `oxfmt` (`.oxfmtrc.json`: 2-space indent, `printWidth: 80`, semicolons, trailing commas, single quotes) and `oxlint` (`.oxlintrc.json`). Run `npm run format:check` and `npm run lint`.

## Error Handling

```typescript
// ✅ Good - Specific error handling
try {
  const unit = await fetchUnit(unitId);
  setUnit(unit);
} catch (error) {
  if (error instanceof ValidationError) {
    showError('Invalid unit configuration');
  } else {
    logger.error('Failed to fetch unit:', error);
    showError('Failed to load unit');
  }
}
```

## Performance

- Use `React.memo` for expensive components
- Use `useMemo` for expensive calculations
- Use `useCallback` for stable function references

```typescript
const ExpensiveComponent = React.memo<Props>(({ data }) => {
  const processed = useMemo(() => expensiveCalc(data), [data]);
  return <div>{processed}</div>;
});
```

## SOLID Principles

1. **Single Responsibility** - One file, one purpose
2. **Open/Closed** - Extend via interfaces, not modification
3. **Liskov Substitution** - Subtypes must be substitutable
4. **Interface Segregation** - Small, focused interfaces
5. **Dependency Inversion** - Depend on abstractions

## File Modularity

- Prioritize responsibility-based splits over arbitrary line-based splits.
- Preserve stable facade exports when extracting internals from widely imported
  modules.

## Styling Guidelines

### Use Shared Style Utilities

For customizer components, import and use the shared style constants from `@/components/customizer/styles`:

```typescript
import { customizerStyles as cs } from '../styles';

// ✅ Good - Use shared utilities
<div className={cs.dialog.header}>
  <h3 className={cs.dialog.headerTitle}>Dialog Title</h3>
  <button className={cs.dialog.closeBtn}>×</button>
</div>

// ❌ Bad - Inline class strings
<div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
  <h3 className="text-lg font-medium text-white">Dialog Title</h3>
  <button className="p-1 text-slate-400 hover:text-white transition-colors">×</button>
</div>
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

### When to Create New Utilities

Create new shared utilities when:

1. A pattern repeats 3+ times across components
2. The pattern is semantically meaningful (e.g., "dialog header")
3. It aligns with the existing theme (slate colors, amber/blue accents)

Add TypeScript utilities to `src/components/customizer/styles.ts` and CSS utilities to `src/styles/globals.css`.

## Pre-Commit Checklist

- [ ] `npm run typecheck` passes
- [ ] `npm run lint` and `npm run format:check` pass
- [ ] No `as any` casts in new code
- [ ] Types imported from `@/types/core` or `@/types/enums`
- [ ] Constants used instead of magic strings
- [ ] Shared style utilities used instead of inline class blobs
