/** Indirect artillery from the catalog: the shot, the flight and the landing. */
import {
  createSealedChoiceReveal,
  filterSealedChoices,
  sealedDeclarationsRevealedBy,
} from '@/lib/battle-session/sealedChoices';
import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { landRunnerArtillery } from '@/simulation/runner/phases/weaponAttackArtillery';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttackRunner';
import {
  GameEventType,
  GamePhase,
  type IArtilleryFiredPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IHexAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
  type IHexCoordinate,
} from '@/types/gameplay';
import { incomingShells } from '@/utils/gameplay/artilleryFlight';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { createMinimalGrid } from '../GameEngine.helpers';
import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const far = (setting: ICatalogBattleSetting = {}, ...rules: string[]) =>
  catalogBattle(ATLAS_C3, 20, undefined, rules, setting);

const targetHex = ({ session }: ICatalogBattle): IHexCoordinate =>
  session.getSession().currentState.units.target.position;

function shot(battle: ICatalogBattle, hex = targetHex(battle)) {
  return previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    unitWeapons: battle.attacker.weapons,
  }).weapons.find((weapon) => weapon.shot)?.shot;
}

/** Fire one Arrow IV at the hex and end the weapon phase. */
function shell(battle: ICatalogBattle, hex = targetHex(battle)) {
  const { session } = battle;
  const from = session.getSession().events.length;
  session.applyHexAttack({
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    weaponIds: [shot(battle, hex)!.weaponId],
  });
  session.advancePhase();
  return session.getSession().events.slice(from);
}

const of = <Payload>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

/** Play on to the landing after the next turn's movement, with this roll. */
function landWith(battle: ICatalogBattle, roll: readonly [number, number]) {
  battle.nextWeaponPhase();
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement)
    session.advancePhase();
  battle.load(roll);
  const from = session.getSession().events.length;
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  const [resolved] = of<IHexAttackResolvedPayload>(
    events,
    GameEventType.HexAttackResolved,
  );
  return { events, resolved };
}

describe('indirect artillery from the catalog', () => {
  it('fires now and lands after the movement of a later turn', () => {
    const battle = far();
    const { turn } = battle.session.getSession().currentState;
    expect(shot(battle)).toMatchObject({
      toHitNumber: 11,
      landsTurn: turn + 2,
    });
    const fired = shell(battle);
    const [launch] = of<IArtilleryFiredPayload>(
      fired,
      GameEventType.ArtilleryFired,
    );
    expect(launch).toMatchObject({ heat: 10, landsTurn: turn + 2 });
    expect(launch).not.toHaveProperty('hex');
    const types = fired.map(({ type }) => type);
    expect(types).toContain(GameEventType.AmmoConsumed);
    expect(types).not.toContain(GameEventType.HexAttackResolved);

    const { events, resolved } = landWith(battle, [6, 5]);
    expect(resolved).toMatchObject({
      hit: true,
      heat: 0,
      shotsFired: 0,
      firedTurn: turn,
      roll: 11,
    });
    const landing = events.find(
      ({ type }) => type === GameEventType.HexAttackResolved,
    )!;
    expect(landing).toMatchObject({
      turn: turn + 2,
      phase: GamePhase.Movement,
    });
    const damage = of<IDamageAppliedPayload>(
      events,
      GameEventType.DamageApplied,
    );
    expect(damage.reduce((sum, hit) => sum + hit.damage, 0)).toBe(20);
  });

  // CoreRulesArtillery.java against TWRulesArtillery.java.
  it('needs +4 instead of +7 under the Core rule, then lands by it', () => {
    const standard = far();
    const core = far({}, 'core_artillery');
    const named = (battle: ICatalogBattle) =>
      shot(battle)?.modifiers?.find(
        ({ name }) => name === 'Artillery indirect fire',
      )?.value;
    expect([named(standard), shot(standard)?.toHitNumber]).toEqual([7, 11]);
    expect([named(core), shot(core)?.toHitNumber]).toEqual([4, 8]);
    for (const battle of [standard, core]) shell(battle);
    expect(landWith(standard, [4, 4]).resolved).toMatchObject({
      toHitNumber: 11,
      hit: false,
    });
    expect(landWith(core, [4, 4]).resolved).toMatchObject({
      toHitNumber: 8,
      hit: true,
    });
  });

  it('keeps the numbers of direct and homing shots under the Core rule', () => {
    const numbers = (...rules: string[]) => {
      const battle = catalogBattle(ATLAS_C3, 12, undefined, rules);
      const homing = previewHexAttack({
        session: battle.session.getSession(),
        grid: createMinimalGrid(20),
        attackerId: 'attacker',
        hex: targetHex(battle),
        targetKind: 'artillery',
        homing: true,
        unitWeapons: battle.attacker.weapons,
      }).weapons.find((weapon) => weapon.shot)?.shot;
      return [shot(battle)?.toHitNumber, homing?.toHitNumber];
    };
    // Gunnery 4, +4 and +1 for the walk of the shooter.
    expect(numbers()).toEqual([9, 4]);
    expect(numbers('core_artillery')).toEqual([9, 4]);
  });

  it('costs the heat of the turn it is fired in, once', () => {
    const battle = far();
    shell(battle);
    const { session } = battle;
    while (session.getSession().currentState.phase !== GamePhase.Movement)
      session.advancePhase();
    const heat = () =>
      session
        .getSession()
        .events.filter(
          ({ type, payload }) =>
            type === GameEventType.HeatGenerated &&
            (payload as { source?: string }).source === 'firing',
        )
        .map(({ turn, payload }) => [
          turn,
          (payload as { amount: number }).amount,
        ]);
    const before = heat();
    expect(before.at(-1)?.[1]).toBe(10);
    landWith(battle, [6, 5]);
    while (session.getSession().currentState.phase !== GamePhase.End)
      session.advancePhase();
    expect(heat().filter(([, amount]) => amount > 0)).toHaveLength(1);
  });

  it('hits the hex, not the unit that has left it', () => {
    const battle = far();
    const { q, r } = targetHex(battle);
    const beside = { q: q + 3, r };
    shell(battle, beside);
    const { events, resolved } = landWith(battle, [6, 6]);
    expect(resolved).toMatchObject({ hit: true, landed: beside });
    expect(of(events, GameEventType.DamageApplied)).toHaveLength(0);
  });

  it('corrects each miss a friend saw, and hits a hex it has hit', () => {
    const battle = far();
    const aim = { ...targetHex(battle), q: targetHex(battle).q + 3 };
    const base = shot(battle, aim)!.toHitNumber!;
    shell(battle, aim);
    // The shooter sees the hex over open ground, so it corrects itself.
    const { resolved } = landWith(battle, [1, 2]);
    expect(resolved).toMatchObject({ hit: false, spotter: {} });
    battle.session.advancePhase();
    battle.nextWeaponPhase();
    expect(shot(battle, aim)).toMatchObject({ toHitNumber: base - 1 });
    expect(shot(battle)).toMatchObject({ toHitNumber: base });

    shell(battle, aim);
    expect(landWith(battle, [6, 6]).resolved.hit).toBe(true);
    expect(shot(battle, aim)?.toHitNumber).toBe(2);
  });

  it('takes a Forward Observer for the best spotter', () => {
    const battle = far({
      friend: ATLAS,
      abilities: { friend: ['forward_observer'] },
    });
    const aim = { ...targetHex(battle), q: targetHex(battle).q + 3 };
    shell(battle, aim);
    expect(landWith(battle, [1, 2]).resolved.spotter).toEqual({
      forwardObserver: true,
    });
    battle.session.advancePhase();
    battle.nextWeaponPhase();
    expect(shot(battle, aim)?.toHitNumber).toBe(8);
  });

  it('keeps the hex from the enemy until the shell lands', () => {
    const battle = far();
    shell(battle);
    battle.nextWeaponPhase();
    const after = battle.session.getSession();
    const order = after.events.find(
      ({ type }) => type === GameEventType.HexAttackDeclared,
    )!;
    const reveal = createSealedChoiceReveal(
      after.events,
      after.events.at(-1)!.sequence,
    );
    expect(reveal(order, () => true)).toBe(false);
    expect(filterSealedChoices(after, new Set(['target']))).not.toContain(
      order,
    );
    expect(filterSealedChoices(after, new Set(['attacker']))).toContain(order);
    expect(
      after.events.flatMap((event) =>
        sealedDeclarationsRevealedBy(after.events, event),
      ),
    ).not.toContain(order);
    expect(incomingShells(after.events)).toHaveLength(1);
    expect(
      incomingShells(filterSealedChoices(after, new Set(['target']))),
    ).toHaveLength(0);
  });

  it('sends a cruise missile at far targets only, for its damage', () => {
    const KALKI = 'vehicles/Kalki Cruise Missile Launcher';
    expect(shot(catalogBattle(KALKI, 12))).toBeUndefined();
    const battle = catalogBattle(KALKI, 20);
    const { landsTurn, damage } = shot(battle)!;
    const { turn } = battle.session.getSession().currentState;
    expect(landsTurn).toBe(turn + 2);
    expect(damage).toBeGreaterThanOrEqual(50);
    shell(battle);
    const { events } = landWith(battle, [6, 6]);
    const hits = of<IDamageAppliedPayload>(
      events,
      GameEventType.DamageApplied,
    ).filter(({ unitId }) => unitId === 'target');
    expect(hits.reduce((sum, hit) => sum + hit.damage, 0)).toBe(damage);
  });

  it('is ordered by the computer and flown by the simulator', () => {
    const battle = far();
    const { sequencedTurns: _, ...state } =
      battle.session.getSession().currentState;
    const events: IGameEvent[] = [];
    const context = {
      events,
      gameId: 'simulated',
      grid: createMinimalGrid(20),
      manifestsByUnit: new Map(),
    };
    const random = new SeededRandom(3);
    const after = runAttackPhase({
      ...context,
      state,
      botPlayer: {
        evaluateRetreat: () => null,
        playMovementPhase: () => null,
        playAttackPhase: () => null,
        playPhysicalAttackPhase: () => null,
      },
      invariantRunner: new InvariantRunner(),
      violations: [],
      random,
      weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
    });
    const [{ landsTurn }] = of<IArtilleryFiredPayload>(
      events,
      GameEventType.ArtilleryFired,
    );
    expect(landsTurn).toBe(state.turn + 2);
    expect(
      landRunnerArtillery({ ...after, turn: landsTurn - 1 }, context, random),
    ).toMatchObject({ turn: landsTurn - 1 });
    expect(of(events, GameEventType.HexAttackResolved)).toHaveLength(0);
    landRunnerArtillery({ ...after, turn: landsTurn }, context, random);
    expect(of(events, GameEventType.HexAttackResolved)).not.toHaveLength(0);
  });

  it('writes events the replay accepts and rebuilds the battle from', () => {
    const battle = far();
    shell(battle);
    landWith(battle, [6, 5]);
    const { events, currentState } = battle.session.getSession();
    for (const type of [
      GameEventType.HexAttackDeclared,
      GameEventType.ArtilleryFired,
      GameEventType.HexAttackResolved,
    ] as const) {
      const [payload] = of<IHexAttackDeclaredPayload>(events, type);
      const schema = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
        ({ eventType }) => eventType === type,
      )?.schemas[0];
      expect(schema?.parse(payload)).toEqual(payload);
    }
    const id = battle.session.getSession().id;
    expect(deriveState(id, events).units).toEqual(currentState.units);
  });
});
