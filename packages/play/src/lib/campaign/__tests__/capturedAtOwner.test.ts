/**
 * `ICombatOutcome.capturedAt` is a WALL-CLOCK instant ("when this outcome was
 * derived"). A campaign's date is an in-game date on a different timeline, so
 * campaign code must not compare the two (that made applied battles vanish
 * from company morale for era campaigns, for the first day of a new campaign,
 * and for any campaign whose date lags the wall clock). The campaign's own time
 * for an applied outcome is `appliedOn` (see `appliedOutcomes.ts`).
 *
 * This guard lists the only non-test source files whose CODE mentions
 * `capturedAt`. A new mention fails here, so the question is asked again
 * instead of a reader being patched in quietly.
 *
 * @spec openspec/specs/campaign-refit-and-prestige/spec.md
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

import {
  locateAll,
  srcPath,
} from '../../../../../../scripts/lib/package-roots.cjs';

const ROOT = process.cwd();

// Pin the expressions as well as the files. A new reader inside a known
// producer must be reviewed just like a reader in a new module.
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  'types/combat/CombatOutcome.ts': ['readonly capturedAt: string;'],
  'lib/combat/outcome/combatOutcome.ts': [
    'readonly capturedAt?: string;',
    'capturedAt: options.capturedAt ?? new Date().toISOString(),',
  ],
  'engine/InteractiveSession.lifecycle.ts': ['capturedAt: options.capturedAt,'],
  // A completed session supplies its own stable wall-clock instant.
  'lib/campaign/battle/campaignBattle.ts': ['capturedAt: session.updatedAt,'],
  // A co-op mission is stamped with the real time of its last event.
  'lib/multiplayer/server/coopMissionOutcome.ts': [
    'capturedAt: events[events.length - 1].timestamp,',
  ],
  // Salvage passes the instant through to the record stamp.
  'lib/campaign/salvage/salvageEngine.ts': ['outcome.capturedAt,'],
  'lib/campaign/salvage/salvageUnitRecovery.ts': [
    'capturedAt: string,',
    'combatState: applyUnitDelta(undefined, delta, matchId, capturedAt),',
  ],
  // Browser snapshot provenance is independent of combat outcomes.
  'services/persistence/cutover/browser/browserStoreTypes.ts': [
    'readonly capturedAt: string;',
  ],
  'services/persistence/cutover/browser/captureBrowserStores.ts': [
    'capturedAt: (options.now ?? (() => new Date().toISOString()))(),',
  ],
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (
        name === '__tests__' ||
        name === '__fixtures__' ||
        name === 'fixtures' ||
        name === 'node_modules'
      )
        continue;
      out.push(...sourceFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(name) &&
      !/\.(test|spec|stories)\.(ts|tsx)$/.test(name) &&
      !/test-helpers?\.(ts|tsx)$/.test(name)
    ) {
      out.push(full);
    }
  }
  return out;
}

/** Source with comments removed, so documentation can name the field. */
function codeOnly(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('capturedAt has one owner and no campaign-time readers', () => {
  const mentions: Record<string, string[]> = {};
  const files = locateAll(ROOT, 'src').flatMap((dir) =>
    sourceFiles(join(ROOT, dir)),
  );
  for (const file of files) {
    const text = codeOnly(readFileSync(file, 'utf8'));
    if (!text.includes('capturedAt')) continue;
    const name = srcPath(relative(ROOT, file).split(sep).join('/'));
    mentions[name.slice('src/'.length)] = text
      .split('\n')
      .filter((line) => line.includes('capturedAt'))
      .map((line) => line.trim());
  }

  it('limits capturedAt to the reviewed wall-clock definitions and stamps', () => {
    expect(mentions).toEqual(ALLOWED);
  });

  it('is not read by the campaign morale code, which uses appliedOn', () => {
    const readers = Object.keys(mentions);
    expect(readers).not.toContain(
      'lib/campaign/prestige/gatherMoraleSignals.ts',
    );
    expect(readers).not.toContain('lib/campaign/processors/moraleProcessor.ts');
    expect(readers).not.toContain('lib/campaign/appliedOutcomes.ts');
  });
});
