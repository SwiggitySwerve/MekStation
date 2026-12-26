import type { AppIconName } from '@/components/ui/AppIcon';
import type {
  IAmmoExplosionPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IFormattedEvent,
  IGameCreatedPayload,
  IGameEndedPayload,
  IGameEvent,
  IGameUnit,
  IGmCorrectionAppliedPayload,
  IIndirectFireSpotterSelectedPayload,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
  IPhysicalAttackResolvedPayload,
  IPilotHitPayload,
  ISpottingDeclaredPayload,
  IUnitRevealedPayload,
  IViewedSpotterPayload,
} from '@/types/gameplay';

import { criticalOutcome } from '@/components/gameplay/damageFeedback';
import { isCompleteSentence } from '@/components/gameplay/EventLogDisplay.conditionText';
import { FOG_DETAIL_LABEL } from '@/components/gameplay/fogDetailLabels';
import { rollComparison } from '@/components/gameplay/rollReadout';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import {
  battleOutcomeLabel,
  initiativeRerolls,
  initiativeScores,
  turnSideLabel,
} from '@/components/gameplay/turnSequence/turnPresentation';
import {
  mountKey,
  revealedWeaponNames,
} from '@/lib/battle-session/battleWeaponNames';
import { hasOwnHitPlaces } from '@/lib/events/replay/ownHitPlaces';
import {
  GameEventType,
  type GameSide,
  UNSEEN_SPOTTER_NAME,
} from '@/types/gameplay';
import { STRUCTURE_ALONE } from '@/types/unit/AerospaceArcTypes';
import { plural } from '@/utils/formatting/plural';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { mountJams } from '@/utils/gameplay/directionalTorsoMounts';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import {
  IMPROVISED_CLUB_NAMES,
  physicalAttackTypeLabel,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '@/utils/gameplay/physicalAttacks/types';

import {
  actingOrderAfter,
  freeForAllInitiativeLine,
} from '../turnSequence/initiativeLine';
import { recordedSides } from './recordedSides';
import {
  replayEventLine,
  replayUnitNames,
  UNIDENTIFIED,
} from './replayEventLines';
import {
  damageAt,
  finite,
  groupsAt,
  heatRun,
  isHeat,
  isRetold,
  place,
  repeatsShot,
  withMpSpent,
  woundsAt,
} from './replayLogFolds';
import { equipmentOrderSign, systemRowParts } from './replayLogSystemRows';
import { aftermathRow, moveRowParts } from './replayMoveRows';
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

/** Melee attacks made with something held, plus grapples: the row's icon. The
 * other blows are named by their opening word. */
const MELEE_SIGNS: Readonly<Partial<Record<string, AppIconName>>> = {
  ...Object.fromEntries(
    [...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES, 'club'].map((type) => [
      type,
      'weapon' as const,
    ]),
  ),
  'break-grapple': 'grapple',
};

export const turnLabel = (turn: number): string =>
  turn === 0 ? 'Deployment' : `Turn ${turn}`;

export interface IReplayLogTurn {
  readonly turn: number;
  readonly label: string;
  readonly rows: IReplayLogRow[];
}

export type RowParts = Omit<
  IReplayLogRow,
  'id' | 'turn' | 'eventId' | 'index' | 'first' | 'last' | 'sentence'
>;

/** A unit the event names; one the log cannot name is said to be unknown. */
function unitAt(
  units: ReadonlyMap<string, IReplayLogUnit>,
  id: unknown,
): IReplayLogUnit | undefined {
  return typeof id === 'string'
    ? (units.get(id) ?? { name: UNIDENTIFIED })
    : undefined;
}

/** The units the battle's opening names; none when it is not among the events. */
const recordedUnits = (events: readonly IGameEvent[]): readonly IGameUnit[] => {
  const opening = events.find((e) => e.type === GameEventType.GameCreated);
  return (opening?.payload as IGameCreatedPayload | undefined)?.units ?? [];
};

/** Names and sides exactly as the map labels show them. */
export function mapUnits(
  events: readonly IGameEvent[],
  known: Readonly<Record<string, string>> = {},
): ReadonlyMap<string, IReplayLogUnit> {
  const names = replayUnitNames(events);
  const units = recordedUnits(events).filter(
    (unit) => unit && Object.hasOwn(names, unit.id),
  );
  const labels = deriveLabelNames(
    units.map(({ id, name, designName, side }) => ({
      unitId: id,
      name,
      designName,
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
  ALL_GAME_SIDES.includes(side as GameSide);

/** An event's text without the unit's own name, which the row
 * leads with. */
function textAfterActor(line: string, actor?: string): string {
  return actor && line.startsWith(actor)
    ? line.slice(actor.length).replace(/^:? /, '')
    : line;
}

/** What an attack did: "20 RT", "4 LA, 2 RT", "3 troopers", "Hit" or "Miss". */
function attackResult({
  hit,
  location,
  damage,
  groups,
}: NonNullable<
  Extract<IGmCorrectionAppliedPayload, { family: 'attack' }>['was']
>): string {
  if (!hit) return 'Miss';
  if (location === PLATOON_LOCATION && damage !== undefined)
    return plural(damage, 'trooper');
  return groups ? groupsAt(groups) : (damageAt(damage, location) ?? 'Hit');
}

/**
 * An attack as the game master ruled it, before and after, or a critical hit taken back: the row
 * of the shot or of the hit, marked GM.
 */
function gmRulingRow(
  events: readonly IGameEvent[],
  index: number,
  unit: (id: unknown) => IReplayLogUnit | undefined,
  known?: Readonly<Record<string, string>>,
): RowParts | undefined {
  const ruled = events[index].payload as IGmCorrectionAppliedPayload;
  if (ruled.family === 'equipment' && ruled.componentName)
    return {
      icon: 'status',
      sign: 'repair',
      actor: unit(ruled.unitId),
      text: `${ruled.componentName}: hit taken back (GM)`,
      result: place(ruled.location),
    };
  // Hidden information can cut what the attack did.
  if (ruled.family !== 'attack' || typeof ruled.hit !== 'boolean')
    return undefined;
  const { attackerId, weaponId, attackType, hit, was } = ruled;
  const weapons = known ?? revealedWeaponNames(events.slice(0, index));
  const by = attackType
    ? physicalAttackTypeLabel(attackType).replace(/[-_]/g, ' ')
    : attackerId && weaponId && weapons[mountKey(attackerId, weaponId)];
  const name = by || 'Unidentified shot';
  return {
    icon: hit ? 'attack' : 'miss',
    actor: unit(attackerId),
    text: `${name.charAt(0).toUpperCase()}${name.slice(1)} (GM)`,
    target: unit(ruled.unitId),
    // Older recordings do not hold what it did before.
    result: [was && attackResult(was), attackResult({ ...ruled, hit })]
      .filter(Boolean)
      .join(' → '),
    muted: !hit,
  };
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
  const unit = (id: unknown) => unitAt(units, id);

  switch (event.type) {
    case GameEventType.GameCreated:
      return { icon: 'status', text: 'Forces deployed' };
    case GameEventType.InitiativeRolled: {
      const roll = event.payload as IInitiativeRolledPayload;
      if (roll.sideRolls)
        return {
          icon: 'status',
          text: `Initiative · ${freeForAllInitiativeLine(roll, actingOrderAfter(events, index))}`,
        };
      const { player, opponent } = initiativeScores(roll);
      return {
        icon: 'status',
        text: [`Initiative ${player} vs ${opponent}`, initiativeRerolls(roll)]
          .filter(Boolean)
          .join(' · '),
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
    case GameEventType.UnitRevealed: {
      const { unitId, detail, toSide, bySight } =
        event.payload as IUnitRevealedPayload;
      const to =
        toSide && ` to ${turnSideLabel(toSide, recordedSides(events))}`;
      return {
        icon: 'status',
        actor: unit(unitId),
        text: bySight ? 'Found' : `Shown (GM)${to ?? ''}`,
        result: FOG_DETAIL_LABEL[detail],
      };
    }
    case GameEventType.GmCorrectionApplied:
      return gmRulingRow(events, index, unit, weapons);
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
      const swarms = melee.attackType === 'swarm';
      if (melee.attackType === 'find-club') {
        return {
          icon: melee.hit ? 'status' : 'miss',
          actor: unit(melee.attackerId),
          text: physicalAttackTypeLabel(melee.attackType),
          // Only a girder is rolled for.
          roll: melee.roll
            ? rollComparison(melee.roll, melee.toHitNumber).trim()
            : undefined,
          result: melee.foundClub
            ? IMPROVISED_CLUB_NAMES[melee.foundClub]
            : 'Miss',
          muted: !melee.hit,
        };
      }
      if (melee.chainWhipGrapple) {
        const keeps = melee.chainWhipGrapple.check === 'hold';
        return {
          icon: melee.hit ? 'attack' : 'miss',
          sign: 'grapple',
          actor: unit(melee.attackerId),
          text: keeps ? 'Chain whip grip' : 'Chain whip grapple',
          target: unit(melee.targetId),
          roll: rollComparison(melee.roll, melee.toHitNumber).trim(),
          result: melee.hit ? 'Held' : keeps ? 'Lost' : 'Miss',
          muted: !melee.hit,
        };
      }
      const kind = physicalAttackTypeLabel(melee.attackType).replace(
        /[-_]/g,
        ' ',
      );
      return {
        icon: melee.hit ? 'attack' : 'miss',
        sign: MELEE_SIGNS[melee.attackType],
        actor: unit(melee.attackerId),
        text: swarms ? 'Swarm' : kind.charAt(0).toUpperCase() + kind.slice(1),
        target: unit(melee.targetId),
        roll: rollComparison(melee.roll, melee.toHitNumber).trim(),
        // Attaching does no damage of its own.
        result: !melee.hit
          ? 'Miss'
          : swarms
            ? undefined
            : `${damageAt(melee.damage, melee.location) ?? 'Hit'}${melee.clubLost ? ', club lost' : ''}`,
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
          ...(finite(hit.structureRemaining) && {
            result: `${hit.structureRemaining} left`,
          }),
        };
      if (hit.location === STRUCTURE_ALONE)
        return {
          icon: 'damage',
          actor: unit(hit.unitId),
          text: 'Structure damaged',
          ...(finite(hit.structureRemaining) && {
            result: `${hit.structureRemaining} structural integrity left`,
          }),
        };
      const at = trooper ? `Trooper ${trooperIndex + 1}` : place(hit.location);
      if (!at || !finite(hit.damage)) return undefined;
      // An old recording's melee hit on a vehicle, which took no damage then.
      if (
        hit.structureRemaining === undefined &&
        !trooper &&
        hasOwnHitPlaces(recordedUnits(events).find((u) => u.id === hit.unitId))
      )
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
              : mountJams(hit.mountJamRoll)
                ? `${at} mount jammed`
                : 'Damaged',
        result: repeatsShot(events, index, hit)
          ? undefined
          : trooper
            ? hit.locationDestroyed || hit.armorRemaining === undefined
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
        result: woundsAt(wound),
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
        text: `Game ended · ${battleOutcomeLabel(winner, recordedSides(events))}`,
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
    default:
      return moveRowParts(events, index, unit) ?? systemRowParts(event, unit);
  }
}

/**
 * The recording as a short log: one row per action, one group per turn.
 * Every event belongs to exactly one row, so the playhead always has a row.
 */
export function replayLog(
  recorded: readonly IGameEvent[],
  /** A live battle's log: names of units that joined later, and of every
   * weapon revealed so far. A replay leaves both out and tells nothing early. */
  known: Readonly<Record<string, string>> = {},
  revealed?: Readonly<Record<string, string>>,
): readonly IReplayLogTurn[] {
  const events = withMpSpent(recorded);
  let weapons = revealed ?? {};
  const names = { ...known, ...replayUnitNames(events) };
  const units = mapUnits(events, known);
  const shortNames = Object.fromEntries(
    [...units].map(([id, { name }]) => [id, name]),
  );
  const turns: IReplayLogTurn[] = [];
  /** The first event of a turn that has no row yet. */
  let waiting: number | undefined;

  const addRow = (
    index: number,
    last = index,
    extra?: Partial<RowParts>,
    /** Events whose sentences the row's tooltip tells. */
    told: readonly number[] = [index],
    /** The first event the row covers. */
    from = index,
  ) => {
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
    const sentence = told
      .map((at) => {
        const full = replayEventLine(events, at, names, weapons);
        return [full.actor, full.text].filter(Boolean).join(' ');
      })
      .join('. ');
    turns.at(-1)!.rows.push({
      ...parts,
      ...extra,
      id: events[waiting ?? from].id,
      turn: events[index].turn,
      eventId: events[last].id,
      index: last,
      first: waiting ?? from,
      last,
      sentence,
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
      row.result = `${turnSideLabel(firstMover, recordedSides(events))} first`;
      continue;
    }
    const heat = isHeat(event) ? heatRun(events, i) : undefined;
    if (heat) {
      addRow(i, heat.last, { text: 'Heat', result: heat.result });
      i = heat.last;
      continue;
    }
    const run = aftermathRow(events, i, (id) => unitAt(units, id));
    if (run) {
      addRow(run.index, run.last, run.parts, run.told, i);
      i = run.last;
      continue;
    }
    addRow(i);
  }
  closeTurn();
  return turns;
}
