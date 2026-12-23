# Unit Numeric Audit Provenance Accounting

Documents the stage provenance model owned by `scripts/unit-parity/unit-numeric-provenance.ts`
and emitted by `scripts/unit-parity/unit-numeric-audit.ts` in `numeric-audit-report.json`
and `numeric-audit-rows.jsonl`.

## Purpose

The numeric audit emits both live-production comparisons against pinned Java
references and supporting diagnostic stages (Java self-consistency checks,
copy-identity handoffs, script-synthesized adapters, and audit-side arithmetic
reconstructions). Every emitted stage retains its measured `status` and
`findings` — nothing is waived or hidden — while provenance accounting ensures
self-checks and audit-only helpers never inflate independent production
coverage.

## Provenance Categories (`StageProvenanceKind`)

Every emitted stage belongs to **exactly one** mutually exclusive category:

| Category                    | Meaning                                                                                                                                                               | Counted in `independentCoverage`? |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `independent-production`    | Pinned Java reference value compared against a live production MekStation calculation (`src/` callers).                                                               | **Yes (only category)**           |
| `audit-only-comparison`     | Pinned Java reference value compared against a local value produced only by an audit helper or script synthesis (zero `src/` callers, or inline script capacity sum). | No                                |
| `reference-only-java`       | Reference-only Java arithmetic / self-consistency check; zero local MekStation values participate.                                                                    | No                                |
| `projection-copy-identity`  | Verbatim copy-identity handoff (`x -> x`) or script-to-script identical-formula tautology.                                                                            | No                                |
| `audit-only-reconstruction` | Audit-script local-vs-local reconstruction, Java-vs-audit-reconstructed local intermediate, or join preflight guard.                                                  | No                                |
| `unclassified`              | Unknown verifier class, unknown family, or unrecognized stage ID whose production provenance cannot be positively established.                                        | No                                |

## Stage Classification Rules

### Construction (`scripts/unit-parity/unit-numeric-construction.ts`)

- **`reference-only-java`**: `mass.java.sum`, `mass.java.weightExact`,
  `mass.java.rounding`, `mass.java.design`.
- **`projection-copy-identity`**:
  - `mass.local.weightExact` (`scripts/unit-parity/unit-construction-quantities.ts:508` copies `weights.total`).
  - `mass.local.weightRounded` (`scripts/unit-parity/unit-construction-quantities.ts:516` copies `weights.roundedTotal`).
- **`audit-only-comparison`**:
  - `mass.verifierStructure` (`calculateVerifierStructureWeight`, `packages/engine/src/utils/construction/structureCalculations.ts:125`, zero `src/` callers).
  - `quantity.criticalSlots` across all families (`getBlkVerifierCriticalSlots` zero `src/` callers on non-ProtoMech BLK rows; `PROTO_CRITICAL_SLOT_COUNT` zero `src/` callers on `TestProtoMek`; inline static chassis capacity reduce on `TestMek` at `scripts/unit-parity/unit-construction-quantities.ts:556-560`).
- **`audit-only-reconstruction`**: `mass.local.sum`, `mass.subtotal.*`,
  `mass.local.charge`, `mass.local.design`, and `mass.local.rounding` on every
  known verifier class. The rounding check reapplies a rule to a local sum.
- **`independent-production`** (known verifier classes only): remaining
  `mass.term.*`, `mass.group.*`, `mass.total`, `quantity.weightExact`,
  `quantity.weightDesign`, `quantity.armorPoints`, and `quantity.weightRounded`
  on all nine verifier classes. The BattleMech Overview and the audit read the
  same six mounted terms and verifier total from `useUnitCalculations` through
  `installedMass`. The combat vehicle status bar and audit read
  `VehicleWeightBreakdown.verifierRounded`. A missing measurement stays
  unavailable. The audit never supplies a substitute total.

### Battle Value (`scripts/unit-parity/unit-numeric-bv*.ts`)

- **`reference-only-java`**: `bv.reconstruct.java.*`,
  `bv.ba.reconstruct.java.squad.*`, `bv.ba.trooper.<N>.reconstruct.java.*`.
- **`projection-copy-identity`**: `bv.auxiliary.runtimeTotal` on `battlearmor`
  and `infantry`, where `scripts/unit-parity/vehicle-aero-bv-delta.ts:124,140` copies
  `result.breakdown.final` verbatim from the same breakdown already compared in
  `bv.total`.
- **`audit-only-reconstruction`**: `bv.join`, `bv.reconstruct.ours.*`,
  `bv.ba.reconstruct.ours.squad.*`, `bv.ba.trooper.<N>.reconstruct.ours.*`,
  and `bv.baseBV` / `bv.baseBV.rounded` / `bv.adjustedBV` (which compare Java
  against audit-reconstructed local intermediates `oursReconBase`,
  `oursBaseRounded`, `oursReconAdjusted` computed inside `scripts/unit-parity/unit-numeric-bv.ts`).
- **`independent-production`** (known families only): `bv.stage.<key>` for keys
  in `bv-stages.json`, `bv.defensiveValue`, `bv.offensiveValue`, `bv.total`,
  `bv.auxiliary.runtimeTotal` on `battlemechs` (distinct `bvAdapter.calculateUnitBV`),
  `bv.auxiliary.handlerTotal`, `bv.ba.squad.*`, `bv.ba.trooper.<N>.stage.<key>`,
  `bv.ba.trooper.<N>.{defensiveValue,offensiveValue,baseBV}`, `bv.detail.*`, and
  `bv.unexpectedDetail.*`.

## Report Fields & Sum-to-Total Invariants

`writeNumericAudit` calls `assertReportProvenanceInvariants` before publishing
`numeric-audit-report.json`:

- Top-level, `construction`, `battleValue`, `byFamily[family]`, and each row in
  `numeric-audit-rows.jsonl` record `byProvenance` and `independentCoverage`.
- `sum(byProvenance[kind].stages) === stages` and
  `sum(byProvenance[kind].findings) === findings` at every level.
- `independentCoverage` strictly equals `byProvenance['independent-production']`.
- `byStage[id].provenance` counts per-kind occurrences for each stage ID (preserving
  mixed-provenance stages such as `bv.auxiliary.runtimeTotal`), with
  `sum(provenance) === sum(counts)`.
- `construction.termCoverage` adds `comparedProduction`, `comparedAuditOnly`,
  `comparedUnclassified`, and `fullyProductionComparedRows`, asserting
  `comparedProduction + comparedAuditOnly + comparedUnclassified === compared`
  and `compared + grouped + unavailable === reference`.
