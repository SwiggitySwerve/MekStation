/**
 * S1b matrix row F: the reader gate cannot be skipped by adding a call site.
 *
 *  - Every non-test `fetch(` to `/api/campaigns/...` either sends the reader
 *    header (one helper, counted per site) or is on the allow-list of calls that
 *    neither send nor receive a campaign body, each with its reason.
 *  - Every route that serves or accepts a campaign body imports the gate.
 */
import * as fs from 'fs';
import * as path from 'path';

import {
  locate,
  locateAll,
  srcPath,
} from '../../../../../../../scripts/lib/package-roots.cjs';

const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(full, out);
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.(ts|tsx)$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

/** A file by its path under whichever source root holds it, and back. */
const rel = (file: string): string =>
  srcPath(path.relative(ROOT, file).split(path.sep).join('/')).slice(
    'src/'.length,
  );
const fileOf = (name: string): string =>
  path.join(ROOT, locate(ROOT, `src/${name}`));

// One marker per URL that neither sends nor receives a campaign body.
// Checking both the marker and the count keeps a new call in an existing
// file from inheriting its exemption.
const NO_BODY_CALLS: Record<string, readonly string[]> = {
  // These two clients delete a campaign without reading it.
  'pages-modules/gameplay/campaigns/CampaignCoopEntryPanel.tsx': [
    "method: 'DELETE'",
  ],
  'pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.tsx': [
    "method: 'DELETE'",
  ],
  // Share records, journal summaries and authority metadata only.
  'components/campaign/share/CampaignSharePanelConnected.tsx': [
    '/grants`',
    '/grants?grantId=',
  ],
  'lib/campaign/hooks/useCampaignActivityFeed.ts': ['/activity?'],
  'lib/campaign/encounter/requestLaunchAuthority.ts': ['/launch-authority`'],
  'lib/campaign/encounter/readCampaignLaunchHead.ts': ['/head`'],
  // Unit references out, Battle Values in.
  'lib/campaign/encounter/materializeCampaignMissionEncounter.rest.ts': [
    '/battle-value`',
  ],
  // The index reads summaries only.
  'pages/gameplay/campaigns/index.tsx': [
    "sendRequest(NO_LIST, '/api/campaigns')",
  ],
  // Counted battles or the backup's facts out, a correction or restore in.
  'stores/campaign/correctCountedBattle.ts': ['/${route}`'],
  // Asks for the shared log; the backup's path comes back.
  'stores/campaign/campaignSharedLog.ts': ['/shared-log`'],
  // Settle write IDs against their source. Only the IDs and decision come back.
  'stores/campaign/campaignWriteReceipt.ts': ["method: 'PATCH'"],
  'components/campaign/CampaignRepair.tsx': ["method: 'DELETE'"],
  // The last good save's facts in, a new campaign's id back.
  'stores/campaign/campaignRepair.ts': ['/repair`'],
  // BattleRulesRequest in, parsed SharedRulesView out.
  'components/campaign/coop/sharedBattleRulesClient.ts': [
    '/battle-rules?sessionId=',
  ],
  // The home door's list of paths a guest may ask for; it calls nothing.
  'lib/server/homeDoorCampaign.ts': [
    'const own = `/api/campaigns/${campaign.campaignId}`',
  ],
  // soloClient exchanges commands, desk or battle views and receipts.
  'lib/campaign/soloRoutes.ts': [
    "'/api/campaigns/' + encodeURIComponent(campaignId) + '/solo'",
  ],
};

/**
 * A campaign route URL written as code (a quote or backtick right before it),
 * so a fetch whose URL sits in a variable is still counted.
 */
const CAMPAIGN_FETCH = /[`'"]\/api\/campaigns[/`'"?]/g;

/** Source without block comments and whole-line `//` comments. */
function code(file: string): string {
  return fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

describe('reader gate census', () => {
  it('every fetch to a campaign route sends the reader header or is a no-body call', () => {
    const offenders: string[] = [];
    const perSite: Record<string, { fetches: number; headers: number }> = {};
    const files = locateAll(ROOT, 'src').flatMap((dir) =>
      walk(path.join(ROOT, dir)),
    );
    for (const file of files) {
      const name = rel(file);
      // The routes themselves are the other side of the wire.
      if (name.startsWith('pages/api/') || name.startsWith('api-routes/')) {
        continue;
      }
      const text = code(file);
      const fetches = (text.match(CAMPAIGN_FETCH) ?? []).length;
      if (fetches === 0) continue;
      const headers = (text.match(/lifecycleRulesRequestHeaders\(\)/g) ?? [])
        .length;
      if (name in NO_BODY_CALLS) continue;
      perSite[name] = { fetches, headers };
      // One header spread per fetch site, counted: a fifth site without it
      // makes the numbers differ.
      if (fetches !== headers)
        offenders.push(`${name}: ${fetches} fetches, ${headers} headers`);
    }
    expect(offenders).toEqual([]);
    // The design copy reader, the copy of a friend's campaign and the list of
    // unfinished battles also send the header. Keep them distinct from the
    // four calls that exchange serialized campaign bodies.
    expect(perSite).toEqual({
      'stores/campaign/campaignChanges.ts': {
        fetches: 1,
        headers: 1,
      },
      'stores/campaign/useCampaignPersistenceStore.ts': {
        fetches: 4,
        headers: 4,
      },
      'lib/campaign/fetchAssignedDesign.ts': {
        fetches: 1,
        headers: 1,
      },
      'lib/server/awayGame/doorClient.ts': {
        fetches: 1,
        headers: 1,
      },
      'pages-modules/gameplay/games/unfinishedBattles.ts': {
        fetches: 1,
        headers: 1,
      },
    });
  });

  it.each(Object.entries(NO_BODY_CALLS))(
    'only the reviewed no-body calls occur in %s',
    (name, markers) => {
      const text = code(fileOf(name));
      expect(text.match(CAMPAIGN_FETCH) ?? []).toHaveLength(markers.length);
      for (const marker of markers) expect(text).toContain(marker);
    },
  );

  it.each([
    'pages/api/campaigns/[id].ts',
    'pages/api/campaigns/[id]/adopt.ts',
    'pages/api/campaigns/[id]/commands.ts',
    'pages/api/campaigns/redeem.ts',
    'api-routes/campaignAssignedDesignRoute.ts',
  ])('the route %s imports and calls the gate', (route) => {
    const text = fs.readFileSync(fileOf(route), 'utf8');
    expect(text).toMatch(/from '@\/api-routes\/campaignLifecycleGate'/);
    expect(text).toMatch(/refuseCampaignLifecycle\(/);
  });
});
