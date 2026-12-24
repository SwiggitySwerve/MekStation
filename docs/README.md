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

### For players

- [Designing a Unit](./features/designing-a-unit.md) - Build, save and share a design
- [Playing a Battle](./features/playing-a-battle.md) - Set up and play a battle

### Direction

- [Open Work](./OPEN-WORK.md) - What is not built yet and still wanted
- [Owner Decisions](./OWNER-DECISIONS.md) - Decisions that still bind
- [Rule Sets](./RULE-SETS.md) - Total Warfare against Core, line by line
- [Shared Games Design](./SHARED-GAMES-DESIGN.md) - How devices share one game; step 1 is built
- [Campaign House Rules](./CAMPAIGN-HOUSE-RULES.md) - The rules a game master can change

### Development

- [Getting Started](./development/getting-started.md) - Project setup and running locally
- [Coding Standards](./development/coding-standards.md) - TypeScript and code style
- [Git Hooks](./development/git-hooks.md) - What runs before a commit
- [Tests](./ci/tests.md) - Running tests, and what CI runs

### Architecture

- [Packages](../packages/README.md) - What the engine, play, server and web app hold and may import
- [Scripts](../scripts/README.md) - What each folder of tools is for and how to run it

### Features

- [GM Two-Player Campaign](./features/gm-two-player-campaign.md) - Authority, delivery, rewind, performance and how to test a change

### Contributing

- [Contributing Guide](./CONTRIBUTING.md) - How to contribute to the project

## Quick Links

- **Agent Rules**: See [`AGENTS.md`](../AGENTS.md) for repository rules and invariants
