<p align="center">
  <img src="public/mekstation-logo.png" alt="MekStation" width="500" />
</p>

<h1 align="center">MekStation</h1>

<p align="center">
  <strong>The modern BattleTech unit construction and gameplay companion.</strong>
</p>

MekStation is a comprehensive toolkit for browsing, building, and battling with BattleMech units. Built with TechManual-accurate construction rules and powered by 4,200+ canonical units from the BattleTech universe.

---

## Multiplayer Availability

<!-- multiplayer:hosted:start -->

**Hosted Matches: Preview**

You cannot yet select enemy targets, and some matches stop before they finish.

<!-- multiplayer:hosted:end -->

<!-- multiplayer:coop:start -->

**Co-op Campaigns: Preview**

Some campaign changes can be lost after saving or reloading.

<!-- multiplayer:coop:end -->

<!-- multiplayer:p2p:start -->

**Peer-to-Peer Matches: Preview**

Peer-to-peer lobbies can't connect because the connection service they use is unavailable. Battles also do not yet stay in sync between two players.

<!-- multiplayer:p2p:end -->

## Features

### Compendium

Your complete reference library for the BattleTech universe.

- **4,200+ Canonical Units** - Browse the full catalog of BattleMechs, vehicles, and combat units
- **Equipment Database** - Weapons, electronics, ammunition, and gear with advanced filtering
- **Construction Rules** - TechManual reference for engines, gyros, armor, structure, and more
- **Era & Tech Filtering** - Filter by timeline era and tech base (Inner Sphere, Clan, Mixed)

### Unit Builder

Design and customize your own BattleMech variants.

- **Tabbed Workflow** - Structure, Armor, Equipment, Criticals, and Preview tabs
- **Drag-and-Drop Criticals** - Visual slot assignment with validation and auto-placement
- **Armor Allocation** - Interactive diagram with point-and-click or auto-distribution
- **Live Validation** - Real-time feedback on construction rule compliance
- **Record Sheet Export** - PDF generation using official MegaMek templates
- **Version History** - Track changes and revert to previous builds

### Unit Comparison

Analyze and compare multiple units side-by-side.

- **Multi-Unit Workspace** - Compare stats, weapons, and capabilities
- **Battle Value Analysis** - BV 2.0 calculations per TechManual
- **Cost Breakdown** - C-Bill pricing with component details

### Gameplay Tools

Manage your forces and run encounters.

- **Force Builder** - Organize units into combat forces with pilots
- **Pilot Management** - Create pilots with skills, abilities, and XP progression
- **Encounter Setup** - Configure battles with terrain and objectives
- **Quick Play Mode** - Jump straight into standalone battles
- **Campaign Tracking** - Manage ongoing operations and unit status
- **Game Replay** - Review past battles turn-by-turn

### Cross-Platform

Run MekStation anywhere.

- **Web App** - Works in any modern browser
- **Desktop App** - Native Electron builds for Windows, macOS, and Linux
- **Auto-Updates** - Stay current with seamless background updates

---

## Quick Start

```bash
npm install
npm run fetch:assets   # Download record sheet assets
npm run dev            # Start at http://localhost:3600
```

> **Note**: The `fetch:assets` command downloads record sheet templates and armor pips from the MegaMek mm-data repository via jsDelivr CDN. These assets are required for PDF export and record sheet rendering. See [Asset Management](#asset-management) below for details.

### Desktop Build

```bash
npm run electron:dist:win   # Windows
npm run electron:dist:mac   # macOS
npm run electron:dist:linux # Linux
```

### Development

```bash
npm test           # Run test suite (11,000+ tests)
npm run lint       # Lint codebase
npm run storybook  # Component library at http://localhost:6006
```

---

## Asset Management

MekStation uses record sheet SVG templates and armor pip graphics from MegaMek's [mm-data](https://github.com/MegaMek/mm-data) repository. These assets are externalized and fetched at build time rather than stored in the repository.

### Fetching Assets

```bash
npm run fetch:assets         # Download from jsDelivr CDN (recommended)
npm run fetch:assets:force   # Re-download all assets
npm run fetch:assets:local   # Copy from local ../mm-data repo
```

Assets are downloaded to `public/record-sheets/` (git-ignored) and pinned to a specific version in `config/mm-data-assets.json`.

### Asset Workflow

1. **First setup**: Run `npm run fetch:assets` after `npm install`
2. **Version updates**: Edit version in `config/mm-data-assets.json`, then re-run fetch
3. **Active development**: Clone mm-data as sibling (`../mm-data`) and use `fetch:assets:local`

See [Getting Started](docs/development/getting-started.md) for detailed setup instructions.

---

## Tech Stack

| Layer     | Technology                   |
| --------- | ---------------------------- |
| Framework | Next.js 16                   |
| UI        | React 19 + Tailwind CSS 4    |
| State     | Zustand 5                    |
| Database  | SQLite (better-sqlite3)      |
| Desktop   | Electron                     |
| Testing   | Jest + React Testing Library |
| Language  | TypeScript 7                 |

---

## Documentation

| Topic            | Location                               |
| ---------------- | -------------------------------------- |
| Project Overview | `docs/overview.md`                     |
| Getting Started  | `docs/development/getting-started.md`  |
| Architecture     | `docs/architecture/`                   |
| Coding Standards | `docs/development/coding-standards.md` |
| OpenSpec Guide   | `openspec/config.yaml`                 |
| BattleTech Rules | `openspec/specs/`                      |
| Contributing     | `docs/CONTRIBUTING.md`                 |

---

## OpenSpec-Driven Development

MekStation uses [OpenSpec](https://github.com/Fission-AI/OpenSpec) as the single source of truth for BattleTech construction rules. All game mechanics, formulas, and validation logic are defined in machine-readable specifications.

```bash
# OPSX Workflow Commands (in AI coding assistant)
/opsx:new          # Start a new change
/opsx:ff           # Fast-forward - create all planning artifacts
/opsx:apply        # Implement tasks
/opsx:archive      # Archive completed change

# CLI Commands (pinned CLI; install once with: npm ci --prefix tools/openspec)
node tools/openspec/run.mjs 1.5.0 list --specs        # List all specifications
node tools/openspec/run.mjs 1.5.0 show engine-system  # View a specification
npm run openspec:validate                          # Validate all specs and changes (strict)
```

---

## License

- **Code**: GPL-3.0-or-later (`LICENSE.code`)
- **Data/Assets**: CC BY-NC-SA 4.0 (`LICENSE.assets`)

See `LICENSE` for full details.

---

## Credits

- Inspired by [MegaMek](https://megamek.org) - the open-source BattleTech game engine
- Unit data and record sheet templates derived from MegaMek (CC BY-NC-SA 4.0)
- BattleTech is a registered trademark of The Topps Company, Inc.
- MechWarrior, BattleMech, 'Mech, and AeroTech are registered trademarks of The Topps Company, Inc. All Rights Reserved.
- Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of InMediaRes Productions, LLC.
- The BattleTech name for electronic games is a trademark of Microsoft Corporation.

_This is an unofficial, fan-created tool. Not affiliated with, endorsed by, or licensed by Microsoft Corporation, The Topps Company, Inc., or Catalyst Game Labs._
