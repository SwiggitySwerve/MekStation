# customizer-responsive-layout Specification

## Purpose

Defines Customizer Responsive Layout requirements for Adaptive Tab Navigation, Responsive Loadout Sidebar, Responsive Content Layout, and Responsive Unit Info Banner, preserving the source-of-truth scope introduced by archived change improve-customizer-mobile-responsiveness.

## Requirements

### Requirement: Adaptive Tab Navigation

The customizer tabs SHALL display labeled, horizontally scrollable tabs. Icon
visibility SHALL follow the tab strip's compact mode, while layout behavior
SHALL follow the available horizontal space.

#### Scenario: Labeled tabs in compact mode

- **WHEN** the customizer tab strip is rendered in compact mode
- **THEN** tabs SHALL retain visible text labels and minimum 44px touch target height
- **AND** icons SHALL be hidden for the compact navigation
- **AND** tabs SHALL remain horizontally scrollable when they overflow

#### Scenario: Labeled tabs outside compact mode

- **WHEN** the customizer tab strip is rendered outside compact mode
- **THEN** labels SHALL remain visible with their configured icons
- **AND** horizontal scrolling SHALL remain available when needed

#### Scenario: Tab scroll indicators

- **WHEN** tabs overflow the visible container width
- **THEN** gradient fade indicators appear on the overflow side
- **AND** users can scroll horizontally to see all tabs

**Source**: `src/components/customizer/tabs/CustomizerTabs.tsx::CustomizerTabs`
(`compact`, horizontal overflow, 44px targets, and left/right fades); the
active workbench passes `compact` from
`src/components/customizer/UnitEditorWithRouting.tsx`.

---

### Requirement: Responsive Loadout Sidebar

The loadout tray SHALL use a desktop sidebar or drawer and a mobile status bar with an expandable equipment list, according to the active workbench layout.

#### Scenario: Mobile loadout

- **WHEN** viewport width is below the 768px desktop breakpoint
- **THEN** a loadout status bar SHALL expose equipment and construction statistics
- **AND** activating its control SHALL toggle between collapsed status and an expanded full-screen list
- **AND** closing the list SHALL return to the status bar
- **AND** the expanded preference SHALL persist through the existing local editor storage

#### Scenario: Desktop sidebar and drawer

- **WHEN** the desktop layout displays the sidebar
- **THEN** its expanded state SHALL follow the user's persisted toggle rather than automatic collapse on resize
- **WHEN** the workbench hides the permanent sidebar and the user opens Unit Loadout
- **THEN** a dismissible named drawer SHALL show the same loadout and placement actions

**Source**: `src/components/customizer/equipment/ResponsiveLoadoutTray.tsx`
(`GlobalLoadoutTray`, named drawer, and mobile `BottomSheetTray` wiring);
`src/components/customizer/equipment/BottomSheetTray.tsx` (persisted expanded
state, status bar, full-screen list, close, and placement callbacks); and
`src/hooks/usePersistedState.ts` (separate tray persistence keys).

#### Scenario: Layout does not change equipment

- **WHEN** the user expands, collapses, closes, or resizes the loadout surface
- **THEN** the active unit's equipment and assignments SHALL remain unchanged
- **AND** the document SHALL remain within the viewport

### Requirement: Responsive Content Layout

Tab content layouts SHALL adapt to available horizontal space.

#### Scenario: Single column on narrow viewports

- **WHEN** viewport width is below 1024px with sidebar present
- **OR** viewport width is below 768px without sidebar
- **THEN** two-column content layouts stack to single column
- **AND** all content remains accessible via scrolling
- **AND** below 640px the workspace scroll area SHALL end where the collapsed Loadout bar begins (bar height plus the safe-area inset) and keep a 16px gap under scrolling content, so the final summary legend or control can scroll fully clear of the bar; the Preview tab is the exception (see Phone Preview Reading Layout), and unit families that render the `familyPanel` shell have no Loadout bar, so their page keeps only the safe-area inset as bottom padding
- **AND** the full-height Equipment tab SHALL extend through that gap so its list and pager reach the Loadout bar with no dead band
- **AND** below 640px the Critical Slots location list SHALL grow with the page instead of scrolling in a nested box, so every slot of the selected location (Left Arm slots 11 and 12 included) is reached by scrolling the workspace; the tab still extends at least through the gap
- **AND** only while content remains below, Equipment SHALL show "More below" in an opaque footer/pager beside "Page N of M" (the hint appears only when the current page itself overflows), and Critical Slots between 640px and 1023px SHALL show "Scroll for more locations" in its toolbar; neither cue SHALL overlay or dim any row

#### Scenario: Two column on wide viewports

- **WHEN** viewport width is 1024px or greater with sidebar
- **OR** viewport width is 768px or greater without sidebar
- **THEN** content displays in two-column layout where applicable

#### Scenario: Content does not overflow horizontally

- **WHEN** content is rendered at any viewport width
- **THEN** no horizontal page-level scrollbar appears
- **AND** individual scrollable regions are clearly indicated

---

### Requirement: Responsive Unit Info Banner

The unit statistics banner SHALL display information clearly in compact and
non-compact workbench layouts.

#### Scenario: Compact stats in compact mode

- **WHEN** the unit information banner is rendered in compact mode
- **THEN** movement stats SHALL retain the labels Walk, Run, and Jump
- **AND** stat values use smaller font sizes
- **AND** stats wrap to multiple lines if needed

#### Scenario: Personnel statistics on a phone

- **WHEN** a player opens an Infantry or Battle Armor editing section
- **THEN** the five statistics SHALL share a row when space permits and reflow into groups of three and two at narrow widths
- **AND** at 320 and 390 px the words in the per-trooper labels and the unavailable BV value SHALL remain intact

#### Scenario: Full stats outside compact mode

- **WHEN** the unit information banner is rendered outside compact mode
- **THEN** movement stats show full label "Walk / Run / Jump"
- **AND** all stats display in a single row when space permits

**Source**: `src/components/customizer/shared/UnitInfoBanner.tsx` (the
`compact` rendering branch and movement labels); the active workbench passes
`compact` from `src/components/customizer/UnitEditorWithRouting.tsx`.

---

### Requirement: Phone Preview Reading Layout

Below 640px the Preview tab SHALL give the sheet the screen instead of the editing chrome. This is a chosen UI policy, not a rule from MegaMek or MegaMekLab.

#### Scenario: Preview chrome on a phone

- **WHEN** the Preview tab is active and the viewport is below 640px
- **THEN** the unit statistics banner SHALL NOT render and the collapsed Loadout bar SHALL be hidden, while the loadout tray stays mounted so a correction can still open it on its target tab
- **AND** the workspace SHALL pad only by the bottom safe-area inset, with no Loadout-bar allowance and no scroll gap
- **AND** the section bar's edit-status slot SHALL be hidden and the build status SHALL be one 44px chip in the section bar that opens the same status sheet as elsewhere
- **AND** while the build is not ready that chip's accessible name SHALL lead with "Review issues." and the first issue's heading, then the panel heading and the unit name, and the inline preview issue banner SHALL NOT also render, so one control carries the correction path
- **AND** a non-mech family editor (it renders `familyPanel`, with no Loadout dock) SHALL, below 640px on Preview, hide its static readout bar and drop its panel padding, so the sheet fills the panel (`editorStatsClass`, `nonMechPanelProps`)
- **AND** from 640px (including 640px to 767px) the banner, Loadout dock and issue banner remain as on other tabs

#### Scenario: Quick Sheet is the phone default

- **WHEN** the Preview tab opens below 640px
- **THEN** the Quick Sheet SHALL be the visible view and the paper canvas SHALL mount only after the user chooses the Paper view or the Draw Dots action, which switches to it
- **AND** what the Quick Sheet lists, and how it names equipment, is owned by `openspec/specs/record-sheet-export/spec.md`

**Source**: `src/components/customizer/UnitEditorWithRouting.tsx` (`phonePreview`, `data-preview`, `mobileStatus`); `src/components/customizer/CustomizerWorkbench.module.css` (`.workbench[data-preview]` rules inside the 639px media block, and the `main:has(.familyPanel)` padding); `src/components/customizer/shared/ValidationSummary.tsx` (`preview` name); `src/components/customizer/preview/PreviewTabFrame.tsx` (phone `quick`/`paper` state).

### Requirement: Native Page Magnification

The page viewport SHALL let a user magnify the page, so reading text and controls on a phone does not depend on the app's own zoom.

#### Scenario: Viewport declaration

- **WHEN** the shared layout renders its viewport meta tag
- **THEN** its content SHALL be `width=device-width, initial-scale=1, viewport-fit=cover`
- **AND** it SHALL NOT set `maximum-scale` or `user-scalable=no`, while `viewport-fit=cover` keeps the safe-area insets available

**Source**: `src/components/common/Layout.tsx`; pinned by `src/__tests__/components/common/Layout.test.tsx` ("allows native page magnification while preserving the safe-area viewport").

### Requirement: Touch-Friendly Interactions

Mobile editing controls SHALL provide accessible touch targets and explicit loadout actions.

#### Scenario: Minimum touch target size

- **WHEN** mobile loadout or catalog controls render
- **THEN** their primary buttons SHALL provide at least 44px touch targets
- **AND** focus and accessible names SHALL remain available

#### Scenario: Open, close, and assign from the mobile list

- **WHEN** the user activates the loadout status control
- **THEN** the expanded list SHALL open without requiring a swipe or long press
- **AND** explicit selection, removal, unassignment, and supported quick-assignment controls SHALL use the existing equipment authority
- **AND** no intermediate half-height state SHALL be required
