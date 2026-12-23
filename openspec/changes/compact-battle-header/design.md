## Context

The header is 56 pixels tall. Today it draws the 40-pixel emblem file at 20 pixels inside a 32-pixel grey tile, then the word "MekStation" in body text. The phone menu and the editor's MekStation menu each draw their own version of the brand.

## Decisions

1. **One brand owner.** `MekStationBrand.tsx` combines the existing navigation icon with one drawing of the wordmark for the header, phone menu and editor.
2. **Larger emblem, no tile.** The 128 px icon renders at 40 CSS pixels for sharper edges on high-density displays with no background container. It fits inside the existing 56-pixel header without changing the header height.
3. **Original vector wordmark.** The wordmark is an inline SVG drawn for MekStation. The first three letters pick up the emblem's cyan. The remaining letters follow the active theme's text color.
4. **One accessible name.** The emblem and wordmark are hidden from assistive technology. The home link keeps the name "MekStation" and the editor button keeps "MekStation menu", whether or not the wordmark is visible.
5. **The wordmark gives way first.** The editor keeps the menu button on phones, adds the emblem on tablets and shows the full wordmark on wider screens. The header must not scroll sideways.

## Risks

A larger emblem takes space from the navigation and right-side controls. Check the header at phone, tablet and desktop widths, and the editor command row at its narrowest supported width. Check that touch targets stay at least 44 pixels.

## Migration

None. There is no data change.
