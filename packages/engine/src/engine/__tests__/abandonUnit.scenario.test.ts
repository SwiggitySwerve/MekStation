/** The computer's pilot ejects from a 'Mech that withdraws and cannot move. */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { entryAt } from '@/utils/indexed';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LEAVING: Partial<IUnitGameState> = {
  isRetreating: true,
  retreatTargetEdge: 'north',
};
const NO_GYRO = {
  prone: true,
  componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, gyroHits: 2 },
};

/** Whether the pilot ejects as the computer moves the unit in this state. */
function ejects(state: Partial<IUnitGameState>): boolean {
  const { session } = catalogBattle(ATLAS, 5, ATLAS);
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const posed = {
    ...currentState,
    units: {
      ...currentState.units,
      attacker: { ...entryAt(currentState.units, 'attacker'), ...state },
    },
  };
  stampFoldRevision(posed, events);
  held.session = { ...held.session, currentState: posed };
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.runAITurn(GameSide.Player);
  const out = session.getSession();
  const left = out.events.some(
    ({ type }) => type === GameEventType.UnitEjected,
  );
  expect(entryAt(out.currentState.units, 'attacker').hasEjected ?? false).toBe(
    left,
  );
  return left;
}

it('leaves a wreck at its edge too, since only one that can walk leaves by it', () => {
  const { mapRadius } = catalogBattle(ATLAS, 5, ATLAS).session.getSession()
    .config;
  const position = { q: 0, r: -mapRadius };
  expect(ejects({ ...LEAVING, ...NO_GYRO, position })).toBe(true);
});

it.each<[string, Partial<IUnitGameState>, boolean]>([
  ['cannot stand up again', { ...LEAVING, ...NO_GYRO }, true],
  ['needs a 10 to stand up', { ...LEAVING, prone: true, piloting: 10 }, true],
  ['is likely to stand up', { ...LEAVING, prone: true, piloting: 5 }, false],
  ['can walk', LEAVING, false],
  ['does not withdraw', NO_GYRO, false],
  ['waits until it has cooled', { ...LEAVING, heat: 25 }, false],
  [
    'gains more heat than it sheds',
    {
      ...LEAVING,
      heat: 25,
      componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, engineHits: 2 },
      heatSinks: 8,
    },
    true,
  ],
  [
    'only its stealth armor, which it can switch off, keeps hot',
    {
      ...LEAVING,
      heat: 25,
      heatSinks: 8,
      hasStealthArmor: true,
      ecmSuites: [{ type: 'guardian', sourceEquipmentId: 'ecm' }],
    },
    false,
  ],
])('one that %s', (_name, state, expected) => {
  expect(ejects(state)).toBe(expected);
});
