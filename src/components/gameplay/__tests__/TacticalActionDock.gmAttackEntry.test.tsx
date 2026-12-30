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

async function options(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
) {
  const trigger = screen.getByLabelText(label);
  await user.click(trigger);
  return within(
    screen.getByRole('group', { name: label + ' choices' }),
  ).getAllByRole('button');
}
async function choose(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  name: string,
) {
  const choices = await options(user, label);
  const option = choices.find((button) => button.textContent === name);
  if (!option) throw new Error('Missing ' + name);
  await user.click(option);
}

it('asks for the trooper of a squad, and says who dies', async () => {
  const user = userEvent.setup();
  form('battlearmor/Elemental Battle Armor [Laser](Sqd5)');
  expect(screen.getByLabelText('Trooper')).toHaveTextContent('Trooper 2');
  await choose(user, 'Trooper', 'Trooper 4');
  await user.clear(screen.getByLabelText('Points Lost'));
  await user.type(screen.getByLabelText('Points Lost'), '11');
  const changes = screen.getByTestId('gm-attack-changes');
  expect(within(changes).getByText('Trooper 2: armor 10')).toBeVisible();
  expect(within(changes).getByText('Trooper 4: armor 0, dead')).toBeVisible();
});

it('corrects a hit on several locations, each with its own loss', async () => {
  const user = userEvent.setup();
  form(ATLAS);
  await user.click(screen.getByRole('button', { name: 'Add a Location' }));
  // A location is offered once.
  const first = (await options(user, 'Location')).length;
  await user.click(screen.getByLabelText('Location'));
  const second = (await options(user, 'Location 2')).length;
  await user.click(screen.getByLabelText('Location 2'));
  expect(first).toBe(second);
  await choose(user, 'Location 2', 'Left Leg');
  await user.type(screen.getByLabelText('Points Lost 2'), '3');
  expect(screen.getByTestId('gm-attack-changes')).toHaveTextContent(
    /^Left Leg: armor 38$/,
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
  expect(screen.getByLabelText('Location')).toHaveTextContent('Left Leg');
  expect(screen.queryByLabelText('Location 2')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
});

it('keeps each value in a named row, with icons for the rest', async () => {
  const user = userEvent.setup();
  form(ATLAS);
  const row = (node: HTMLElement) => node.closest('[data-battle-row]');
  expect(screen.getByLabelText('Location')).toHaveTextContent(/^Location/);
  expect(row(screen.getByLabelText('Points Lost'))).toHaveTextContent(
    'Points Lost',
  );
  // Adding a location shares the row that counts the points.
  const add = screen.getByRole('button', { name: 'Add a Location' });
  expect(row(add)).toHaveTextContent('0 points left of 5');
  // What a correction leaves alone waits behind an icon.
  const stays = screen.getByRole('button', { name: 'What Stays?' });
  expect(stays).toHaveTextContent(/^$/);
  expect(stays).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/stay as they are/)).not.toBeInTheDocument();
  await user.click(stays);
  expect(stays).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/stay as they are/)).toBeInTheDocument();
});

it('asks a platoon only for its troopers', async () => {
  const user = userEvent.setup();
  form('infantry/foot-platoon-rifle');
  expect(screen.queryByLabelText('Location')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  expect(screen.getByLabelText('Troopers Lost')).toBeInTheDocument();
  await choose(user, 'Result', 'Miss');
  expect(screen.getByTestId('gm-attack-changes')).toHaveTextContent(
    /^Troopers 28$/,
  );
});

it('shows the selected attack once in the open list and restores it on Escape', async () => {
  const user = userEvent.setup();
  form(ATLAS, true);
  const trigger = screen.getByLabelText('Attack');
  const previous = trigger.textContent;
  const [selected, other] = await options(user, 'Attack');
  expect(trigger).toHaveTextContent(/^1 of 2$/);
  expect(trigger).toHaveAttribute('title', previous);
  expect(selected).toHaveAttribute('aria-pressed', 'true');
  expect(selected.textContent).toBe(previous);
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  expect(trigger.textContent).toBe(previous);
  await user.click((await options(user, 'Attack'))[1]);
  expect(trigger.textContent).toBe(other.textContent);
  await user.click(trigger);
  expect(trigger).toHaveTextContent(/^2 of 2$/);
});

it('has no fields for an attack that cannot be corrected', async () => {
  const user = userEvent.setup();
  form(ATLAS, true);
  // The latest attack comes first.
  expect(screen.queryByLabelText('Result')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Points Lost')).not.toBeInTheDocument();
  await user.click((await options(user, 'Attack'))[1]);
  expect(screen.getByLabelText('Result')).toBeInTheDocument();
  expect(screen.getByLabelText('Points Lost')).toHaveValue(5);
});

it('gives the attack list the field space and keeps an unfinished ruling', async () => {
  const user = userEvent.setup();
  form(ATLAS);
  await user.clear(screen.getByLabelText('Points Lost'));
  await user.type(screen.getByLabelText('Points Lost'), '3');
  const proposal = screen.getByTestId('gm-attack-changes').textContent;
  const calls = onChange.mock.calls.length;

  for (const close of ['escape', 'same choice']) {
    const [checked] = await options(user, 'Attack');
    expect(screen.queryByLabelText('Result')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Points Lost')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a Location' })).toBeNull();
    // Keep the preview beside the approval action while there is a draft.
    expect(screen.getByTestId('gm-attack-changes').textContent).toBe(proposal);
    if (close === 'escape') await user.keyboard('{Escape}');
    else await user.click(checked);
    expect(screen.getByLabelText('Attack')).toHaveFocus();
    expect(screen.getByLabelText('Points Lost')).toHaveValue(3);
    expect(onChange).toHaveBeenCalledTimes(calls);
  }
});
