/**
 * Real `InteractiveSession.pivotTurret` lifecycle for a chin-turret vehicle.
 *
 * Local rule (not Java parity), in `weaponAttackBuilder.RULES.md`: charges +1
 * `Chin Turret Pivot` only to weapons in a chin turret that pivoted this turn,
 * never to body weapons. The pivot is the current turn's recorded
 * `FacingChanged` event, so it must survive reconstruction from the log and
 * lapse at the next turn.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IGameSession,
  IToHitModifier,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
} from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { pivotVehicleTurret } from '@/utils/gameplay/gameSessionVehiclePivot';

import type { IAdaptedUnit } from '../types';

import { InteractiveSession } from '../InteractiveSession';
import { buildWeaponAttackSession, newEvents } from './attackSessionFixtures';
import { chinVehicleInit, makeVehicleLaser } from './rangedVehicleFixtures';

const PIVOT = 'Chin Turret Pivot';

const chin = makeVehicleLaser(
  'chin-laser',
  VehicleLocation.TURRET,
  true,
  TurretType.CHIN,
);
const body = makeVehicleLaser('body-laser', VehicleLocation.FRONT, false);
const vehicleInit = chinVehicleInit(GroundMotionType.TRACKED);

/** Turn 2 WeaponAttack: tracked chin-turret vehicle p1 at 0,0 facing N, e1 two hexes north. */
function baseSession(turn1Mutations?: (s: IGameSession) => IGameSession) {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
        details: { unitType: UnitType.VEHICLE, vehicleInit },
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
      },
    ],
    turn1Mutations,
  });
}

function adapted(
  session: IGameSession,
  id: string,
  weapons: readonly IWeapon[],
): IAdaptedUnit {
  return {
    ...session.currentState.units[id],
    ...(id === 'p1' ? { vehicleInit } : {}),
    weapons,
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function live(session: IGameSession, d6 = () => 2): InteractiveSession {
  return InteractiveSession.fromHydratedSession(session, {
    random: new SeededRandom(7),
    d6Roller: d6,
    playerUnits: [adapted(session, 'p1', [chin, body])],
    opponentUnits: [adapted(session, 'e1', [])],
    suppressOutcomePublication: true,
  });
}

function reconstruct(session: IGameSession): IGameSession {
  return hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)) as IGameEvent[],
  );
}

const pivotValues = (mods: readonly IToHitModifier[] | undefined) =>
  (mods ?? []).filter((m) => m.name === PIVOT).map((m) => m.value);

/** Per-mount TN and pivot modifiers from the AttackDeclared the real API wrote. */
function declareVolley(
  engine: InteractiveSession,
  weapons: readonly IWeapon[],
) {
  const before = engine.getSession();
  engine.applyAttack(
    'p1',
    'e1',
    weapons.map((w) => w.id),
  );
  const declared = newEvents(before, engine.getSession()).find(
    (e) => e.type === GameEventType.AttackDeclared,
  );
  if (!declared) throw new Error('applyAttack declared nothing');
  const payload = declared.payload as IAttackDeclaredPayload;
  const perMount = new Map(
    (payload.weaponAttacks ?? []).map((a) => [a.weaponId, a]),
  );
  const shot = (w: IWeapon) => {
    const entry = perMount.get(w.id);
    return {
      tn: entry?.toHitNumber ?? payload.toHitNumber,
      pivot: pivotValues(entry?.modifiers ?? payload.modifiers),
    };
  };
  return {
    summary: { tn: payload.toHitNumber, pivot: pivotValues(payload.modifiers) },
    chin: shot(chin),
    body: shot(body),
  };
}

function facingEvents(before: IGameSession, after: IGameSession) {
  return newEvents(before, after).filter(
    (e) => e.type === GameEventType.FacingChanged,
  );
}

describe('InteractiveSession.pivotTurret (chin turret, local rule)', () => {
  it('records only the secondary facing through the real API', () => {
    const engine = live(baseSession());
    const before = engine.getSession();
    engine.pivotTurret('p1', Facing.Northeast);
    expect(facingEvents(before, engine.getSession())).toMatchObject([
      {
        turn: 2,
        phase: GamePhase.WeaponAttack,
        payload: { unitId: 'p1', secondaryFacing: Facing.Northeast },
      },
    ]);
    expect(engine.getState().units.p1).toMatchObject({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
    });
    // The pivot is derived from the log, never stamped onto combat state.
    const combat = engine.getState().units.p1.combatState;
    expect(
      combat?.kind === 'vehicle' && combat.state.turretPivotedThisTurn,
    ).toBeFalsy();
  });

  it('refuses a locked turret without appending', () => {
    const locked = baseSession((s) =>
      appendEvent(
        s,
        createCriticalHitResolvedEvent({
          gameId: s.id,
          sequence: s.events.length,
          turn: s.currentState.turn,
          phase: GamePhase.WeaponAttack,
          unitId: 'p1',
          location: VehicleLocation.TURRET,
          slotIndex: 0,
          componentType: 'vehicle_critical',
          componentName: 'Turret locked',
          effect: 'turret_locked',
          destroyed: false,
        }),
      ),
    );
    const combat = locked.currentState.units.p1.combatState;
    expect(
      combat?.kind === 'vehicle' && combat.state.turretLock.primaryLocked,
    ).toBe(true);
    const engine = live(locked);
    const before = engine.getSession();
    engine.pivotTurret('p1', Facing.Northeast);
    expect(engine.getSession().events).toHaveLength(before.events.length);
    expect(engine.getState().units.p1.secondaryFacing ?? Facing.North).toBe(
      Facing.North,
    );
  });

  it('refuses a destroyed turret without appending', () => {
    const destroyed = baseSession((s) =>
      appendEvent(
        s,
        createDamageAppliedEvent({
          gameId: s.id,
          sequence: s.events.length,
          turn: s.currentState.turn,
          phase: GamePhase.WeaponAttack,
          unitId: 'p1',
          location: VehicleLocation.TURRET,
          damage: 15,
          armorRemaining: 0,
          structureRemaining: 0,
          locationDestroyed: true,
        }),
      ),
    );
    const combat = destroyed.currentState.units.p1.combatState;
    expect(
      combat?.kind === 'vehicle' && combat.state.destroyedLocations,
    ).toContain(VehicleLocation.TURRET);
    expect(
      combat?.kind === 'vehicle' && combat.state.turretLock.primaryLocked,
    ).toBe(false);
    const engine = live(destroyed);
    const before = engine.getSession();
    engine.pivotTurret('p1', Facing.Northeast);
    expect(engine.getSession().events).toHaveLength(before.events.length);
  });

  it('refuses no-op, non-vehicle and post-declaration pivots without appending', () => {
    const engine = live(baseSession());
    const before = engine.getSession();
    engine.pivotTurret('p1', Facing.North);
    engine.pivotTurret('e1', Facing.Northeast);
    expect(engine.getSession()).toBe(before);
    engine.applyAttack('p1', 'e1', [body.id]);
    const declared = engine.getSession();
    engine.pivotTurret('p1', Facing.Northeast);
    expect(engine.getSession().events).toHaveLength(declared.events.length);
  });

  it.each([
    ['turret-first', [chin, body]],
    ['body-first', [body, chin]],
  ] as const)(
    'keeps a same-turn pivot across reconstruction with per-mount TN (%s)',
    (_order, weapons) => {
      const engine = live(baseSession());
      engine.pivotTurret('p1', Facing.Northeast);
      // A turret turns once a turn (Tank.java:550-553), so it cannot turn back.
      engine.pivotTurret('p1', Facing.North);
      expect(facingEvents(baseSession(), engine.getSession())).toHaveLength(1);

      const recovered = live(reconstruct(engine.getSession()));
      expect(recovered.getState().turn).toBe(2);
      const shots = declareVolley(recovered, weapons);
      // Mixed hull/turret volley: neutral base summary, +1 only on the chin mount.
      expect(shots.summary).toEqual({ tn: 4, pivot: [] });
      expect(shots.chin).toEqual({ tn: 5, pivot: [1] });
      expect(shots.body).toEqual({ tn: 4, pivot: [] });

      // The engine resolves each mount at its own TN: 2d6 = 4 misses 5, hits 4.
      const declared = recovered.getSession();
      recovered.advancePhase();
      const resolved = newEvents(declared, recovered.getSession())
        .filter((e) => e.type === GameEventType.AttackResolved)
        .map((e) => e.payload as IAttackResolvedPayload);
      expect(resolved).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            weaponId: chin.id,
            roll: 4,
            toHitNumber: 5,
            hit: false,
          }),
          expect.objectContaining({
            weaponId: body.id,
            roll: 4,
            toHitNumber: 4,
            hit: true,
          }),
        ]),
      );
      expect(resolved).toHaveLength(2);
    },
  );

  it('charges nothing without a pivot (control)', () => {
    const shots = declareVolley(live(baseSession()), [chin, body]);
    expect(shots.chin).toEqual({ tn: 4, pivot: [] });
    expect(shots.body).toEqual({ tn: 4, pivot: [] });
  });

  it('expires at the next turn and allows a fresh pivot then', () => {
    const engine = live(baseSession());
    engine.pivotTurret('p1', Facing.Northeast);
    expect(
      declareVolley(live(reconstruct(engine.getSession())), [chin]).chin,
    ).toEqual({
      tn: 5,
      pivot: [1],
    });

    let guard = 0;
    while (
      !(
        engine.getState().turn === 3 &&
        engine.getState().phase === GamePhase.WeaponAttack
      )
    ) {
      if (++guard > 12) throw new Error('did not reach turn 3 WeaponAttack');
      engine.advancePhase();
    }
    const nextTurn = live(reconstruct(engine.getSession()));
    // The turret faces forward again (Tank.java:1124-1127).
    expect(nextTurn.getState().units.p1.secondaryFacing).toBe(Facing.North);
    expect(declareVolley(nextTurn, [chin, body])).toMatchObject({
      chin: { tn: 4, pivot: [] },
      body: { tn: 4, pivot: [] },
    });

    // Turn 3 initiative puts e1 first. Where units take turns one by one, p1 may
    // not pivot before its own; where a side acts as a whole it may.
    const fresh = live(reconstruct(engine.getSession()));
    const quick = fresh.getSession();
    const oneByOne: IGameSession = {
      ...quick,
      currentState: { ...quick.currentState, sequencedTurns: true },
    };
    expect(pivotVehicleTurret(oneByOne, 'p1', Facing.Northeast)).toBe(oneByOne);
    const before = fresh.getSession();
    fresh.pivotTurret('p1', Facing.Northeast);
    expect(facingEvents(before, fresh.getSession())).toMatchObject([
      { turn: 3 },
    ]);
    expect(declareVolley(fresh, [chin]).chin).toEqual({ tn: 5, pivot: [1] });
  });
});
