import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from '@/__tests__/helpers/axe';
import {
  NEW_MATCH_DRAFT,
  type IMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { TerrainPreset } from '@/types/encounter';
import { mapNumberSchema } from '@/types/gameplay/BattleLimits';

import { CreateMatchForm } from '../CreateMatchForm';

expect.extend(toHaveNoViolations);

let offline = false;
jest.mock('@/components/gameplay/DeploymentZonePreview', () => ({
  get DeploymentZonePreview() {
    if (offline) throw new Error('offline');
    return jest.requireActual<object>(
      '@/components/gameplay/DeploymentZonePreview',
    )['DeploymentZonePreview' as never];
  },
}));

/** Open the fold of the battlefield, as a click on its line does. */
function openBattlefield(): void {
  const fold = screen.getByText(/^Battlefield/).closest('details')!;
  fold.open = true;
  fireEvent(fold, new Event('toggle'));
}

const BOARD = {
  name: 'Lakes',
  radius: 5,
  width: 11,
  height: 11,
  hexesOutside: 0,
  hexes: [],
  leftOut: [],
  simplified: [],
} as const;

function renderForm(draft: Partial<IMatchDraft> = {}) {
  const onChange = jest.fn();
  const onSubmit = jest.fn();
  const view = render(
    <CreateMatchForm
      draft={{ ...NEW_MATCH_DRAFT, ...draft }}
      onChange={onChange}
      onSubmit={onSubmit}
      defaultName="Hana"
    />,
  );
  return { ...view, onChange, onSubmit };
}

describe('CreateMatchForm', () => {
  it('offers team sizes and free-for-alls, and says what the limits are', () => {
    renderForm();

    const size = screen.getByLabelText('Team Size');
    const options = Array.from(size.children, (option) => option.textContent);
    expect(options).toHaveLength(18);
    expect(options).toEqual(
      expect.arrayContaining([
        '1 vs 1 Players',
        '1 vs 2 Players',
        '4 vs 4 Players',
      ]),
    );
    expect(options.slice(-2)).toEqual(['Free-for-All (3)', 'Free-for-All (4)']);
    expect(size).toHaveAccessibleDescription(
      'Up to 4 units per side. At least one person must play; AI can fill other seats. Up to 16 people can watch once the battle starts.',
    );
    expect(screen.getByLabelText('Map Radius')).toHaveAccessibleDescription(
      '4 to 20 hexes',
    );
    expect(screen.getByLabelText('Turn Limit')).toHaveAccessibleDescription(
      '5 to 50 turns',
    );
  });

  it('lets the host set the units of each player, one by default', () => {
    const { onChange } = renderForm({ layout: '1v2' });
    const units = screen.getByLabelText('Units per Player');
    expect(units).toHaveValue('1');
    fireEvent.change(units, { target: { value: '2' } });
    expect(onChange).toHaveBeenLastCalledWith({ unitsPerPlayer: 2 });
  });

  it('says when a side cannot hold the units, and does not go on', () => {
    const { unmount } = renderForm({ layout: '1v3', unitsPerPlayer: 2 });
    expect(screen.getByRole('alert')).toHaveTextContent(
      '3 players with 2 units each bring 6, but a side holds 4. Choose fewer players or units.',
    );
    expect(screen.getByRole('button', { name: 'Choose Units' })).toBeDisabled();
    unmount();
    renderForm({ layout: '1v2', unitsPerPlayer: 2 });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose Units' })).toBeEnabled();
  });

  it('gives everyone one unit in a free-for-all', () => {
    renderForm({ layout: 'ffa-3', unitsPerPlayer: 3 });
    expect(screen.getByLabelText('Units per Player')).toBeDisabled();
    expect(screen.getByLabelText('Units per Player')).toHaveValue('1');
    expect(screen.getByRole('button', { name: 'Choose Units' })).toBeEnabled();
  });

  it('offers open ground first, and the other terrain', () => {
    const { onChange } = renderForm();
    const select = screen.getByLabelText('Terrain');
    expect(Array.from(select.children, (option) => option.textContent)).toEqual(
      ['Clear', 'Light Woods', 'Heavy Woods', 'Urban', 'Rough'],
    );
    expect(select).toHaveValue('clear');
    fireEvent.change(select, { target: { value: 'rough' } });
    expect(onChange).toHaveBeenLastCalledWith({ terrain: 'rough' });
  });

  // First, because a drawing that has arrived is kept.
  it('says when the map drawing did not arrive, and gets it on Try Again', async () => {
    offline = true;
    renderForm({ mapRadius: 6 });
    openBattlefield();
    expect(
      await screen.findByText('The map preview could not be loaded.'),
    ).toBeInTheDocument();
    offline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText(/^Radius 6 /)).toBeInTheDocument();
  });

  it('says in one closed line what the battlefield is, and only its name once open', () => {
    const { unmount } = renderForm({ terrain: TerrainPreset.HeavyWoods });
    const line = screen.getByText('Battlefield · Heavy Woods, Radius 8');
    expect(line.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByLabelText('Objective')).toAppearBefore(line);
    openBattlefield();
    expect(screen.getByText('Battlefield')).toBe(line);

    unmount();
    renderForm({ board: BOARD });
    expect(screen.getByText('Battlefield · Lakes')).toBeInTheDocument();
  });

  it('offers presets, generated maps and a board; a board replaces radius and terrain', () => {
    const { unmount } = renderForm();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Preset Maps',
      'Generated Maps',
      'Load Board',
    ]);
    expect(screen.getByLabelText('Terrain')).toBeEnabled();

    unmount();
    const { onChange } = renderForm({ board: BOARD });
    expect(screen.queryByLabelText('Terrain')).toBeNull();
    expect(screen.queryByLabelText('Map Radius')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Board' }));
    expect(onChange).toHaveBeenLastCalledWith({
      board: undefined,
      origin: undefined,
      place: undefined,
    });
  });

  it('draws another map of the terrain, but of open ground or a board none', async () => {
    const newMap = () => screen.queryByText('New Map');
    const { onChange, onSubmit, unmount } = renderForm({
      terrain: TerrainPreset.HeavyWoods,
    });
    openBattlefield();
    fireEvent.click(await screen.findByText('New Map'));
    expect(onSubmit).not.toHaveBeenCalled();
    const [{ mapNumber }] = onChange.mock.lastCall;
    expect(mapNumberSchema.parse(mapNumber)).toBe(mapNumber);
    unmount();
    for (const draft of [{}, { terrain: TerrainPreset.Rough, board: BOARD }]) {
      const view = renderForm(draft);
      openBattlefield();
      await screen.findByText(/^Radius \d+ /);
      expect(newMap()).toBeNull();
      view.unmount();
    }
  });

  it('draws the map it would play on once it is opened, and none for a radius out of range', async () => {
    const { unmount } = renderForm({ mapRadius: 6 });
    expect(screen.queryByRole('img', { name: 'Map preview' })).toBeNull();
    openBattlefield();
    expect(await screen.findByText(/^Radius 6 /)).toBeInTheDocument();
    unmount();
    const withBoard = renderForm({ mapRadius: 6, board: BOARD });
    openBattlefield();
    expect(await screen.findByText(/^Radius 5 /)).toBeInTheDocument();
    withBoard.rerender(
      <CreateMatchForm
        draft={{ ...NEW_MATCH_DRAFT, mapRadius: 600 }}
        onChange={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );
    expect(screen.queryByRole('img', { name: 'Map preview' })).toBeNull();
  });

  it('offers no, few or many minefields', () => {
    const { onChange } = renderForm();
    const select = screen.getByLabelText('Minefields');
    expect(Array.from(select.children, (option) => option.textContent)).toEqual(
      ['None', 'Few (8)', 'Many (16)'],
    );
    expect(select).toHaveValue('');
    fireEvent.change(select, { target: { value: 'few' } });
    expect(onChange).toHaveBeenLastCalledWith({ minefields: 'few' });
  });

  it('says on the folded conditions what is set in them', () => {
    const { unmount } = renderForm();
    expect(screen.getByText('Battle Conditions')).toBeInTheDocument();
    unmount();
    renderForm({ minefields: 'few', conditions: { gravity: 0.5 } });
    expect(
      screen.getByText(/^Battle Conditions · Few Minefields · .*0\.5 G$/),
    ).toBeInTheDocument();
  });

  it('lets the host choose battle conditions', () => {
    const { onChange } = renderForm();
    fireEvent.change(screen.getByLabelText('Temperature'), {
      target: { value: 'extreme_cold' },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      conditions: { temperature: 'extreme_cold' },
    });
  });

  it('offers how much a side may learn of the enemy', () => {
    const { onChange } = renderForm();
    const select = screen.getByLabelText('Hidden Information');
    expect(Array.from(select.children, (option) => option.textContent)).toEqual(
      [
        'Off: Everyone Sees Everything',
        'On: Everything',
        'On: Rough Condition',
        'On: Position Only',
      ],
    );
    expect(select).toHaveValue('');
    expect(select).not.toHaveAccessibleDescription();
    fireEvent.change(select, { target: { value: 'identified' } });
    expect(onChange).toHaveBeenLastCalledWith({
      hiddenInformation: 'identified',
    });
  });

  it('creates the match at once when the players choose in the lobby', () => {
    renderForm({ hiddenInformation: 'exact' });
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeEnabled();
    expect(
      screen.getByText(/Each player chooses their own units in the lobby/),
    ).toBeVisible();
  });

  it('hides information in a free-for-all as well', () => {
    renderForm({ layout: 'ffa-3', hiddenInformation: 'exact' });
    expect(screen.getByLabelText('Hidden Information')).toHaveValue('exact');
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeEnabled();
  });

  it('has no objective in a free-for-all, and says so', () => {
    renderForm({ layout: 'ffa-3', objective: 'custom' });
    const select = screen.getByLabelText('Objective');
    expect(select).toBeDisabled();
    expect(select).toHaveValue('');
    expect(screen.queryByLabelText('Objective Description')).toBeNull();
    expect(screen.getByText(/the last one with a unit/)).toBeVisible();
  });

  it('has the same fields for every team size', () => {
    const fields = (layout: IMatchDraft['layout']) => {
      const { container, unmount } = renderForm({ layout });
      const count = container.querySelectorAll('input, select, button').length;
      unmount();
      return count;
    };
    expect(fields('4v4')).toBe(fields('1v1'));
  });

  it('reports each change and goes on to the Mechs', () => {
    const { onChange, onSubmit } = renderForm();
    expect(screen.getByLabelText('Display Name')).toHaveValue('Hana');

    fireEvent.change(screen.getByLabelText('Team Size'), {
      target: { value: '3v3' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ layout: '3v3' });
    fireEvent.change(screen.getByLabelText('Turn Limit'), {
      target: { value: '30' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ turnLimit: 30 });
    const quirks = screen.getByRole('checkbox', { name: 'Use Design Quirks' });
    expect(quirks).toBeChecked();
    fireEvent.click(quirks);
    expect(onChange).toHaveBeenLastCalledWith({
      optionalRules: ['quirks_off'],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Choose Units' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('keeps the Core rules in one closed row, all off at first', () => {
    const { onChange } = renderForm();
    const row = screen.getByText('Core Rules').closest('details');
    expect(row).not.toHaveAttribute('open');
    expect(row).toContainElement(screen.getByLabelText('Search Core rules'));
    expect(row).toContainElement(screen.getByText('Movement and Falls'));
    const rule = screen.getByRole('checkbox', { name: 'Lighter Leg Damage' });
    expect(rule).not.toBeChecked();
    fireEvent.click(rule);
    expect(onChange).toHaveBeenLastCalledWith({
      optionalRules: ['core_leg_damage'],
    });
  });

  it('counts the Core rules that are on', () => {
    renderForm({ optionalRules: ['core_leg_damage', 'core_flamers'] });
    expect(screen.getByText('Core Rules · 2 On')).toBeVisible();
  });

  it('has no axe violations', async () => {
    const { container } = renderForm();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('draws the start rows of hidden information where it is chosen', async () => {
    renderForm({ mapRadius: 8, hiddenInformation: 'exact' });
    openBattlefield();
    await screen.findByTestId('deployment-zone-svg');
    expect(
      new Set(
        screen
          .getAllByTestId('start-mark-player')
          .map((mark) => mark.dataset.row),
      ),
    ).toEqual(new Set(['7']));
  });

  it.each([
    ['1v1', 1],
    ['ffa-3', 0],
  ] as const)('marks start rows for a %s match: %s', async (layout, shown) => {
    renderForm({ layout });
    openBattlefield();
    await screen.findByTestId('deployment-zone-svg');
    expect(screen.queryAllByText('South Start Row')).toHaveLength(shown);
  });
});
