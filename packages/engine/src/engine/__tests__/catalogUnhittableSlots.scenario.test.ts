/**
 * Critical hits never land on armor, internal structure and the other slots
 * that cannot be hit, and go to the next location inward where nothing else is
 * left (MegaMek 48fcb2f64a1b CriticalSlot.java:163, Entity.java:6250-6289,
 * TWGameManager.java:23436-23485).
 */
import type { CombatLocation, IGameSession } from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  type ICriticalHitResolvedPayload,
} from '@/types/gameplay';
import {
  criticalHitLocation,
  isSlotIntact,
} from '@/utils/gameplay/criticalHitResolution/resolverState';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';

import { catalogBattle } from './catalogBattle';

const HERMES = 'battlemechs/2-star-league/advanced/Hermes HER-1S';
/** Stealth and Endo Steel. */
const ANUBIS = 'battlemechs/4-clan-invasion/advanced/Anubis ABS-3L';
/** Reactive armor and Endo Steel. */
const LONGSHOT = 'battlemechs/4-clan-invasion/standard/Longshot LNG-2';

/** Every pair of dice in turn, so each slot comes up as often as it can. */
function everyPair(): () => number {
  let drawn = 0;
  return () => {
    const pair = Math.floor(drawn / 2) % 36;
    return drawn++ % 2 === 0 ? Math.floor(pair / 6) + 1 : (pair % 6) + 1;
  };
}

/** The battle after so many critical hits on a location of the target. */
const struck = (
  session: IGameSession,
  location: CombatLocation,
  hits: number,
  d6Roller = everyPair(),
  phase = GamePhase.PhysicalAttack,
): IGameSession =>
  appendPhysicalCriticalChecks(session, {
    unitId: 'target',
    sourceUnitId: 'attacker',
    locations: [location],
    d6Roller,
    hits,
    phase,
  });

const crits = (
  session: IGameSession,
  ...hit: [CombatLocation, number, (() => number)?]
): readonly ICriticalHitResolvedPayload[] =>
  struck(session, ...hit)
    .events.slice(session.events.length)
    .filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => payload as ICriticalHitResolvedPayload);

const battleWith = (file: string): IGameSession =>
  catalogBattle(file, 4, file).session.getSession();

/** After as many hits as the location has slots, only the others are left. */
const emptied = (
  session: IGameSession,
  location: CombatLocation,
  phase = GamePhase.WeaponAttack,
) => struck(session, location, 12, everyPair(), phase);

/** The side torso with a working weapon, shot off in the given phase. */
const withoutLeftTorso = (session: IGameSession, phase: GamePhase) =>
  appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase,
      unitId: 'target',
      location: 'left_torso',
      damage: 40,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );

describe('the slots a critical hit can find', () => {
  it.each([
    [
      HERMES,
      ['Shoulder', 'Upper Arm Actuator', 'Lower Arm Actuator', 'Flamer'],
    ],
    [
      ANUBIS,
      [
        'Shoulder',
        'Upper Arm Actuator',
        'Lower Arm Actuator',
        'ISERSmallLaser',
      ],
    ],
  ])('are the arm’s working parts on %s', (file, parts) => {
    const names = new Set(
      Array.from({ length: 12 }, (_, slot) => {
        const dice = [slot < 6 ? 1 : 2, (slot % 6) + 1];
        const rest = everyPair();
        return crits(
          battleWith(file),
          'left_arm',
          1,
          () => dice.shift() ?? rest(),
        );
      }).flatMap((found) => found.map(({ componentName }) => componentName)),
    );
    expect(names).toEqual(new Set(parts));
  });

  it('still count Endo Steel as part of what a lost arm takes with it', () => {
    const { criticalSlotManifest } =
      battleWith(HERMES).currentState.units.target;
    expect(criticalSlotManifest?.left_arm.filter(isSlotIntact)).toHaveLength(
      12,
    );
  });
});

describe('a location with nothing a critical hit can find', () => {
  it('passes the hit inward when it holds only Endo Steel', () => {
    const [hit] = crits(battleWith(HERMES), 'left_torso', 1);
    expect(hit).toMatchObject({
      location: 'center_torso',
      componentType: 'engine',
    });
  });

  it('passes the hit through more than one location', () => {
    const [hit] = crits(
      emptied(battleWith(HERMES), 'right_arm'),
      'right_arm',
      1,
    );
    expect(hit.location).toBe('center_torso');
  });

  it('passes the hit inward once everything else in it is destroyed', () => {
    const [hit] = crits(emptied(battleWith(ANUBIS), 'left_leg'), 'left_leg', 1);
    expect(hit.location).toBe('left_torso');
  });

  it('keeps the hit when the location lost its last slot in this phase', () => {
    expect(
      crits(
        emptied(battleWith(ANUBIS), 'left_leg', GamePhase.PhysicalAttack),
        'left_leg',
        1,
      ),
    ).toEqual([]);
  });

  it('is a torso lost in an earlier phase, but not one lost in this phase', () => {
    const battle = battleWith(ANUBIS);
    const hitsOn = (phase: GamePhase) =>
      crits(withoutLeftTorso(battle, phase), 'left_torso', 1);
    expect(crits(battle, 'left_torso', 1)[0].location).toBe('left_torso');
    expect(hitsOn(GamePhase.WeaponAttack)[0].location).toBe('center_torso');
    expect(hitsOn(GamePhase.PhysicalAttack)).toEqual([]);
  });

  it('stops there for the hits that no slot is left for', () => {
    // Six hits: the location is chosen once, before the first of them.
    const found = crits(battleWith(HERMES), 'left_arm', 6);
    expect(found.map(({ location }) => location)).toEqual(
      Array.from({ length: 4 }, () => 'left_arm'),
    );
  });
});

describe('Reactive armor (TWGameManager.java:23436-23452)', () => {
  it('takes the hit while the location has armor and nothing else is left', () => {
    expect(
      crits(emptied(battleWith(LONGSHOT), 'left_arm'), 'left_arm', 1),
    ).toEqual([]);
  });

  it('lets the hit pass inward once the armor is gone', () => {
    const empty = emptied(battleWith(LONGSHOT), 'left_arm');
    const bare = appendEvent(
      empty,
      createDamageAppliedEvent({
        gameId: empty.id,
        sequence: empty.events.length,
        turn: empty.currentState.turn,
        phase: empty.currentState.phase,
        unitId: 'target',
        location: 'left_arm',
        damage: 7,
        armorRemaining: 0,
        structureRemaining: 1,
        locationDestroyed: false,
      }),
    );
    expect(crits(bare, 'left_arm', 1)[0].location).toBe('left_torso');
  });

  // No catalog 'Mech has Reactive armor beside neither engine nor ammunition.
  it('stops no hit that only passes through', () => {
    const slots =
      battleWith(LONGSHOT).currentState.units.target.criticalSlotManifest!;
    const spent = slots.left_torso.map((slot) => ({
      ...slot,
      destroyed: true,
    }));
    const manifest = { ...slots, left_arm: [], left_torso: spent };
    const unit = { target: { armor: { left_arm: 0, left_torso: 9 } } };
    expect(criticalHitLocation(manifest, 'left_torso', unit)).toBe(
      'left_torso',
    );
    expect(criticalHitLocation(manifest, 'left_arm', unit)).toBe(
      'center_torso',
    );
  });
});
