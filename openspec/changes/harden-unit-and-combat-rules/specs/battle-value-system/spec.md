## MODIFIED Requirements

### Requirement: Offensive Battle Value

The system SHALL calculate offensive BV using incremental weapon heat tracking.

#### Scenario: Offensive BV calculation

- **WHEN** calculating offensive BV
- **THEN** front/rear weapon switching SHALL be determined first
- **AND** weapons SHALL be added in heat-tracking order (below)
- **AND** ammo BV SHALL be added to weapon BV
- **AND** tonnage weight bonus SHALL be added
- **AND** offensive speed factor SHALL be applied to total

#### Scenario: Weight bonus

- **WHEN** calculating offensive BV
- **THEN** mech tonnage SHALL be added as weight bonus (75 t adds 75)

#### Scenario: Front/rear weapon switching

- **WHEN** calculating offensive BV
- **THEN** front and rear weapon BV SHALL be totalled
- **AND** if front BV < rear BV, the arcs SHALL be switched
- **AND** the lower-BV arc SHALL count at 0.5×, so the higher-BV arc always counts at full value

#### Scenario: Mixed and aliased weapon mounts

- **WHEN** a BattleMech has Inner Sphere and Clan versions of the same weapon in one location
- **THEN** a rear or turret marker SHALL apply to the resolved mount of the indicated tech base, regardless of list order
- **AND** the front and rear comparison SHALL exclude turret mounts
- **AND** a native name and its saved catalog alias, including `ISImprovedNarc` and `inarc`, SHALL retain the same facing and Battle Value through an unchanged save
- **AND** the calculation SHALL use each placed variant's slot count and technology even when the equipment list gives both variants the same display name
- **AND** a shared prototype such as `CLRocketLauncher15Prototype` SHALL retain its marker on a mixed design even though its native name begins with `CL`

MegaMek `48fcb2f64`, `MtfFile.java:1014–1021,1052,1132–1134,1210–1212`, `ISImprovedNarc.java:56–70`, `PrototypeRL10.java:55–56,65,73`, `PrototypeRL15.java:55–57,66,74`, `MekBVCalculator.java:385–398` and `BVCalculator.java:690–699`.

#### Scenario: Mixed-tech slots on an unchanged save

- **WHEN** the editor saves and reopens a mixed design with `SRT 6` beside `CLSRT6` in one location
- **THEN** the two-slot Inner Sphere mount and the one-slot Clan mount SHALL keep their locations, individual values and facing
- **AND** a save without a rear flag SHALL recover that flag only from the mount's own matching assigned cells
- **AND** the editor SHALL preserve a distinct Clan variant using a recognized, unambiguous name when writing a shared display name would change its identity

MegaMek `48fcb2f64`, `ISSRT6.java:55–67`, `CLSRT6.java:62–74`, `ISLRT15.java:56–70` and `CLLRT15.java:55–68`. The [mount rules](../../../../../src/utils/construction/battleValueWeapons.RULES.md#marked-weapon-identity) describe how the editor handles older saves with defaulted facing fields.

#### Scenario: Heat tracking algorithm

- **WHEN** calculating offensive BV with heat tracking
- **THEN** put heatless weapons first, then decreasing BV with lower heat first on ties. Keep input order on exact ties.
- **AND** a BattleMech starts with `6 + heat capacity − movement heat`. Use the hotter of running (normally 2) and jumping. Standard LAMs add 3 and use `round(AirMek flank MP / 3)` for movement heat. For SCM, replace the running cost with zero when the jump branch does not apply.
- **AND** add `ceil(sink count × coolant pods / 5)` and 4 for a working emergency coolant system. Deduct 10 for each installed system among stealth, null signature and void signature, 6 for a chameleon shield and 5 per fusion or fission engine hit.
- **AND** weapons SHALL count at full BV through the one reaching or exceeding this allowance. Later weapons count at half BV. A nonpositive allowance halves all weapons. With allowance 9 and ordered heat 6, 4, 2, only the third is halved.

MegaMek 48fcb2f64, MekBVCalculator.java:313–381, HeatTrackingBVCalculator.java:111–141 and BVCalculator.java:889–895.

#### Scenario: Offensive speed factor calculation

- **WHEN** calculating offensive speed factor
- **THEN** BattleMech movement points SHALL equal `run MP + round(max(jump MP, UMU MP) / 2)`. For a standard LAM use AirMek flank MP in place of the maximum. Round halves up (MegaMek 48fcb2f64, MekBVCalculator.java:571–579 and BVCalculator.java:1128–1137, citing TechManual p. 316)
- **AND** speed factor SHALL equal round(pow(1 + ((mp - 5) / 10.0), 1.2) × 100.0) / 100.0
- **AND** 5 MP SHALL give factor 1.0
- **AND** 6 MP SHALL give factor 1.12
- **AND** 10 MP SHALL give factor 1.63
