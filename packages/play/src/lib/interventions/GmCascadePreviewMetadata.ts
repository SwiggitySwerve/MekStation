import type {
  IGmCascadePreview,
  IInterventionLedgerPreview,
} from '@/types/interventions';

import { locationNames } from '@/lib/campaign/repair/repairLabels';
import { formatCBills } from '@/types/campaign/Money';

import { isRecord, readRecord, readString } from './gmInterventionHelpers';

export function buildPreviewMetadata(
  preview: IInterventionLedgerPreview,
  previewId: string,
): Pick<
  IGmCascadePreview,
  | 'previewId'
  | 'subjectIds'
  | 'beforeSummary'
  | 'afterSummary'
  | 'resultingStateSummary'
  | 'redactionPolicy'
> {
  const events = preview.projectedEvents ?? [];
  return {
    previewId: preview.previewId ?? previewId,
    subjectIds: preview.subjectIds ?? affectedStateRefs(preview),
    beforeSummary: preview.beforeSummary ?? firstSummary(events, 'before'),
    afterSummary: preview.afterSummary ?? firstSummary(events, 'after'),
    resultingStateSummary:
      preview.resultingStateSummary ??
      readString(preview.publicEffect, 'summary') ??
      preview.reason,
    redactionPolicy:
      preview.redactionPolicy ??
      (preview.privateMetadata ? 'gm-private-metadata' : 'public-effect-only'),
  };
}

export function affectedStateRefs(
  preview: IInterventionLedgerPreview,
): readonly string[] {
  return uniqueRefs([
    ...preview.targetRefs,
    ...readStrings(preview.publicEffect, 'changedStateRefs'),
    ...preview.conflicts.flatMap((conflict) => conflict.affectedRefs ?? []),
  ]);
}

function firstSummary(
  events: readonly unknown[],
  side: 'before' | 'after',
): string | undefined {
  for (const event of events) {
    const summary = summarizeEvent(event, side);
    if (summary) return summary;
  }
  return undefined;
}

function summarizeEvent(
  event: unknown,
  side: 'before' | 'after',
): string | undefined {
  if (!isRecord(event)) return undefined;
  const family = readString(event, 'family');
  const value = readRecord(event, side);

  switch (family) {
    case 'funds-transaction':
      return formatBalance(readNumber(value, 'balanceCents'));
    case 'repair-ticket':
      return summarizeTicket(readString(event, 'ticketId'), value);
    case 'salvage-allocation':
      return summarizeProcessed(readString(event, 'matchId'), value);
    case 'base-unit-state':
      return summarizeUnitState(readString(event, 'unitId'), value);
    case 'time-advance':
      return summarizeDate(readString(value, 'currentDate'));
    case 'unit-reload':
      return summarizeSessionUnit(readString(event, 'unitId'), value);
    default:
      return undefined;
  }
}

function summarizeTicket(
  ticketId: string | undefined,
  value: Record<string, unknown> | undefined,
): string | undefined {
  if (!ticketId) return undefined;
  if (!value) return 'No repair';
  const status = readString(value, 'status') ?? 'unknown';
  const remainingHours = readNumber(value, 'remainingHours');
  const suffix =
    remainingHours === undefined ? '' : `, ${remainingHours}h remaining`;
  return `Repair ${status.replaceAll('-', ' ')}${suffix}`;
}

function summarizeProcessed(
  matchId: string | undefined,
  value: Record<string, unknown> | undefined,
): string | undefined {
  if (!matchId) return undefined;
  if (!value) return 'No salvage';
  return readBoolean(value, 'processed')
    ? 'Salvage handled'
    : 'Salvage not handled yet';
}

function summarizeUnitState(
  unitId: string | undefined,
  value: Record<string, unknown> | undefined,
): string | undefined {
  if (!unitId) return undefined;
  const combatState = readRecord(value, 'combatState');
  const ready = readBoolean(combatState, 'combatReady');
  if (ready === undefined) return 'Unit checked';
  const said = ready ? 'Unit ready' : 'Unit not ready';
  // A unit can fight on without a side torso, so what is lost stands with it.
  const lost = readStrings(combatState, 'destroyedLocations');
  return lost.length > 0 ? `${said}, ${locationNames(lost)} destroyed` : said;
}

function summarizeSessionUnit(
  unitId: string | undefined,
  value: Record<string, unknown> | undefined,
): string | undefined {
  if (!unitId) return undefined;
  const sessionUnit = readRecord(value, 'sessionUnit');
  const name = readString(sessionUnit, 'name');
  return name ? `Unit ${unitId}: ${name}` : `Unit ${unitId}: source reloaded`;
}

function summarizeDate(value: string | undefined): string | undefined {
  return value ? `Campaign date ${value.slice(0, 10)}` : undefined;
}

function formatBalance(cents: number | undefined): string | undefined {
  if (cents === undefined) return undefined;
  return `Balance ${formatCBills(cents / 100)}`;
}

function readStrings(value: unknown, key: string): readonly string[] {
  const entry = isRecord(value) ? value[key] : undefined;
  return Array.isArray(entry)
    ? entry.filter((each): each is string => typeof each === 'string')
    : [];
}

function readNumber(value: unknown, key: string): number | undefined {
  if (!isRecord(value)) return undefined;
  const entry = value[key];
  return typeof entry === 'number' && Number.isFinite(entry)
    ? entry
    : undefined;
}

function readBoolean(value: unknown, key: string): boolean | undefined {
  if (!isRecord(value)) return undefined;
  const entry = value[key];
  return typeof entry === 'boolean' ? entry : undefined;
}

function uniqueRefs(refs: readonly string[]): readonly string[] {
  return Array.from(new Set(refs));
}
