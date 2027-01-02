# Miniature Workshop

## Inspecting the preview

Opening **Equipment** on a phone keeps the stock design selector, its arrows and **Paint** clear of the pinned model. Choosing Paint takes the player to Appearance for that design. In the Customizer, keep the draft name and the capacity figures legible while inspecting a model. A load confirmation must leave the editor controls reachable.

**Enlarge Model** opens a larger view of the loaded studio model with the same equipment, angle and selection. Rotate it there and close it to continue at that angle. If the Workshop cannot verify stock equipment or load weapon models, show the corresponding warning and retry action in both sizes. Keep a loaded body visible during a weapon retry. Keep the dialog open and keyboard focus inside it during recovery. Closing it returns focus to Enlarge Model.

On short, wide screens the controls sit beside the enlarged picture. Comparison and silhouette views keep their own layouts. On short screens the Workshop preview scrolls away so it cannot cover the active controls. In the Customizer, the header uses the live draft name, including a copy or a rename. The original designation remains visible when it differs.

The Workshop and Customizer mark a selected fitted weapon at its connection point. The ring follows the current projection, including a point on the far side. A pending edit can keep the previous picture, but only a completed fit supplies markers and omission notices. A missing file gets a separate explanation. Map views and silhouettes stay unmarked.

**Internals** lists internal equipment from the active loadout by location. An item without a location stays unassigned. The Customizer counts unassigned items separately and names assigned weapons without a compatible position, even when none fit. **Image detail** changes the resolution of the studio picture. None of these controls changes equipment, artwork, saved identity or battle rules.

## Catalog and artwork

The workshop and both battle views share the [stock model catalog](../miniatureAssets/catalog.ts). The [conversion guide](../../../../scripts/miniatures/README.md) describes how to add reviewed source files. The workshop never reads match data.

- When the default is `unarmed`, [Automatic](../miniatureAssets/gallery.ts) uses the shared body unless a reviewed armor model in that profile lists the exact stock ID in `automaticFor`. A body with connection points in the [weapon manifest](../../../../public/miniature-weapons/manifest.json) carries the design's weapons there, and [one rule](../miniatureSwaps/fittedBody.ts) decides when. The body chosen by hand shows no guns. Explicit appearances and the existing opt-in switch still take priority. Other profiles keep their design-specific prints. See the [miniature contract](../../../../docs/miniature-weapon-mounts.md).
- Keep appearance choices local to the exact stock design. A fixed sculpture carries its own visible hardware. Inspect mounts and internals on the fitted construction. Use the lighter board file for map comparison and the studio file for inspection. A missing file must leave the fitted controls usable.
- Prepared weapon mounts are complete assemblies listed in the [mount manifest](../../../../public/miniature-mounts/manifest.json). The [19 December audit](../../../../docs/audits/2026-12-19-miniatures-ship.md) lists which designs have one. Choosing a mount card previews it only; **Use in Battle** applies it to that one design. Compare the original and the mount with the same studio camera. Automatic stays on the original gallery unless this device turns on **Show Fitted Weapon Mounts**, and an explicit choice for a design always wins. In battle, check the [disclosed weapon signature](../battleMiniatures/mountTrialRoster.ts) before loading a mount, including from cache.
- The model files are not in git. Without them the Workshop still lists every design from the manifests, draws placeholders, and says that model files are missing only after the server confirms a thumbnail does not exist. Keep that path working.
- A missing combat roster never grants access to a fixed print. A disclosed empty list qualifies only when it matches the canonical adapter. The battle provider checks visibility before body resolution and drops hidden and last-known contacts immediately.
- One model covers one exact stock chassis, tonnage and configuration. Search covers all stock designations. The index exposes names and tonnages. The coverage test independently checks the layout of every unit file. A representative stock ID identifies the row. Keep a second row for a different body with the same name. Never match a partial display name or guess a hidden contact.
- Choose the stance for the actual body type. The left and right arrays are the model’s own sides. Units face positive Y with Z up. Arms, shoulders and accents share the torso frame. Hips and legs stay in the lower group.
- The part list must be distinct even without colors, part IDs or row order. Geometry is authored, never randomized. Appearance is an interpretation of the catalog, with no equipment or rules authority.
- Review the [coverage and geometry checks](__tests__/workshop.test.ts) and the [interactive gallery test](../../../../e2e/miniature-workshop.spec.ts). Inspect both camera angles and the prone and wrecked views before adopting a shape.
