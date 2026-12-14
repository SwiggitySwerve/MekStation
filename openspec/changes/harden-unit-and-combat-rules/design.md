## Context

A complete comparison needs the source design, the installed components and the rounding convention for its family. The same scalar can describe different things, such as the carrying weight of infantry and the maximum allowed mass of a suit. Battle Value alone cannot detect a lost component whose value is zero.

## Decisions

1. Decode the source once per calculation. Use pure family rules for the additive terms, preserve their units and round at the same stage as the verifier. Share the result between both comparison modes. Use the reference only on the comparison side.
2. Keep independent fields available when one calculation cannot run. An unknown mount prevents certification of its total. It need not erase a known location count. Distinguish a source parse error from an unsupported term.
3. Apply the overweight allowance according to the verifier that handles the unit. A fixed-wing support vehicle uses the tank option even when a handler shares code with fighters.
4. Include unit-specific turns and standing up in paths and cache keys. Charge a turn from the state at that step.
5. AI chooses an action. The same code responsible for resolving a player action derives distance, terrain, posture and pilot modifiers. Retain the existing MekStation defaults and keep the two known differences from MegaMek explicit.

## Numerical decisions

Each component rule selects its own increment. A rule that first rounds to grams divides that integer by the increment in grams. Ordinary half-ton ceilings only correct binary representation error at the boundary. Keep raw design inputs for lookup and classification, including the small support vehicle threshold.

Compute the reference result and local capacity separately from the completed sum. A native final ceiling exists for reference comparisons. The editor, validation and save checks use whole hundredths of a ton, with ties rounded away from zero. The same operands produce the displayed balance. A missing or nonfinite input cannot establish a legal design.

The optional calculation audit records each observed value and rule together with its inputs and unit. Reconstruct intermediate steps independently where the source exposes enough detail. Distinguish exact matches, representation error and intentional rounding from invalid data, missing facts and disagreements. Record the first unexplained change even if later terms cancel it. A locally reconstructed value alone provides no independent evidence about an upstream rule.

## Verification and recovery

Compare all pinned families. Inspect the first differing fact for each failure. Test synthetic edits beside real sources and alter each sensitive rule temporarily to check that its test fails. Compare historical replay and seeded continuation separately. Stop on a changed digest and establish its cause before deciding whether the behavior is acceptable. Keep unsupported comparisons in the report.
