/**
 * The game master sets a unit's armor, structure, ammunition and readiness
 * between battles. The values stay within the unit's design, a location at
 * zero structure is destroyed with what hangs on it, and the open repairs of
 * every changed place are worked out again. Destroyed equipment and critical
 * hits stay as they are. Rules: repair/RULES.md.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { IGmCampaignUnitConditionCorrection } from '@/types/interventions';

import { frameLost } from '@/lib/finances/beyondRepair';
import {
  isRearCombatLocation,
  torsoStructureMirror,
} from '@/types/gameplay/CombatLocationHelpers';
import { MEK_AIMED_LOCATIONS } from '@/types/gameplay/CombatLocationTypes';
import { getArmForSideTorso } from '@/utils/gameplay/torsoLoss';

import { isUnitInBattle } from '../battleUnitManifest';
import { returnRepairedWreck } from './beyondRepair';
import { ammoBinTitle } from './partDisplayName';
import { repairWorkLabel, unitLocationDisplayLabel } from './repairLabels';
import { buildTicketsFromUnitState } from './repairQueueBuilder';
import { isActiveRepairTicket } from './repairTicketLifecycle';

/** Each kind of value: where the condition holds it and its full amount. */
const VALUES = {
  armor: ['currentArmorPerLocation', 'maxArmorPerLocation'],
  structure: ['currentStructurePerLocation', 'maxStructurePerLocation'],
  ammo: ['ammoRemaining', 'maxAmmoPerBin'],
} as const;

export type UnitConditionKind = keyof typeof VALUES;
export const UNIT_CONDITION_KINDS = ['armor', 'structure', 'ammo'] as const;

/** One place or ammunition bin, as it is and as the design has it. */
export interface IUnitConditionValue {
  readonly kind: UnitConditionKind;
  readonly key: string;
  readonly label: string;
  readonly now: number;
  readonly full: number;
}

export interface IUnitConditionChange {
  readonly label: string;
  readonly from: number;
  readonly to: number;
}

/** A repair before and after the correction; without `before` it is new. */
interface ICorrectedRepair {
  readonly before?: IRepairTicket;
  readonly after: IRepairTicket;
}

export type UnitConditionResult =
  | {
      readonly before: IUnitCombatState;
      readonly state: IUnitCombatState;
      readonly repairs: readonly ICorrectedRepair[];
    }
  | { readonly refusal: string };

/** "Left Arm Armor", "Center Torso Structure" or "SRM 4 Ammo, Left Torso". */
function valueLabel(kind: UnitConditionKind, key: string): string {
  if (kind === 'ammo') return ammoBinTitle(key) ?? `Ammunition ${key}`;
  const place = unitLocationDisplayLabel(key);
  return `${place} ${kind === 'armor' ? 'Armor' : 'Structure'}`;
}

/** A 'Mech's places as a player reads them; others stay as they are saved. */
function placeRank(key: string): number {
  const rear = isRearCombatLocation(key);
  const place = rear ? torsoStructureMirror(key) : key;
  return (
    MEK_AIMED_LOCATIONS.findIndex((each) => each === place) * 2 + Number(rear)
  );
}

/** Everything the design gives a full amount for; a missing value is full. */
export function unitConditionValues(
  state: IUnitCombatState,
  maxState: IUnitMaxState | undefined,
): readonly IUnitConditionValue[] {
  if (!maxState) return [];
  return UNIT_CONDITION_KINDS.flatMap((kind) => {
    const [current, max] = VALUES[kind];
    const all = Object.entries(maxState[max]);
    if (kind !== 'ammo') all.sort(([a], [b]) => placeRank(a) - placeRank(b));
    return all.map(([key, full]) => ({
      kind,
      key,
      label: valueLabel(kind, key),
      now: state[current][key] ?? full,
      full,
    }));
  });
}

/** What differs between two conditions of one unit; a missing value is full. */
export function unitConditionChanges(
  before: IUnitCombatState,
  after: IUnitCombatState,
  maxState: IUnitMaxState | undefined,
): readonly IUnitConditionChange[] {
  return UNIT_CONDITION_KINDS.flatMap((kind) => {
    const [current, max] = VALUES[kind];
    return Object.entries(after[current]).flatMap(([key, to]) => {
      const from = before[current][key] ?? maxState?.[max][key];
      return from === undefined || from === to
        ? []
        : [{ label: valueLabel(kind, key), from, to }];
    });
  });
}

/** The log's line for the unit; it names the first three changes. */
export function unitConditionSummary(
  before: IUnitCombatState,
  after: IUnitCombatState,
  maxState: IUnitMaxState | undefined,
): string {
  const changes = unitConditionChanges(before, after, maxState).map(
    ({ label, from, to }) => `${label} ${from} to ${to}`,
  );
  if (changes.length === 0) return `${after.unitId} set ready by the GM.`;
  if (after.combatReady && !before.combatReady) changes.unshift('set ready');
  const more = changes.length > 3 ? ` and ${changes.length - 3} more` : '';
  return `${after.unitId} corrected by the GM: ${changes.slice(0, 3).join('; ')}${more}.`;
}

/** The log's line for a repair that changed with its unit. */
export function correctedRepairSummary(
  before: IRepairTicket | undefined,
  after: IRepairTicket,
): string {
  const { ammoBinId, componentName, location, status, unitId } = after;
  const work = [
    repairWorkLabel(after),
    componentName,
    location && unitLocationDisplayLabel(location),
    ammoBinId && ammoBinTitle(ammoBinId),
  ]
    .filter(Boolean)
    .join(' - ');
  const done = !before
    ? 'added'
    : status === 'cancelled'
      ? 'cancelled'
      : 'changed';
  return `Repair of ${unitId} - ${work} ${done} by the GM.`;
}

/** The unit after the correction with its repairs, or why it is refused. */
export function correctUnitCondition(
  campaign: Pick<
    ICampaign,
    | 'battleUnitManifests'
    | 'currentDate'
    | 'repairQueue'
    | 'unitCombatStates'
    | 'unitMaxStates'
  >,
  correction: IGmCampaignUnitConditionCorrection,
): UnitConditionResult {
  const { unitId, setReady } = correction;
  const saved = campaign.unitCombatStates[unitId];
  if (!saved) return { refusal: 'This unit has no recorded condition.' };
  if (isUnitInBattle(campaign, unitId))
    return {
      refusal:
        'This unit is in a battle that is not settled yet. Correct it there, or after it.',
    };
  const maxState = campaign.unitMaxStates?.[unitId];
  const values = unitConditionValues(saved, maxState);
  const asked = UNIT_CONDITION_KINDS.flatMap((kind) =>
    Object.entries(correction[kind] ?? {}).map(([key, to]) => ({
      kind,
      key,
      to,
      value: values.find((each) => each.kind === kind && each.key === key),
    })),
  );
  if (asked.length > 0 && !maxState)
    return {
      refusal:
        'The full values of this unit are not known, so only its readiness can be set.',
    };
  for (const { kind, key, to, value } of asked) {
    if (!value)
      return { refusal: `This unit has no ${valueLabel(kind, key)}.` };
    if (!Number.isInteger(to) || to < 0 || to > value.full)
      return {
        refusal: `${value.label} takes a whole number from 0 to ${value.full}.`,
      };
  }
  const changed = asked.filter(({ value, to }) => value && to !== value.now);
  if (changed.length === 0 && (!setReady || saved.combatReady))
    return { refusal: 'Change a value first.' };

  const before = withAllValues(saved, values);
  const next = withChanges(before, changed);
  const refusal = brokenPlace(next, changed);
  if (refusal) return { refusal };
  const lost = frameLost(next);
  if (lost && setReady)
    return { refusal: 'A unit whose frame is destroyed cannot be ready.' };
  const at = campaign.currentDate.toISOString();
  const state: IUnitCombatState = {
    ...(setReady
      ? madeReady(next)
      : lost
        ? { ...next, combatReady: false }
        : returnRepairedWreck(next, maxState)),
    lastUpdated: at,
  };
  return {
    before: saved,
    state,
    repairs: maxState
      ? repairsAfter(campaign.repairQueue ?? [], before, state, maxState, at)
      : [],
  };
}

/** The condition with the design's amount written where none is recorded. */
function withAllValues(
  state: IUnitCombatState,
  values: readonly IUnitConditionValue[],
): IUnitCombatState {
  const all = (kind: UnitConditionKind) => ({
    ...state[VALUES[kind][0]],
    ...Object.fromEntries(
      values.filter((v) => v.kind === kind).map(({ key, now }) => [key, now]),
    ),
  });
  return {
    ...state,
    currentArmorPerLocation: all('armor'),
    currentStructurePerLocation: all('structure'),
    ammoRemaining: all('ammo'),
  };
}

interface IAskedValue {
  readonly kind: UnitConditionKind;
  readonly key: string;
  readonly to: number;
}

function withChanges(
  before: IUnitCombatState,
  changed: readonly IAskedValue[],
): IUnitCombatState {
  const armor = { ...before.currentArmorPerLocation };
  const structure = { ...before.currentStructurePerLocation };
  const ammo = { ...before.ammoRemaining };
  const held = { armor, structure, ammo };
  for (const { kind, key, to } of changed) held[kind][key] = to;

  // As in a battle: a location goes with the armor of both sides, a side
  // torso with its arm (torsoLoss.ts).
  const gone = new Set<string>();
  const destroy = (place: string): void => {
    gone.add(place);
    for (const side of [place, torsoStructureMirror(place)])
      if (side && side in armor) armor[side] = 0;
    if (place in structure) structure[place] = 0;
    const arm = getArmForSideTorso(place);
    if (arm && arm in structure) destroy(arm);
  };
  const rebuilt = new Set<string>();
  for (const { kind, key, to } of changed) {
    if (kind !== 'structure') continue;
    if (to === 0) destroy(key);
    else [key, torsoStructureMirror(key)].forEach((p) => p && rebuilt.add(p));
  }
  return {
    ...before,
    currentArmorPerLocation: armor,
    currentStructurePerLocation: structure,
    ammoRemaining: ammo,
    destroyedLocations: Array.from(
      new Set([
        ...before.destroyedLocations.filter((place) => !rebuilt.has(place)),
        ...Array.from(gone),
      ]),
    ),
  };
}

/** Why a value asked for cannot stand where a location is destroyed. */
function brokenPlace(
  next: IUnitCombatState,
  changed: readonly IAskedValue[],
): string | undefined {
  const structure = next.currentStructurePerLocation;
  for (const { kind, key, to } of changed) {
    if (kind === 'ammo' || to === 0) continue;
    const place = isRearCombatLocation(key) ? torsoStructureMirror(key)! : key;
    const torso = Object.keys(structure).find(
      (at) => getArmForSideTorso(at) === place && structure[at] === 0,
    );
    if (torso)
      return `${unitLocationDisplayLabel(place)} is lost with ${unitLocationDisplayLabel(torso)}. Give that location structure as well.`;
    if (kind === 'armor' && structure[place] === 0)
      return `${unitLocationDisplayLabel(place)} is destroyed and holds no armor. Give it structure as well.`;
  }
  return undefined;
}

/** Ready to fight, and no longer a wreck, on a field or in the workshop. */
function madeReady(state: IUnitCombatState): IUnitCombatState {
  const { wreckRecovered: _, leftOnField: __, ...rest } = state;
  return { ...rest, combatReady: true };
}

/**
 * The repairs of each changed place: an open one takes over what is missing
 * now and keeps the hours already worked, further ones are cancelled, and a
 * place without one gets a new one. A unit whose frame is lost has none.
 */
function repairsAfter(
  queue: readonly IRepairTicket[],
  before: IUnitCombatState,
  after: IUnitCombatState,
  maxState: IUnitMaxState,
  at: string,
): readonly ICorrectedRepair[] {
  const open = queue.filter(
    (ticket) => ticket.unitId === after.unitId && isActiveRepairTicket(ticket),
  );
  const cancel = (ticket: IRepairTicket): ICorrectedRepair => ({
    before: ticket,
    after: { ...ticket, status: 'cancelled' },
  });
  if (frameLost(after)) return open.map(cancel);
  const due = buildTicketsFromUnitState({
    state: { ...after, destroyedComponents: [] },
    maxState,
    matchId: null,
    createdAt: at,
  });
  const isFor = (kind: UnitConditionKind, key: string) => (t: IRepairTicket) =>
    t.kind === kind && (kind === 'ammo' ? t.ammoBinId : t.location) === key;
  return UNIT_CONDITION_KINDS.flatMap((kind) => {
    const [current, max] = VALUES[kind];
    return Object.keys(maxState[max])
      .filter((key) => before[current][key] !== after[current][key])
      .flatMap((key) => {
        const work = due.find(isFor(kind, key));
        const [first, ...rest] = open
          .filter(isFor(kind, key))
          .sort((a, b) => hoursWorked(b) - hoursWorked(a));
        if (!first) return work ? [{ after: newRepair(work, queue) }] : [];
        return [
          work
            ? { before: first, after: takenOver(first, work) }
            : cancel(first),
          ...rest.map(cancel),
        ];
      });
  });
}

const hoursWorked = ({ expectedHours, remainingHours }: IRepairTicket) =>
  expectedHours - (remainingHours ?? expectedHours);

/** The open repair with the work that is due now. */
function takenOver(open: IRepairTicket, work: IRepairTicket): IRepairTicket {
  return {
    ...open,
    pointsToRestore: work.pointsToRestore,
    partsRequired: work.partsRequired,
    expectedHours: work.expectedHours,
    ...(open.remainingHours !== undefined && {
      remainingHours: Math.max(0, work.expectedHours - hoursWorked(open)),
    }),
    status: open.status === 'in-progress' ? 'in-progress' : 'queued',
  };
}

/** `work` as an order of its own, under an id the queue does not hold. */
function newRepair(
  work: IRepairTicket,
  queue: readonly IRepairTicket[],
): IRepairTicket {
  const taken = new Set(queue.map(({ ticketId }) => ticketId));
  let ticketId = work.ticketId;
  for (let n = 2; taken.has(ticketId); n += 1)
    ticketId = `${work.ticketId}-${n}`;
  return { ...work, ticketId, source: 'manual' };
}
