# Equipment browsing across open units

The [equipment browser contract](../../openspec/specs/equipment-browser/spec.md) covers the list, pagination and single-location placement. The search, categories, filters, sorting, page, expanded row and scroll offset belong to each open editor. Another unit starts with its own defaults. Reloading a draft starts a new browsing session. The shared catalog, saved units and undo history retain their existing roles.

## Placement

Catalog placement and quick assignment now share the calculation of available cells and the existing Critical Slots decision for a single location. A move leaves the item's own slots available. A fixed OmniMech item can no longer be offered a move. The preview and commit use the slot assignment returned by the placement rule. Split allocation continues through Critical Slots.

- Before and after sharing the calculation, the same nine suites passed all 118 checks.
- A new test reproduced the fixed-item suggestion. Passing through the editor's actual Omni setting brought those suites to 119 passing checks.
- The combined run passed 439 tests in 24 suites. Nine isolated changes to copied modules were detected, including reusing a global view, dropping the scroll offset, resetting the page on edit, allowing a fixed move, counting the item's own slots as occupied and accepting fragmented space. The original control passed.

## Browser evidence

Before the change, returning from Armor showed page 1 of 7 instead of page 3. On a new standalone production build, Chromium returned to page 3 with the same search, expanded row and measured scroll offset. A newly opened unit started on page 1 with an empty search. Selecting the previous unit restored its view.

The first run passed 165 of 166 cases across 20 files. The remaining test explicitly expected the Atlas search to appear on a newly opened Locust. It now checks a blank search on the Locust, enters a different query, returns to the Atlas and verifies the original query and both equipment instances. Reload still clears the search. Rerunning both catalog and workbench files passed all seven cases, bringing the combined coverage to 166 distinct passing cases. Both TypeScript projects passed. The architecture check inspected 10,483 files with no violations.

The tests cover the existing Add, Add and Place, loadout and slot controls. No new placement surface or saved preference was introduced.
