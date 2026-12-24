# Neural-interface activity

Public owner: `@/lib/spa/neuralInterface`. This pure SPA-domain module owns DNI
implant membership and native activation policy. Unit-quirk penalties remain
with `quirkModifiers`; this module neither creates nor suppresses a quirk.

At MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:

- [Entity.java:13365](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/units/Entity.java#L13365)
  defines DNI membership as VDNI, Buffered VDNI or Prototype DNI. EI alone does
  not qualify. Buffered VDNI remains active DNI even without piloting relief.
- [Entity.java:13378](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/units/Entity.java#L13378)
  delegates activity to the neural mode and DNI cockpit hardware.
- [NeuralInterfaceMode.java:102](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/enums/NeuralInterfaceMode.java#L102)
  trims stored mode values; absent, blank and unrecognized values mean Off.
  `grantsBenefit` at line151 requires an implant, with hardware additionally
  required in Full Tracking. Pilot Abilities Only needs no hardware.
- [Entity.java:8941](https://github.com/MegaMek/megamek/blob/48fcb2f64a1b3f2d575707ce5653dad64927b587/megamek/src/megamek/common/units/Entity.java#L8941)
  applies Hard Pilot only when DNI is inactive. See
  [Explicit Hard Pilot](../../utils/gameplay/quirkModifiers/RULES.md#explicit-hard-pilot).

`hasDNIImplant` uses the existing canonical SPA identity projection.
`hasActiveDNI` takes explicit native `mode` and `hasDNICockpitMod`; missing mode
means Off. It cannot reconstruct those inputs from a pilot ability or PSR bonus.

`hasRepresentedActiveDNI` is the separately named compatibility adapter for
existing combat `neuralInterfaceActive`: explicit false disables the interface;
absent preserves the existing implicit-active convention. An implant is still
required. Existing ranged and piloting modifier values and precedence stay intact.
This adapter does not establish native mode/hardware parity.

## Mode and hardware transport

`IGameConfig.neuralInterfaceMode` carries the raw native game option through
GameCreated. `IGameUnit.hasDNICockpitMod` carries verified construction evidence.
The reducer retains both on runtime unit state, separately from the legacy
`neuralInterfaceActive` jack-in flag. Missing inputs remain missing; null, blank,
unknown and explicitly false inputs survive transport unchanged.
Construction without an equipment/critical-slot inventory keeps hardware unknown.
Mode is session configuration, never a design fact.

Hardware hydration accepts the native DNI cockpit internal/display identities
from equipment or critical slots. BA NIU is a separate item; its misleading
local catalog name cannot establish DNI hardware.

The piloting-roll (PSR) boundary forwards the recorded mode and hardware to
`hasActiveDNI`. Do not infer native activity from the adapter, a catalog entry or
a zero piloting bonus. Higher-level engine/runner/host option authoring,
equipment alias repair and full native gameplay parity are not covered.

Authority: MegaMek `48fcb2f6` `OptionsConstants.java:416`,
`Entity.java:13356-13379`, `NeuralInterfaceMode.java:91-119`,
`MiscType.java:4979-5017` and `EquipmentTypeLookup.java:172`.

## Enhanced imaging

`hasRepresentedActiveEI` is the EI form of the same adapter. A BattleMech with
it rolls piloting at -1, which stacks with the DNI bonus (`Mek.java:4146-4165`).
Internal structure damage rolls 2D6 and wounds the pilot under 7; an Artificial
Pain Shunt stops the roll (`TWDamageManager.java:447-558`). `damage/neuralFeedback.ts`
owns that roll and VDNI's. EI shutdown and cockpit hardware are not represented.
