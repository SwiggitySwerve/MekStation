## Why

The gallery represents 173 chassis and weight combinations. Three have reviewed weapon mounts. Hand-authoring every attachment and inspecting each of the remaining 1,053 variants separately makes it difficult to see where the existing artist meshes can be reused safely.

## What Changes

- Add a repeatable local command that reads installed artist appearances at both detail levels and can restrict preparation to named stock designs and their prints.
- Check a separately sculpted stock appearance within a reviewed group without changing the existing approval or the default print.
- Find and remove candidate weapon geometry, fit section cuts and hardpoints to the surviving armor, and exercise the existing custom assembler with stock and custom loadouts.
- Represent the real leg layout of quads, QuadVees and tripods. Preserve rigid models' single motion group.
- Compare original and replacement parts at fixed scale. Report yaw, pitch, roll, width, height and depth for each depicted stock weapon and identify uncertain axes.
- Keep the axes and spacing of reviewed brackets when their loadouts are assembled on a prepared artist body. Preserve stock approvals and distinguish local measurements from release approval.
- Draw every weapon at one size per weight class of the mech, from one table, keeping the artist's length on a printed barrel and one length for the same weapon on one mech.
- Hold one gun per connection point, except reviewed pairs that fit both at full size. Add measured extra points and corrected seat positions. Name every gun left off and fail a check when a stock variant misses one.
- Close the cut face that a thinner replacement would expose.
- Correct the Wasp torso and thigh cuts and the Catapult C1 head, thigh and right-foot cuts used for battle damage.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-sprite-system` gains repeatable preparation and verification of additional gallery bodies. The existing artist mesh and hardpoint changes cover reviewed biped bodies.

## Impact

The offline miniature tools use the gallery manifests, the Workshop roster, the canonical equipment loader and the same mesh assembler as the game. The anatomy and table contracts gain configuration-specific validation. The generator adds child placements derived from reviewed recipes for Panther and Wasp. Custom assembly never narrows or widens a gun to suit the space around its seat. No construction, tech base, era, combat or viewer disclosure rules change.

## Non-goals

Limit the current review to regular variants of the 55 original Technical Readout 3025 BattleMechs, including later regular models. Exclude rare and unrated variants. This change does not acquire original prints, create a release, change the pack pin, replace gallery defaults, or approve a candidate for live play. Missing chassis outside the installed gallery remain separate work.
