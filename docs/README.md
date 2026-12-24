# MekStation Documentation

## Source of Truth

The code and its `RULES.md` files are the documentation. A rule stands at the code it governs, in a comment or in a `RULES.md` in the same folder.

```bash
# List the rule files
git ls-files '*RULES.md' '*.rules.md'

# Search the rules and the code
rg "MASC" packages/engine/src
```

Work that is wanted but not built is in [Open Work](./OPEN-WORK.md).

## Documentation Index

### Direction

- [Open Work](./OPEN-WORK.md) - What is not built yet and still wanted
- [Owner Decisions](./OWNER-DECISIONS.md) - Decisions that still bind
- [Rule Sets](./RULE-SETS.md) - Total Warfare against Core, line by line
- [Shared Games Design](./SHARED-GAMES-DESIGN.md) - How devices share one game; step 1 is built
- [Campaign House Rules](./CAMPAIGN-HOUSE-RULES.md) - The rules a game master can change

### Development

- [Getting Started](./development/getting-started.md) - Project setup and running locally
- [Coding Standards](./development/coding-standards.md) - TypeScript, React, and code style guidelines
- [Troubleshooting](./development/troubleshooting.md) - Common issues and solutions
- [Overview & Deep Dive](./overview.md) - Features, APIs, rules, roadmap
- [GM Two-Player Campaign Contributing](./development/gm-two-player-campaign-contributing.md) - Store ports, rewind modules, and live-pack conventions

### Architecture

- [Packages](../packages/README.md) - What the engine, play, server and web app hold and may import
- [Scripts](../scripts/README.md) - What each folder of tools is for and how to run it
- [Campaign Combat Loop](./architecture/campaign-combat-loop.md) - End-to-end round trip from contract to campaign state (Wave 5 closure)
- [Aerospace Combat 2D](./architecture/aerospace-combat-2d.md) - Aerospace-specific combat layer

### Features

- [GM Two-Player Campaign](./features/gm-two-player-campaign.md) - Operator view of authority, delivery, rewind, evidence, and performance

### Contributing

- [Contributing Guide](./CONTRIBUTING.md) - How to contribute to the project

## Quick Links

- **Agent Rules**: See [`AGENTS.md`](../AGENTS.md) for repository rules and invariants
