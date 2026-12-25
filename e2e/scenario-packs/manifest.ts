/**
 * Scenario Pack Registry — the single source of truth for every minted
 * pack (design D2, task 3.2). Precedent: `e2e/flows/manifest.ts` (typed TS
 * module, one entry per registered item, `validate*()` called at module
 * load so a malformed registry crashes any consumer immediately).
 *
 * Every entry is re-validated at module load against `manifestEntrySchema`
 * (`packages/play/src/lib/scenarioPacks/packSchemas.ts`, task 2.1) — a hand-edited entry
 * that drifts from the closed shape fails loud here, before any loader or
 * minter ever reads it. `MANIFEST_VERSION` below is asserted equal to the
 * pack library's own exported `MANIFEST_VERSION` constant by a guard test
 * (`__tests__/manifest.test.ts`) — the two must never silently diverge
 * (design D2: "a registry test asserts the manifest module's declared
 * `manifestVersion` equals this constant, failing loud on mismatch").
 */

import {
  manifestEntrySchema,
  MANIFEST_VERSION,
  type ManifestEntry,
} from '../../packages/play/src/lib/scenarioPacks/packSchemas';

/** Re-exported under the loader's own name (`scenarioPackLoading.ts` imports this type). */
export type ScenarioPackManifestEntry = ManifestEntry;

/** The registry module's own format version — see this file's header comment. */
export const manifestVersion = MANIFEST_VERSION;

/**
 * One entry per minted pack. Group-3 (this change) registers the three
 * ungated pilot packs (navigation/personnel/experience); groups 4/5 append
 * the W2/W3-gated packs (combat/economy/maintenance) once their upstream
 * artifacts land (design D10).
 */
export const SCENARIO_PACK_MANIFEST: readonly ManifestEntry[] = [
  {
    id: 'navigation-briefing',
    kind: 'campaign',
    subsystems: ['navigation'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}/contract-market',
    parityAnchorJourney: 'flow:campaign-create-to-launch@contract-accepted',
    payloadPath: 'campaign/navigation-briefing.campaign.json',
    provenance: {
      genesisSource: 'flow:campaign-create-to-launch@contract-accepted',
      mintedAt: '2026-10-18T18:30:28.081Z',
      baseCommit: '631484c8f8c4c0fbdd4fafd497a61bd35392d398',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
  {
    id: 'personnel-roster',
    kind: 'campaign',
    subsystems: ['personnel'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}/personnel',
    parityAnchorJourney: 'flow:personnel-hiring@roster-updated',
    payloadPath: 'campaign/personnel-roster.campaign.json',
    provenance: {
      genesisSource: 'flow:personnel-hiring@roster-updated',
      mintedAt: '2026-10-18T18:32:41.561Z',
      baseCommit: '631484c8f8c4c0fbdd4fafd497a61bd35392d398',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
  {
    id: 'experience-pilot',
    kind: 'campaign',
    subsystems: ['experience'],
    viewports: [],
    // {pilotId} is substituted with the front-door-created standalone vault
    // pilot's id (design R10 — see scenarioPackLoading.ts's
    // `createStandalonePilotIfDeclared`), never the campaign id.
    targetRoute: '/gameplay/pilots/{pilotId}?tab=career',
    parityAnchorJourney: 'flow:pilot-xp-progression@xp-surface-viewed',
    payloadPath: 'campaign/experience-pilot.campaign.json',
    provenance: {
      genesisSource: 'flow:pilot-xp-progression@xp-surface-viewed',
      mintedAt: '2026-10-18T18:34:42.225Z',
      baseCommit: '631484c8f8c4c0fbdd4fafd497a61bd35392d398',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
  {
    id: 'combat-midbattle',
    kind: 'encounter',
    subsystems: ['combat'],
    viewports: [],
    targetRoute: '/gameplay/games/{id}',
    // `anchor:<spec-basename>` (design D2/D9) — the fresh-construction
    // seam trust anchor whose launched-and-advanced session this pack is
    // captured from (W2 gate, task 4.0).
    parityAnchorJourney: 'anchor:seam-fresh-construction-no-instant-defeat',
    payloadPath: 'encounter/combat-midbattle.matchlog.json',
    provenance: {
      genesisSource: 'anchor:seam-fresh-construction-no-instant-defeat',
      mintedAt: '2026-07-11T09:09:51.924Z',
      baseCommit: 'ff879cc86387fffd99a6965a7cabbe9ec801e0aa',
    },
    // `MATCH_LOG_DB_VERSION` (`matchLogStorageSchema.ts:4`) at mint time —
    // strictly equal-checked by `loadEncounterPack` (design D3), never a
    // ladder-tolerant pin (no migration ladder exists for this store).
    pins: { matchLogDbVersion: 3 },
    postLoadActions: [],
  },
  {
    id: 'economy-midcampaign',
    kind: 'campaign',
    subsystems: ['economy'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}/finances',
    // `fast-forward:<fixtureId>` (design D2/D9) — dumped from a
    // `fastForwardCampaign()` run via `buildSerializedCampaign` (W3 gate,
    // task 5.0). Standing is recorded per design D9: the
    // `campaign-fast-forward-api` live-parity acceptance was verified
    // GREEN (3/3) at gate-check time (task 5.0) — not triage-only.
    parityAnchorJourney: 'fast-forward:economy-midcampaign',
    payloadPath: 'campaign/economy-midcampaign.campaign.json',
    provenance: {
      genesisSource: 'fast-forward:economy-midcampaign',
      mintedAt: '2026-12-24T12:27:01.324Z',
      baseCommit: 'fc4d977bc6403ad30dd904e47f35d970f8c5f343',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
  {
    id: 'maintenance-repairbay',
    kind: 'campaign',
    subsystems: ['maintenance'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}/repair-bay',
    // Standing per design D9 — same green (3/3) live-parity acceptance as
    // the economy pack above (task 5.0 gate check).
    parityAnchorJourney: 'fast-forward:maintenance-repairbay',
    payloadPath: 'campaign/maintenance-repairbay.campaign.json',
    provenance: {
      genesisSource: 'fast-forward:maintenance-repairbay',
      mintedAt: '2026-12-24T13:25:29.394Z',
      baseCommit: 'c663b73bf87f3707124fd95d0c424eb3e970cbd0',
    },
    pins: { schemaVersion: 2 },
    // Design D8 — the repair-bay projection is populated only by the
    // production CLEANUP-phase processor on `advanceDay`; the minted
    // payload's tickets are captured UNTOUCHED (`status: 'parts-needed'`)
    // and the target state is documented as minted-state-plus-one-day
    // (repair hours partially applied, a day's costs posted).
    postLoadActions: ['advance-day'],
  },
  // One co-op campaign as its host and as its guest have it. Two packs because
  // `coopSession.mode` is one value per campaign and the co-op surfaces split
  // on it. Their subsystem tag is that of the route they load (a tag no
  // registered flow uses is refused). Neither holds a waiting proposal: that
  // lives in the running session, not in the campaign.
  {
    id: 'coop-host-review',
    kind: 'campaign',
    subsystems: ['navigation'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}',
    parityAnchorJourney: 'anchor:coop-mission-launch',
    payloadPath: 'campaign/coop-host-review.campaign.json',
    provenance: {
      genesisSource: 'anchor:coop-mission-launch',
      mintedAt: '2026-12-24T20:20:41.316Z',
      baseCommit: '2fda4978e05debab984c72293d404af3df5fa2ef',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
  {
    id: 'coop-guest-proposal',
    kind: 'campaign',
    subsystems: ['economy'],
    viewports: [],
    targetRoute: '/gameplay/campaigns/{id}/finances',
    parityAnchorJourney: 'anchor:coop-mission-launch',
    payloadPath: 'campaign/coop-guest-proposal.campaign.json',
    provenance: {
      genesisSource: 'anchor:coop-mission-launch',
      mintedAt: '2026-12-24T20:21:59.078Z',
      baseCommit: '2fda4978e05debab984c72293d404af3df5fa2ef',
    },
    pins: { schemaVersion: 2 },
    postLoadActions: [],
  },
];

/**
 * Fail loud on a malformed registry (spec: "registry validation"; the
 * `e2e/flows/manifest.ts` `validateFlowManifest` precedent): every entry
 * must satisfy `manifestEntrySchema`, and pack ids must be unique.
 */
export function validateScenarioPackManifest(
  entries: readonly ManifestEntry[] = SCENARIO_PACK_MANIFEST,
): void {
  const seenIds = new Set<string>();
  for (const entry of entries) {
    manifestEntrySchema.parse(entry);
    if (seenIds.has(entry.id)) {
      throw new Error(
        `Scenario pack manifest invalid: duplicate pack id "${entry.id}"`,
      );
    }
    seenIds.add(entry.id);
  }
}

// Validate at module load — importing a bad manifest fails any consumer now.
validateScenarioPackManifest();

/** Look up a pack's manifest entry by id, or throw naming the id (never a silent `undefined` a loader would NPE on). */
export function getManifestEntry(id: string): ManifestEntry {
  const entry = SCENARIO_PACK_MANIFEST.find((candidate) => candidate.id === id);
  if (!entry) {
    throw new Error(
      `getManifestEntry: no scenario pack registered with id "${id}". Registered ids: ${SCENARIO_PACK_MANIFEST.map((e) => e.id).join(', ')}`,
    );
  }
  return entry;
}
