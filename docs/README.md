# MekStation Documentation

## Source of Truth

**OpenSpec is the single source of truth** for all BattleTech construction rules, formulas, and domain logic.

```bash
# List all specifications
npx openspec list --specs

# View a specific specification
npx openspec show construction-rules-core --type spec

# Search for content
rg "MASC" openspec/specs/
```

See [`openspec/specs/`](../openspec/specs/) for 38 comprehensive specifications covering:

- Construction rules (engines, gyros, armor, structure)
- Equipment systems (weapons, electronics, ammunition)
- Validation rules (critical slots, heat management, battle value)
- Data models (unit serialization, database schema)

## Documentation Index

### Active Guides & References

- [GM Two-Player Campaign](./features/gm-two-player-campaign.md) - Operator view of authority, delivery, rewind, evidence, and performance
- [Release Topology (v2.2.0)](./releases/v2.2.0-topology.md) - Deployment and surface availability topology
- [Portable Source Provenance](./data/portable-source-provenance.md) - MegaMek / MegaMekLab / MekHQ provenance contract
- [Coverage Analysis](./development/coverage-analysis.md) - Test and rule coverage ledger
- [QC Map](./qc/mekstation-qc-map.md) - Verification, invariant, and QC script map
- [Agent-Text Eval Scorecard](./agent-text-eval/scorecard.md) - Blinded ablation evaluation & pruning record

## Quick Links

- **Root Agent Instructions**: See [`AGENTS.md`](../AGENTS.md) for concise project operational invariants
- **OpenSpec README**: See [`openspec/README.md`](../openspec/README.md) and [`openspec/config.yaml`](../openspec/config.yaml) for spec workflow
- **BattleTech Rules**: See [`openspec/specs/`](../openspec/specs/) for all domain specifications
