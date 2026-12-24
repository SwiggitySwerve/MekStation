import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IFormattedEvent,
  IGameCreatedPayload,
  IGameEvent,
  IHeatPayload,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
  IMovementDeclaredPayload,
  IPhysicalAttackResolvedPayload,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { criticalOutcome } from '@/components/gameplay/damageFeedback';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { isCompleteSentence } from '@/components/gameplay/EventLogDisplay.conditionText';
import { MOVED } from '@/components/gameplay/EventLogDisplay.formatters';
import { checkName } from '@/components/gameplay/pilotingReadout';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import {
  initiativeRerolls,
  initiativeScores,
  turnSideLabel,
} from '@/components/gameplay/turnSequence/turnPresentation';
import { GameEventType, GameSide } from '@/types/gameplay';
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
import { replayShotSentence } from './replayShotSentence';

export interface IReplayLogUnit {
  readonly name: string;
  readonly side?: GameSide;
}

/** One action in the battle, covering every recorded step it took. */
export interface IReplayLogRow {
  /** The event a press on this row opens. */
  index: number;
  /** The playhead sits on this row from `first` through `last`. */
  readonly first: number;
  last: number;
  readonly icon: IFormattedEvent['icon'];
  readonly actor?: IReplayLogUnit;
  readonly text: string;
  readonly target?: IReplayLogUnit;
  /** The short outcome in the right-hand column. */
  result?: string;
  /** Nothing came of it. */
  readonly muted?: boolean;
  /** The full sentence for the opened event. */
  readonly sentence: string;
}

export interface IReplayLogTurn {
  readonly turn: number;
  readonly label: string;
  readonly rows: IReplayLogRow[];
}

/** Steps with nothing to tell on their own: their action or result has a row. */
const FOLDED: ReadonlySet<GameEventType> = new Set([
  GameEventType.GameStarted,
  GameEventType.TurnStarted,
  GameEventType.TurnEnded,
  GameEventType.PhaseChanged,
  GameEventType.MovementLocked,
  GameEventType.AttackDeclared,
  GameEventType.AttackLocked,
  GameEventType.AttacksRevealed,
  GameEventType.AmmoConsumed,
  GameEventType.PhysicalAttackDeclared,
  GameEventType.PhysicalAttackLocked,
  GameEventType.PSRTriggered,
]);

type RowParts = Omit<IReplayLogRow, 'index' | 'first' | 'last' | 'sentence'>;

/** Names and sides exactly as the map labels show them. */
function mapUnits(
  events: readonly IGameEvent[],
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
  return new Map(
    units.map(({ id, name, side }) => [
      id,
      { name: labels.get(id)?.full ?? name, side },
    ]),
  );
}

const finite = (...values: unknown[]): boolean =>
  values.every((value) => Number.isFinite(value));

const place = (location: unknown): string | undefined =>
  typeof location === 'string'
    ? (damageLocationShortLabel(location) ?? undefined)
    : undefined;

/** "20 RT", or whichever half was recorded. */
const damageAt = (damage: unknown, location: unknown): string | undefined =>
  [finite(damage) ? damage : undefined, place(location)]
    .filter((part) => part !== undefined)
    .join(' ') || undefined;

/** Damage that only repeats what its own shot already reported. */
function repeatsShot(
  hit: IDamageAppliedPayload,
  shotEvent: IGameEvent | undefined,
): boolean {
  if (shotEvent?.type !== GameEventType.AttackResolved) return false;
  const shot = shotEvent.payload as Partial<IDamageAppliedPayload> & {
    readonly targetId?: string;
  };
  return (
    shot.targetId === hit.unitId &&
    shot.damage === hit.damage &&
    shot.location === hit.location
  );
}

function rowParts(
  events: readonly IGameEvent[],
  index: number,
  names: Readonly<Record<string, string>>,
  units: ReadonlyMap<string, IReplayLogUnit>,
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
        text: MOVED[move.movementType] ?? 'Moved',
        result: move.mpUsed > 0 ? `${move.mpUsed} MP` : undefined,
      };
    }
    case GameEventType.AttackResolved: {
      const shot = replayShotSentence(events, index, names);
      if (!shot) return undefined;
      return {
        icon: shot.hit ? 'attack' : 'miss',
        actor: unit(shot.attackerId),
        text: shot.weapon ?? 'Unidentified shot',
        target: unit(shot.targetId),
        result: shot.hit
          ? (damageAt(shot.damage, shot.location) ?? 'Hit')
          : shot.covered
            ? 'Hit cover'
            : 'Miss',
        muted: !shot.hit,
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
        result: repeatsShot(hit, events[index - 1])
          ? undefined
          : trooper
            ? hit.locationDestroyed
              ? `${hit.damage} damage`
              : `${hit.damage} damage, ${hit.armorRemaining} armor left`
            : damageAt(hit.damage, hit.location),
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
        text: checkName(check.reasonCode),
        result: check.passed ? 'Passed' : 'Failed',
        muted: check.passed,
      };
    }
    default:
      return undefined;
  }
}

function isHeat(event: IGameEvent): boolean {
  return (
    event.type === GameEventType.HeatGenerated ||
    event.type === GameEventType.HeatDissipated
  );
}

/** One unit's run of heat events: what it gained and where it ended. */
function heatRun(
  events: readonly IGameEvent[],
  start: number,
): { readonly last: number; readonly result: string } | undefined {
  const { unitId } = (events[start].payload ?? {}) as Partial<IHeatPayload>;
  let gained = 0;
  let last = start - 1;
  for (let i = start; i < events.length && isHeat(events[i]); i++) {
    const heat = events[i].payload as Partial<IHeatPayload> | null;
    if (
      !heat ||
      heat.unitId !== unitId ||
      events[i].turn !== events[start].turn ||
      !finite(heat.amount, heat.newTotal)
    )
      break;
    gained += Math.max(0, heat.amount!);
    last = i;
  }
  if (last < start) return undefined;
  const { newTotal } = events[last].payload as IHeatPayload;
  return { last, result: `${gained ? `+${gained} ` : ''}→ ${newTotal}` };
}

/** Whether the previous row already tells this event. */
function isRetold(events: readonly IGameEvent[], index: number): boolean {
  const event = events[index];
  const previous = events[index - 1];
  if (FOLDED.has(event.type)) return true;
  if (!previous) return false;
  if (event.type === GameEventType.DamageApplied) {
    const hit = event.payload as IDamageAppliedPayload | null;
    return (
      !!hit &&
      !hit.locationDestroyed &&
      hit.armorRemaining > 0 &&
      repeatsShot(hit, previous)
    );
  }
  const now = event.payload as Record<string, unknown> | null;
  const before = previous.payload as Record<string, unknown> | null;
  if (!now || !before || now.unitId !== before.unitId) return false;
  if (event.type === GameEventType.ComponentDestroyed)
    return (
      previous.type === GameEventType.CriticalHitResolved &&
      before.destroyed === true &&
      now.location === before.location
    );
  if (event.type === GameEventType.LocationDestroyed)
    return (
      previous.type === GameEventType.DamageApplied &&
      before.locationDestroyed === true &&
      now.location === before.location &&
      !now.cascadedTo
    );
  return false;
}

/**
 * The recording as a short log: one row per action, one group per turn.
 * Every event belongs to exactly one row, so the playhead always has a row.
 */
export function replayLog(
  events: readonly IGameEvent[],
): readonly IReplayLogTurn[] {
  const names = replayUnitNames(events);
  const units = mapUnits(events);
  const shortNames = Object.fromEntries(
    [...units].map(([id, { name }]) => [id, name]),
  );
  const turns: IReplayLogTurn[] = [];
  /** The first event of a turn that has no row yet. */
  let waiting: number | undefined;

  const addRow = (index: number, last = index, extra?: Partial<RowParts>) => {
    const line = replayEventLine(events, index, shortNames);
    const actor = [...units.values()].find((u) => u.name === line.actor);
    const short = rowParts(events, index, names, units);
    const parts: RowParts =
      short && isCompleteSentence(short.text)
        ? short
        : {
            icon: line.icon,
            actor: line.actor ? (actor ?? { name: line.actor }) : undefined,
            text: line.text,
          };
    const full = replayEventLine(events, index, names);
    turns.at(-1)!.rows.push({
      ...parts,
      ...extra,
      index: last,
      first: waiting ?? index,
      last,
      sentence: full.actor ? `${full.actor} ${full.text}` : full.text,
    });
    waiting = undefined;
  };
  const closeTurn = () => {
    // A fragment may hold only bookkeeping. It still needs a row.
    if (waiting !== undefined) addRow(waiting);
  };

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (turns.at(-1)?.turn !== event.turn) {
      closeTurn();
      turns.push({
        turn: event.turn,
        label: event.turn === 0 ? 'Deployment' : `Turn ${event.turn}`,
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
