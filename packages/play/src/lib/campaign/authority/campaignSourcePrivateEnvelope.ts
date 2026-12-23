/**
 * Journal-private source envelope (design-campaign-authority-and-sync
 * decision D12, task 6.1 / P0b).
 *
 * The full accepted `IContract` and the remaining `ICampaignContractMarket`
 * are SOURCE-ONLY facts: their audience is the source instance's own server
 * process and its persisted `SerializedCampaign` record. They therefore ride
 * a journal-private field that is a SIBLING of `campaignEvent` on the stored
 * envelope, never a field inside it, because every wire read path narrows a
 * stored row to `campaignEvent` via `envelopeOf`. No grant scope -- not
 * `campaign`, `team:`, `player:`, nor the GM all-scopes grant -- can reach a
 * sibling of the field that narrowing returns.
 *
 * Two properties are load-bearing and are pinned by tests:
 *
 * 1. CONDITIONAL ABSENCE. The field is omitted entirely when there is no
 *    admitted private payload -- never `{}` and never an enumerable
 *    `undefined`. `canonicalizeJsonV1` rejects `undefined` and hashes exactly
 *    the enumerable own keys, so either shape would change the digest of
 *    history that has not changed.
 * 2. THE PRIVATE BYTES STAY INSIDE THE DIGEST MATERIAL. The journal's event
 *    digest covers `payload`, so the private payload keeps the hash-chain
 *    tamper-evidence D1/D3 rest on. The accepted residual is that the
 *    delivered `projectedEventIdentity` is then a one-way commitment over
 *    bytes a restricted guest may not see; only that commitment crosses the
 *    boundary, never the values.
 *
 * Money is a class, so a raw `IContract` cannot be canonicalized. The private
 * payload is stored in the same JSON-safe form `serializeCampaign` already
 * persists (Money collapses to a C-bill number via `Money.toJSON`) and is read
 * back through the existing `rehydrateCampaignMission` path.
 *
 * Before any HTTP route returns these values, decide who may read them, from
 * which caller, and how that caller signs in. Anything that copies whole stored
 * journal rows (export, backup, replay to another host, support bundle) carries
 * this private field and needs the same decision. To show guests a contract
 * detail, add a new scoped event; do not filter this one.
 *
 * @spec openspec/changes/design-campaign-authority-and-sync/design.md (D12)
 * @spec openspec/changes/design-campaign-authority-and-sync/specs/campaign-authority/spec.md
 */

import { sha256 } from 'js-sha256';

import type { ICampaignContractMarket } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import {
  rehydrateCampaignMission,
  rehydrateContractMarket,
} from '@/lib/campaign/persistence/missionSerialization';

/** Bumped only when the private payload shape changes incompatibly. */
export const CAMPAIGN_SOURCE_PRIVATE_SCHEMA_VERSION = 1 as const;

/**
 * The source baseline captured alongside the private facts: the exact
 * persisted `SerializedCampaign` body, its row version, a digest over those
 * body bytes, and the root public journal revision the capture rode. Replay
 * starts HERE, never from the compact genesis snapshot, which carries empty
 * contracts and no market.
 */
export interface ICampaignSourceBaseline {
  /** The exact persisted source record body, as stored. */
  readonly sourceRecordBody: string;
  /** The source row `version` the body was read at. */
  readonly sourceRowVersion: number;
  /** sha256 over the UTF-8 bytes of `sourceRecordBody`. */
  readonly sourceBodyDigest: string;
  /** Root public journal revision at capture. */
  readonly rootPublicRevision: number;
}

/** The journal-private payload; a sibling of `campaignEvent`, never inside it. */
export interface ICampaignSourcePrivateEnvelope {
  readonly schemaVersion: number;
  readonly baseline: ICampaignSourceBaseline;
  /** JSON-safe form; read it back with `campaignSourcePrivateOf`. */
  readonly acceptedContract: IContract;
  /** JSON-safe form; read it back with `campaignSourcePrivateOf`. */
  readonly remainingMarket: ICampaignContractMarket;
}

/** The rehydrated private facts, as the source consumes them. */
export interface ICampaignSourcePrivateFacts {
  readonly baseline: ICampaignSourceBaseline;
  readonly acceptedContract: IContract;
  readonly remainingMarket: ICampaignContractMarket;
}

export type CampaignSourcePrivateReplayReason =
  | 'unsupported-schema'
  | 'source-identity-mismatch'
  | 'no-private-payload';

/**
 * Replay refusal. Typed rather than a silent compact fallback: a private
 * payload the source cannot trust must block or rebuild, never quietly
 * degrade to the wire projection, which does not carry these facts at all.
 */
export class CampaignSourcePrivateReplayError extends Error {
  public constructor(
    public readonly reason: CampaignSourcePrivateReplayReason,
    message: string,
  ) {
    super(message);
    this.name = 'CampaignSourcePrivateReplayError';
  }
}

/** Minimal structural view of a stored row; avoids an import cycle with the store. */
export interface ICampaignSourcePrivateCarrier {
  readonly payload: {
    readonly sourcePrivate?: ICampaignSourcePrivateEnvelope;
  };
}

/** sha256 over the UTF-8 bytes of the persisted source body. */
export function computeCampaignSourceBodyDigest(body: string): string {
  return sha256(new TextEncoder().encode(body));
}

/**
 * JSON round-trip to the canonicalizable form. `Money.toJSON` collapses to a
 * C-bill number and `undefined` optionals drop out, which is exactly what the
 * journal canonicalizer requires (it rejects `undefined` and class instances).
 */
function toJsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Builds the private payload. The caller supplies the baseline body it
 * actually persisted; the digest is derived here so a caller cannot record a
 * baseline whose digest does not match its own bytes.
 */
export function buildCampaignSourcePrivateEnvelope(input: {
  readonly baseline: Omit<ICampaignSourceBaseline, 'sourceBodyDigest'>;
  readonly acceptedContract: IContract;
  readonly remainingMarket: ICampaignContractMarket;
}): ICampaignSourcePrivateEnvelope {
  return {
    schemaVersion: CAMPAIGN_SOURCE_PRIVATE_SCHEMA_VERSION,
    baseline: {
      sourceRecordBody: input.baseline.sourceRecordBody,
      sourceRowVersion: input.baseline.sourceRowVersion,
      sourceBodyDigest: computeCampaignSourceBodyDigest(
        input.baseline.sourceRecordBody,
      ),
      rootPublicRevision: input.baseline.rootPublicRevision,
    },
    acceptedContract: toJsonSafe(input.acceptedContract),
    remainingMarket: toJsonSafe(input.remainingMarket),
  };
}

/**
 * Reads the private facts off one stored row, or `null` when the row carries
 * none (every legacy row, and every event type D12 does not cover).
 */
export function campaignSourcePrivateOf(
  stored: ICampaignSourcePrivateCarrier,
): ICampaignSourcePrivateFacts | null {
  const stamped = stored.payload.sourcePrivate;
  if (stamped === undefined) return null;
  if (stamped.schemaVersion !== CAMPAIGN_SOURCE_PRIVATE_SCHEMA_VERSION) {
    throw new CampaignSourcePrivateReplayError(
      'unsupported-schema',
      `Unsupported source-private schema version ${stamped.schemaVersion}`,
    );
  }
  // Self-consistency of the captured baseline ONLY: these bytes and this
  // digest must agree before anything folded from them is treated as source
  // truth. `source-identity-mismatch` therefore says nothing about whether
  // the baseline matches the campaign's CURRENT source row or public head -
  // `rootPublicRevision` is recorded here but never compared. Capturing a
  // baseline whose revision is the one the command actually rode is a
  // PRODUCER obligation, discharged under the producer's own prepared
  // transaction; this reader cannot detect a producer that got it wrong.
  const actual = computeCampaignSourceBodyDigest(
    stamped.baseline.sourceRecordBody,
  );
  if (actual !== stamped.baseline.sourceBodyDigest) {
    throw new CampaignSourcePrivateReplayError(
      'source-identity-mismatch',
      'Source body digest does not match the captured source record body',
    );
  }
  return {
    baseline: stamped.baseline,
    acceptedContract: rehydrateCampaignMission(
      stamped.acceptedContract,
    ) as IContract,
    remainingMarket:
      rehydrateContractMarket(stamped.remainingMarket) ??
      stamped.remainingMarket,
  };
}

/** The contract-only projection a source replay produces. */
export interface ICampaignSourceContractProjection {
  /** The baseline the replay started from -- the persisted source record. */
  readonly baseline: ICampaignSourceBaseline;
  /** The market as the persisted source body held it, before any fold. */
  readonly baselineMarket: ICampaignContractMarket;
  /** Accepted contracts in journal order. */
  readonly acceptedContracts: readonly IContract[];
  /** The market after the last folded acceptance. */
  readonly remainingMarket: ICampaignContractMarket;
}

const EMPTY_MARKET: ICampaignContractMarket = {
  offers: [],
  declinedOfferIds: [],
};

/**
 * Folds the private contract facts out of a stored campaign stream.
 *
 * The baseline is the EARLIEST private row's captured source body, so replay
 * begins at the persisted source record rather than at the compact genesis
 * snapshot (which has empty contracts and no market by construction). Rows
 * without a private payload are skipped -- they are simply not the events
 * this projection is about.
 */
export function replayCampaignSourceContracts(
  rows: readonly ICampaignSourcePrivateCarrier[],
): ICampaignSourceContractProjection {
  const facts: ICampaignSourcePrivateFacts[] = [];
  for (const row of rows) {
    const found = campaignSourcePrivateOf(row);
    if (found !== null) facts.push(found);
  }
  const first = facts[0];
  if (first === undefined) {
    throw new CampaignSourcePrivateReplayError(
      'no-private-payload',
      'The stream carries no journal-private source payload to replay',
    );
  }
  const parsed = JSON.parse(first.baseline.sourceRecordBody) as {
    readonly contractMarket?: ICampaignContractMarket;
  };
  const baselineMarket =
    rehydrateContractMarket(parsed.contractMarket) ?? EMPTY_MARKET;
  const last = facts[facts.length - 1] as ICampaignSourcePrivateFacts;
  return {
    baseline: first.baseline,
    baselineMarket,
    acceptedContracts: facts.map(function (fact) {
      return fact.acceptedContract;
    }),
    remainingMarket: last.remainingMarket,
  };
}
