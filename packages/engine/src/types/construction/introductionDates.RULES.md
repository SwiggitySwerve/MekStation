# Construction introduction dates

The component definition modules own introduction dates. Readers use their
public definition lookups; cockpit readers that need a technology side use
`getCockpitIntroductionYear`. Mixed technology takes the earliest side, as
MegaMek `48fcb2f64` `TestEntity.java:1565-1569` does.

Introduction is the first available prototype, production or common date.
An approximate prototype is five years earlier (`TechAdvancement.java:95,
691-698,720-731`). The separate BattleMech verifier margin is applied once
by [the component rule](../../services/validation/rules/battlemech/BattleMechRules.RULES.md#component-introduction-years).

- Command Console: 2620 (`Mek.java:3740-3749`).
- Heavy Ferro-Fibrous: 3051 (`ArmorType.java:487-510`). Its definition and the
  existing vehicle introduction lookup share the same constant.
- Compact Gyro: 3050 (`Mek.java:3685-3694`).
- Small Cockpit: IS 3055, Clan 3080 (`Mek.java:3730-3739`).
- XL Gyro: 3050 (`Mek.java:3677-3684`).
- Inner Sphere Triple Strength Myomer has a 3028 approximate prototype and
  3050 production date (`MiscType.java:10035-10062`). For construction,
  `getEnhancementPrototypeYear` reads the effective 3023 date from the
  movement enhancement definition. The equipment catalog retains 3050 for
  production availability. Industrial TSM and prototype TSM are separate IDs.

Other definition dates retain their current scope. Validate changes against
the pinned sources without substituting per-unit dates or adding chassis exceptions.
