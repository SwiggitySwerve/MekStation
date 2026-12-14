/**
 * The ordinary encounter launch receipt: one `encounter_battle_openings`
 * row per accepted match, holding the exact first event and its digest.
 * The launch owner (`EncounterBattleOpening`) writes it in the encounter
 * transaction. That owner and the cutover link inventory judge a stored
 * row only through `checkStoredOpening`, so both apply the same digest,
 * identity, recorded-rules and campaign-binding checks.
 *
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type Database from 'better-sqlite3';

import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { hashState } from '@/utils/events/hashUtils';
import {
  isPublicHistoryFor,
  readBattleOpening,
} from '@/utils/gameplay/battleOpening';

export const ENCOUNTER_OPENINGS_TABLE = 'encounter_battle_openings';

/** One stored receipt, column for column. */
export interface IOpeningReceiptRow {
  readonly match_id: string;
  readonly encounter_id: string;
  readonly campaign_id: string;
  readonly opening: string;
  readonly digest: string;
}

/** Why a stored opening is refused, apart from its digest. */
export enum OpeningRefusal {
  /** The opening is not a JSON object. */
  Unparseable = 'unparseable',
  /** The event is not this row's match, encounter and campaign opening. */
  Identity = 'identity',
  /** `readBattleOpening` refuses the opening, or it records no rules. */
  Rules = 'rules',
  /** The recorded opening is not an ordinary launch of this campaign. */
  Binding = 'binding',
}

export interface IAcceptedOpening {
  readonly first: IGameEvent;
  readonly config: IGameConfig & { readonly houseRules: RecordedHouseRules };
}

export interface IStoredOpeningCheck {
  /** The stored digest is `hashState` of the parsed stored opening. */
  readonly digestMatches: boolean;
  readonly refusals: readonly OpeningRefusal[];
  /** Set only when the digest matches and nothing is refused. */
  readonly accepted: IAcceptedOpening | null;
}

export function hasOpeningReceipts(db: Database.Database): boolean {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(ENCOUNTER_OPENINGS_TABLE);
}

export function readOpeningReceipt(
  db: Database.Database,
  matchId: string,
): IOpeningReceiptRow | undefined {
  if (!hasOpeningReceipts(db)) return;
  return db
    .prepare(
      `SELECT match_id,encounter_id,campaign_id,opening,digest FROM ${ENCOUNTER_OPENINGS_TABLE} WHERE match_id=?`,
    )
    .get(matchId) as IOpeningReceiptRow | undefined;
}

/** A stored match retains its own opening after the original force is gone. */
export function hasOrdinaryBattle(
  db: Database.Database,
  encounterId: string,
): boolean {
  if (!hasOpeningReceipts(db)) return false;
  return !!db
    .prepare(`SELECT 1 FROM ${ENCOUNTER_OPENINGS_TABLE} WHERE encounter_id=?`)
    .get(encounterId);
}

/** Only inside the encounter transaction that links the match. */
export function saveOpeningReceipt(
  db: Database.Database,
  receipt: {
    readonly matchId: string;
    readonly encounterId: string;
    readonly campaignId: string;
    readonly first: IGameEvent;
  },
): void {
  if (!db.inTransaction)
    throw new Error('A battle opening needs the encounter transaction.');
  db.exec(`CREATE TABLE IF NOT EXISTS ${ENCOUNTER_OPENINGS_TABLE}(
  match_id TEXT PRIMARY KEY,encounter_id TEXT NOT NULL,campaign_id TEXT NOT NULL,
  opening TEXT NOT NULL,digest TEXT NOT NULL
 )`);
  db.prepare(
    `INSERT INTO ${ENCOUNTER_OPENINGS_TABLE}(match_id,encounter_id,campaign_id,opening,digest) VALUES(?,?,?,?,?)`,
  ).run(
    receipt.matchId,
    receipt.encounterId,
    receipt.campaignId,
    JSON.stringify(receipt.first),
    hashState(receipt.first),
  );
}

function parseOpening(text: string): IGameEvent | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as IGameEvent)
      : null;
  } catch {
    return null;
  }
}

/**
 * Judge one stored row without a database. Every refusal is listed, so a
 * report can name each defect; `accepted` needs all checks to pass.
 */
export function checkStoredOpening(
  row: IOpeningReceiptRow,
): IStoredOpeningCheck {
  const first = parseOpening(row.opening);
  if (!first)
    return {
      digestMatches: false,
      refusals: [OpeningRefusal.Unparseable],
      accepted: null,
    };
  const digestMatches = hashState(first) === row.digest;
  const refusals: OpeningRefusal[] = [];
  const raw = (first.payload as Partial<IGameCreatedPayload> | undefined)
    ?.config;
  const identity =
    first.type === GameEventType.GameCreated &&
    first.gameId === row.match_id &&
    raw?.encounterId === row.encounter_id &&
    raw?.campaignId === row.campaign_id;
  if (!identity) refusals.push(OpeningRefusal.Identity);
  let config: IGameConfig | undefined;
  try {
    config = readBattleOpening(first.payload as IGameCreatedPayload).config;
  } catch {
    config = undefined;
  }
  const houseRules = config?.houseRules;
  if (!config || !houseRules) refusals.push(OpeningRefusal.Rules);
  else if (
    identity &&
    !isPublicHistoryFor(row.match_id, [first], {
      campaignId: row.campaign_id,
      houseRules,
    })
  )
    refusals.push(OpeningRefusal.Binding);
  return {
    digestMatches,
    refusals,
    accepted:
      digestMatches && refusals.length === 0 && config && houseRules
        ? { first, config: { ...config, houseRules } }
        : null,
  };
}
