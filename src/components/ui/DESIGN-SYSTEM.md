# Design system

Text, space, corners, edges and looks of every screen outside the battle. Which part does which job is in [UI rules](UI.RULES.md), whether a screen is good in [UI score](UI-SCORE.md). `npm run qc:agent-invariants` (`design-system`) rejects a text size or weight, corner, step or edge that is not on this page; what may differ stands with its reason in `scripts/qc/design-system.mjs`.

## Text

| Size | Class          | Weight             | For                                                      |
| ---- | -------------- | ------------------ | -------------------------------------------------------- |
| 28   | `text-page`    | semibold, built in | the title of a page, the outcome of a battle             |
| 20   | `text-section` | semibold, built in | the title of a section or dialog page, a figure alone    |
| 16   | `text-card`    | semibold, built in | the title of a card, box or dialog, the name in a header |
| 14   | `text-sm`      | normal             | everything you read, buttons, fields                     |
| 12   | `text-xs`      | normal             | tables, tags, labels over a value, notes; the smallest   |

- Two weights: `font-normal` and `font-semibold`. Semibold at 14 or 12 marks a name or a chosen thing, never a sentence.
- One step between a title and its text is enough. For less weight use `text-text-theme-secondary`, not a smaller size.
- What is too long goes on in a second line. Cut a name only in a table row or a bar with one line, and give it a `title`.
- The font is IBM Plex Sans, `var(--font-app)`. Its files lie in `public/fonts/` with their licence and are named once, in `src/styles/fonts.css`, so the app never asks a font server. Print and record sheets keep Arial. Figures in columns take `tabular-nums`.

## Space

| Step | Class | Job                                                                 |
| ---- | ----- | ------------------------------------------------------------------- |
| 4    | `1`   | an icon and its word, a title and the line about it, rows of a list |
| 8    | `2`   | between controls, a label and its field, cards of a phone list      |
| 12   | `3`   | sides of a button or field, rows of a form                          |
| 16   | `4`   | inside every box, between boxes                                     |
| 24   | `6`   | between sections, under the page header, page edge from 640 px      |
| 32   | `8`   | between parts of a page that have nothing to do with each other     |

2 px (`0.5`) is for tags and dense rows only. `px` is for lines that overlap. What is closer belongs together, so the space inside a group is always smaller than the space around it.

- **Page.** `PageFrame`, or `PageLayout` with its header: 16 px at the sides on a phone, 24 px above, 1536 px at most. The title starts at the same left edge on every page. Lists and cards use the whole frame; `narrow` is for forms and reading and only ends sooner on the right.
- **Box.** 16 px on all sides.
- **A line, not a box in a box.** Parts of a box are divided by a thin line: `divided` on the element around them, or `Disclosure`, which draws its own. An empty list says so without a box. A second box is right only for what you press or fill in, and for a notice.
- **Side by side, same height.** Boxes in one row end at the same height: a grid without `items-start`, `h-full` on the box if something lies between. Choices start their words at the top.
- **Quiet button.** It has no visible edge, so its words line up with the text above: `quiet-start` when it begins a row.

## Corners

| Class             | px  | For                                                       |
| ----------------- | --- | --------------------------------------------------------- |
| `rounded-tag`     | 4   | tags, check boxes, bars, rows of a dense table            |
| `rounded-control` | 8   | what you press or fill in, notices, menus, a box in a box |
| `rounded-box`     | 12  | cards, tables, dialogs                                    |
| `rounded-full`    |     | round things: a dot, a count, a picture of a person       |

**A corner in a corner runs parallel.** Inner radius = outer radius less the space between the two edges, taken to the nearest step: in a menu (8) with 4 px of space the rows are `rounded-tag` (4). When the space is as large as the outer radius or larger, the inner corner is free: a button (8) in a card with 16 px of space.

## Edges

| Class               | For                                                                   |
| ------------------- | --------------------------------------------------------------------- |
| `border-edge-box`   | what you read: cards, tables, menus, and every divider                |
| `border-edge-press` | what you press or fill in; at least 3:1 on `surface-deep` and `-base` |

Edges are 1 px. The accent edge means "under the pointer" or "chosen". A coloured edge keeps its own meaning: warning, side, slot, rarity. On `surface-raised` the press edge falls to 2.4:1 in some themes, so controls stand on `surface-base` or give their words the contrast. In a style sheet: `var(--edge-box)`, `var(--edge-press)`.

## Looks

- **Height.** 32 px with a mouse, 44 px for touch and on a phone-sized screen (`controlSize.ts`). Everything in one row has one height.
- **Pressable card.** `PressCard` is a link or a button and draws the look and the small arrowhead at the right: solid, press edge, accent edge under the pointer. A card that also holds its own buttons is `Card variant="interactive"` with `cardLinkClasses` on the link in its title, and its buttons lie above that link (`relative z-10`). No "Open" button in it. A card with the quiet edge is never pressable as a whole.
- **Area.** `AreaTile` and `areaIcon` hold the colour and icon of each part of the app. The home page, the gameplay page and the menus take them from there.
- **One of many.**

| You choose               | Look                                                     |
| ------------------------ | -------------------------------------------------------- |
| a view of the same thing | `Tabs`                                                   |
| a filter or a value      | outlined `Button`s with `aria-pressed` and `pressedTint` |
| list, table or grid      | `ViewModeToggle`                                         |
| a card or a row          | `choiceClasses(chosen)`                                  |
| from more than about six | `Select`                                                 |

Chosen is always accent edge and tint. Filled accent is only the next step.

## Yes or no

Every answer is yes before a screen is done.

1. **It shows what it does.** Can you tell without hovering what can be pressed and what can only be read?
2. **Same look, same behaviour.** Does everything that looks alike act alike, and the other way round?
3. **It stands where it works.** Is each control beside what it changes, in the order of the things it changes?
4. **It answers.** Does every press show a result at once, and every wait say what for?
5. **It prevents.** Is a wrong step impossible or taken back, rather than explained afterwards?
6. **It explains itself.** After two seconds, do you know what this page is and what to do next?
7. **It keeps habits.** Are title, way back and next step where the last page had them?
8. **It has an order.** Is the most important thing the most visible, and does what belongs together stand together?
9. **It is quiet.** Take one line, box or word away: is something lost? If not, leave it away.

## Pages that differ

- Result pages (victory, review, a finished match): the outcome stands in the middle, because it is the page.
- Start pages with one box (Quick Game, the customizer without a unit): the box stands in the middle.
- Print: measures of paper.
