# MekStation game rules

Start with the rule that decides the result. Follow the [rework plan](../planning/ACTIVE-CHANGES-ROADMAP.md) for scope and verification.

## Build a force

- [Unit identity](unit-entity-model/spec.md), [construction](construction-rules-core/spec.md), [validation](unit-validation-framework/spec.md) and [Battle Value](battle-value-system/spec.md)
- [BattleMechs](mech-configuration-system/spec.md), [OmniMechs](omnimech-system/spec.md), [vehicles](vehicle-unit-system/spec.md) and [ProtoMechs](protomech-unit-system/spec.md)
- [Battle armor](battle-armor-unit-system/spec.md), [infantry](infantry-unit-system/spec.md) and [aerospace](aerospace-unit-system/spec.md)
- [Equipment placement](equipment-placement/spec.md), [armor](armor-system/spec.md), [structure](internal-structure-system/spec.md) and [critical slots](critical-slot-allocation/spec.md)
- [Pilots](pilot-system/spec.md), [forces](force-management/spec.md) and [campaign units](campaign-instances/spec.md)

## Play an encounter

- [Scenarios](scenario-generation/spec.md), [objectives](scenario-objectives/spec.md) and [turn sequence](game-engine-orchestration/spec.md)
- [Terrain](terrain-system/spec.md), [movement](movement-system/spec.md), [piloting rolls](piloting-skill-rolls/spec.md) and [falls](fall-mechanics/spec.md)
- [Visibility](fog-of-war/spec.md), [firing arcs](firing-arc-calculation/spec.md), [to-hit rolls](to-hit-resolution/spec.md) and [combat](combat-resolution/spec.md)
- [Damage](damage-system/spec.md), [critical hits](critical-hit-resolution/spec.md), [heat](heat-management-system/spec.md) and [withdrawal](combat-morale-and-withdrawal/spec.md)

## Return to the campaign

- [Battle outcomes](campaign-combat-loop/spec.md), [persistent condition](campaign-unit-combat-state/spec.md) and [readiness](campaign-unit-readiness/spec.md)
- [Repairs](repair-maintenance/spec.md), [medical care](medical-system/spec.md), [personnel progression](personnel-progression/spec.md) and [finances](campaign-finances/spec.md)

See the [full directory](./) for specialized rules and application contracts. [OpenSpec guidance](../README.md) covers changes and validation.
