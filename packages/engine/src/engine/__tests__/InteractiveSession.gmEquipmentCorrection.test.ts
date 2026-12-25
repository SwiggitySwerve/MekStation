/**
 * A game master takes one critical hit back. What it destroyed works again,
 * what other hits destroyed does not, and the hit stays in the log as rolled.
 */
import type {
  ICriticalHitResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { getGmCorrectionRefusal } from '@/utils/gameplay/gmCorrectionRules';
import {
  gmEquipmentCorrection,
  hitsTakenBack,
  restorableHits,
} from '@/utils/gameplay/gmEquipmentCorrection';

import type { InteractiveSession } from '../InteractiveSession';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';
import { recordHit, recordPayload } from './recordHit';

const MECHS = 'battlemechs/';
const ATLAS = `${MECHS}2-star-league/standard/Atlas AS7-D`;
const CLAWS = `${MECHS}3-succession-wars/experimental/Crusader CRD-3R (Crael)`;
const TALONS = `${MECHS}6-dark-age/experimental/Caesar CES-5D`;
const JUMPER = `${MECHS}1-age-of-war/advanced/Guillotine GLT-3N`;
const COMPUTER = `${MECHS}3-succession-wars/advanced/Dasher D`;
const TANK = "vehicles/Manticore Heavy Tank 'The Ballista'";

const target = (session: InteractiveSession): IUnitGameState =>
  session.getState().units.target;

function takeBack(session: InteractiveSession, hitSequence: number): void {
  const worked = gmEquipmentCorrection(session.getSession(), hitSequence);
  if ('refusal' in worked) throw new Error(worked.refusal);
  // As a hosted order travels.
  const sent = gmCorrectionSchema.parse(
    JSON.parse(JSON.stringify(worked.correction)),
  );
  expect(sent).toEqual(worked.correction);
  session.applyGmCorrection(sent);
}

function refusal(
  session: InteractiveSession,
  hitSequence: number,
): string | undefined {
  const worked = gmEquipmentCorrection(session.getSession(), hitSequence);
  return 'refusal' in worked ? worked.refusal : undefined;
}

const offered = (session: InteractiveSession): readonly number[] =>
  restorableHits(session.getSession()).map(({ hitSequence }) => hitSequence);

const repairs = (session: InteractiveSession) => {
  const delta = deriveUnitCombatDeltas(session.getSession()).find(
    ({ unitId }) => unitId === 'target',
  )!;
  return {
    hits: (delta.criticalHits ?? []).map(({ slotIndex }) => slotIndex),
    names: delta.destroyedComponents,
  };
};

/** The live state, a replay of the log and its stored form must all agree. */
function expectKept(session: InteractiveSession): void {
  const { id, events, currentState } = session.getSession();
  const stored = JSON.parse(JSON.stringify(events)) as typeof events;
  expect(deriveState(id, stored).units).toEqual(currentState.units);
  expect(hydrateGameSessionFromEvents(id, stored).currentState.units).toEqual(
    currentState.units,
  );
}

const works = (session: InteractiveSession, location: string, slot: number) =>
  target(session).criticalSlotManifest![location].find(
    (entry) => entry.slotIndex === slot,
  )!.destroyed === false;

describe('GM correction of a critical hit', () => {
  it('leaves the unit exactly as if the hit had never happened', () => {
    // Weapon, heat sink, jump jet, claw, talon, targeting computer.
    for (const [unit, location, slot] of [
      [ATLAS, 'left_arm', 5],
      [ATLAS, 'left_arm', 4],
      [JUMPER, 'left_torso', 7],
      [CLAWS, 'left_arm', 3],
      [TALONS, 'left_leg', 4],
      [COMPUTER, 'right_torso', 6],
    ] as const) {
      const { session } = catalogBattle(ATLAS, 3, unit);
      const whole = target(session);
      const hit = recordHit(session, location, slot);
      expect(target(session)).not.toEqual(whole);
      expect(offered(session)).toEqual([hit]);
      const rolled = session.getSession().events.slice();
      takeBack(session, hit);
      expect(target(session)).toEqual(whole);
      expect(session.getSession().events.slice(0, rolled.length)).toEqual(
        rolled,
      );
      expect(repairs(session)).toEqual({ hits: [], names: [] });
      expect(offered(session)).toEqual([]);
      expect(refusal(session, hit)).toMatch(/already been taken back/);
      expectKept(session);
    }
  });

  it('gives back one of two lost pieces of the same name', () => {
    const { session } = catalogBattle(ATLAS, 3, CLAWS);
    const left = recordHit(session, 'left_arm', 3);
    const right = recordHit(session, 'right_arm', 3);
    expect(target(session).destroyedEquipment).toHaveLength(1);
    takeBack(session, left);
    expect(target(session)).toMatchObject({
      leftArmHasClaw: true,
      rightArmHasClaw: false,
    });
    // The other claw is still lost under the same name.
    expect(target(session).destroyedEquipment).toHaveLength(1);
    expect(repairs(session)).toMatchObject({ hits: [3] });
    takeBack(session, right);
    expect(target(session)).toMatchObject({ rightArmHasClaw: true });
    expect(target(session).destroyedEquipment).toEqual([]);
    expectKept(session);
  });

  it('keeps a weapon lost while another hit on it stands', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const first = recordHit(session, 'right_torso', 0);
    const second = recordHit(session, 'right_torso', 1);
    takeBack(session, first);
    expect(target(session).componentDamage!.weaponsDestroyed).toHaveLength(1);
    expect(works(session, 'right_torso', 0)).toBe(true);
    expect(works(session, 'right_torso', 1)).toBe(false);
    takeBack(session, second);
    expect(target(session).componentDamage!.weaponsDestroyed).toEqual([]);
    expectKept(session);
  });

  it('counts a later hit on the slot that works again', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const first = recordHit(session, 'left_arm', 5);
    takeBack(session, first);
    battle.nextWeaponPhase();
    const later = recordHit(session, 'left_arm', 5);
    expect(target(session).componentDamage!.weaponsDestroyed).toHaveLength(1);
    expect(repairs(session).hits).toEqual([5]);
    expect(offered(session)).toEqual([later]);
    takeBack(session, later);
    expect(target(session).componentDamage!.weaponsDestroyed).toEqual([]);
    expect([...hitsTakenBack(session.getSession().events)]).toEqual([
      first,
      later,
    ]);
    expectKept(session);
  });

  it('restores nothing in a location that was destroyed, even one given back', () => {
    const { session } = catalogBattle(ATLAS, 3, CLAWS);
    const hit = recordHit(session, 'left_arm', 3);
    const other = recordHit(session, 'right_arm', 3);
    const arm = { family: 'damage', unitId: 'target', location: 'left_arm' };
    const { armor, structure } = target(session);
    const set = (points: object) =>
      session.applyGmCorrection({ ...arm, ...points } as Parameters<
        typeof session.applyGmCorrection
      >[0]);
    set({ armor: 0, structure: 0 });
    expect(offered(session)).toEqual([other]);
    expect(refusal(session, hit)).toMatch(/location was destroyed as well/);
    set({ armor: armor.left_arm, structure: structure.left_arm });
    expect(target(session).destroyedLocations).toEqual([]);
    expect(refusal(session, hit)).toMatch(/location was destroyed as well/);
    expect(offered(session)).toEqual([other]);
  });

  it("gives a vehicle's gun back, and says why another hit stays", () => {
    const { session } = catalogBattle(ATLAS, 3, TANK);
    const whole = target(session);
    const hit = {
      unitId: 'target',
      location: 'turret',
      slotIndex: 0,
      componentType: 'weapon',
      componentName: 'PPC',
      weaponId: 'gun-1',
      effect: 'weapon_destroyed',
      destroyed: true,
    } satisfies ICriticalHitResolvedPayload;
    const type = GameEventType.CriticalHitResolved;
    const { weaponId: _, ...nameless } = hit;
    const sensors = {
      ...nameless,
      componentType: 'sensor',
      componentName: 'Sensors',
      effect: 'sensor_hit',
      destroyed: false,
    };
    const gun = recordPayload(session, type, hit);
    expect(target(session).componentDamage).toMatchObject({
      weaponsDestroyed: ['gun-1'],
      vehicleCriticalsByLocation: { turret: { weaponsDestroyed: 1 } },
    });
    takeBack(session, gun);
    const { componentDamage, ...rest } = target(session);
    const { componentDamage: before, ...unhurt } = whole;
    expect(rest).toEqual(unhurt);
    expect(componentDamage).toMatchObject(before!);
    expect(componentDamage!.vehicleCriticalsByLocation).toEqual({});
    expect(repairs(session).hits).toEqual([]);
    expectKept(session);

    expect(refusal(session, recordPayload(session, type, sensors))).toMatch(
      /only a destroyed gun/,
    );
    expect(refusal(session, recordPayload(session, type, nameless))).toMatch(
      /did not record which gun/,
    );
    expect(
      refusal(
        session,
        recordPayload(session, type, { ...hit, explosionDamage: 20 }),
      ),
    ).toMatch(/exploded/);
    expect(offered(session)).toEqual([]);
  });

  it('refuses what is not equipment, and records nothing', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const manifest = target(session).criticalSlotManifest!;
    const slotOf = (type: string) => {
      for (const [location, slots] of Object.entries(manifest))
        for (const slot of slots)
          if (slot.componentType === type)
            return [location, slot.slotIndex] as const;
      throw new Error(`No ${type}`);
    };
    for (const type of ['engine', 'gyro', 'sensor', 'life_support', 'actuator'])
      expect(refusal(session, recordHit(session, ...slotOf(type)))).toMatch(
        /^Only weapons, equipment, heat sinks and jump jets/,
      );
    const [location, slotIndex] = slotOf('ammo');
    for (const [payload, reason] of [
      [{ componentType: 'ammo' }, /^Only weapons/],
      [{ componentType: 'cockpit' }, /^Only weapons/],
      [{ componentType: 'weapon', explosionDamage: 20 }, /exploded/],
      [{ componentType: 'equipment', destroyed: false }, /destroyed nothing/],
    ] as const)
      expect(
        refusal(
          session,
          recordPayload(session, GameEventType.CriticalHitResolved, {
            unitId: 'target',
            location,
            slotIndex,
            componentName: 'Piece',
            effect: 'hit',
            destroyed: true,
            ...payload,
          }),
        ),
      ).toMatch(reason);
    expect(offered(session)).toEqual([]);
    expect(refusal(session, 0)).toMatch(/^Choose equipment/);

    // A correction is the battle's own sum, whoever sends it.
    const hit = recordHit(session, 'left_arm', 5);
    const worked = gmEquipmentCorrection(session.getSession(), hit);
    if ('refusal' in worked) throw new Error(worked.refusal);
    const honest = worked.correction;
    const { events } = session.getSession();
    for (const forged of [
      { ...honest, unitId: 'attacker' },
      { ...honest, gear: { partialWingJumpBonus: 9 } },
      { ...honest, slots: [] },
    ])
      expect(() => session.applyGmCorrection(forged)).toThrow(/moved on/);
    expect(session.getSession().events).toHaveLength(events.length);
    // Another hit since then changes the sum.
    recordHit(session, 'right_arm', 5);
    expect(() => session.applyGmCorrection(honest)).toThrow(/moved on/);

    const game = session.getSession();
    expect(
      getGmCorrectionRefusal(
        { ...game, config: { ...game.config, fogOfWar: true } },
        createMinimalGrid(20),
        honest,
      ),
    ).toBe('A battle with hidden information takes no corrections.');
  });

  it('is undone when the log goes back to before it', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const hit = recordHit(session, 'left_arm', 5);
    const hurt = target(session);
    const { id, events } = session.getSession();
    takeBack(session, hit);
    const back = hydrateGameSessionFromEvents(id, events);
    expect(back.currentState.units.target).toEqual(hurt);
    expect(restorableHits(back).map((entry) => entry.hitSequence)).toEqual([
      hit,
    ]);
  });

  it('holds when the battle goes on and ends', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const laser = recordHit(session, 'left_arm', 5);
    recordHit(session, 'left_arm', 4);
    takeBack(session, laser);
    battle.nextWeaponPhase();
    session.concede(GameSide.Player);
    expect(session.getSession().currentState.status).toBe('completed');
    expect(repairs(session).hits).toEqual([4]);
    expectKept(session);
    expect(() =>
      session.applyGmCorrection({ family: 'heat', unitId: 'target', heat: 1 }),
    ).toThrow(/not in play/);
  });

  it('refuses a kind of correction it does not know', () => {
    expect(
      gmCorrectionSchema.safeParse({ family: 'later', unitId: 'target' })
        .success,
    ).toBe(false);
  });
});
