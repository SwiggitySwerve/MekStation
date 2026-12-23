/**
 * A player switches stealth armor off and on; the change waits for the next
 * turn. MegaMek 48fcb2f64a1b ArmorType.java:964, Mek.java:4251-4293,
 * HeatResolver.java:366, ServerHelper.java:494, TWGameManager.java:20933.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { electronicWarfareFromUnits } from '@/utils/gameplay/electronicWarfare';
import { stealthArmorHeat } from '@/utils/gameplay/heat';
import { mayOrderStealthArmorSwitch } from '@/utils/gameplay/stealthArmorSwitch';

import { catalogBattle } from './catalogBattle';

const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function stealthBattle() {
  const battle = catalogBattle(ATLAS, 9, ARCHER);
  // The Archer is the opponent's unit, which activates first.
  const { session, attacker: atlas } = battle;
  const state = () => session.getSession().currentState;
  const archer = () => state().units.target;
  /** The Atlas shoots the Archer and the turn's heat is taken. */
  function playTurn() {
    const { turn } = state();
    const weapon = atlas.weapons[0];
    session.applyAttack('target', 'attacker', []);
    session.applyAttack('attacker', 'target', [weapon.id]);
    const covering = electronicWarfareFromUnits(state().units).ecmSuites.filter(
      ({ entityId }) => entityId?.startsWith('target:'),
    ).length;
    battle.nextWeaponPhase();
    const events = session
      .getSession()
      .events.filter((event) => event.turn === turn);
    const shot = events
      .filter((event) => event.type === GameEventType.AttackDeclared)
      .map((event) => event.payload as IAttackDeclaredPayload)
      .find((payload) => payload.attackerId === 'attacker');
    if (!shot) throw new Error('The Atlas never fired');
    return {
      stealthToHit: shot.modifiers.some(({ name }) => name === 'Stealth Armor'),
      stealthHeat: events.reduce((heat, { payload }) => {
        const gained = payload as { source?: string; amount?: number };
        return gained.source === 'stealth_armor'
          ? heat + (gained.amount ?? 0)
          : heat;
      }, 0),
      covering,
    };
  }
  return { ...battle, archer, playTurn };
}

const ON = { stealthToHit: true, stealthHeat: 10, covering: 0 };
const OFF = { stealthToHit: false, stealthHeat: 0, covering: 1 };

describe('an Archer ARC-7L ordering its stealth armor', () => {
  it('switches off, then on again, from the next turn each time', () => {
    const { session, playTurn } = stealthBattle();

    session.switchStealthArmor('target', false);
    expect(playTurn()).toEqual(ON);
    expect(playTurn()).toEqual(OFF);

    session.switchStealthArmor('target', true);
    expect(playTurn()).toEqual(OFF);
    expect(playTurn()).toEqual(ON);
  });

  it('keeps its activation, and can take the order back', () => {
    const { session, archer, playTurn } = stealthBattle();
    const before = archer().lockState;

    session.switchStealthArmor('target', false);
    expect(archer().lockState).toBe(before);
    expect(archer().pendingStealthArmorOn).toBe(false);
    session.switchStealthArmor('target', true);
    expect(archer().pendingStealthArmorOn).toBeUndefined();

    expect(playTurn()).toEqual(ON);
    expect(playTurn()).toEqual(ON);
  });

  it('goes off, heat and all, when its ECM suite is destroyed', () => {
    const { archer } = stealthBattle();
    expect(stealthArmorHeat(archer())).toBe(10);
    const [suite] = archer().ecmSuites ?? [];
    const hit = { ...archer(), destroyedEquipment: [suite.sourceEquipmentId] };
    expect(stealthArmorHeat(hit)).toBe(0);
  });

  it('is refused to a unit without the armor, and without ECM to switch on', () => {
    const { session, archer } = stealthBattle();
    const now = session.getSession();
    expect(mayOrderStealthArmorSwitch(now, 'target')).toBe(true);
    expect(mayOrderStealthArmorSwitch(now, 'attacker')).toBe(false);

    const dark = { ...archer(), stealthArmorOn: false, ecmSuites: undefined };
    const units = { ...now.currentState.units, target: dark };
    expect(
      mayOrderStealthArmorSwitch(
        { ...now, currentState: { ...now.currentState, units } },
        'target',
      ),
    ).toBe(false);
  });
});
