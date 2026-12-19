## Context

Unit data describes a body location, sometimes a facing and slot allocation. It does not supply exact three-dimensional attachment coordinates. This feature is a visual interpretation of the supplied game designs.

## Decisions

Use one model-space unit as the original step. Increase sampling to two or four steps per unit and introduce new stepped panels and smaller silhouettes. Keep broad forms legible at map scale. Draw merged rectangular solids. Use the same location adapter and visual families for stock variants and editor instances. The builder indexes body surfaces, fits a deterministic arrangement at each location and attaches each item once. Explicitly rear-mounted items face back. A missing allocation never gets a guessed location. Internal systems appear in a separate inspection view. Unrecognized equipment uses a labelled generic module. A custom chassis without a matching reference uses a labelled fallback frame.

## Risks

Distinct variants may have identical visible loadouts. Slot numbers are for ordering, not measured positions. Keep the exact item name and location available. Limit detailed geometry to the selected model and live inspector. Exclude stock equipment from the initial gallery index and the live tactical map.

## Body and equipment boundaries

The workshop and editor use the same body registry. A hand-built study provides the unloaded body, any special mounting surfaces and a separate gallery preview. Stock and edited designs start with the unloaded body. The editor loader recovers equipment placement and facing from the unit and critical slots. The builder attaches the selected equipment to the body before adding fine armor. An attachment can therefore block detail on the same surface. A raised support belongs to the fitting that requires it, so removing that fitting also removes the support.

For orthogonal hand-built frames, fit the whole exterior module against the surrounding armor. After placing the join on its housing, find the first outward position where the module clears the nearby blocks. Stop at the first clear face so a separate limb farther along the same line cannot pull the module away. Place head equipment below the cockpit glass and reserve the narrow spaces between pincer tips and below overhanging cockpits. Other recipes retain the tilted and beveled surface calculation.

The Voxel studies filter derives its entries from the registry. The initial set has 18 original hand-built bodies. Other bodies use the existing configuration and silhouette recipes. The 4× option adds quarter-step features without rescaling the model. A mesh with fused equipment cannot supply an editable mount list and stays outside the catalog.
