## 1. Complete construction measurements

- [x] 1.1 Compare additive terms, exact weight, rounded weight, design weight, armor points and slot capacity for all supported families.
- [x] 1.2 Verify validation behavior with changed designs and explain unmeasured settings.
- [x] 1.3 Compare pinned Battle Value, breakdowns and validity again. Check save and reopen behavior independently.

## 2. Align gameplay decisions

- [x] 2.1 Check facing costs after standing and family-specific turning in search, preview, validation and commitment.
- [x] 2.2 Resolve ranged attacks consistently in interactive, automated and simulated play, using the two MekStation v1 defaults.
- [x] 2.3 Check historical recordings, seeded continuation and authoritative recovery. Record evidence and remaining disagreements.

## Verification

The [December 14 worktree checks](../../../docs/audits/2026-12-12-mekstation-direction.md#integrated-phase-2-verification) cover all 9,815 stock designs, including 9,421 editable saves and 394 read-only capital views. The two construction runs exited with code 1 for two unmeasured settings. The gyro step is indistinguishable from finer steps on legal inputs. The pinned loader loses required fixed-wing patchwork armor details. Neither setting counts as matched.

The [cross-engine checks](../../../docs/audits/2026-12-12-mekstation-direction.md#cross-engine-attack-checks) cover per-mount range and trajectory, same-hex infantry fire, ProtoMech sensors, mixed vehicle mounts, grounded DropShip geometry and redirected damage. Independent rechecks confirmed the corrections. The [two local defaults](../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings) are fixed for v1. Configuration belongs to Phase 3.

The [replay checks](../../../docs/audits/2026-12-12-mekstation-direction.md#standalone-replay-decision-and-limits) distinguish historical readers and seeded authoritative recovery from standalone playback. Standalone recordings still omit private runner state. The vehicle pivot API has no player command.
