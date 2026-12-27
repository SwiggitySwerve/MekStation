/** Holding and passing in the movement phase, played out for each kind of
 * unit: the controls offer one of them wherever both end the same. */
import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { stayOrders } from '@/utils/gameplay/movement';

import { catalogBattle, catalogUnitFiles } from './catalogBattle';

type Patch = (unit: IUnitGameState) => Partial<IUnitGameState>;

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R';
const unitFile = (family: string, name: RegExp) =>
  catalogUnitFiles(family).find((file) => name.test(file))!;

/** The unit right after the order, or null when the order was refused. */
function staying(file: string, order: 'hold' | 'pass', patch?: Patch) {
  const { session, attacker } = catalogBattle(file, 6);
  for (let step = 0; step < 12; step += 1) {
    if (session.getState().phase === GamePhase.Movement) break;
    session.advancePhase();
  }
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const start = currentState.units[attacker.id]!;
  if (patch) {
    const next = {
      ...currentState,
      units: {
        ...currentState.units,
        [attacker.id]: { ...start, ...patch(start) },
      },
    };
    stampFoldRevision(next, events);
    held.session = { ...held.session, currentState: next };
  }
  const before = session.getState().units[attacker.id]!;
  if (order === 'hold')
    session.applyMovement(
      attacker.id,
      before.position,
      before.facing,
      MovementType.Stationary,
    );
  else session.passActivation(attacker.id);
  const after = session.getState().units[attacker.id]!;
  const refused =
    after.lockState !== LockState.Locked ||
    session
      .getSession()
      .events.slice(events.length)
      .some((event) => event.type === GameEventType.MovementInvalid);
  return { before, after: refused ? null : after };
}

const aloft: Patch = (unit) => ({
  combatState: {
    ...unit.combatState,
    state: { ...unit.combatState?.state, altitude: 1 },
  } as IUnitGameState['combatState'],
});

const cases: readonly [string, string, 'hold' | 'pass' | 'both', Patch?][] = [
  ['ground ’Mech', MARAUDER, 'hold'],
  ['hot ’Mech', MARAUDER, 'hold', () => ({ heat: 14 })],
  ['jumping ’Mech', unitFile('battlemechs', /Griffin GRF-1N$/), 'hold'],
  ['prone ’Mech', MARAUDER, 'hold', () => ({ prone: true })],
  ['tank', unitFile('vehicles', /Manticore Heavy Tank$/), 'hold'],
  ['VTOL in the air', unitFile('vehicles', /VTOL/i), 'hold', aloft],
  ['infantry', catalogUnitFiles('infantry')[0], 'hold'],
  ['stuck ’Mech', MARAUDER, 'pass', () => ({ isStuck: true })],
  ['shut-down ’Mech', MARAUDER, 'pass', () => ({ shutdown: true })],
  ['unconscious pilot', MARAUDER, 'pass', () => ({ pilotConscious: false })],
  ['WiGE in the air', unitFile('vehicles', /WiGE/i), 'both', aloft],
];

it.each(cases.map((unit) => ({ name: unit[0], unit })))(
  'offers a $name its orders to stay',
  ({ unit }) => {
    const [, file, offer, patch] = unit;
    const hold = staying(file, 'hold', patch);
    const pass = staying(file, 'pass', patch);
    expect(stayOrders(hold.before)).toBe(offer);
    expect(pass.after).not.toBeNull();
    if (offer === 'pass') expect(hold.after).toBeNull();
    else if (offer === 'hold') expect(hold.after).toEqual(pass.after);
    else {
      expect(hold.after?.combatState?.state).toMatchObject({ altitude: 0 });
      expect(pass.after?.combatState?.state).toMatchObject({ altitude: 1 });
    }
  },
);
