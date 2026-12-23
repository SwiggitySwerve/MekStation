# Contributing to MekStation

Thank you for your interest in contributing to the MekStation project!

## Code of Conduct

Be respectful, inclusive, and constructive in all interactions. We're all here to build something great together.

## Getting Started

1. Fork the repository
2. Clone your fork locally
3. Follow the [Getting Started](./development/getting-started.md) guide
4. Create a feature branch: `git checkout -b feature/your-feature-name`

## Development Workflow

### Before Making Changes

1. Read the code you want to change and the `RULES.md` files beside it
2. Review [`AGENTS.md`](../AGENTS.md) for project rules
3. Look in [Open Work](./OPEN-WORK.md) for what is wanted and not built yet

### Making Changes

1. Follow the [Coding Standards](./development/coding-standards.md)
2. For significant features, open an issue first
3. Write tests for new functionality
4. Ensure `npm run build` passes without errors
5. Ensure `npm run lint` passes

### Submitting Changes

1. Commit with clear, descriptive messages
2. Push to your fork
3. Open a Pull Request with:
   - Clear description of what changed
   - Screenshots if UI changes are involved

## Writing Down a Rule

Write a rule at the code it governs: in a comment, or in a `RULES.md` in the same folder when it needs more room. Name the MegaMek file and line it comes from, or say that it is a MekStation rule. When you leave something undone, add a line to [Open Work](./OPEN-WORK.md).

## Questions?

Open a GitHub issue for questions or clarifications before starting work on large features.
