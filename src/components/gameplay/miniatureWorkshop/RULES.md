# Miniature Workshop

@spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md

@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md

The workshop and both battle views share the [stock model catalog](../miniatureAssets/catalog.ts). The [conversion guide](../../../../scripts/miniatures/README.md) describes how to add reviewed source files. The workshop never reads match data.

- Keep appearance choices local to the exact stock design. A fixed sculpture carries its own visible hardware. Inspect mounts and internals on the fitted construction. Use the lighter board file for map comparison and the studio file for inspection. A missing file must leave the fitted controls usable.
- Prepared weapon mounts are complete assemblies listed in the [mount manifest](../../../../public/miniature-mounts/manifest.json). The [19 December audit](../../../../docs/audits/2026-12-19-miniatures-ship.md) lists which designs have one. Choosing a mount card previews it only; **Use in Battle** applies it to that one design. Compare the original and the mount with the same studio camera. Automatic stays on the original gallery unless this device turns on **Show Fitted Weapon Mounts**, and an explicit choice for a design always wins. In battle, check the [disclosed weapon signature](../battleMiniatures/mountTrialRoster.ts) before loading a mount, including from cache.
- The model files are not in git. Without them the Workshop still lists every design from the manifests, draws placeholders, and says that model files are missing only after the server confirms a thumbnail does not exist. Keep that path working.
- A missing combat roster never grants access to a fixed print. A disclosed empty list qualifies only when it matches the canonical adapter. The battle provider checks visibility before body resolution and drops hidden and last-known contacts immediately.
- One model covers one exact stock chassis, tonnage and configuration. Search covers all stock designations. The index exposes names and tonnages. The coverage test independently checks the layout of every unit file. A representative stock ID identifies the row. Keep a second row for a different body with the same name. Never match a partial display name or guess a hidden contact.
- Choose the stance for the actual body type. The left and right arrays are the model’s own sides. Units face positive Y with Z up. Arms, shoulders and accents share the torso frame. Hips and legs stay in the lower group.
- The part list must be distinct even without colors, part IDs or row order. Geometry is authored, never randomized. Appearance is an interpretation of the catalog, with no equipment or rules authority.
- Review the [coverage and geometry checks](__tests__/workshop.test.ts) and the [interactive gallery test](../../../../e2e/miniature-workshop.spec.ts). Inspect both camera angles and the prone and wrecked views before adopting a shape.
