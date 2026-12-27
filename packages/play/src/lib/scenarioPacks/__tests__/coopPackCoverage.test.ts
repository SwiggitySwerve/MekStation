/**
 * The co-op lifecycle surfaces render only with a `coopSession`, so the
 * layout sweep needs co-op packs. TWO are required: `coopSession.mode` is one
 * value per campaign, and `host` and `guest` mount different surfaces.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SCENARIO_PACK_MANIFEST } from '../../../../../../e2e/scenario-packs/manifest';

const PACKS_ROOT = join(process.cwd(), 'e2e', 'scenario-packs');
const PACK_DIR = join(PACKS_ROOT, 'campaign');

/** The two co-op entries, by manifest id and the mode each must seed. */
const COOP_ENTRIES = [
  ['coop-host-review', 'host'],
  ['coop-guest-proposal', 'guest'],
] as const;

interface PackPayload {
  readonly campaignId?: string;
  readonly body?: {
    readonly id?: string;
    readonly coopSession?: {
      readonly mode?: string;
      readonly matchId?: string;
      readonly hostMatchId?: string;
    };
  };
}

/** Every campaign pack payload on disk, by file name. */
function readCampaignPacks(): ReadonlyArray<readonly [string, PackPayload]> {
  return readdirSync(PACK_DIR)
    .filter((name) => name.endsWith('.campaign.json'))
    .map(
      (name) =>
        [
          name,
          JSON.parse(
            readFileSync(join(PACK_DIR, name), 'utf-8'),
          ) as PackPayload,
        ] as const,
    );
}

/** Pack file names whose payload seeds a co-op session in the given mode. */
function packsSeeding(mode: 'host' | 'guest'): readonly string[] {
  return readCampaignPacks()
    .filter(([, payload]) => payload.body?.coopSession?.mode === mode)
    .map(([name]) => name);
}

describe('co-op scenario pack coverage', () => {
  it.each(['host', 'guest'] as const)(
    'gives the %s pack the identity fields a mint would have stamped',
    (mode) => {
      // The loader stamps its own id over the canonical one.
      const [name] = packsSeeding(mode);
      const entry = readCampaignPacks().find(([file]) => file === name);
      const payload = entry?.[1];

      expect(payload?.campaignId).toContain('coop');
      expect(payload?.body?.id).toBe(payload?.campaignId);
      const session = payload?.body?.coopSession;
      expect(
        mode === 'host' ? session?.matchId : session?.hostMatchId,
      ).toBeTruthy();
    },
  );
});

/**
 * The sweep loads what the MANIFEST points at, so each co-op entry is resolved
 * through it: its payload must be the one the entry claims.
 */
describe('co-op manifest wiring', () => {
  /** The manifest entry for a co-op pack id, or undefined. */
  function entryFor(id: string) {
    return SCENARIO_PACK_MANIFEST.find((candidate) => candidate.id === id);
  }

  /** Loads the payload an entry's `payloadPath` actually resolves to. */
  function payloadAt(payloadPath: string): PackPayload & {
    readonly schemaVersion?: number;
  } {
    return JSON.parse(readFileSync(join(PACKS_ROOT, payloadPath), 'utf-8'));
  }

  it.each(COOP_ENTRIES)(
    'points %s at a payload seeding the %s mode it claims',
    (id, mode) => {
      // The mutant this kills: a `payloadPath` copy-paste that leaves the
      // guest entry loading the host campaign. Both files exist, both
      // carry a coopSession, and every disk-level row above stays green -
      // but the sweep mounts the wrong surface and passes.
      const entry = entryFor(id);
      const payload = payloadAt(entry?.payloadPath ?? '');

      expect(payload.body?.coopSession?.mode).toBe(mode);
    },
  );

  it.each(COOP_ENTRIES)(
    'pins %s to the schemaVersion its payload actually carries',
    (id) => {
      // `loadCampaignPack` hard-fails on a pin mismatch at sweep time.
      // Catching it here turns a red sweep into a red unit run.
      const entry = entryFor(id);
      const payload = payloadAt(entry?.payloadPath ?? '');
      const pins = entry?.pins as { schemaVersion?: number } | undefined;

      expect(pins?.schemaVersion).toBe(payload.schemaVersion);
    },
  );
});
