# Construction introduction dates

The component definition modules own introduction dates. Readers use their
public definition lookups; cockpit readers that need a technology side use
`getCockpitIntroductionYear`. Mixed technology takes the earliest side, as
MegaMek `48fcb2f64` `TestEntity.java:1565-1569` does.

Introduction is the first available prototype, production or common date.
An approximate prototype is five years earlier (`TechAdvancement.java:95,
691-698,720-731`). The separate BattleMech verifier margin is applied once
by [the component rule](../../services/validation/rules/battlemech/BattleMechRules.RULES.md#component-introduction-years).

Each definition cites its pinned source beside the year (Command Console, Small
Cockpit with separate IS and Clan years, XL and Compact Gyro, Heavy
Ferro-Fibrous). The Heavy Ferro-Fibrous definition and the existing vehicle
introduction lookup share the same constant.

Inner Sphere Triple Strength Myomer has a 3028 approximate prototype and 3050
production date (`MiscType.java:10035-10062`). For construction,
`getEnhancementPrototypeYear` reads the effective 3023 date from the movement
enhancement definition. The equipment catalog retains 3050 for production
availability. Industrial TSM and prototype TSM are separate IDs.

Validate changes against the pinned sources without substituting per-unit dates
or adding chassis exceptions.
