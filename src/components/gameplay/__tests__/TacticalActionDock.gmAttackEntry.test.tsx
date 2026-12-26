/** The form that corrects an attack, for each kind of unit. */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IGameEvent } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { GameEventType } from '@/types/gameplay';

import { AttackEntry } from '../TacticalActionDock/TacticalActionDock.gmAttackEntry';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LASER = 'atlas-as7-d-medium-laser-1';
const HIT = [6, 5];

const onChange = jest.fn();

/** The form after one laser hit on this unit. */
function form(file: string, explodes = false) {
  const battle = catalogBattle(ATLAS, 3, file);
  battle.fire([LASER], [...HIT, 2, 1]);
  const { session } = battle;
  if (explodes) {
    // As if its ammunition had gone off with the hit.
    const { events } = session.getSession();
    const at = events.findIndex(
      ({ type }) => type === GameEventType.DamageApplied,
    );
    const shot = events[at - 1];
    recordEvent(session, (_session, sequence) => ({
      ...shot,
      id: 'second-shot',
      sequence,
    }));
    recordEvent(
      session,
      (_session, sequence) =>
        ({
          ...shot,
          id: 'blast',
          sequence,
          type: GameEventType.AmmoExplosion,
          payload: {
            unitId: 'target',
            location: 'left_torso',
            weaponType: 'LRM 20',
            roundsDestroyed: 6,
            damage: 0,
          },
        }) as IGameEvent,
    );
  }
  render(<AttackEntry session={session.getSession()} onChange={onChange} />);
}

it('asks for the trooper of a squad, and says who dies', async () => {
  const user = userEvent.setup();
  form('battlearmor/Elemental Battle Armor [Laser](Sqd5)');
  expect(screen.getByLabelText('Trooper')).toHaveDisplayValue('Trooper 2');
  await user.selectOptions(screen.getByLabelText('Trooper'), 'Trooper 4');
  await user.clear(screen.getByLabelText('Points Lost'));
  await user.type(screen.getByLabelText('Points Lost'), '11');
  const changes = screen.getByTestId('gm-attack-changes');
  expect(changes).toHaveTextContent('Trooper 2: armor 5 → 10');
  expect(changes).toHaveTextContent('Trooper 4: armor 10 → 0, alive → dead');
});

it('corrects a hit on several locations, each with its own loss', async () => {
  const user = userEvent.setup();
  form(ATLAS);
  await user.click(screen.getByRole('button', { name: 'Add a Location' }));
  // A location is offered once.
  const [first, second] = screen
    .getAllByLabelText(/^Location/)
    .map((list) => within(list).getAllByRole('option').length);
  expect(first).toBe(second);
  await user.selectOptions(screen.getByLabelText('Location 2'), 'Left Leg');
  await user.type(screen.getByLabelText('Points Lost 2'), '3');
  expect(screen.getByTestId('gm-attack-changes')).toHaveTextContent(
    /^Left Leg: armor 41 → 38$/,
  );
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      hit: true,
      damage: 8,
      groups: [
        { location: 'right_arm', damage: 5 },
        { location: 'left_leg', damage: 3 },
      ],
    }),
  );
  // The hit moves to the leg.
  await user.click(screen.getByRole('button', { name: 'Remove Right Arm' }));
  expect(screen.getByLabelText('Location')).toHaveDisplayValue('Left Leg');
  expect(screen.queryByLabelText('Location 2')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
});

it('asks a platoon only for its troopers', async () => {
  const user = userEvent.setup();
  form('infantry/foot-platoon-rifle');
  expect(screen.queryByLabelText('Location')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  expect(screen.getByLabelText('Troopers Lost')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Result'), 'Miss');
  expect(screen.getByTestId('gm-attack-changes')).toHaveTextContent(
    /^Troopers \d+ → \d+$/,
  );
});

it('has no fields for an attack that cannot be corrected', async () => {
  const user = userEvent.setup();
  form(ATLAS, true);
  // The latest attack comes first.
  expect(screen.queryByLabelText('Result')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Points Lost')).not.toBeInTheDocument();
  await user.selectOptions(
    screen.getByLabelText('Attack'),
    screen.getAllByRole('option')[1],
  );
  expect(screen.getByLabelText('Result')).toBeInTheDocument();
  expect(screen.getByLabelText('Points Lost')).toHaveValue(5);
});
