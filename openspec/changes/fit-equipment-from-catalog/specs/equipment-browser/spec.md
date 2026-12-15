## MODIFIED Requirements

### Requirement: useEquipmentStore Zustand Store

The system SHALL provide a `useEquipmentStore` Zustand store that manages equipment catalog state including filters, search, pagination, and sorting.

**Source**: `src/stores/useEquipmentStore.ts` (`useEquipmentStore`, `EquipmentStoreState`)

#### Scenario: Store initialization

- **GIVEN** equipment store is created
- **WHEN** store is first accessed
- **THEN** equipment array is empty
- **AND** isLoading is false
- **AND** error is null
- **AND** filters are set to DEFAULT_FILTERS
- **AND** pagination is set to DEFAULT_PAGINATION (page 1, size 25)
- **AND** sort is set to DEFAULT_SORT (name, asc)

#### Scenario: Equipment data loading

- **GIVEN** equipment data is fetched
- **WHEN** `setEquipment(items)` is called
- **THEN** equipment array is updated
- **AND** pagination.totalItems is set to items.length
- **AND** current page remains unchanged

#### Scenario: Unit context synchronization

- **GIVEN** unit year, tech base, or weapon IDs change
- **WHEN** `setUnitContext(year, techBase, weaponIds)` is called
- **THEN** unitContext is updated with new values
- **AND** changes to the year or tech base return the catalog to page 1
- **AND** weapon edits retain the current page while it exists and otherwise clamp to the last available page
- **AND** filtered equipment reflects new availability rules

#### Scenario: Search filtering

- **GIVEN** user types in search box
- **WHEN** `setSearch(query)` is called
- **THEN** filters.search is updated
- **AND** pagination resets to page 1
- **AND** filtered equipment includes only items with names containing query (case-insensitive)

#### Scenario: Tech base filtering

- **GIVEN** user selects tech base filter
- **WHEN** `setTechBaseFilter(techBase)` is called
- **THEN** filters.techBase is updated
- **AND** pagination resets to page 1
- **AND** filtered equipment includes only items matching techBase

#### Scenario: Category selection (exclusive mode)

- **GIVEN** user clicks a category button without Ctrl
- **WHEN** `selectCategory(category, false)` is called
- **THEN** activeCategories is set to only the selected category
- **AND** showAllCategories is set to false
- **AND** pagination resets to page 1
- **AND** filtered equipment shows only items in that category

#### Scenario: Category selection (multi-select mode)

- **GIVEN** user Ctrl+clicks a category button
- **WHEN** `selectCategory(category, true)` is called
- **THEN** category is toggled in activeCategories
- **AND** other selected categories remain selected
- **AND** pagination resets to page 1
- **AND** filtered equipment shows items in all selected categories

#### Scenario: Other category multi-select

- **GIVEN** user Ctrl+clicks "Other" (MISC_EQUIPMENT) category
- **WHEN** `selectCategory(MISC_EQUIPMENT, true)` is called
- **THEN** all CATALOG_OTHER_CATEGORIES are toggled together
- **AND** MISC_EQUIPMENT, MOVEMENT, and STRUCTURAL are added or removed together
- **AND** independently selected ELECTRONICS is preserved
- **AND** filtered equipment reflects the combined category selection

#### Scenario: Show all categories

- **GIVEN** user clicks "Show All" button
- **WHEN** `showAllCategories()` is called
- **THEN** activeCategories is cleared
- **AND** showAllCategories is set to true
- **AND** pagination resets to page 1
- **AND** filtered equipment shows all items

#### Scenario: Hide prototype toggle

- **GIVEN** user toggles "Hide Prototype" filter
- **WHEN** `toggleHidePrototype()` is called
- **THEN** filters.hidePrototype is toggled
- **AND** pagination resets to page 1
- **AND** filtered equipment excludes items with rulesLevel 'Experimental' or name containing 'prototype'

#### Scenario: Hide one-shot toggle

- **GIVEN** user toggles "Hide One-Shot" filter
- **WHEN** `toggleHideOneShot()` is called
- **THEN** filters.hideOneShot is toggled
- **AND** pagination resets to page 1
- **AND** filtered equipment excludes items whose name matches `/(?:one[ -]shot|\((?:i-)?os\))/i`

#### Scenario: Hide unavailable toggle

- **GIVEN** user toggles "Hide Unavailable" filter
- **WHEN** `toggleHideUnavailable()` is called
- **THEN** filters.hideUnavailable is toggled
- **AND** pagination resets to page 1
- **AND** filtered equipment excludes items with introductionYear > unitYear
- **AND** filtered equipment excludes items with incompatible techBase

#### Scenario: Hide ammo without weapon toggle

- **GIVEN** user toggles "Hide Ammo Without Weapon" filter
- **WHEN** `toggleHideAmmoWithoutWeapon()` is called
- **THEN** filters.hideAmmoWithoutWeapon is toggled
- **AND** pagination resets to page 1
- **AND** filtered equipment excludes ammunition without matching weapon in unitWeaponIds

#### Scenario: Ammo-weapon matching logic

- **GIVEN** hideAmmoWithoutWeapon is true and unit has weapons
- **WHEN** filtering is applied
- **THEN** declared compatibleWeaponIds are compared with mounted weapon IDs
- **AND** declarations take precedence over the fallback
- **AND** only ammunition without compatibility declarations may use an exact normalized identity or complete normalized mounted-weapon name
- **AND** partial names SHALL NOT admit ammunition for a different weapon

#### Scenario: Sorting by column

- **GIVEN** user clicks a sortable column header
- **WHEN** `setSort(column)` is called
- **THEN** sort.column is set to the clicked column
- **AND** sort.direction toggles between 'asc' and 'desc' if same column
- **AND** sort.direction is 'asc' if different column
- **AND** pagination resets to page 1
- **AND** filtered equipment is sorted by `compareEquipment` in `src/stores/useEquipmentStore.filters.ts`, comparing names with numeric collation so AC/2, AC/5, AC/10, AC/15 Ammo, and AC/20 read in numeric order (presentation key only; stored names are unchanged)
- **AND** catalog headers currently sort name/weight/criticalSlots; store `SortColumn` also has category, techBase, damage, heat, but damage/heat getters currently compare `item.name` (parent product follow-up)

#### Scenario: Pagination controls

- **GIVEN** filtered equipment spans multiple pages
- **WHEN** `setPage(page)` is called
- **THEN** pagination.currentPage is updated
- **AND** paginated equipment shows items for the new page
- **WHEN** `setPageSize(size)` is called
- **THEN** pagination.pageSize is updated
- **AND** pagination.currentPage resets to 1
- **AND** total pages is recalculated

#### Scenario: Clear all filters

- **GIVEN** user has applied multiple filters
- **WHEN** `clearFilters()` is called
- **THEN** all filters are reset to DEFAULT_FILTERS
- **AND** activeCategories is cleared
- **AND** pagination resets to page 1
- **AND** filtered equipment shows all items

#### Scenario: Filtered equipment computation

- **GIVEN** equipment data and filters are set
- **WHEN** `getFilteredEquipment()` is called
- **THEN** equipment is filtered by search query
- **AND** equipment is filtered by tech base
- **AND** equipment is filtered by category (legacy single category)
- **AND** equipment is filtered by activeCategories (multi-select)
- **AND** equipment is filtered by hidePrototype
- **AND** equipment is filtered by hideOneShot
- **AND** equipment is filtered by hideUnavailable
- **AND** equipment is filtered by hideAmmoWithoutWeapon
- **AND** equipment is filtered by maxWeight
- **AND** equipment is filtered by maxCriticalSlots
- **AND** equipment is filtered by maxYear
- **AND** equipment is sorted by sort.column and sort.direction

#### Scenario: Paginated equipment computation

- **GIVEN** filtered equipment is available
- **WHEN** `getPaginatedEquipment()` is called
- **THEN** start index is calculated as (currentPage - 1) × pageSize
- **AND** end index is calculated as startIndex + pageSize
- **AND** filtered equipment is sliced to return only items in range
- **AND** returned array contains at most pageSize items

### Requirement: Current catalog results

The visible list, result count and pages SHALL reflect the same current filter and active-unit context.

#### Scenario: Weapon edits and unit switching

- **WHEN** weapons are added, removed, undone, redone or the active unit changes
- **THEN** compatible ammo updates without another filter interaction
- **AND** the result count and page reflect the same list, keeping the current page after edits if it still exists

#### Scenario: Per-unit browsing

- **WHEN** a player leaves Equipment, switches to another unit and returns
- **THEN** the first unit retains search, filters, sort, page, expanded details and scroll position for the current editor session
- **AND** a newly opened unit starts with its own defaults
- **AND** browsing state stays outside the saved draft and undo history

#### Scenario: Independent visibility constraints

- **WHEN** category, search, prototype, one-shot or availability controls change
- **THEN** enabled constraints apply consistently
- **AND** ammo compatibility does not hide unrelated categories
- **AND** Show All leaves no invisible legacy category restriction

### Requirement: Add and place from catalog

The catalog SHALL offer optional Add and place with preview and validation through the existing Critical Slots authority.

#### Scenario: Valid placement

- **WHEN** Add and Choose Location… is selected from a row's Add options menu and a legal location is confirmed
- **THEN** a new equipment instance is added and assigned legal slots
- **AND** weight and critical slots include variable-equipment calculations
- **AND** one Undo reverses the whole operation and Redo restores it
- **AND** the result survives browser-draft recovery

#### Scenario: Illegal, fixed or stale placement

- **WHEN** a location is restricted, occupied, lacks contiguous space, conflicts with configuration or changes before confirmation
- **THEN** the action explains the rejection
- **AND** no partial addition or history entry remains
- **AND** fixed OmniMech equipment is not moved or overwritten
- **AND** the catalog, quick assignment and Critical Slots use the same placement rules for a single location, including fixed mounts and contiguous space

#### Scenario: Cancellation, read-only and split allocation

- **WHEN** the chooser is cancelled or the unit is read-only
- **THEN** no edit occurs
- **WHEN** equipment requires split allocation unsupported by a single-location action
- **THEN** the catalog explains that Critical Slots is required
- **AND** no partial placement occurs

#### Scenario: Existing Add action

- **WHEN** Add is used without placement
- **THEN** a copy is added unassigned through the existing workflow
- **AND** each row shows one low-emphasis split action in a fixed-width column on desktop and phone, with a plus and visible Add text, accessible name `Add <name>`, and tooltip `Add to unassigned`
- **AND** on the wide table the Add button is drawn 34px tall, centred inside its 44px hit area, so consecutive rows' Add buttons stay visibly separate instead of stacking into one column of boxes; the drawn button takes the hover fill and the shared disabled look
- **AND** the Add options ellipsis is a bordered button on every width, with a faint border-subtle outline drawn at Add's height (34px on the wide table), so wide and phone rows show the same two boxed actions
- **AND** on phones (and touch screens below 1024px, where rows are two-line cards) Add and the Add options ellipsis are drawn at their full 44px target, so what is drawn matches what can be tapped
- **AND** when the category tabs overflow, a 56px fade at the overflowing edge reaches into the last visible tab beside the arrow button, so the cut-off reads as scrollable
- **AND** when placement is available, an ellipsis button named `Add options for <name>` with tooltip `More ways to add` opens a menu with `Add to Unassigned` and `Add and Choose Location…`; the placement item retains accessible name `Add and place <name>`
- **AND** the ellipsis button is omitted when placement is unavailable; read-only mode disables both parts
- **AND** the action stays in the same column and position when details expand
- **AND** both parts and menu items have at least 44px hit areas; keyboard users can open the menu, navigate with arrow keys, and dismiss with Escape, returning focus to the ellipsis button
