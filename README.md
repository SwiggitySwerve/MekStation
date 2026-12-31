<p align="center">
  <img src="docs/images/mekstation-logo.png" alt="MekStation" width="500" />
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

Hosted matches may stop before the battle ends.

<!-- multiplayer:hosted:end -->

<!-- multiplayer:coop:start -->

**Co-op Campaigns: Preview**

Co-op missions may fail to launch or record results. Co-op changes can be lost, even after a save or reload, so check results before advancing the day.

<!-- multiplayer:coop:end -->

<!-- multiplayer:p2p:start -->

**Peer-to-Peer Matches: Preview**

Peer-to-peer lobbies can't connect because the connection service they use is unavailable. Battles also do not yet stay in sync between two players.

<!-- multiplayer:p2p:end -->

### Before Using an Older Version

Older versions cannot open a player identity without a password. If you removed yours or never set one, open **Settings → Vault & Sharing** in this version, choose **Set a Password**, enter it twice and select **Save Password**. Wait for **Vault Unlocked**, then close MekStation and open the older version with that password. Your player ID stays the same.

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

To play a built copy, run `npm run build` once after each update and then `npm start`. Both ways keep your campaigns in `data/` and your battle replays in `simulation-reports/`. Back up those two folders. If a build finds saves of an older version and `data/` already holds some, it puts them into `data/from-build-<date>/` and prints how to open them.

> **Note**: The `fetch:assets` command downloads record sheet templates and armor pips from the MegaMek mm-data repository via jsDelivr CDN. These assets are required for PDF export and record sheet rendering. See [Asset Management](#asset-management) below for details.

### Desktop Build

```bash
npm run electron:dist  # Builds the installer for the system you run it on
```

### Development

```bash
npm run test:changed   # Run the tests of what you changed
npm test -- --all      # Run every test (takes long)
npm run lint           # Lint codebase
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
| Getting Started  | `docs/development/getting-started.md`  |
| Code Layout      | `packages/README.md`                   |
| Coding Standards | `docs/development/coding-standards.md` |
| BattleTech Rules | The code and its `RULES.md` files      |
| Open Work        | `docs/OPEN-WORK.md`                    |
| Contributing     | `docs/CONTRIBUTING.md`                 |

---

## Where the rules are

The BattleTech rules are in the code, mostly in `packages/engine/src`. Comments and `RULES.md` files next to the code explain why a rule is the way it is and name its source in MegaMek, MegaMekLab or MekHQ. There is no separate specification. `git ls-files '*RULES.md'` lists the rule files.

---

## License

- **Code**: GPL-3.0-or-later (`LICENSE.code`)
- **Data/Assets**: CC BY-NC-SA 4.0 (`LICENSE.assets`)
- **Font** (IBM Plex Sans): SIL Open Font License 1.1 (`public/fonts/IBMPlexSans-LICENSE.txt`)

See `LICENSE` for full details.

---

## Credits

- Inspired by [MegaMek](https://megamek.org) - the open-source BattleTech game engine
- Unit data and record sheet templates derived from MegaMek (CC BY-NC-SA 4.0)
- The 3D miniatures are MekStation originals and adaptations of community models; each is listed in the [miniature credits](https://github.com/SwiggitySwerve/MekStation-miniatures/blob/main/CREDITS.md)
- BattleTech is a registered trademark of The Topps Company, Inc.
- MechWarrior, BattleMech, 'Mech, and AeroTech are registered trademarks of The Topps Company, Inc. All Rights Reserved.
- Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of InMediaRes Productions, LLC.
- The BattleTech name for electronic games is a trademark of Microsoft Corporation.

_This is an unofficial, fan-created tool. Not affiliated with, endorsed by, or licensed by Microsoft Corporation, The Topps Company, Inc., or Catalyst Game Labs._
