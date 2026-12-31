/**
 * Paying XP and saving the campaign roster are separate writes. Keep the
 * purchase between them. A new page may ask for a receipt, never pay on its
 * own. The journal checks the pilot, campaign and exact terms of the sale.
 */
import type {
  Trained,
  TradeSkillRule,
} from '@/lib/campaign/personnel/tradeTraining';
import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';
import type { CommandSkill } from '@/lib/campaign/turnover/commandSkills';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import type {
  SerializedCampaign,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';

import { learnedSkills } from '@/lib/campaign/personnel/tradeSkills';
import { commandSkillTraining } from '@/lib/campaign/turnover/commandSkills';
import { jsonRequest } from '@/stores/pilotAnswers';
import {
  clientSafeStorage,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';
import { generateUUID, isValidUUID } from '@/utils/uuid';

import type { CampaignPersistenceStore } from './useCampaignPersistenceStore';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { whileOpen } from './campaignVisit';
import { useCampaignRosterStore } from './useCampaignRosterStore';

type Persistence = () => CampaignPersistenceStore;
export type TrainingTerms = CampaignSkillTerms & TradeSkillRule;

interface ITrainingRequests {
  'train-command-skill': {
    skill: CommandSkill;
    level: number;
    campaign: TrainingTerms;
  };
  'learn-trade': {
    trade: CampaignPersonnelRole;
    person: Trained;
    campaign: TrainingTerms;
  };
  'train-trade-skill': {
    skill: string;
    value: number;
    person: Trained;
    campaign: TrainingTerms;
  };
  'buy-edge': { edge: number; campaign: TrainingTerms };
}

export type Training = {
  [K in keyof ITrainingRequests]: {
    readonly route: K;
    readonly request: ITrainingRequests[K];
  };
}[keyof ITrainingRequests];

type Pending = Training & {
  readonly pilotId: string;
  readonly campaignId: string;
  readonly purchaseId: string;
  readonly instanceId: string | null;
};

const prefix = (id: string) => `mekstation:pilot-training:${id}:`;
const key = (record: Pending) => prefix(record.campaignId) + record.purchaseId;
const state = () => getCampaignStoreForRoster()?.getState();
const instance = () => state()?.cachedCampaignKey?.instanceId ?? null;

/** A browser copy can name a purchase to check. It cannot supply a roster patch. */
function pending(id: string): Pending[] {
  if (typeof window === 'undefined') return [];
  const records: Pending[] = [];
  const storage = window.localStorage;
  const startsWith = prefix(id);
  for (let index = 0, count = storage.length; index < count; index += 1) {
    const name = storage.key(index);
    if (!name?.startsWith(startsWith)) continue;
    try {
      const record = JSON.parse(
        clientSafeStorage.getItem(name) ?? 'null',
      ) as Pending | null;
      if (
        record?.campaignId === id &&
        record.instanceId === instance() &&
        typeof record.pilotId === 'string' &&
        isValidUUID(record.purchaseId) &&
        key(record) === name &&
        record.request &&
        typeof record.request === 'object' &&
        (record.route === 'train-command-skill' ||
          record.route === 'learn-trade' ||
          record.route === 'train-trade-skill' ||
          record.route === 'buy-edge')
      ) {
        records.push(record);
      }
    } catch {
      // A damaged browser entry must not prevent a campaign from opening.
    }
  }
  return records;
}

/** An explicit retry after a missing answer reuses the original purchase id. */
export function keepTraining(
  pilotId: string,
  { route, request }: Training,
): Pending | null {
  const campaignId = state()?.campaign?.id;
  if (!campaignId || typeof window === 'undefined') return null;
  try {
    const previous = pending(campaignId).find(
      (record) =>
        record.pilotId === pilotId &&
        record.route === route &&
        JSON.stringify(record.request) === JSON.stringify(request),
    );
    if (previous) return previous;
    const record = {
      route,
      request,
      campaignId,
      pilotId,
      purchaseId: generateUUID(),
      instanceId: instance(),
    } as Pending;
    clientSafeStorage.setItem(key(record), JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export const paymentRequest = ({
  request,
  campaignId,
  purchaseId,
}: Pending): object => ({ ...request, campaignId, purchaseId });

/** Another window may have stored the roster and cleared this purchase. */
const stillPending = (record: Pending) =>
  clientSafeStorage.getItem(key(record)) === JSON.stringify(record);

export function forgetTraining(record: Pending): void {
  try {
    if (stillPending(record)) clientSafeStorage.removeItem(key(record));
  } catch {
    // The grant is idempotent even when its receipt cannot be removed.
  }
}

/**
 * Apply the paid step only at its starting level. An earlier step can still
 * be missing after a lost save. Keep this receipt until that step returns.
 * If the roster already has this level or better, the receipt is settled.
 */
function gain(
  now: ICampaignRosterEntry | SerializedCampaignRosterEntry,
  { route, request }: Training,
): Partial<ICampaignRosterEntry> | 'waiting' | undefined {
  switch (route) {
    case 'train-command-skill': {
      const { skill, level, campaign } = request;
      const held = now[skill] ?? 0;
      if (held < level) return 'waiting';
      if (held > level) return;
      const next = commandSkillTraining(skill, now, campaign);
      return next && { [skill]: next.level };
    }
    case 'learn-trade': {
      const { trade, campaign } = request;
      if (now.trades?.includes(trade)) return;
      return {
        ...learnedSkills(now, trade, campaign),
        trades: [...(now.trades ?? []), trade],
        secondaryRole: now.secondaryRole ?? trade,
      };
    }
    case 'train-trade-skill': {
      const { skill, value } = request;
      const held = now.tradeSkills?.[skill];
      // Earlier campaigns can use the rating on the pilot record directly.
      // A trade with its own starting rating must first have it back.
      if (
        !Number.isInteger(value) ||
        (held === undefined &&
          request.person.tradeSkills?.[skill] !== undefined) ||
        (held !== undefined && held > value)
      )
        return 'waiting';
      if (held !== undefined && held < value) return;
      return { tradeSkills: { ...now.tradeSkills, [skill]: value - 1 } };
    }
    case 'buy-edge': {
      const held = now.edge ?? 0;
      if (held < request.edge) return 'waiting';
      if (held > request.edge) return;
      return { edge: request.edge + 1 };
    }
  }
}

function canGrant({ campaignId, pilotId, instanceId }: Pending): boolean {
  const open = state();
  const roster = useCampaignRosterStore.getState();
  return (
    open?.campaign?.id === campaignId &&
    instance() === instanceId &&
    open.campaign.coopSession?.mode !== 'guest' &&
    !open.dayAdvanceInFlight &&
    roster.campaignId === campaignId &&
    roster.pilots.some((p) => p.pilotId === pilotId)
  );
}

/** A queued save can write a different roster if another edit was rolled back. */
function showsTraining(
  saved: SerializedCampaign,
  record: Pending,
  training: Training,
): boolean {
  const roster = saved.body.rosterProjection;
  if (
    saved.campaignId !== record.campaignId ||
    (record.instanceId !== null && saved.instanceId !== record.instanceId) ||
    roster?.campaignId !== record.campaignId
  )
    return false;
  const entry = roster.pilots.find((one) => one.pilotId === record.pilotId);
  return !!entry && gain(entry, training) === undefined;
}

export async function grantTraining(
  record: Pending,
  persistence: Persistence,
  training: Training = record,
  loaded?: SerializedCampaign,
): Promise<'saved' | 'waiting' | undefined> {
  if (!canGrant(record) || !stillPending(record)) return;
  const { pilotId } = record;
  const roster = useCampaignRosterStore.getState();
  const entry = roster.pilots.find((one) => one.pilotId === pilotId);
  if (!entry) return;
  const patch = gain(entry, training);
  if (patch === 'waiting') return patch;
  if (patch)
    writeIfRoom(() => roster.applyPilotPatches(new Map([[pilotId, patch]])));

  // The browser can have written the roster just before it closed, before it
  // wrote its dirty marker. Only a row from the server proves the grant landed.
  if (!loaded || !showsTraining(loaded, record, training)) {
    const current = whileOpen();
    if (patch || !persistence().dirty) persistence().markDirty();
    const answer = await persistence().saveCampaign();
    if (
      !current() ||
      answer.status !== 'saved' ||
      !showsTraining(answer.record, record, training)
    )
      return;
  }
  forgetTraining(record);
  return 'saved';
}

interface IVerifiedTraining {
  readonly record: Pending;
  readonly training: Training;
}

async function recover(
  record: Pending,
  persistence: Persistence,
  loaded: SerializedCampaign,
  waiting: IVerifiedTraining[],
): Promise<void> {
  if (!canGrant(record)) return;
  const current = whileOpen();
  const response = await fetch(
    `/api/pilots/${encodeURIComponent(record.pilotId)}/${record.route}`,
    jsonRequest('POST', { receipt: paymentRequest(record) }),
  );
  if (!current() || !response.ok) return;
  const answer = await response.json();
  if (
    !current() ||
    !answer?.success ||
    answer.receipt !== record.purchaseId ||
    !answer.request
  )
    return;
  // Use only the fields the route validated and matched against its journal.
  const training = { route: record.route, request: answer.request } as Training;
  const ready: IVerifiedTraining[] = [{ record, training }];
  // A higher level can be confirmed first. Retry only verified receipts,
  // without holding up other grants for an unanswered request.
  while (current() && ready.length) {
    const next = ready.pop()!;
    const result = await grantTraining(
      next.record,
      persistence,
      next.training,
      loaded,
    );
    if (result === 'waiting') waiting.push(next);
    if (result === 'saved') ready.push(...waiting.splice(0));
  }
}

/** No receipt, no grant. A lost check can be retried on the next opening. */
export function recoverPilotTraining(
  id: string,
  persistence: Persistence,
  loaded: SerializedCampaign,
): void {
  try {
    const waiting: IVerifiedTraining[] = [];
    for (const record of pending(id))
      void recover(record, persistence, loaded, waiting).catch(() => undefined);
  } catch {
    // Opening a stored campaign still works where browser storage is blocked.
  }
}
