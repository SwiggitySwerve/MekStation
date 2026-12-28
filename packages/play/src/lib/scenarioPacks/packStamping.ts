/**
 * Scenario Pack Id Stamping — the graph-aware remap machinery.
 *
 * Two halves, sharing one mechanism:
 *
 * - **Load side** (`stampPackIds`): per test-worker load, rewrites a
 *   pack's row-external id (campaign id / match id) to a fresh
 *   `${packId}-w${workerIndex}-${uuid}` template so parallel workers
 *   never share a persisted row (template deviation from the
 *   `${workerIndex}-${Date.now()}` e2e convention — a uuid never
 *   collides inside one millisecond).
 * - **Mint side** (`canonicalizePackPayload`): at mint time, rewrites the
 *   captured wall-clock production id graph to deterministic,
 *   pack-scoped template ids (`pack:<packId>:<role>[:<NN>]`) and strips
 *   the two verified cross-store references
 *   (`SerializedCampaignRosterMissionRecord.encounterId`/`gameSessionId`)
 *   so payloads become true id-templates: two mints of the same
 *   deterministic state carry identical id graphs.
 *
 * Both halves apply an enumerated, per-field remap and then run the
 * **zero-residue scan** over the ENTIRE resulting payload — a mechanical
 * backstop that fails loud, naming the JSON path, when a remapped-from id
 * survives anywhere the enumeration doesn't (yet) know about, rather than
 * silently widening the enumeration or pretending it is complete forever.
 *
 * Remap-family scope (deliberately bounded, the graph being
 * self-contained): only the **row-external** id (campaign id / match id)
 * and the roster-projection mission ids (canonicalized like
 * `pack:…:mission:01`) are tracked. Force ids, unit ids, and body-level
 * mission ids never leave a single campaign row and never collide across
 * rows, so they MAY keep their minted values — this implementation
 * exercises that allowance rather than remapping them.
 */

import { generateUUID } from '@/utils/uuid';

import type { CampaignPackPayload, EncounterPackPayload } from './packSchemas';

// Shared types

export interface StampOptions {
  readonly packId: string;
  readonly workerIndex: number;
}

export interface MintOptions {
  readonly packId: string;
}

export interface CampaignPackIds {
  readonly campaignId: string;
}

export interface EncounterPackIds {
  readonly matchId: string;
}

export interface CampaignPackResult {
  readonly payload: CampaignPackPayload;
  readonly ids: CampaignPackIds;
}

export interface EncounterPackResult {
  readonly payload: EncounterPackPayload;
  readonly ids: EncounterPackIds;
}

/**
 * Thrown by the zero-residue scan when a remapped-from id survives
 * anywhere in the stamped/canonicalized payload outside the locations the
 * targeted remap touched. Naming the exact path is the point — this is
 * the mechanical backstop against a half-stamped id graph, not a soft
 * warning.
 */
export class PackIdResidueError extends Error {
  constructor(
    readonly context: string,
    readonly residuePath: string,
    readonly residueValue: string,
  ) {
    super(
      `${context}: stamped id residue found at path "${residuePath}" — the value "${residueValue}" survived outside the enumerated remap locations`,
    );
    this.name = 'PackIdResidueError';
  }
}

// Shared helpers

/**
 * Deep-clones a JSON-safe payload. Pack payloads are, by contract,
 * JSON-serializable (they are read from / written to `.json` files), so
 * a stringify/parse round-trip is sufficient and — unlike
 * `structuredClone` — needs no jsdom polyfill (the global is not
 * reliably present under the `unit` project's jsdom test environment;
 * see the codebase's existing `structuredClone` polyfill shims for the
 * same gotcha).
 */
function cloneJsonPayload<T>(payload: T): T {
  return JSON.parse(JSON.stringify(payload)) as T;
}

/**
 * Recursively walks a JSON-safe value looking for any string that
 * exactly equals one of `forbiddenValues`. Returns the first offending
 * path (`a.b[2].c` form) and its value, or `undefined` when none is found. Exact-match
 * (not substring) by design: production id generators
 * (`createEventId()` → `uuidv4()`, `generateUniqueId()`) never embed one
 * id as a substring of another, so exact matching avoids false
 * positives from unrelated strings that merely contain an id-shaped
 * substring (e.g. a free-text description).
 */
function findFirstResiduePath(
  value: unknown,
  forbiddenValues: ReadonlySet<string>,
  path: string,
): { readonly path: string; readonly value: string } | undefined {
  if (typeof value === 'string') {
    return forbiddenValues.has(value) ? { path, value } : undefined;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const hit = findFirstResiduePath(
        value[index],
        forbiddenValues,
        `${path}[${index}]`,
      );
      if (hit) return hit;
    }
    return undefined;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>,
    )) {
      const hit = findFirstResiduePath(
        nested,
        forbiddenValues,
        path ? `${path}.${key}` : key,
      );
      if (hit) return hit;
    }
    return undefined;
  }
  return undefined;
}

/**
 * The zero-residue guarantee: after a targeted remap is applied, the
 * serialized payload SHALL contain zero occurrences of any
 * id the remap table maps from. Throws `PackIdResidueError` naming the
 * offending path on the first hit.
 */
function assertZeroResidue(
  payload: unknown,
  remapTable: ReadonlyMap<string, string>,
  context: string,
): void {
  const forbidden = new Set(remapTable.keys());
  if (forbidden.size === 0) return;
  const hit = findFirstResiduePath(payload, forbidden, '$');
  if (hit) throw new PackIdResidueError(context, hit.path, hit.value);
}

function isCampaignPackPayload(
  payload: CampaignPackPayload | EncounterPackPayload,
): payload is CampaignPackPayload {
  return 'body' in payload;
}

// Load-side stamping (`stampPackIds`)

/**
 * Stamps fresh, parallel-safe ids into a pack payload before any PUT or
 * IndexedDB seed. Reads the CURRENT id value(s) present at
 * the known remap-family locations — this makes stamping compose
 * cleanly on top of `canonicalizePackPayload`'s output (whatever the
 * canonical template id is becomes the "from" value, same as a raw
 * production id would) — then applies a single freshly-minted id at
 * every one of those locations, and runs the zero-residue scan.
 */
export function stampPackIds(
  payload: CampaignPackPayload,
  options: StampOptions,
): CampaignPackResult;
export function stampPackIds(
  payload: EncounterPackPayload,
  options: StampOptions,
): EncounterPackResult;
export function stampPackIds(
  payload: CampaignPackPayload | EncounterPackPayload,
  options: StampOptions,
): CampaignPackResult | EncounterPackResult {
  if (isCampaignPackPayload(payload)) {
    return stampCampaignPackIds(payload, options);
  }
  return stampEncounterPackIds(payload, options);
}

/**
 * Every value in the campaignId family (envelope.campaignId,
 * body.id, rosterProjection.campaignId, every rosterProjection mission
 * record's campaignId). Even if a malformed input carries divergent values
 * across these locations, every one of them is a remap-from candidate.
 */
function campaignIdsIn(payload: CampaignPackPayload): Set<string> {
  const ids = new Set<string>();
  if (payload.campaignId) ids.add(payload.campaignId);
  if (payload.body?.id) ids.add(payload.body.id);
  const rosterProjection = payload.body?.rosterProjection;
  if (rosterProjection?.campaignId) ids.add(rosterProjection.campaignId);
  for (const mission of rosterProjection?.missions ?? []) {
    if (mission.campaignId) ids.add(mission.campaignId);
  }
  return ids;
}

/**
 * A clone of `payload` whose matchId family (the top-level
 * matchId, which is the row key, plus every event's `gameId`) is
 * `newMatchId`, after the zero-residue scan. Session-scoped deployed unit ids
 * (`${side}-${slot}-${unitRef}` composites, living inside
 * `event.payload.units`) are never touched: they cross no row boundary, and
 * remapping them would corrupt the event stream's own internal references.
 */
function remapMatchId(
  payload: EncounterPackPayload,
  newMatchId: string,
  context: string,
): EncounterPackResult {
  const fromValues = new Set<string>();
  if (payload.matchId) fromValues.add(payload.matchId);
  for (const event of payload.events) {
    if (event.gameId) fromValues.add(event.gameId);
  }

  const clone = cloneJsonPayload(payload);
  clone.matchId = newMatchId;
  for (const event of clone.events) {
    event.gameId = newMatchId;
  }

  const remapTable = new Map(
    Array.from(fromValues, (from) => [from, newMatchId]),
  );
  assertZeroResidue(clone, remapTable, context);

  return { payload: clone, ids: { matchId: newMatchId } };
}

function stampCampaignPackIds(
  payload: CampaignPackPayload,
  { packId, workerIndex }: StampOptions,
): CampaignPackResult {
  const stampedCampaignId = `${packId}-w${workerIndex}-${generateUUID()}`;

  // Every one of these is swept into the same stamped id and the residue
  // scan proves none of the originals survive.
  const fromValues = campaignIdsIn(payload);

  const clone = cloneJsonPayload(payload);
  clone.campaignId = stampedCampaignId;
  clone.body.id = stampedCampaignId;
  if (clone.body.rosterProjection) {
    clone.body.rosterProjection.campaignId = stampedCampaignId;
    for (const mission of clone.body.rosterProjection.missions ?? []) {
      mission.campaignId = stampedCampaignId;
    }
  }

  const remapTable = new Map(
    Array.from(fromValues, (from) => [from, stampedCampaignId]),
  );
  assertZeroResidue(
    clone,
    remapTable,
    `stampPackIds(campaign, packId=${packId})`,
  );

  return { payload: clone, ids: { campaignId: stampedCampaignId } };
}

function stampEncounterPackIds(
  payload: EncounterPackPayload,
  { packId, workerIndex }: StampOptions,
): EncounterPackResult {
  return remapMatchId(
    payload,
    `${packId}-w${workerIndex}-${generateUUID()}`,
    `stampPackIds(encounter, packId=${packId})`,
  );
}

// Mint-side canonicalization (`canonicalizePackPayload`)

/**
 * Canonicalizes a captured pack payload's id graph to deterministic,
 * pack-scoped template ids and strips the cross-store
 * references that do not travel with a campaign pack. Uses the SAME
 * remap-and-zero-residue-scan mechanism as `stampPackIds` so the two
 * halves compose: `stampPackIds` run on this function's output remaps
 * cleanly FROM the canonical template ids it just wrote.
 *
 * Pure and deterministic — no `crypto.randomUUID()`, no `Date.now()`:
 * two calls against the same captured payload for the same `packId`
 * produce byte-identical output (true id-templates, as the recapture
 * job's invariant-level id-graph comparison needs).
 */
export function canonicalizePackPayload(
  payload: CampaignPackPayload,
  options: MintOptions,
): CampaignPackResult;
export function canonicalizePackPayload(
  payload: EncounterPackPayload,
  options: MintOptions,
): EncounterPackResult;
export function canonicalizePackPayload(
  payload: CampaignPackPayload | EncounterPackPayload,
  options: MintOptions,
): CampaignPackResult | EncounterPackResult {
  if (isCampaignPackPayload(payload)) {
    return canonicalizeCampaignPackPayload(payload, options);
  }
  return canonicalizeEncounterPackPayload(payload, options);
}

/**
 * Strips the matchId-shaped fields that live on otherwise
 * campaign-internal state: `unitCombatStates[unitId].lastCombatOutcomeId`
 * (nulled — the interface's own "untouched" sentinel,
 * `UnitCombatState.ts`),
 * `repairQueue[].matchId` (nulled — `RepairTicket.ts` already types it
 * `string | null` for a manual/maintenance ticket, so nulling matches a
 * legal production shape rather than inventing one), and
 * `dailyBattleAudit[].matches[].matchId` (the array entry is dropped
 * entirely — `IDailyBattleMatchRef` has no null-matchId variant, and the
 * entry's sole purpose is "clickable navigation" to a match that will
 * never resolve for a pack-loaded campaign). Every field is optional on
 * its interface, so absence/nulling is the legal pre-link shape — no
 * schema violence, mirroring the existing `encounterId`/`gameSessionId`
 * strip above. A no-op for flow-checkpoint packs, which never populate
 * any of these three fields.
 */
function stripDanglingMatchReferences(clone: CampaignPackPayload): void {
  const body = clone.body as
    | (CampaignPackPayload['body'] & {
        unitCombatStates?: Record<
          string,
          { lastCombatOutcomeId?: string | null } & Record<string, unknown>
        >;
        repairQueue?: readonly ({ matchId?: string | null } & Record<
          string,
          unknown
        >)[];
        dailyBattleAudit?: readonly ({
          matches?: readonly unknown[];
        } & Record<string, unknown>)[];
      })
    | undefined;
  if (!body) return;

  for (const state of Object.values(body.unitCombatStates ?? {})) {
    if (state.lastCombatOutcomeId !== undefined) {
      state.lastCombatOutcomeId = null;
    }
  }

  if (body.repairQueue) {
    body.repairQueue = body.repairQueue.map((ticket) =>
      ticket.matchId !== undefined ? { ...ticket, matchId: null } : ticket,
    );
  }

  if (body.dailyBattleAudit) {
    body.dailyBattleAudit = body.dailyBattleAudit.map((entry) => ({
      ...entry,
      matches: [],
    }));
  }
}

function canonicalizeCampaignPackPayload(
  payload: CampaignPackPayload,
  { packId }: MintOptions,
): CampaignPackResult {
  const canonicalCampaignId = `pack:${packId}:campaign`;

  const fromValues = campaignIdsIn(payload);

  const clone = cloneJsonPayload(payload);
  clone.campaignId = canonicalCampaignId;
  clone.body.id = canonicalCampaignId;

  const remapTable = new Map(
    Array.from(fromValues, (from) => [from, canonicalCampaignId]),
  );

  const clonedRosterProjection = clone.body.rosterProjection;
  if (clonedRosterProjection) {
    clonedRosterProjection.campaignId = canonicalCampaignId;

    // Mission ids canonicalize to role-ordinal template ids in
    // missionNumber order (`pack:…:mission:01`). Mission ids never leave
    // a single campaign row, but canonicalizing them makes two mints of
    // the same state carry identical mission-id graphs too, not just the
    // campaign id.
    const missionIdMap = new Map<string, string>();
    const orderedMissions = [...(clonedRosterProjection.missions ?? [])].sort(
      (a, b) => a.missionNumber - b.missionNumber,
    );
    orderedMissions.forEach((mission, index) => {
      const canonicalMissionId = `pack:${packId}:mission:${String(index + 1).padStart(2, '0')}`;
      missionIdMap.set(mission.id, canonicalMissionId);
      remapTable.set(mission.id, canonicalMissionId);
    });

    for (const mission of clonedRosterProjection.missions ?? []) {
      const canonicalMissionId = missionIdMap.get(mission.id);
      if (canonicalMissionId) {
        mission.id = canonicalMissionId;
      }
      mission.campaignId = canonicalCampaignId;
      // Cross-store reference stripping: these fields
      // reference rows in the encounter store / match-log IndexedDB
      // that do NOT travel with a campaign pack — remapping cannot fix
      // them (the referenced rows don't exist in the loading browser),
      // so the canonicalizer strips both. Both are optional on the
      // interface, so absence is the legal pre-link shape.
      delete mission.encounterId;
      delete mission.gameSessionId;
    }

    if (
      clonedRosterProjection.activeMissionId &&
      missionIdMap.has(clonedRosterProjection.activeMissionId)
    ) {
      clonedRosterProjection.activeMissionId = missionIdMap.get(
        clonedRosterProjection.activeMissionId,
      )!;
    }
  }

  // These fields name battles that do not travel with a pack.
  stripDanglingMatchReferences(clone);

  assertZeroResidue(
    clone,
    remapTable,
    `canonicalizePackPayload(campaign, packId=${packId})`,
  );

  return { payload: clone, ids: { campaignId: canonicalCampaignId } };
}

function canonicalizeEncounterPackPayload(
  payload: EncounterPackPayload,
  { packId }: MintOptions,
): EncounterPackResult {
  return remapMatchId(
    payload,
    `pack:${packId}:match`,
    `canonicalizePackPayload(encounter, packId=${packId})`,
  );
}
