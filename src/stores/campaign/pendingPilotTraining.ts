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
  /** A new campaign can reuse the id of a failed creation, but not its root force. */
  readonly rootForceId: string;
  readonly purchaseId: string;
  readonly instanceId: string | null;
};

const prefix = (id: string) => `mekstation:pilot-training:${id}:`;
const key = (record: Pending) => prefix(record.campaignId) + record.purchaseId;
const state = () => getCampaignStoreForRoster()?.getState();
const instance = () => state()?.cachedCampaignKey?.instanceId ?? null;

/** A browser copy can name a purchase to check. It cannot supply a roster patch. */
function pending(
  id: string,
  rootForceId: string,
  instanceId: string | null,
): Pending[] {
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
        record.rootForceId === rootForceId &&
        (record.instanceId === instanceId || record.instanceId === null) &&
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
  const campaign = state()?.campaign;
  if (!campaign || typeof window === 'undefined') return null;
  const { id: campaignId, rootForceId } = campaign;
  const instanceId = instance();
  try {
    const previous = pending(campaignId, rootForceId, instanceId).find(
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
      rootForceId,
      pilotId,
      purchaseId: generateUUID(),
      instanceId,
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
  rootForceId,
  purchaseId,
}: Pending): object => ({ ...request, campaignId, rootForceId, purchaseId });

/** Another window may have stored the roster and cleared this purchase. */
const stillPending = (record: Pending) =>
  clientSafeStorage.getItem(key(record)) === JSON.stringify(record);

/** The first save may have assigned this purchase a host while its answer was out. */
function onCurrentHost(record: Pending): Pending {
  return record.instanceId === null
    ? { ...record, instanceId: instance() }
    : record;
}

export function forgetTraining(record: Pending): void {
  try {
    if (stillPending(onCurrentHost(record)))
      clientSafeStorage.removeItem(key(record));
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

function canGrant({
  campaignId,
  rootForceId,
  pilotId,
  instanceId,
}: Pending): boolean {
  const open = state();
  const roster = useCampaignRosterStore.getState();
  return (
    open?.campaign?.id === campaignId &&
    open.campaign.rootForceId === rootForceId &&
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
    saved.body.rootForceId !== record.rootForceId ||
    (record.instanceId !== null && saved.instanceId !== record.instanceId) ||
    roster?.campaignId !== record.campaignId
  )
    return false;
  const entry = roster.pilots.find((one) => one.pilotId === record.pilotId);
  return !!entry && gain(entry, training) === undefined;
}

interface IVerifiedTraining {
  readonly record: Pending;
  readonly training: Training;
}

/** A host's explicit save will confirm these verified grants. */
const deferred = new Map<string, IVerifiedTraining>();

function assignHost(record: Pending, instanceId: string): Pending {
  const assigned = { ...record, instanceId };
  if (stillPending(record))
    clientSafeStorage.setItem(key(record), JSON.stringify(assigned));
  return assigned;
}

/** Acknowledged creation or adoption assigns pending purchases their host. */
export function noteTrainingSaved(
  saved: SerializedCampaign,
  first: boolean,
): void {
  try {
    if (first) {
      for (const record of pending(
        saved.campaignId,
        saved.body.rootForceId,
        null,
      )) {
        assignHost(record, saved.instanceId);
      }
    }
    for (const [id, { record, training }] of deferred) {
      if (showsTraining(saved, record, training)) {
        forgetTraining(record);
        deferred.delete(id);
      }
    }
  } catch {
    // Unavailable browser storage cannot undo a confirmed server save.
  }
}

async function checkReceipt(
  record: Pending,
  current: () => boolean,
): Promise<Training | undefined> {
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
  return { route: record.route, request: answer.request } as Training;
}

export async function grantTraining(
  purchase: Pending,
  persistence: Persistence,
  training: Training = purchase,
  loaded?: SerializedCampaign,
): Promise<'applied' | 'waiting' | undefined> {
  const record = onCurrentHost(purchase);
  if (!canGrant(record)) return;
  if (purchase.instanceId === null && record.instanceId !== null) {
    if (!stillPending(record) && !stillPending(purchase)) return;
    // A late original answer alone cannot prove the campaign's first server
    // is the one that charged us.
    const current = whileOpen();
    const confirmed = await checkReceipt(record, current);
    if (!confirmed || !current() || !canGrant(record)) return;
    assignHost(purchase, record.instanceId);
    training = confirmed;
  }
  if (!stillPending(record)) return;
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
    const waitForHost =
      loaded &&
      persistence().dirty &&
      state()?.campaign?.coopSession?.mode === 'host';
    if (patch || !persistence().dirty) persistence().markDirty();
    if (waitForHost) {
      // A campaign PUT would also commit the host's interrupted edits.
      deferred.set(record.purchaseId, { record, training });
      return 'applied';
    }
    const answer = await persistence().saveCampaign();
    if (
      !current() ||
      answer.status !== 'saved' ||
      !showsTraining(answer.record, record, training)
    )
      return;
  }
  forgetTraining(record);
  return 'applied';
}

async function recover(
  record: Pending,
  persistence: Persistence,
  loaded: SerializedCampaign,
  waiting: IVerifiedTraining[],
): Promise<void> {
  if (!canGrant(onCurrentHost(record))) return;
  const current = whileOpen();
  const training = await checkReceipt(record, current);
  if (!training || !current()) return;
  // The first save and the payment may both have lost their answers. Only
  // the server whose journal confirms the sale can take an unassigned marker.
  const confirmed =
    record.instanceId === null ? assignHost(record, loaded.instanceId) : record;
  const ready: IVerifiedTraining[] = [{ record: confirmed, training }];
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
    if (result === 'applied') ready.push(...waiting.splice(0));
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
    for (const record of pending(
      id,
      loaded.body.rootForceId,
      loaded.instanceId,
    ))
      void recover(record, persistence, loaded, waiting).catch(() => undefined);
  } catch {
    // Opening a stored campaign still works where browser storage is blocked.
  }
}
