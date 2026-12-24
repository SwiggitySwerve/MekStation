import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

export function isReplayBvTotal(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function replayTurnCount(events: readonly IGameEvent[]): number {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = itemAt(events, i);
    const turns = record(event.payload)?.turns;
    if (
      event.type === 'game_ended' &&
      typeof turns === 'number' &&
      Number.isInteger(turns) &&
      turns >= 0
    )
      return turns;
  }
  let maxTurn = 0;
  let starts = 0;
  for (const event of events) {
    if (event.type === 'turn_started') starts++;
    if (Number.isInteger(event.turn) && event.turn >= 0)
      maxTurn = Math.max(maxTurn, event.turn);
  }
  return Math.max(maxTurn, starts);
}

export function replayBvTotal(
  gameCreated: IGameEvent | null | undefined,
): number | undefined {
  const payload = record(gameCreated?.payload);
  const storedTotal = record(payload?.quickMeta)?.bvTotal;
  if (isReplayBvTotal(storedTotal)) return storedTotal;
  if (!Array.isArray(payload?.units)) return undefined;
  let total = 0;
  let found = false;
  for (const unit of payload.units) {
    const bv = record(unit)?.bv;
    if (isReplayBvTotal(bv)) {
      total += bv;
      found = true;
    }
  }
  return found ? total : undefined;
}

/**
 * The campaign a published opening belongs to. The publication gate
 * (`isPublicHistoryFor`) accepts an opening that records house rules only when
 * its campaignId is the one in the server's stored launch receipt. It does not
 * check an opening without house rules, so that campaignId is ignored.
 */
export function replayCampaignLink(
  gameCreated: IGameEvent | null | undefined,
): { readonly campaignId: string } | undefined {
  const config = record(record(gameCreated?.payload)?.config);
  const campaignId = config?.campaignId;
  return config?.houseRules && typeof campaignId === 'string' && campaignId
    ? { campaignId }
    : undefined;
}

/** Record a known total without changing the replay's source identity. */
export function stampReplayBvTotal(
  event: IGameEvent,
  bvTotal: number | undefined,
): IGameEvent {
  if (event.type !== 'game_created' || !isReplayBvTotal(bvTotal)) return event;
  const payload = event.payload as IGameCreatedPayload;
  return {
    ...event,
    payload: {
      ...payload,
      quickMeta: { ...record(payload?.quickMeta), bvTotal },
    },
  };
}
