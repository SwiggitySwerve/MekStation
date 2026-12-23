/**
 * Builds scripted demo frames from authored actions. Every frame is derived
 * from the previous one, so before/after condition, location and timeline stay
 * consistent; an authored action that breaks the script throws at build time.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  GamePhase,
  GameSide,
  MovementType,
  type IHexCoordinate,
  type MovementAnimationMode,
} from '@/types/gameplay';
import {
  alternatingOrder,
  initiativeWinner,
} from '@/utils/gameplay/alternatingOrder';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';

import type {
  IDemoMelee,
  IDemoShot,
  IDemoStep,
  IDemoUnit,
  DemoDice as Dice,
} from './types';

import { type IDemoWeaponSpec, type IDemoProfile } from './scenario.cast';
import { meleeEligible, prepareDemoMelee } from './scenario.melee';
import { checkPath } from './scenario.movement';
import {
  fail,
  hexCount,
  initiativeLabels,
  sum,
  type IDemoLedger,
} from './scenario.script';
import { resolveDemoShot, type IDemoOrder } from './scenario.shots';
import {
  facingToward,
  initialUnitState,
  toDemoUnit,
  type IDemoUnitState,
} from './scenario.units';

export type { IDemoLedger } from './scenario.script';

const DURATION = {
  phase: 3500,
  move: 4000,
  declaration: 3000,
  end: 4500,
} as const;

const MODE_VERB: Readonly<Record<MovementAnimationMode, string>> = {
  [MovementType.Walk]: 'walks',
  [MovementType.Run]: 'runs',
  [MovementType.Jump]: 'jumps',
};

export function createDemoLedger(
  cast: readonly IDemoProfile[],
  radius: number,
  catalog: readonly IDemoWeaponSpec[],
): IDemoLedger {
  const units = cast.map<IDemoUnitState>((profile) => {
    const foe = cast.find((other) => other.side !== profile.side);
    if (!foe) fail('each side needs at least one unit');
    return initialUnitState(profile, facingToward(profile.start, foe.start));
  });
  const steps: IDemoStep[] = [];
  let turn = 1;
  let order: IDemoUnitState[] = [];
  const orders: IDemoOrder[] = [];
  const spent = new Set<string>();
  const moves = new Map<string, NonNullable<IDemoStep['move']>>();
  let firstMover = GameSide.Player;
  let meleeWindow: IDemoMelee['window'] | null = null;
  let meleeQueue: IDemoUnitState[] = [];
  let meleeTaken = 0;
  let meleeFramed = false;

  /** Filter eligible units first, then alternate them from the first mover. */
  function openMelee(window: IDemoMelee['window']): void {
    const eligible = units.filter((u) =>
      meleeEligible(
        window,
        u,
        units,
        moves.get(u.profile.id),
        spent.has(u.profile.id),
      ),
    );
    meleeQueue = alternatingOrder(
      eligible.filter((u) => u.profile.side === firstMover),
      eligible.filter((u) => u.profile.side !== firstMover),
    );
    meleeWindow = window;
    meleeTaken = 0;
    meleeFramed = false;
  }
  function closeMelee(window: IDemoMelee['window']): void {
    if (meleeWindow !== window) fail(`${window} melee window never opened`);
    const waiting = meleeQueue[meleeTaken];
    if (waiting)
      fail(`${window} melee still open for ${waiting.profile.callsign}`);
    if (!meleeFramed) fail(`${window} melee window needs a frame`);
    meleeWindow = null;
  }

  const unit = (profile: IDemoProfile): IDemoUnitState =>
    units.find((u) => u.profile.id === profile.id) ??
    fail(`${profile.callsign} is not in this cast`);
  const snapshot = (): readonly IDemoUnit[] => units.map(toDemoUnit);
  const living = (actor: IDemoUnitState): IDemoUnitState =>
    actor.destroyed ? fail(`${actor.profile.callsign} is destroyed`) : actor;

  function record(
    step: Omit<IDemoStep, 'id' | 'turn' | 'before' | 'after'>,
    slug: string,
    apply: () => void,
  ): void {
    const before = snapshot();
    apply();
    const index = String(steps.length + 1).padStart(2, '0');
    steps.push({
      id: `t${turn}-${index}-${slug}`,
      turn,
      ...step,
      before,
      after: snapshot(),
    });
  }

  function initiative(
    nextTurn: number,
    allied: Dice,
    opposing: Dice,
    leader: GameSide,
    note: string,
  ): void {
    if (meleeWindow) fail('melee window still open');
    turn = nextTurn;
    firstMover = leader;
    moves.clear();
    spent.clear();
    const winner = initiativeWinner(sum(allied), sum(opposing));
    const roll = { allied, opposing, winner, firstMover };
    order = alternatingOrder(
      units.filter((u) => u.profile.side === firstMover),
      units.filter((u) => u.profile.side !== firstMover),
    );
    record(
      {
        phase: GamePhase.Initiative,
        initiative: roll,
        title: initiativeLabels(roll).title,
        description: note,
        durationMs: 4800,
      },
      'initiative',
      () => undefined,
    );
  }

  function move(
    profile: IDemoProfile,
    mode: MovementAnimationMode,
    path: readonly IHexCoordinate[],
    face: IDemoProfile,
    note: string,
  ): void {
    const actor = living(unit(profile));
    if (order[moves.size] !== actor)
      fail('out of turn movement for ' + profile.callsign);
    checkPath(units, radius, actor, mode, path);
    const route = { mode, path: path.map((hex) => ({ ...hex })) };
    moves.set(profile.id, route);
    const hexes = path.length - 1;
    const heat = calculateMovementHeat(mode, hexes);
    const verb = MODE_VERB[mode];
    record(
      {
        phase: GamePhase.Movement,
        title: `${profile.callsign} ${verb} ${hexCount(hexes)}`,
        description: `${note} ${mode === MovementType.Jump ? 'Jumping' : mode === MovementType.Run ? 'Running' : 'Walking'} adds ${heat} heat.`,
        durationMs: DURATION.move,
        actorId: profile.id,
        move: { ...route, heat },
      },
      `move-${profile.callsign.toLowerCase()}`,
      () => {
        actor.position = path[hexes];
        actor.facing = facingToward(actor.position, unit(face).position);
        actor.pendingHeat += heat;
      },
    );
  }

  function lockMovement() {
    if (moves.size !== order.length) fail('movement still open');
    record(
      {
        phase: GamePhase.Movement,
        lock: 'movement',
        title: 'Lock movement',
        description: 'All units have moved. Locking clears the routes.',
        durationMs: 3900,
      },
      'lock-movement',
      () => undefined,
    );
    openMelee('early');
  }

  const melee: IDemoLedger['melee'] = (
    window,
    title,
    note,
    profile,
    enemy,
    attack,
  ) => {
    const base = { phase: GamePhase.PhysicalAttack, title, durationMs: 4100 };
    if (meleeWindow !== window) fail(`${window} melee window is not open`);
    meleeFramed = true;
    if (!profile || !enemy) {
      if (meleeQueue.length)
        fail(
          `${meleeQueue[0].profile.callsign} is eligible for ${window} melee`,
        );
      record(
        { ...base, melee: { window }, description: note },
        window + '-clear',
        () => undefined,
      );
      return;
    }
    if (meleeQueue[meleeTaken] !== unit(profile))
      fail(`out of turn ${window} melee for ${profile.callsign}`);
    meleeTaken++;
    if (spent.has(profile.id)) fail('second melee by ' + profile.callsign);
    const route = moves.get(profile.id) ?? fail('missing move');
    const action = prepareDemoMelee(
      window,
      attack,
      living(unit(profile)),
      living(unit(enemy)),
      route,
    );
    if (attack) spent.add(profile.id);
    record(
      {
        ...base,
        melee: action.melee,
        actorId: profile.id,
        description: note,
      },
      window + '-' + (attack ?? 'pass'),
      action.apply,
    );
  };

  const shot: IDemoLedger['shot'] = (
    attacker,
    target,
    weapon,
    script,
    note,
  ) => {
    orders.push({
      attacker: living(unit(attacker)),
      target: living(unit(target)),
      weapon,
      script,
      note,
    });
  };

  function lockShooting() {
    closeMelee('early');
    for (const actor of order) {
      const salvo = orders.filter((o) => o.attacker === actor);
      const target =
        salvo[0]?.target ??
        fail('missing declaration for ' + actor.profile.callsign);
      const weapons = salvo.map((o) => o.weapon);
      if (
        new Set(weapons).size !== weapons.length ||
        salvo.some((o) => o.target !== target)
      )
        fail('check the scripted salvo');
      const opening = actor === order[0];
      record(
        {
          phase: GamePhase.WeaponAttack,
          actorId: actor.profile.id,
          declaration: { targetId: target.profile.id, weapons },
          title: `${actor.profile.callsign} targets ${target.profile.callsign}`,
          description: opening
            ? 'Declare shots in movement order.'
            : 'Damage waits for all declarations.',
          durationMs: DURATION.declaration,
        },
        'declare-' + actor.profile.id,
        () => undefined,
      );
    }
    const volley: IDemoShot[] = [];
    const reviews: Omit<IDemoStep, 'id' | 'turn' | 'before' | 'after'>[] = [];
    // Keep the authored inspection order separate from declaration order.
    // The only frame that commits new condition is the volley lock.
    record(
      {
        phase: GamePhase.WeaponAttack,
        lock: 'shooting',
        volley,
        title: 'Lock shooting',
        description:
          'Shots resolve together. Even units destroyed in this volley fire.',
        durationMs: 4700,
      },
      'lock-shooting',
      () => {
        for (const order of orders) {
          const before = snapshot();
          const shot = resolveDemoShot(order, catalog);
          volley.push(shot.shot);
          reviews.push({
            ...shot,
            review: {
              before,
              after: snapshot(),
              number: reviews.length + 1,
              count: orders.length,
            },
          });
        }
      },
    );
    orders.length = 0;
    for (const shot of reviews)
      record(shot, 'review-' + shot.shot?.payload.weaponId, () => undefined);
    openMelee('regular');
  }

  function heat(note: string): void {
    closeMelee('regular');
    // The lesson and the settled frame use the same cooling calculation.
    const changes = units
      .filter((u) => !u.destroyed && (u.heat || u.pendingHeat))
      .map((unit) => {
        const { profile, heat: start, pendingHeat: generated } = unit;
        const cooled = Math.min(start + generated, profile.heatSinks);
        return {
          unit,
          row: {
            id: profile.id,
            name: profile.callsign,
            start,
            generated,
            cooled,
            end: start + generated - cooled,
          },
        };
      });
    record(
      {
        phase: GamePhase.Heat,
        title: `Turn ${turn} · Heat`,
        description: note,
        heat: changes.map(({ row }) => row),
        durationMs: DURATION.phase,
      },
      'heat',
      () => {
        for (const { unit, row } of changes) unit.heat = row.end;
        for (const unit of units) unit.pendingHeat = 0;
      },
    );
  }

  function end(title: string, note: string): readonly IDemoStep[] {
    record(
      {
        phase: GamePhase.End,
        title,
        description: note,
        durationMs: DURATION.end,
      },
      'result',
      () => undefined,
    );
    return steps;
  }

  return {
    initiative,
    move,
    lockMovement,
    melee,
    shot,
    lockShooting,
    heat,
    end,
  };
}
