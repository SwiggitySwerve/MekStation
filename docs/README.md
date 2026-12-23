# MekStation Documentation

## Source of Truth

**OpenSpec is the single source of truth** for all BattleTech construction rules, formulas, and domain logic.

```bash
# Install the pinned OpenSpec CLI once per clone
npm ci --prefix tools/openspec

# List all specifications
node tools/openspec/run.mjs 1.5.0 list --specs

# View a specific specification
node tools/openspec/run.mjs 1.5.0 show construction-rules-core --type spec

# Search for content
rg "MASC" openspec/specs/
```

See [`openspec/specs/`](../openspec/specs/) for the canonical domain specifications covering:

- Construction rules (engines, gyros, armor, structure)
- Equipment systems (weapons, electronics, ammunition)
- Validation rules (critical slots, heat management, battle value)
- Data models (unit serialization, database schema)

## Documentation Index

### Direction

- [Open Work](./OPEN-WORK.md) - What is not built yet and still wanted
- [Owner Decisions](./OWNER-DECISIONS.md) - Decisions that still bind
- [Campaign House Rules](./CAMPAIGN-HOUSE-RULES.md) - The rules a game master can change
- [Repository Split](./repository-split/2026-12-22-repository-split.md) - The plan for smaller projects and faster checks

### Development

- [Getting Started](./development/getting-started.md) - Project setup and running locally
- [Coding Standards](./development/coding-standards.md) - TypeScript, React, and code style guidelines
- [Troubleshooting](./development/troubleshooting.md) - Common issues and solutions
- [Overview & Deep Dive](./overview.md) - Features, APIs, rules, roadmap
- [GM Two-Player Campaign Contributing](./development/gm-two-player-campaign-contributing.md) - Store ports, rewind modules, and live-pack conventions

### Architecture

- [Packages](../packages/README.md) - What the engine, play, server and web app hold and may import
- [Campaign Combat Loop](./architecture/campaign-combat-loop.md) - End-to-end round trip from contract to campaign state (Wave 5 closure)
- [Aerospace Combat 2D](./architecture/aerospace-combat-2d.md) - Aerospace-specific combat layer

### Features

- [GM Two-Player Campaign](./features/gm-two-player-campaign.md) - Operator view of authority, delivery, rewind, evidence, and performance

### Contributing

- [Contributing Guide](./CONTRIBUTING.md) - How to contribute to the project

## Quick Links

- **Agent Rules**: See [`AGENTS.md`](../AGENTS.md) for repository rules and invariants
- **OpenSpec**: See [`openspec/AGENTS.md`](../openspec/AGENTS.md) for spec-driven development workflow
- **BattleTech Rules**: See [`openspec/specs/`](../openspec/specs/) for all domain specifications
