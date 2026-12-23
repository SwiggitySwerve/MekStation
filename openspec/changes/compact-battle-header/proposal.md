## Why

The application header shows the MekStation emblem at 20 pixels inside a small grey tile, followed by plain text. The mark is hard to see and gives the game little identity. Players asked for the earlier, larger emblem without the tile and for a drawn wordmark in place of the text.

## What Changes

- Show the existing MekStation emblem at about 40 CSS pixels with no tile, border or background behind it.
- Replace the plain "MekStation" text with an original vector wordmark. Use the same emblem and wordmark in the application header, the phone menu and the editor's MekStation menu.
- Keep exactly one accessible name for the home link and for the editor menu button. The emblem and wordmark are decorative.

The same request asked for compact status cues instead of repeated status words on battle units. That work has already landed as the roster panel, under the existing [Tactical Turn Order Rail](../../specs/tactical-map-interface/spec.md) requirement, which covers the compact activation states. This change does not alter the roster, the turn rail or their scrolling.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-navigation` adds the brand mark requirement.

## Non-goals

No new navigation destinations, menu items, routes or document titles. No change to the battle roster, turn rail, phase controls or unit status wording. The larger emblem uses the existing `public/icons/icon-128x128.png`. No change to favicons or installed-app icons.

## Impact

Touches the shared brand components in `MekStationBrand.tsx` and `icons/NavigationIcons.tsx`, the header in `TopBar.tsx`, the phone menu in `TopBarMobileMenu.tsx` and the editor menu in `CustomizerAppMenu.tsx`, with their tests. Data, saved state, routes and game behavior stay unchanged.

See the [app navigation specification](../../specs/app-navigation/spec.md).
