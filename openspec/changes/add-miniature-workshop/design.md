## Context

The tabletop kit selects a frame and accessories from weight, body and the first word of the visible name. That remains useful in play, especially where a contact is unidentified. A review gallery has the full stock catalog and can use exact names.

## Goals / Non-Goals

Let a player review one proposal for every distinct stock chassis, tonnage and layout and inspect how well it reads from above and below. These are original, stylized pieces for the map. They are not commercial sculpts, full equipment diagrams or manufacturing meshes. An equipment variant shares its body's model.

## Decisions

1. Resolve each hand-authored recipe's representative ID through the canonical index on the server. Group by full chassis and tonnage, which uniquely identify the layout in the stock index. Include all variant names for search. The stock coverage test reads each actual unit file independently of the recipe.
2. Reuse the tabletop part builder, projector, poses, base radius and palette. Geometry depends on the authored parts and accents. Team color and rotation never define a new design.
3. Render one page of thumbnails and one active comparison. Serve only public metadata for the gallery, and keep it out of the live map bundle.

## Risks / Trade-offs

Distinct geometry can still look similar at token size. Compare related families at both angles and in both palettes. Part bounds detect detached details but cannot prove surface contact or reference accuracy. Keep this as a review tool until the owner selects replacements.

## Migration Plan

The workshop adds no stored state. Removing its page and link retires the experiment without changing a battle.

## Open Questions

Which proposals should replace the current pieces is a later art review.
