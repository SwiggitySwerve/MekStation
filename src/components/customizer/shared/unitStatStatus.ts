/**
 * Unit readout states
 *
 * Presentation states for the customizer's budget readouts (weight, slots,
 * heat, armor) and the notes derived from them. Every surface that colors
 * these readouts reads its state and color from here so the thresholds and
 * the readout hue stay in one place.
 *
 * Running hot is legal but worth fixing, so heat above dissipation is a
 * warning, never an error. A readout in that legal-but-high state shows its
 * value and bar in the warning hue, the same color the build status, the
 * panel and the Overview readiness rows use for that warning, so one
 * condition never reads as two severities. Red stays reserved for errors.
 * The hues themselves belong to the severity vocabulary (`BuildStatusLabel`).
 * This is a presentation tier only; the validator does not report it.
 */

import type { IHeatGeneration } from '@/services/construction/CalculationService';

import { formatTons } from '@/utils/formatting';
import { tonnageDifference } from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { ValidationNote } from './buildStatusSummary';

import {
  BUILD_STATUS_KIND_FILL_COLOR,
  BUILD_STATUS_KIND_TEXT_CLASS,
} from './BuildStatusLabel';
import { COOLING_CARD_ID } from './tabIssueTargets';
import { overweightHeading } from './validationMessageFormatting';

/** Readout state: in budget, legal but high (a warning), or over its cap. */
export type StatStatus = 'normal' | 'warning' | 'error';

/** Text color for a readout value by state. */
export const STAT_STATUS_TEXT_CLASS: Record<StatStatus, string> = {
  normal: 'text-text-theme-primary',
  warning: BUILD_STATUS_KIND_TEXT_CLASS.warning,
  error: BUILD_STATUS_KIND_TEXT_CLASS.error,
};

/**
 * Fill-bar colors by state; normal keeps the neutral bar. Inline values win
 * over module CSS, so the bar always matches its value's text color.
 */
export const STAT_STATUS_FILL_COLOR: Record<StatStatus, string | undefined> = {
  normal: undefined,
  warning: BUILD_STATUS_KIND_FILL_COLOR.warning,
  error: BUILD_STATUS_KIND_FILL_COLOR.error,
};

/**
 * Using the full tonnage is normal; only exceeding it at MekStation's
 * 0.01 t precision boundary is a problem (local contract). Negative used
 * mass or non-positive/non-finite design capacity fails closed as an error.
 */
export function getWeightReadout(
  used: number,
  max: number,
): { status: StatStatus; title?: string } {
  if (!isValidWeight(used) || !Number.isFinite(max) || max <= 0) {
    return { status: 'error' };
  }
  const excess = tonnageDifference(used, max);
  return excess <= 0
    ? { status: 'normal' }
    : { status: 'error', title: overweightHeading(formatTons(excess)) };
}

export function getWeightStatus(used: number, max: number): StatStatus {
  return getWeightReadout(used, max).status;
}

/** Used beyond the maximum (slots, armor) is an error; anything else is in budget. */
export function getCapacityStatus(used: number, max: number): StatStatus {
  return used > max ? 'error' : 'normal';
}

/** Slot budget figures behind the Slots readout. */
export interface ISlotFill {
  /** Slots the build needs: system slots plus every mounted item's slots. */
  readonly used: number;
  readonly total: number;
  /** Slots actually filled; defaults to `used` when nothing is pending. */
  readonly placed?: number;
  /** Slots needed by mounted items that are not placed yet. */
  readonly pendingSlots?: number;
  /** Mounted items that are not placed yet. */
  readonly unplacedItems?: number;
}

/**
 * Slots readout state: only over capacity is a problem. Slots reserved by
 * unplaced items are not a second issue: the unplaced items are the warning
 * (Unplaced equipment in the build status), so the budget itself stays
 * neutral and one condition is never counted twice.
 */
export function getSlotFillStatus(fill: ISlotFill): StatStatus {
  return getCapacityStatus(fill.used, fill.total);
}

/** The slots figure of every readout: placed slots; over capacity the full demand. */
export function getSlotsShown(fill: ISlotFill): number {
  return getSlotFillStatus(fill) === 'error'
    ? fill.used
    : (fill.placed ?? fill.used);
}

/**
 * Slots filled by placed items, not the slots reserved by unplaced ones, so
 * the figure matches what a tabletop player would count on the sheet. The
 * item count is added to the header tooltip only (`withItems`); the readiness
 * row leaves it to the Unplaced equipment row beside it.
 */
export function describeSlotFill(fill: ISlotFill, withItems = true): string {
  const pending = fill.pendingSlots ?? 0;
  const placed = fill.placed ?? fill.used;
  if (pending <= 0) {
    return `${placed} of ${fill.total} slots filled, ${fill.total - placed} free.`;
  }
  const items = fill.unplacedItems ?? 0;
  const itemNote =
    withItems && items > 0
      ? ` (${items} unplaced item${items === 1 ? '' : 's'})`
      : '';
  return `${placed} of ${fill.total} slots filled \u00b7 ${pending} pending${itemNote}.`;
}

/** Shown in place of a figure that needs equipment data the editor doesn't have. */
export const EQUIPMENT_DATA_UNAVAILABLE_TEXT = 'Unavailable';

/** What every BV readout shows; the one place that decides "unavailable". */
export interface BattleValueReadout {
  readonly text: string;
  readonly status: StatStatus;
  /** Short reason when BV is unavailable because equipment data is. */
  readonly unavailableReason?: string;
  /** Tooltip text when unavailable: the load error, else the short reason. */
  readonly detail?: string;
}

export function getBattleValueReadout(
  battleValue: number | undefined,
  equipmentDataUnavailable: boolean | undefined,
  equipmentDataError?: string,
): BattleValueReadout {
  if (battleValue !== undefined) {
    return { text: battleValue.toLocaleString(), status: 'normal' };
  }
  if (!equipmentDataUnavailable) return { text: '-', status: 'normal' };
  return {
    text: EQUIPMENT_DATA_UNAVAILABLE_TEXT,
    status: 'warning',
    unavailableReason: getEquipmentDataUnavailableReason(equipmentDataError),
    detail: getEquipmentDataUnavailableDetail(equipmentDataError),
  };
}

/** A load error means the load failed; no error means it has not finished. */
export function equipmentDataLoadFailed(
  equipmentDataError: string | undefined,
): equipmentDataError is string {
  return Boolean(equipmentDataError);
}

/** Why a figure that needs equipment data is missing: a failed load or not loaded yet. */
export function getEquipmentDataUnavailableReason(
  equipmentDataError: string | undefined,
): string {
  return equipmentDataLoadFailed(equipmentDataError)
    ? "Can't load equipment data"
    : 'Equipment data unavailable';
}

/** The longer explanation (tooltips, a blocked save): the load error itself, else the short reason. */
export function getEquipmentDataUnavailableDetail(
  equipmentDataError: string | undefined,
): string {
  return equipmentDataLoadFailed(equipmentDataError)
    ? equipmentDataError
    : getEquipmentDataUnavailableReason(equipmentDataError);
}

/** What every heat-generated readout shows; the one place that decides "unavailable". */
export interface HeatReadout {
  readonly text: string;
  readonly status: StatStatus;
  /** Short reason when heat is unavailable because equipment data is. */
  readonly unavailableReason?: string;
  /** Tooltip text when unavailable: the load error, else the short reason. */
  readonly detail?: string;
}

/** Heat generated is undefined exactly when the heat profile needs equipment data it can't get. */
export function getHeatReadout(
  generated: number | undefined,
  dissipation: number,
  equipmentDataError?: string,
): HeatReadout {
  const status = getHeatStatus(generated, dissipation);
  if (generated !== undefined) return { text: String(generated), status };
  return {
    text: EQUIPMENT_DATA_UNAVAILABLE_TEXT,
    status,
    unavailableReason: getEquipmentDataUnavailableReason(equipmentDataError),
    detail: getEquipmentDataUnavailableDetail(equipmentDataError),
  };
}

/** Heat generated at full fire beyond dissipation; zero when in budget or unavailable. */
function getHeatExcess(
  generated: number | undefined,
  dissipation: number,
): number {
  if (generated === undefined) return 0;
  return Math.max(0, generated - dissipation);
}

function getHeatStatus(
  generated: number | undefined,
  dissipation: number,
): StatStatus {
  if (generated === undefined) return 'warning';
  return getHeatExcess(generated, dissipation) > 0 ? 'warning' : 'normal';
}

/** Share of a budget in use, clamped to 0..1 for fill bars. */
export function getBudgetFill(used: number, max: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(max)) return 0;
  if (!(max > 0)) return used > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, used / max));
}

/**
 * Present the subtotals supplied by the heat calculation owner. Each number
 * names its source ("31 from weapons + 2 from running") so the weapon figure
 * never reads as a weapon count. The one formatter behind the Overview tile,
 * the header tooltip and the running-hot message.
 */
export function describeHeatSources(generation: IHeatGeneration): string {
  return `${generation.alphaStrikeHeat} from weapons + ${generation.movementHeat} from ${generation.movementMode}`;
}

/** What the generated and dissipated heat numbers include. */
function describeHeatBalance(
  generated: number,
  dissipation: number,
  generation?: IHeatGeneration,
): string {
  const sources = generation ? ` (${describeHeatSources(generation)})` : '';
  return `${generated} heat at full fire${sources} / ${dissipation} dissipation`;
}

/** Plain-language explanation of running hot, shared by tooltip and panel. */
function describeHeatExcess(excess: number): string {
  return `${excess} over: legal; add heat sinks to run cool.`;
}

/** Full heat explanation for the readout's tooltip and accessible name. */
export function describeHeat(
  generated: number | undefined,
  dissipation: number,
  generation?: IHeatGeneration,
  equipmentDataError?: string,
): string {
  if (generated === undefined) {
    return `Heat unavailable: ${getEquipmentDataUnavailableDetail(equipmentDataError)}`;
  }
  const excess = getHeatExcess(generated, dissipation);
  const balance = `${describeHeatBalance(generated, dissipation, generation)}.`;
  return excess > 0 ? `${balance} ${describeHeatExcess(excess)}` : balance;
}

/**
 * Build-status warning for running hot. It restates the heat readout already
 * shown and points to the heat sinks; it is not a validation result.
 */
export function getHeatNote(
  generated: number | undefined,
  dissipation: number,
  generation?: IHeatGeneration,
): ValidationNote | null {
  if (generated === undefined) return null;
  const excess = getHeatExcess(generated, dissipation);
  if (excess === 0) return null;
  return {
    id: 'heat-over-dissipation',
    label: 'Runs Hot',
    amount: `+${excess}`,
    heading: `Runs ${excess} heat over dissipation`,
    breakdown: {
      label: 'Heat breakdown',
      figures: `${generated} heat, ${dissipation} dissipation`,
    },
    message: `Heat ${generated} at full fire${generation ? ` (${describeHeatSources(generation)})` : ''} vs ${dissipation} dissipation: ${excess} over.`,
    suggestion:
      'Legal; add heat sinks in Structure to run cool, or fire fewer weapons each turn.',
    action: 'add heat sinks in Cooling',
    actionTarget: { text: 'Cooling', id: COOLING_CARD_ID },
    tabId: 'structure',
  };
}

/**
 * Readout warnings the build status lists with the rule warnings. Every
 * status surface takes them from here.
 */
export function getStatusNotes(
  heatGenerated: number | undefined,
  heatDissipation: number,
  generation?: IHeatGeneration,
): ValidationNote[] {
  const heatNote = getHeatNote(heatGenerated, heatDissipation, generation);
  return heatNote ? [heatNote] : [];
}
