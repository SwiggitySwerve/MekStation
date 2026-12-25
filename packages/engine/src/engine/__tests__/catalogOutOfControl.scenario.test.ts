/**
 * Aircraft out of control. Damage, an avionics or control surfaces hit and
 * heat call for control rolls; a failed one puts the aircraft out of control,
 * which adds 2 to its attacks until a recovery roll in a later End phase
 * (TWGameManager.java:17893-17912, 18609-18830, 17326-17372, 21400-21425;
 * ComputeAeroAttackerToHitMods.java:293-295, MegaMek 48fcb2f64a1b).
 */
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runControlRollPhase } from '@/simulation/runner/phases/controlRolls';
import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const FIRESTARTER = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const FIGHTER = 'aerospace/Ahab AHB-443';
const HOT_FIGHTER = 'aerospace/Ironsides IRN-SD3';

/** A hit on the nose armor. One die of an aircraft's hit takes two draws. */
const NOSE_HIT = [6, 6, 3, 3, 4, 3];
/** A failed roll, and one altitude lost by it. */
const FAIL = [1, 1, 1];
const PASS = [6, 6];

function finishTurn({ session }: ICatalogBattle): void {
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Initiative);
}

const checks = ({ session }: ICatalogBattle) =>
  session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.PSRResolved)
    .map(({ payload }) => payload as IPSRResolvedPayload)
    .filter(({ reasonCode }) => reasonCode === PSRTrigger.OutOfControl);

function flight({ session }: ICatalogBattle, unitId: string) {
  const { combatState } = session.getSession().currentState.units[unitId];
  if (combatState?.kind !== 'aero') throw new Error('Not an aircraft');
  return combatState.state;
}

/** A medium laser hits the fighter, and the turn ends on `endDice`. */
function strikeFighter(endDice: readonly number[]): ICatalogBattle {
  const battle = catalogBattle(FIRESTARTER, 1, FIGHTER);
  const laser = battle.attacker.weapons.find((w) => /laser/i.test(w.name))!;
  battle.fire([laser.id], NOSE_HIT);
  battle.load(endDice);
  finishTurn(battle);
  return battle;
}

/** The fighter's declared attack on the next turn. */
function fighterFires(battle: ICatalogBattle): IAttackDeclaredPayload {
  battle.nextWeaponPhase();
  const { session, attacker, target } = battle;
  const laser = target.weapons.find((w) => w.name === 'Large Laser')!;
  session.applyAttack(target.id, attacker.id, [laser.id]);
  return session
    .getSession()
    .events.findLast(({ type }) => type === GameEventType.AttackDeclared)!
    .payload as IAttackDeclaredPayload;
}

it('rolls in the End phase, and a failed roll costs control, not thrust', () => {
  const battle = strikeFighter(FAIL);

  expect(checks(battle)).toMatchObject([
    {
      unitId: 'target',
      reason: '5 damage',
      // Piloting 5, and +1 for a fighter in an atmosphere.
      targetNumber: 6,
      roll: 2,
      passed: false,
      outOfControl: true,
    },
  ]);
  expect(flight(battle, 'target')).toMatchObject({
    outOfControl: true,
    controlRollsFailed: 1,
    thrustPenalty: 0,
    currentSI: 9,
  });
});

it('leaves a fighter that passes in control', () => {
  const battle = strikeFighter(PASS);

  expect(checks(battle)).toMatchObject([{ passed: true, outOfControl: false }]);
  expect(flight(battle, 'target').outOfControl).toBeFalsy();
});

it('lets an out of control fighter fire, at +2', () => {
  const steady = fighterFires(strikeFighter(PASS));
  const wild = fighterFires(strikeFighter(FAIL));

  expect(wild.toHitNumber).toBe(steady.toHitNumber + 2);
  expect(wild.modifiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'Attacker Out of Control', value: 2 }),
    ]),
  );
});

it.each([
  ['recovers control on a passed roll', PASS, false],
  ['stays out of control on a failed one', FAIL, true],
])('%s the next turn', (_, dice, outOfControl) => {
  const battle = strikeFighter(FAIL);
  battle.nextWeaponPhase();
  battle.load(dice);
  finishTurn(battle);

  expect(checks(battle).slice(1)).toMatchObject([
    { reason: 'recovery', targetNumber: 6, outOfControl },
  ]);
  expect(flight(battle, 'target').outOfControl).toBe(outOfControl);
});

it('rolls for a fighter that ends the turn hot', () => {
  const battle = catalogBattle(HOT_FIGHTER, 3, FIRESTARTER);
  const ppcs = battle.attacker.weapons.filter((w) =>
    /ER (PPC|Large Laser)/.test(w.name),
  );
  // The nose guns make 27 heat on 20 points of sinks; both roll 2 and miss.
  battle.fire(
    ppcs.map(({ id }) => id),
    [1, 1, 1, 1],
  );
  battle.load(FAIL);
  finishTurn(battle);

  expect(checks(battle)).toMatchObject([
    { reason: '7 heat', targetNumber: 5, passed: false, outOfControl: true },
  ]);
});

it('rolls the same in the simulator', () => {
  const battle = catalogBattle(FIRESTARTER, 1, FIGHTER);
  const laser = battle.attacker.weapons.find((w) => /laser/i.test(w.name))!;
  battle.fire([laser.id], NOSE_HIT);
  const { currentState, events: fought } = battle.session.getSession();
  const events: IGameEvent[] = [...fought];

  const next = runControlRollPhase({
    state: currentState,
    events,
    gameId: 'simulated',
    random: new SeededRandom(2),
  });

  const [check] = events
    .slice(fought.length)
    .map(({ payload }) => payload as IPSRResolvedPayload);
  expect(check).toMatchObject({ unitId: 'target', reason: '5 damage' });
  const { combatState } = next.units.target;
  expect(next.units.target.destroyed).toBe(false);
  expect(combatState?.kind === 'aero' && combatState.state.outOfControl).toBe(
    !check.passed,
  );
});
