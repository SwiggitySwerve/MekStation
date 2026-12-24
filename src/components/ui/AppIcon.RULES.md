# Application icons

Use `AppIcon` from `@/components/ui/AppIcon` for every icon. Look the meaning up below. If it is missing, add one drawing to `iconGlyphs.battle.tsx`, `iconGlyphs.campaign.tsx` or `iconGlyphs.general.tsx` and its name here. Never draw an icon in a screen, wrap one in a local `*Icon` component, or use a Unicode sign or emoji as one: `npm run qc:agent-invariants` fails on it (rule `one-icon-component`). Its `ICON_ARTWORK` list names the artwork files that may draw.

## Names

| Group             | Name: meaning                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Places and things | `home`, `book` compendium, `customizer` unit builder, `compare`, `gameplay`, `campaign`, `encounter`, `mission`, `mech` unit, `pilot` person, `force` lance or squad, `players` several people or multiplayer, `document`, `folder`, `inbox`, `calendar`, `money`, `github`, `network` sync, `appearance` theme                                                |
| Actions           | `add`, `add-person`, `remove`, `trash`, `edit`, `save`, `copy`, `download`, `upload`, `print`, `share`, `link`, `unlink`, `external-link`, `search`, `filter`, `settings`, `refresh`, `undo`, `redo`, `swap` exchange or redistribute, `power` on or off, `sign-out` leave or withdraw, `concede`                                                              |
| Navigation        | `menu`, `more`, `close`, `chevron-*`, `chevrons-*`, `arrow-*`, `panel-right`, `panel-right-close`, `panel-right-open`, `pin`, `fullscreen`, `fullscreen-exit`                                                                                                                                                                                                  |
| Views             | `list`, `table`, `category` grid, `location`, `chart`, `eye` view, preview or line of sight                                                                                                                                                                                                                                                                    |
| State             | `check`, `check-circle`, `circle` not chosen or pending, `info`, `help`, `warning`, `error`, `unavailable`, `loader` (add `animate-spin`), `clock` time or history, `lock`, `unlock`, `shield-check` trusted, `shield-alert` blocked                                                                                                                           |
| Results           | `trophy` victory, `draw`, `award`, `star` experience or leader, `defeat` battle lost                                                                                                                                                                                                                                                                           |
| Records           | `money-in`, `money-out`, `purchase` bought, `contract`, `salvage`, `repair`, `medical` healed or treated, `missing` person missing in action, `travel` journey between systems                                                                                                                                                                                 |
| Playback          | `play`, `pause`, `stop`, `step-back`, `step-forward`, `skip-back`, `skip-forward` to the end or pass, `restart`, `replay`, `loop`, `hold-at-end`, `speed`                                                                                                                                                                                                      |
| Battle            | `roll` die rolled, `to-hit` number needed, `swords` attack, `impact` hit, `first` side that goes first, `indirect-fire`, `spotter` spotted by or spotting, `breach` internal damage, `destroyed`, `wound` pilot hit, `flame` heat, `shield` armor or defense, `cover`, `range`, `movement`, `route` planned path, `jump`, `quick` quick game or instant result |
| Unit parts        | `structure`, `engine`, `equipment`, `criticals`, `weapon`, `cannon` field or main gun, `turret`, `bomb`, `hand` manipulators, `weight`                                                                                                                                                                                                                         |
| Map               | `map`, `minimap`, `layers`, `terrain`, `elevation`, `firing-arc`, `objective`, `sensors`, `isometric`, `top-down`, `tabletop`, `orbit` 3D camera or gyro, `compass`, `rotate-left`, `rotate-right`, `zoom-in`, `zoom-out`, `reset-view`                                                                                                                        |

A math sign (`2 × 5`) and the arrow between an old and a new value (`7+ → 8+`) are text, not icons. An unsaved or error dot on a tab is a CSS dot.

## Sizes

| Role      |  Size | Use                                                               |
| --------- | ----: | ----------------------------------------------------------------- |
| `inline`  | 16 px | Status markers, tab close controls, disclosure arrows beside text |
| `control` | 20 px | Standard buttons, navigation links, menus, inputs                 |
| `toolbar` | 24 px | Icon controls in application and panel headers                    |
| `feature` | 32 px | Feature/card illustrations                                        |
| `hero`    | 48 px | Large empty-state illustrations                                   |

Control glyphs use a 24-unit square drawing grid, 2-unit round strokes, centered alignment, and `currentColor`. The shared frame fixes the rendered square and prevents flex shrinking. Keep drawing bounds optically balanced within the grid; never stretch a chevron or ellipsis to fill a square. Filled marks such as ellipsis dots retain their silhouette. The size role, rather than a local `h-*`/`w-*` override, controls dimensions.

Keep icon-only buttons at least 44×44 px and give the button an action-specific accessible name. Icons inside labeled buttons are decorative. Pass `label` only when an icon communicates standalone information. A disabled button may change icon opacity; do not give an enabled icon a weaker stroke.

Use `add` for adding, `save` for saving to the library, `more` for action menus, `list` for opening the loadout, `panel-right-close` / `panel-right-open` for hiding/restoring its sidebar, `category` for category grouping, and `location` for location grouping. `close` dismisses a view; `trash` removes equipment or other data.

Use `mech`, `pilot`, `force`, and `encounter` consistently for those entities across navigation and content. `roll` is a die that was rolled and `to-hit` the number it needed; `RollText` puts both into a text from the game. `swords` is an attack, always silver: the one icon that does not take `currentColor`, drawn only in `crossedSwords.tsx`. Preserve different domain meanings such as heat, damage, attack, and timing when choosing a status symbol.

Map artwork, unit/armor diagrams, graphs, print/record sheets, and brand images are not UI icons and keep their own drawing rules. Do not apply the `.ui-icon` class to them.

`iconGlyphs.tsx` joins the three files into the named set; `ICON_SIZES` in `SvgIcon.tsx` holds the sizes. The browser test `e2e/application-icons.spec.ts` measures the size and stroke of the icons on the main screens at a wide and a narrow width.
