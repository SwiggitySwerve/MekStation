# Unit setup and the first equipment search

## Starting a draft

The empty workbench offers a form, a library entry and up to four classic BattleMechs. Add Unit still opens the library when a tab is open. The blank starter and keyboard shortcut remain available. Quick Fill applies the chosen preset's tonnage and speed. Changing tonnage in either direction keeps the chosen walk speed within the range used by Structure.

The BattleMech summary uses the default draft and the editor's own calculations. A 65 t Clan draft at 4 walk MP in 3052 showed 4/6 MP, a 260 engine and 29.5 t free. The editor showed 35.5 t used before and after reload. Increasing the duplicate to 70 t left the source at 65 t. Duplicate is available for an active, registered BattleMech outside campaign refit. Other families still have their own creation, import and save paths.

Vehicle and fighter starters use the displayed cruise or thrust. Armor suits use the selected weight class and squad size. Infantry uses the selected motive's platoon composition. The ProtoMech starter uses Clan equipment. A missing or invalid BattleMech year focuses the field and explains the allowed range without opening a draft.

## Checks

- Before changing setup, nine unit assertions and both direct-entry Chromium runs failed. The second design pass found nine more failing checks, including the Quick Fill controls, year feedback and available mass.
- At 320 and 360 CSS pixels the first sticky footer covered the invalid Year field even though it intersected the viewport. The test now checks which element receives a tap. At 320 pixels the first Browse Equipment button also extended beyond the edge, and the capacity figures overlapped. The checks cover the button bounds, spacing, search focus and the absence of a partial edit at 320, 360, 390 and 1366 pixels.
- A browser test previously treated disabled vehicle export as evidence of correct tab ownership. Vehicle export is supported. The test now signs the active editor's content, verifies the vehicle's own identity, imports a separate signed copy and checks its export too.
- The isolated combined build passed 525 tests across 26 named suites and 141 Chromium journeys across 13 files with no skips or retries. These included library loading, editor families, draft and vault identity, record sheets and the campaign handoff. Browser runs used the project runner with disposable data.
- Twelve isolated mutations were rejected. They covered exact weight, walk, year, cruise, thrust, infantry composition, suit class, squad size, ProtoMech weight, displayed free mass, error announcement and focus. The unmodified controls passed.
- Both TypeScript projects, the production build, formatting, targeted lint, the agent invariants, the change and capability specifications, purpose and terminology checks and the active change ledger passed.

## Limits

The phone checks used Chromium viewports. They did not exercise a physical phone keyboard or a screen reader. The family-specific starter assertions used the real stores. The reload and duplication example used a BattleMech. No live campaigns or vault identities were changed.
