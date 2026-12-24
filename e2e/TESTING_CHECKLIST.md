# MekStation E2E Testing Checklist

## Operational Constraints

- Do not import production `@/` modules into specs (enforced by `no-e2e-app-imports`); read exposed state via `window.__ZUSTAND_STORES__` (`src/lib/e2e/storeExposure.ts`) with explicit hydration waits.
- `chromium` is the default project; `mobile-touch` selects only `@mobile-touch`. Do not add `@mobile-touch` to anchor, walkthrough, layout-sweep, or scenario-pack parity specs, and do not add viewport-multiplying projects.
- `flow-audit` registers only with `MEKSTATION_FLOW_ID` (invoke via `npm run qc:flow`); `scenario-pack-mint` registers only with `MEKSTATION_MINT_PACK_ID` (invoke via `node scripts/qc/mint-scenario-pack.mjs <pack-id>`, never through ordinary `npm run test:e2e`).
- Use `node scripts/playwright/run-playwright.mjs ...` in repo scripts so run IDs, `.sisyphus/e2e-runtime/<runId>/`, and server setup stay consistent.

## Flow audits

`npm run qc:flow -- <flow-id>` plays one path through the real app and writes a catalog of screenshots, console errors and timings to `.sisyphus/evidence/flow-audit/<runId>/`. `npm run qc:ux-audit` does the same for every journey. Both are evidence for a reviewer and never decide a merge.

- `--list` prints the flows and checkpoints of `e2e/flows/manifest.ts`, without a browser.
- `--until <checkpoint>` stops early. `--viewport mobile|tablet|desktop|<W>x<H>` sets the size.
- `--hold` uses your own running server and leaves the result in place, so you can open it yourself. Start that server with `NEXT_PUBLIC_E2E_MODE=true PLAYWRIGHT_E2E_RUN_ID=mekstation-flow-hold npm run dev`. It can only stop at a checkpoint marked `holdSafe`: anything else lives in the test browser and is gone when that closes.
- The last line printed is `FLOW_AUDIT_SUMMARY=<path>`, a JSON summary for scripts.

## Quick Start

```bash
# Run the specs of one screen (without a flow name it lists them)
npm run test:e2e -- --flow unit-import

# Run all E2E tests
npm run test:e2e -- --all

# Run smoke tests only
npx playwright test --grep @smoke --project=chromium

# Run by tag
npx playwright test --grep @campaign
npx playwright test --grep @smoke
npx playwright test --grep-invert @slow

# Run specific test file
npx playwright test campaign.spec.ts

# Run with browser visible
npm run test:e2e:headed -- campaign.spec.ts

# Run with Playwright UI (interactive debugging)
npm run test:e2e:ui
```

---

## Test Infrastructure

### Directory Structure

```
e2e/
  fixtures/           # Test data factories
    campaign.ts       # createTestCampaign(), etc.
    encounter.ts      # createTestEncounter(), etc.
    force.ts          # createTestForce(), etc.
    pilot.ts          # createTestPilot(), etc.
    index.ts          # Barrel export

  helpers/            # Shared utilities
    navigation.ts     # navigateTo(), navigateToCampaigns(), etc.
    wait.ts           # waitForPageReady(), waitForListItems(), etc.
    store.ts          # resetStores(), getStoreState(), etc.
    index.ts          # Barrel export

  pages/              # Page object models
    base.page.ts      # BasePage abstract class
    campaign.page.ts  # CampaignListPage, CampaignDetailPage, etc.
    encounter.page.ts # EncounterListPage, etc.
    force.page.ts     # ForceListPage, etc.
    index.ts          # Barrel export

  *.spec.ts           # Test files
```

### Store Exposure for Testing

Tests can inject data via exposed stores when `NEXT_PUBLIC_E2E_MODE=true`:

```typescript
// Access stores in tests
const campaignId = await page.evaluate(() => {
  return window.__ZUSTAND_STORES__.campaign.getState().createCampaign({...});
});
```

---

## CI

How pull requests and Nightly select and shard specs is in
`config/playwright/README.md`.
