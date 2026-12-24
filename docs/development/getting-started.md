# Getting Started

Set up and run MekStation locally.

## Prerequisites

- **Node.js 26** (the version in [`.nvmrc`](../../.nvmrc); the desktop app brings its own Node 24, so code and `@types/node` stay with what 24 has), with npm
- **Git**

## Setup

```bash
git clone <repository-url>
cd mekstation
npm install
npm run fetch:assets   # record sheet templates and armor pips
npm run dev            # http://localhost:3600
```

For TypeScript 7 editor support in VS Code, optionally install the `TypeScriptTeam.native-preview` extension.

In the root package, `npx tsc` runs TypeScript 6, which stays installed for tools that use the compiler API. `npm run typecheck` is the TypeScript 7 check. If it reports `Cannot find module` for `node_modules/tsrs`, the install is older than the lockfile; see [the TypeScript side check](../ci/tsrs-side-check.md).

## Record sheet assets

The templates and armor pips come from MegaMek's [mm-data](https://github.com/MegaMek/mm-data), at the version pinned in `config/mm-data-assets.json`. They go to `public/record-sheets/`, which Git ignores.

```bash
npm run fetch:assets         # download the pinned version
npm run fetch:assets:force   # download everything again, for example after changing the version
npm run fetch:assets:local   # copy from a ../mm-data checkout instead
```

## Next

- [`packages/README.md`](../../packages/README.md): where the code is and what each part may import.
- [Coding standards](./coding-standards.md).
- The `RULES.md` files beside the code give the battle and construction rules; [`AGENTS.md`](../../AGENTS.md) gives the project rules.
