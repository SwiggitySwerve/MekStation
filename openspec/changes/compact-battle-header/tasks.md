## 1. Brand mark

- [x] 1.1 Combine the shared emblem and vector wordmark in `MekStationBrand.tsx`, with the emblem at 40 CSS pixels and both graphics hidden from assistive technology.
- [x] 1.2 Use the shared mark in the application header with no tile behind the emblem, keeping the home link's single name.
- [x] 1.3 Use the shared mark in the phone menu and the editor's MekStation menu, keeping the editor button's single name and letting the wordmark hide in narrow layouts.

## 2. Verification

- [x] 2.1 Cover the single accessible names and the missing tile in the affected component tests, with a red result recorded before the fix.
- [x] 2.2 Check the header, phone menu, live battle and editor in a browser at phone, tablet and desktop widths. Exercise both browser color preferences, wordmark visibility, overflow and 44 px mobile menu controls.
- [x] 2.3 Run typecheck, lint, format and `npm run qc:agent-invariants` on the final tree.
- [x] 2.4 Validate this change with OpenSpec in strict mode.
