import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  IGmTimeCascadeInterventionCommandPayload,
  IGmTimeCascadeInterventionConflictInput,
  IGmTimeCascadeInterventionState,
  IGmTimeCascadeProjectedEffect,
} from '@/types/interventions';

import { rehearseDays, type IDayRehearsal } from '@/lib/campaign/dayRehearsal';
import { findSystemById } from '@/lib/starmap/loadInnerSphereSeed';
import {
  buildStarmapTravelPreview,
  departForSystem,
} from '@/lib/starmap/starmapTravelPreview';

import type { CampaignAffectedFamily } from './GmCampaignAffectedFamilies';

import {
  CAMPAIGN_ROOT_FIELDS,
  declareAffectedFamilies,
} from './GmCampaignAffectedFamilies';
import { rosterChanges } from './GmTimeJumpEffects';

export interface IGmTimeCascadeProjectedEffectResult {
  readonly effect: IGmTimeCascadeProjectedEffect;
  readonly changedStateRefs: readonly string[];
  /**
   * The domains this correction affects, named from the closed
   * vocabulary (task 16.1). Derived from `changedStateRefs`, so the
   * two cannot disagree about what moved.
   */
  readonly affectedFamilies: readonly CampaignAffectedFamily[];
  readonly summary: string;
  readonly conflicts: readonly IGmTimeCascadeInterventionConflictInput[];
}

export interface IGmTimeCascadeProjectedEffectFailure {
  readonly effect?: undefined;
  readonly code: string;
  readonly reason: string;
  readonly affectedRefs?: readonly string[];
}

/**
 * A jump played on copies (rehearseDays): the ordinary days, after the
 * ordinary departure when it has a destination. `destinationSystemId` other
 * than where the company is costs the trip's fee and at least its days.
 */
export function buildGmTimeCascadeProjectedEffect(
  payload: IGmTimeCascadeInterventionCommandPayload,
  state: IGmTimeCascadeInterventionState,
  stores: ICampaignDayStores,
): IGmTimeCascadeProjectedEffectResult | IGmTimeCascadeProjectedEffectFailure {
  const { correction } = payload;
  if (correction.family !== 'time-advance') {
    return failure(
      'time-cascade-family-invalid',
      'Unsupported time cascade correction family.',
      [campaignRef(state.id)],
    );
  }

  if (!Number.isInteger(correction.days) || correction.days <= 0) {
    return failure(
      'time-cascade-days-invalid',
      'Time cascade requires a positive integer day count.',
      [campaignFieldRef(state.id, 'currentDate')],
    );
  }

  if (
    correction.baseUpdatedAt !== undefined &&
    correction.baseUpdatedAt !== state.updatedAt
  ) {
    return failure(
      'time-cascade-base-stale',
      'Time cascade preview was based on a stale campaign version.',
      [campaignRef(state.id), campaignFieldRef(state.id, 'updatedAt')],
    );
  }

  const currentDateIso = state.currentDate.toISOString();
  if (
    correction.baseCurrentDate !== undefined &&
    correction.baseCurrentDate !== currentDateIso
  ) {
    return failure(
      'time-cascade-date-stale',
      'Time cascade preview was based on a stale campaign date.',
      [campaignFieldRef(state.id, 'currentDate')],
    );
  }

  if (
    correction.destinationSystemId &&
    !findSystemById(correction.destinationSystemId)
  ) {
    return failure(
      'time-cascade-destination-unknown',
      `Destination system "${correction.destinationSystemId}" was not found.`,
      [campaignFieldRef(state.id, 'currentSystemId')],
    );
  }

  if (state.owedDayWork?.length) {
    return failure(
      'time-cascade-day-owed',
      'The campaign still owes the work of a day the host already advanced. Advance the day once to finish it, then jump.',
      [campaignFieldRef(state.id, 'owedDayWork')],
    );
  }

  const departed = depart(state, correction, stores);
  if ('code' in departed) return departed;
  let jump: IDayRehearsal;
  try {
    jump = rehearseDays(departed.campaign, correction.days, stores);
  } catch (error) {
    return failure(
      'time-cascade-day-failed',
      error instanceof Error ? error.message : String(error),
      [campaignRef(state.id)],
    );
  }
  const people = rosterChanges(state.id, jump.rosterBefore, jump.rosterAfter);
  const conflicts = normalizeConflicts(payload.conflicts);
  const changedStateRefs = uniqueRefs([
    ...computeChangedStateRefs(state, jump.campaign),
    ...people.map((effect) => effect.ref),
    ...conflicts.flatMap((conflict) => conflict.affectedRefs ?? []),
  ]);
  const summary =
    payload.publicSummary ??
    buildPublicSummary({
      days: correction.days,
      fromDate: state.currentDate.toISOString(),
      toDate: jump.campaign.currentDate.toISOString(),
      fromSystemId: state.currentSystemId,
      toSystemId: jump.campaign.currentSystemId,
    });

  return {
    affectedFamilies: declareAffectedFamilies(state.id, changedStateRefs),
    summary,
    changedStateRefs,
    conflicts,
    effect: {
      type: 'gm.campaign.time_cascade_applied',
      domain: 'time',
      family: 'time-advance',
      days: correction.days,
      destinationSystemId: correction.destinationSystemId,
      before: snapshotState(state),
      after: snapshotState(jump.campaign),
      afterCampaign: jump.campaign,
      daySummaries: jump.days.map((day, index) => ({
        dayIndex: index + 1,
        processedDate: day.date.toISOString(),
        resultingDate: day.campaign.currentDate.toISOString(),
        eventCount: day.events.length,
        eventTypes: uniqueRefs(day.events.map((event) => event.type)),
        processorsRun: day.processorsRun,
      })),
      generatedEvents: jump.days.flatMap((day) => day.events),
      changedStateRefs,
      externalEffects: people,
      publicSummary: summary,
    },
  };
}

function campaignRef(campaignId: string): string {
  return `campaign:${campaignId}`;
}

export function campaignFieldRef(campaignId: string, field: string): string {
  return `campaign:${campaignId}:${field}`;
}

/** `state` as it leaves for the jump's destination, or why it cannot. */
function depart(
  state: IGmTimeCascadeInterventionState,
  correction: IGmTimeCascadeInterventionCommandPayload['correction'],
  stores: ICampaignDayStores,
): { readonly campaign: ICampaign } | IGmTimeCascadeProjectedEffectFailure {
  const { destinationSystemId, generatedAt, days } = correction;
  if (!destinationSystemId) return { campaign: state };
  const trip = buildStarmapTravelPreview(state, destinationSystemId, stores, {
    generatedAt,
  });
  const refs = [campaignFieldRef(state.id, 'currentSystemId')];
  if (trip.status !== 'ready' || !trip.destinationSystem) {
    return failure(
      'time-cascade-trip-blocked',
      trip.reasons.map((reason) => reason.replace(/^[a-z-]+: /, '')).join(' '),
      refs,
    );
  }
  if (days < trip.elapsedDays) {
    return failure(
      'time-cascade-trip-longer',
      `The trip to ${trip.destinationSystem.name} takes ${trip.elapsedDays} days. Enter at least that many.`,
      refs,
    );
  }
  return { campaign: departForSystem(state, trip) };
}

function normalizeConflicts(
  conflicts: IGmTimeCascadeInterventionCommandPayload['conflicts'] | undefined,
): readonly IGmTimeCascadeInterventionConflictInput[] {
  return (conflicts ?? []).filter(
    (conflict) =>
      isNonEmptyString(conflict.code) && isNonEmptyString(conflict.message),
  );
}

function computeChangedStateRefs(
  before: IGmTimeCascadeInterventionState,
  after: ICampaign,
): readonly string[] {
  const refs = CAMPAIGN_ROOT_FIELDS.filter(
    (field) =>
      snapshotValue(readCampaignField(before, field)) !==
      snapshotValue(readCampaignField(after, field)),
  ).map((field) => campaignFieldRef(before.id, field));
  return uniqueRefs(refs);
}

function readCampaignField(
  campaign: ICampaignWithCommand,
  field: (typeof CAMPAIGN_ROOT_FIELDS)[number],
): unknown {
  return campaign[field];
}

function snapshotState(campaign: ICampaign): {
  readonly currentDate: string;
  readonly updatedAt: string;
  readonly currentSystemId?: string;
} {
  return {
    currentDate: campaign.currentDate.toISOString(),
    updatedAt: campaign.updatedAt,
    currentSystemId: campaign.currentSystemId,
  };
}

function snapshotValue(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => {
    if (entry instanceof Map) return Array.from(entry.entries());
    if (entry && typeof entry === 'object' && 'centsValue' in entry) {
      return (entry as { readonly centsValue: number }).centsValue;
    }
    return entry;
  });
}

function buildPublicSummary(input: {
  readonly days: number;
  readonly fromDate: string;
  readonly toDate: string;
  readonly fromSystemId?: string;
  readonly toSystemId?: string;
}): string {
  const dateSummary = `Campaign time advanced ${input.days} day${input.days === 1 ? '' : 's'} from ${input.fromDate.slice(0, 10)} to ${input.toDate.slice(0, 10)}.`;
  if (!input.toSystemId || input.fromSystemId === input.toSystemId) {
    return dateSummary;
  }
  return `${dateSummary} Campaign location changed from ${input.fromSystemId ?? 'terra'} to ${input.toSystemId}.`;
}

function failure(
  code: string,
  reason: string,
  affectedRefs: readonly string[],
): IGmTimeCascadeProjectedEffectFailure {
  return { code, reason, affectedRefs };
}

function uniqueRefs(refs: readonly string[]): readonly string[] {
  return Array.from(new Set(refs));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
