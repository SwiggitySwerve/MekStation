## MODIFIED Requirements

### Requirement: Defensive Quirk — Low Profile

A successful ranged attack on a Low Profile unit SHALL glance when the roll equals the target number or exceeds it by one. The quirk itself does not supply terrain cover. Apply the glancing adjustment before transferring a hit to [damageable cover](../../../../../src/utils/gameplay/damageableCover.RULES.md).

MekStation also retains its local +1 to-hit modifier when the target lacks actual partial cover. This separate modifier does not redirect leg hits.

#### Scenario: Glancing direct hit

- **WHEN** a five-point laser glances
- **THEN** the resolver SHALL halve damage, rounding down to two, even when a building or grounded DropShip absorbs the hit

#### Scenario: Glancing missile hit

- **WHEN** a missile salvo glances
- **THEN** the cluster roll SHALL take −4 when applicable
- **AND** the resolver SHALL NOT halve the damage again after determining the missile count, including Streak and anti-missile system results
- **AND** an applicable BattleMech critical check SHALL retain the glancing −2

See MegaMek `48fcb2f64a1b`, `WeaponHandler.java:920,1038,1403,1627–1645,1716,1758–1764,2345–2347,2445–2449`, `MissileWeaponHandler.java:308–319` and `StreakHandler.java:80–89`. The [local aerospace critical table](../../../../../src/utils/gameplay/aerospace/groundedDropshipHit.RULES.md#local-limits) has no corresponding glancing modifier.
