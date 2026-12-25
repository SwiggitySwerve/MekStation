/**
 * The setup rule that plays a battle without design quirks: a quirked unit then
 * fights as the same unit without them, and its recorded unit keeps them.
 */
import { createInitialState } from '@/simulation/runner/SimulationRunnerState';
import { GameSide } from '@/types/gameplay';
import { calculateSideInitiativeModifier } from '@/utils/gameplay/initiativeModifiers';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';
import { torsoTwistRange } from '@/utils/gameplay/weaponMountFiringArc';

import { catalogBattle } from './catalogBattle';
import { ATLAS, find, unit } from './catalogQuirks.test-helpers';
import { duelHydration } from './simulatedDuel';

const battleOf = (name: string, rules: readonly string[] = []) => {
  const { session, attacker } = catalogBattle(unit(name), 3, ATLAS, rules);
  const { currentState, units } = session.getSession();
  return {
    currentState,
    state: currentState.units[attacker.id],
    recorded: units.find(({ id }) => id === attacker.id),
    movement: session.getMovementCapability(attacker.id),
  };
};

const standUp = ({ state, movement }: ReturnType<typeof battleOf>) =>
  projectStandUpPsr({
    grid: undefined,
    unitState: { ...state, prone: true },
    unitPiloting: 5,
    movementCapability: movement ?? undefined,
  });

describe('a battle without quirks', () => {
  it('drops a command unit’s initiative bonus and keeps its quirks on record', () => {
    const on = battleOf('Emperor EMP-5A');
    const off = battleOf('Emperor EMP-5A', [QUIRKS_OFF]);

    expect(
      calculateSideInitiativeModifier(on.currentState, GameSide.Player),
    ).toBe(1);
    expect(
      calculateSideInitiativeModifier(off.currentState, GameSide.Player),
    ).toBe(0);
    expect(off.recorded?.unitQuirks).toContain('command_mech');
  });

  it('gives a unit without arms its +2 once, and none when quirks are off', () => {
    expect(standUp(battleOf('Catapult CPLT-C1')).modifier).toBe(2);
    expect(standUp(battleOf('Catapult CPLT-C1', [QUIRKS_OFF])).modifier).toBe(
      0,
    );
  });

  it('turns every torso one hexside', () => {
    const name = 'Battle Cobra A';
    expect(torsoTwistRange(battleOf(name).state)).toBe(2);
    expect(torsoTwistRange(battleOf(name, [QUIRKS_OFF]).state)).toBe(1);
  });

  it('is what the simulator plays too', () => {
    const hydration = duelHydration(find('Emperor EMP-5A'));
    const quirks = (optionalRules?: readonly string[]) =>
      createInitialState(
        {
          seed: 1,
          turnLimit: 1,
          mapRadius: 5,
          unitCount: { player: 1, opponent: 1 },
          ...(optionalRules ? { optionalRules } : {}),
        },
        hydration,
      ).units['player-1'].unitQuirks;
    expect(quirks()).toEqual(['command_mech']);
    expect(quirks([QUIRKS_OFF])).toEqual([]);
  });
});
