# Targeting computer mass

`countsTowardTargetingComputer` owns eligibility for BattleMech and vehicle
construction and the BattleMech loadout indicator. The category check excludes
ammunition even when a bin shares its launcher's ID. The native direct-fire
flag determines weapon eligibility, with tasers excluded. RISC laser pulse
modules also contribute. Legacy IDs without a native flag retain the shared
`isDirectFireBVWeapon` fallback.

`targetingComputerBasis` sums each eligible BattleMech mount's installed
weight once, including repeated copies. The editor uses that sum for previews,
additions, removals and loading. Vehicles retain their own handling of unresolved
mass. The equipment calculator rounds the total up after dividing by four for
Inner Sphere computers or five for Clan computers. Each ton uses one BattleMech
critical slot. For example, four eligible tons require one Inner Sphere slot.
Another eligible half ton raises that to two slots.

The loader only recovers a computer when the calculated critical count matches
its original cells. A mismatch stays visible in the unrecovered slot notice.
Combat bonuses and battle value have separate eligibility rules.

## Sources

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, under
`megamek/src/megamek/common/equipment/`

- `WeaponType.java:2925–2926` and `Mounted.java:2252–2253` define eligible mounts.
- `MiscType.java:12532–12543` sums mounted weapons and RISC laser pulse modules.
- `MiscType.java:614–616,1098–1102` calculates tonnage and critical slots.
