import type { AppIconName } from '@/components/ui/AppIcon';
import type {
  IAmmoExplosionPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IFormattedEvent,
  IGameCreatedPayload,
  IGameEndedPayload,
  IGameEvent,
  IHitGroup,
  IIndirectFireSpotterSelectedPayload,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IPhysicalAttackResolvedPayload,
  IPilotHitPayload,
  IPSRResolvedPayload,
  ISpottingDeclaredPayload,
  IViewedSpotterPayload,
} from '@/types/gameplay';

import { criticalOutcome } from '@/components/gameplay/damageFeedback';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { isCompleteSentence } from '@/components/gameplay/EventLogDisplay.conditionText';
import {
  movedText,
  STOPPED,
  stoppedAfter,
} from '@/components/gameplay/EventLogDisplay.formatters';
import { checkName } from '@/components/gameplay/pilotingReadout';
import { vehicleHitPlaceLabel } from '@/components/gameplay/recordSheetLiveFacts';
import { rollComparison } from '@/components/gameplay/rollReadout';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import { revealedWeaponNames } from '@/components/gameplay/turnSequence/shotSummary';
import {
  battleOutcomeLabel,
  initiativeRerolls,
  initiativeScores,
  turnSideLabel,
} from '@/components/gameplay/turnSequence/turnPresentation';
import { GameEventType, GameSide, UNSEEN_SPOTTER_NAME } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import { physicalAttackTypeLabel } from '@/utils/gameplay/physicalAttacks/types';

import {
  replayEventLine,
  replayUnitNames,
  UNIDENTIFIED,
} from './replayEventLines';
import {
  finite,
  heatRun,
  isHeat,
  isRetold,
  repeatsShot,
} from './replayLogFolds';
import { equipmentOrderSign, systemRowParts } from './replayLogSystemRows';
import { replayShotSentence } from './replayShotSentence';

export interface IReplayLogUnit {
  readonly id?: string;
  readonly name: string;
  readonly side?: GameSide;
}

/** One action in the battle, covering every recorded step it took. */
export interface IReplayLogRow {
  /** The first event it covers: stays the same while the row grows. */
  readonly id: string;
  readonly turn: number;
  /** The id of the event at `index`. */
  eventId: string;
  /** The event a press on this row opens. */
  index: number;
  /** The playhead sits on this row from `first` through `last`. */
  readonly first: number;
  last: number;
  readonly icon: IFormattedEvent['icon'];
  /** A clearer icon of the shared set in place of `icon`; the words stay. */
  readonly sign?: AppIconName;
  readonly actor?: IReplayLogUnit;
  readonly text: string;
  readonly target?: IReplayLogUnit;
  /** The target is the unit that spotted for indirect fire. */
  readonly spotted?: boolean;
  /** The dice of a shot, as `rollComparison` writes them. */
  readonly roll?: string;
  /** The short outcome in the right-hand column. */
  result?: string;
  /** Nothing came of it. */
  readonly muted?: boolean;
  /** The full sentence for the opened event. */
  readonly sentence: string;
}

export const turnLabel = (turn: number): string =>
  turn === 0 ? 'Deployment' : `Turn ${turn}`;

export interface IReplayLogTurn {
  readonly turn: number;
  readonly label: string;
  readonly rows: IReplayLogRow[];
}

type RowParts = Omit<
  IReplayLogRow,
  'id' | 'turn' | 'eventId' | 'index' | 'first' | 'last' | 'sentence'
>;

/** Names and sides exactly as the map labels show them. */
function mapUnits(
  events: readonly IGameEvent[],
  known: Readonly<Record<string, string>>,
): ReadonlyMap<string, IReplayLogUnit> {
  const names = replayUnitNames(events);
  const opening = events.find((e) => e.type === GameEventType.GameCreated);
  const units = (
    (opening?.payload as IGameCreatedPayload | undefined)?.units ?? []
  ).filter((unit) => unit && Object.hasOwn(names, unit.id));
  const labels = deriveLabelNames(
    units.map(({ id, name, side }) => ({
      unitId: id,
      name,
      side,
      designation: name,
    })),
  );
  return new Map([
    ...Object.entries(known).map(([id, name]) => [id, { id, name }] as const),
    ...units.map(
      ({ id, name, side }) =>
        [id, { id, name: labels.get(id)?.full ?? name, side }] as const,
    ),
  ]);
}

const isSide = (side: unknown): side is GameSide =>
  side === GameSide.Player || side === GameSide.Opponent;

const place = (location: unknown): string | undefined =>
  typeof location === 'string'
    ? (damageLocationShortLabel(location) ?? undefined)
    : undefined;

/** The same for the target of a shot or blow, which may be a vehicle. */
const placeHit = (location: unknown): string | undefined =>
  place(location) ?? vehicleHitPlaceLabel(location);

/** "20 RT" or "20 Turret", or whichever half was recorded. */
const damageAt = (damage: unknown, location: unknown): string | undefined =>
  [finite(damage) ? damage : undefined, placeHit(location)]
    .filter((part) => part !== undefined)
    .join(' ') || undefined;

/** Where a shot's groups landed: "4 LA, 2 RT". */
function groupsAt(groups: readonly IHitGroup[]): string {
  const byPlace = new Map<string, number>();
  for (const { damage, location } of groups) {
    const at = placeHit(location) ?? 'cover';
    byPlace.set(at, (byPlace.get(at) ?? 0) + damage);
  }
  return [...byPlace].map(([at, damage]) => `${damage} ${at}`).join(', ');
}

/** An event's text without the unit's own name, which the row
 * leads with. */
function textAfterActor(line: string, actor?: string): string {
  return actor && line.startsWith(actor)
    ? line.slice(actor.length).replace(/^:? /, '')
    : line;
}

function rowParts(
  events: readonly IGameEvent[],
  index: number,
  names: Readonly<Record<string, string>>,
  units: ReadonlyMap<string, IReplayLogUnit>,
  weapons?: Readonly<Record<string, string>>,
): RowParts | undefined {
  const event = events[index];
  if (!event.payload) return undefined;
  const unit = (id: unknown): IReplayLogUnit | undefined =>
    typeof id === 'string'
      ? (units.get(id) ?? { name: UNIDENTIFIED })
      : undefined;

  switch (event.type) {
    case GameEventType.GameCreated:
      return { icon: 'status', text: 'Forces deployed' };
    case GameEventType.InitiativeRolled: {
      const roll = event.payload as IInitiativeRolledPayload;
      const { player, opponent } = initiativeScores(roll);
      return {
        icon: 'status',
        text: [`Initiative ${player} vs ${opponent}`, initiativeRerolls(roll)]
          .filter(Boolean)
          .join(' · '),
      };
    }
    case GameEventType.MovementDeclared: {
      const move = event.payload as IMovementDeclaredPayload;
      if (!finite(move.mpUsed)) return undefined;
      return {
        icon: 'movement',
        actor: unit(move.unitId),
        text: movedText(move),
        result: move.mpUsed > 0 ? `${move.mpUsed} MP` : undefined,
      };
    }
    case GameEventType.MovementInterrupted: {
      const stop = event.payload as IMovementInterruptedPayload;
      return {
        icon: 'movement',
        actor: unit(stop.unitId),
        text: STOPPED[stop.cause],
        result: stoppedAfter(stop),
      };
    }
    case GameEventType.AttackResolved: {
      const shot = replayShotSentence(events, index, names, weapons);
      if (!shot) return undefined;
      return {
        icon: shot.hit ? 'attack' : 'miss',
        actor: unit(shot.attackerId),
        text: shot.weapon ?? 'Unidentified shot',
        target: unit(shot.targetId),
        roll: shot.roll,
        result: shot.hit
          ? shot.hitGroups?.length
            ? groupsAt(shot.hitGroups)
            : (damageAt(shot.damage, shot.location) ?? 'Hit')
          : shot.covered
            ? 'Hit cover'
            : 'Miss',
        muted: !shot.hit,
      };
    }
    case GameEventType.SpottingDeclared: {
      const spotting = event.payload as ISpottingDeclaredPayload;
      return {
        icon: 'status',
        actor: unit(spotting.unitId),
        text: 'Spotting',
        target: unit(spotting.targetId),
      };
    }
    case GameEventType.IndirectFireSpotterSelected: {
      const spot =
        event.payload as IViewedSpotterPayload<IIndirectFireSpotterSelectedPayload>;
      return {
        icon: 'status',
        actor: unit(spot.attackerId),
        text: 'Indirect fire',
        target: unit(spot.spotterId) ?? { name: UNSEEN_SPOTTER_NAME },
        spotted: true,
        result: spot.toHitPenalty ? `TN +${spot.toHitPenalty}` : undefined,
      };
    }
    case GameEventType.PhysicalAttackResolved: {
      const melee = event.payload as IPhysicalAttackResolvedPayload;
      if (typeof melee.attackType !== 'string') return undefined;
      const kind = physicalAttackTypeLabel(melee.attackType).replace(
        /[-_]/g,
        ' ',
      );
      return {
        icon: melee.hit ? 'attack' : 'miss',
        actor: unit(melee.attackerId),
        text: kind.charAt(0).toUpperCase() + kind.slice(1),
        target: unit(melee.targetId),
        roll: rollComparison(melee.roll, melee.toHitNumber).trim(),
        result: melee.hit
          ? (damageAt(melee.damage, melee.location) ?? 'Hit')
          : 'Miss',
        muted: !melee.hit,
      };
    }
    case GameEventType.DamageApplied: {
      const hit = event.payload as IDamageAppliedPayload;
      const trooperIndex = trooperIndexOf(hit.location);
      const trooper = trooperIndex !== undefined;
      if (hit.location === PLATOON_LOCATION)
        return {
          icon: 'damage',
          actor: unit(hit.unitId),
          text: `Platoon loses ${plural(hit.damage, 'trooper')}`,
          result: `${hit.structureRemaining} left`,
        };
      const at = trooper ? `Trooper ${trooperIndex + 1}` : place(hit.location);
      if (!at || !finite(hit.damage)) return undefined;
      // An old recording's melee hit on a vehicle, which took no damage then.
      if (hit.structureRemaining === undefined)
        return {
          icon: 'damage',
          actor: unit(hit.unitId),
          text: `Hit for ${hit.damage}, not applied in this older recording`,
        };
      const breached = hit.armorRemaining === 0 && hit.structureRemaining > 0;
      return {
        icon: 'damage',
        actor: unit(hit.unitId),
        text: hit.locationDestroyed
          ? `${at} ${trooper ? 'killed' : 'destroyed'}`
          : trooper
            ? `${at} damaged`
            : breached
              ? `${at} armor gone`
              : 'Damaged',
        result: repeatsShot(events, index, hit)
          ? undefined
          : trooper
            ? hit.locationDestroyed
              ? `${hit.damage} damage`
              : `${hit.damage} damage, ${hit.armorRemaining} armor left`
            : damageAt(hit.damage, hit.location),
      };
    }
    case GameEventType.PilotHit: {
      const wound = event.payload as IPilotHitPayload;
      if (!finite(wound.totalWounds)) return undefined;
      return {
        icon: 'damage',
        actor: unit(wound.unitId),
        text: 'Pilot hit',
        result: [
          `${wound.totalWounds}/6`,
          wound.totalWounds >= 6
            ? 'killed'
            : wound.consciousnessCheckPassed === false && 'unconscious',
        ]
          .filter(Boolean)
          .join(' '),
      };
    }
    case GameEventType.AmmoExplosion: {
      const blast = event.payload as IAmmoExplosionPayload;
      return {
        icon: 'critical',
        actor: unit(blast.unitId),
        text: [
          blast.reducedTo === undefined
            ? 'Ammo explosion'
            : `Ammo explosion, ${blast.damage} capped`,
          blast.weaponType,
        ]
          .filter(Boolean)
          .join(': '),
        result: damageAt(blast.reducedTo ?? blast.damage, blast.location),
      };
    }
    case GameEventType.GameEnded: {
      const { winner, reason } = event.payload as Partial<IGameEndedPayload>;
      if (!reason || (winner !== 'draw' && !isSide(winner))) return undefined;
      return {
        icon: 'status',
        text: `Game ended · ${battleOutcomeLabel(winner)}`,
        result: reason.replace(/_/g, ' '),
      };
    }
    case GameEventType.CriticalHitResolved: {
      const critical = event.payload as ICriticalHitResolvedPayload;
      if (!critical.componentName) return undefined;
      return {
        icon: 'critical',
        actor: unit(critical.unitId),
        text: `${critical.componentName} ${criticalOutcome(critical)}`,
        result: place(critical.location),
      };
    }
    case GameEventType.PSRResolved: {
      const check = event.payload as IPSRResolvedPayload;
      if (typeof check.passed !== 'boolean') return undefined;
      return {
        icon: 'status',
        actor: unit(check.unitId),
        text: checkName(check.reasonCode, check.reason),
        result: check.passed ? 'Passed' : 'Failed',
        muted: check.passed,
      };
    }
    default:
      return systemRowParts(event, unit);
  }
}

/**
 * The recording as a short log: one row per action, one group per turn.
 * Every event belongs to exactly one row, so the playhead always has a row.
 */
export function replayLog(
  events: readonly IGameEvent[],
  /** A live battle's log: names of units that joined later, and of every
   * weapon revealed so far. A replay leaves both out and tells nothing early. */
  known: Readonly<Record<string, string>> = {},
  revealed?: Readonly<Record<string, string>>,
): readonly IReplayLogTurn[] {
  let weapons = revealed ?? {};
  const names = { ...known, ...replayUnitNames(events) };
  const units = mapUnits(events, known);
  const shortNames = Object.fromEntries(
    [...units].map(([id, { name }]) => [id, name]),
  );
  const turns: IReplayLogTurn[] = [];
  /** The first event of a turn that has no row yet. */
  let waiting: number | undefined;

  const addRow = (index: number, last = index, extra?: Partial<RowParts>) => {
    const line = replayEventLine(events, index, shortNames, weapons);
    const actor = line.unitId ? units.get(line.unitId) : undefined;
    const short = rowParts(events, index, names, units, weapons);
    const parts: RowParts =
      short && isCompleteSentence(short.text)
        ? short
        : {
            icon: line.icon,
            sign: equipmentOrderSign(events[index]),
            actor: actor ?? (line.actor ? { name: line.actor } : undefined),
            text: textAfterActor(line.text, actor?.name),
          };
    const full = replayEventLine(events, index, names, weapons);
    turns.at(-1)!.rows.push({
      ...parts,
      ...extra,
      id: events[waiting ?? index].id,
      turn: events[index].turn,
      eventId: events[last].id,
      index: last,
      first: waiting ?? index,
      last,
      sentence: [full.actor, full.text].filter(Boolean).join(' '),
    });
    waiting = undefined;
  };
  const closeTurn = () => {
    // A fragment may hold only bookkeeping. It still needs a row.
    if (waiting !== undefined) addRow(waiting);
  };

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (!revealed && event.type === GameEventType.AttackDeclared)
      weapons = { ...weapons, ...revealedWeaponNames([event]) };
    if (turns.at(-1)?.turn !== event.turn) {
      closeTurn();
      turns.push({
        turn: event.turn,
        label: turnLabel(event.turn),
        rows: [],
      });
    }
    const row = turns.at(-1)!.rows.at(-1);
    if (isRetold(events, i)) {
      if (row) row.last = i;
      else waiting ??= i;
      continue;
    }
    if (
      event.type === GameEventType.InitiativeOrderSet &&
      row &&
      events[row.index].type === GameEventType.InitiativeRolled &&
      event.payload
    ) {
      const { firstMover } = event.payload as IInitiativeOrderSetPayload;
      row.last = i;
      row.index = i;
      row.eventId = event.id;
      row.result = `${turnSideLabel(firstMover)} first`;
      continue;
    }
    const heat = isHeat(event) ? heatRun(events, i) : undefined;
    if (heat) {
      addRow(i, heat.last, { text: 'Heat', result: heat.result });
      i = heat.last;
      continue;
    }
    addRow(i);
  }
  closeTurn();
  return turns;
}
