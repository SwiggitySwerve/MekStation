# Equipment browsing and placement

## Browsing

The catalog owns shared inventory, load errors and loading state. Each editor's live store identifies its own browsing state. A weak key lets the state expire when the store is released. The standalone catalog keeps its existing store. The viewport remembers the expanded row and list offset separately from saved unit data.

A year or tech-base change resets the page. Weapon changes refresh availability using the current context. Clamp a page only when its results no longer exist. Synchronize from the current editor on mount so a transient empty context cannot reset the restored page. Keep search, sort and explicit filter changes on their existing first-page behavior.

## Placement

The catalog and quick assignment enumerate the locations for the configuration and call the same placement option used by Critical Slots. An existing item may reclaim its own cells during a move. Forward the unit's Omni flag and consume the returned assignment. The catalog checks again at confirmation. Preserve the dedicated split-allocation path, read-only guards and commit boundaries.

## Verification

Compare the existing placement suites before and after consolidation. Reproduce a fixed-item suggestion and a lost page, check independent editors and test the full return to an expanded row in a production browser. Exercise read-only, stale, restricted and split cases alongside successful placement and undo.
