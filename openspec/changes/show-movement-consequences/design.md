# Design

## Context

The opening selects the rules. Producer 4 records alternating turns. Earlier openings retain the existing stacking and turn-step rules. The simulation runner keeps its own existing producer. A change to rendering or a preview never appends an event.

## Decisions

### Route and occupancy

`movement/stacking.ts` owns pass-through, leaving an occupied start and landing. `movement/occupancy.ts` indexes current positions and grounded footprints. The engine uses all occupants. A preview uses only viewer-known occupants. The host can therefore refuse a projected move without identifying a hidden unit. A stationary unit in an existing shared position can still pass, turn or leave subject to its usual restrictions.

A grounded DropShip uses a center and six neighbors. When placing a new formation the whole footprint must fit on its side. Try to keep the ordinary deployment positions, then move displaced single-hex units if required. A forced move projects live occupants again after each earlier displacement. A single display id cannot stand in for the complete group in an occupied hex.

### Range, route and risk

The map merges affordable walk and run cells. Contours use displacement to each destination, so a bend does not move a contour. The chosen route uses the engine's count of entered hexes and movement modifiers. A turn costs MP without adding distance. Jump bonuses belong to the jump forecast.

The composer projects the validated declaration with the movement state fold. Forecast and commit read the same terrain effect plan and batched roll modifiers. A preview can name a hex, reason and current target number without drawing dice. A later injury or an earlier failed roll can change which checks resolve and with what result.

### Reference and house rules

The reference is MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, pinned in `config/reference-policy/derivation.json`.

- **Ground occupancy.** `Compute.java:649-659,685-727` checks vertical overlap and permits some mixed stacks. Alternating battles use a stricter house rule. Two independent units cannot finish in overlapping ground positions. `Dropship.java:581-589` defines the grounded footprint.
- **Transit and hidden contacts.** `MoveStep.java:4115-4148` limits departure and transit. Its large-unit check skips hidden units at lines 4130–4133. MegaMek handles an encounter later, including a possible halt or displacement at `MovePathHandler.java:2325-2344`. MekStation checks the whole declared route against live positions on the host. A refusal under fog withholds the cause and location when revealing them could identify a hidden occupant.
- **Forced movement.** `TWGameManager.java:14906-14911,16332-16343,17162-17173,17227-17233` handles push, charge and Death From Above. Occupancy and domino displacements are checked in `TWGameManager.java:9694,9785-9801,9896-9904,9949-9971` and `Compute.java:638`. MekStation refreshes the occupied cells between displacements and applies its stricter ground rule.
- **Running turns.** `MovePathHandler.java:3621-3632,5164-5167` passes the previous facing to `Entity.java:9512,9524-9527`. MegaMek requires a change of hex. MekStation checks the last turn step in a hex, including a qualifying final facing change even when the unit stops there. This is a house rule. `Entity.java:9479-9481`, `GetUpStep.java:63` and `MoveStep.java:575,1002` cover standing up. `Hex.java:528-545` and `MoveStep.java:1122-1127` identify paved surfaces. The represented bridge uses the hex's surface. Elevation-specific bridge exits and a physical slide after a failed skid are outside this change. The existing batched fall resolution remains in force.

### Board labels

Range chips and contour labels hold 10 to 13 screen pixels. A chip that cannot fit its hex is dropped and the band outlines carry the range. This replaces the canonical fixed 14-unit chip height through a MODIFIED requirement. The active change `add-playable-tabletop-battlefield` still carries the old wording for the same requirement, so whichever archives second must keep the screen-pixel wording. The route total reads the selected budget's ledger total, which already prices the final facing turn. Roll markers reuse the composer's warning text and appear only on the local tactical board.

### Order controls

This change owns what a forecast and a warning say. `immersive-mobile-battle` owns where the desktop controls sit, including the open facing dial left of Lock In, the stacked modes and the strip. The two specs do not restate each other's rule.

Before a choice each mode shows its full forecast. After a choice the selected forecast sits beside Lock In and the others stay reachable through focus, tooltip and accessible description. A tap on another mode shows its forecast without committing, which covers touch players who cannot hover. A piloting warning stays on the board above the modes. The affected mode carries a Roll badge and Lock In's description counts the rolls. An earlier draft also repeated the warning in Orders. The approved layout dropped that copy because the warning never leaves the board, and Orders keeps the key and cost ledger.

## Verification

Check occupied transit and endpoints through the interactive engine and intent translation, including cold recovery. Compare forecast rows with triggered events. Review the real board at phone and desktop sizes with reduced motion on and off. Preserve the existing production admission rules for fogged matches.
