import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import { modeAvailability } from '@/lib/multiplayer/modeAvailability';

import { CreateMatchForm } from '../CreateMatchForm';

describe('CreateMatchForm', () => {
  it('submits fog disabled by default', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      layout: '1v1',
      displayName: 'MechWarrior',
      mapRadius: 8,
      turnLimit: 20,
      fogOfWar: false,
      rosterMode: 'preset',
      rosterPresetId: 'assault-vs-heavy',
      unitBootstrap: expect.arrayContaining([
        expect.objectContaining({
          unitId: 'player-1-atlas-as7-d',
          unitRef: 'atlas-as7-d',
          side: 'player',
        }),
        expect.objectContaining({
          unitId: 'opponent-1-marauder-mad-3r',
          unitRef: 'marauder-mad-3r',
          side: 'opponent',
        }),
      ]),
    });
  });

  it('offers team sizes only and says what the limits are', () => {
    render(<CreateMatchForm onSubmit={jest.fn()} />);

    const players = screen.getByLabelText('Players');
    expect(
      Array.from(players.children, (option) => option.textContent),
    ).toEqual([
      '1 vs 1 (2 players)',
      '2 vs 2 (4 players)',
      '3 vs 3 (6 players)',
      '4 vs 4 (8 players)',
    ]);
    expect(players).toHaveAccessibleDescription(
      "2 to 8 players, one 'Mech each. The computer can take open seats. Up to 16 people can watch.",
    );
    expect(screen.getByLabelText('Map radius')).toHaveAccessibleDescription(
      '4 to 20 hexes',
    );
    expect(screen.getByLabelText('Turn limit')).toHaveAccessibleDescription(
      '5 to 50 turns',
    );
  });

  it('hosts a match without quirks when the player says so', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Play Without Quirks' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].optionalRules).toEqual(['quirks_off']);
  });

  it.each([false, true])('explains unavailable fog while busy=%s', (busy) => {
    render(<CreateMatchForm onSubmit={jest.fn()} busy={busy} />);

    const checkbox = screen.getByRole('checkbox', {
      name: 'Double-blind (fog of war)',
    });
    expect(checkbox).toBeDisabled();
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toHaveAccessibleDescription(
      'Fog of war is unavailable in multiplayer in this release.',
    );
    expect(
      screen.getByText(
        'Fog of war is unavailable in multiplayer in this release.',
      ),
    ).toBeVisible();
  });

  it('keeps fog disabled after attempted selection and submits fog off', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    const checkbox = screen.getByRole('checkbox', {
      name: 'Double-blind (fog of war)',
    });
    await user.click(checkbox);
    await user.click(screen.getByText('Double-blind (fog of war)'));
    expect(checkbox).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Create match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      layout: '1v1',
      displayName: 'MechWarrior',
      mapRadius: 8,
      turnLimit: 20,
      fogOfWar: false,
      rosterMode: 'preset',
      rosterPresetId: 'assault-vs-heavy',
      unitBootstrap: expect.any(Array),
    });
  });

  it('submits the selected roster preset as explicit match bootstrap', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Unit roster preset'), {
      target: { value: 'atlas-mirror' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        rosterMode: 'preset',
        rosterPresetId: 'atlas-mirror',
        unitBootstrap: expect.arrayContaining([
          expect.objectContaining({
            unitId: 'player-1-atlas-as7-d',
            unitRef: 'atlas-as7-d',
            side: 'player',
          }),
          expect.objectContaining({
            unitId: 'opponent-1-atlas-as7-d',
            unitRef: 'atlas-as7-d',
            side: 'opponent',
          }),
        ]),
      }),
    );
  });

  it('submits custom per-seat unit and pilot bootstrap', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByLabelText('Custom'));
    fireEvent.change(screen.getByLabelText('Alpha #1 unit'), {
      target: { value: 'awesome-aws-8q' },
    });
    fireEvent.change(screen.getByLabelText('Alpha #1 pilot'), {
      target: { value: 'Morgan Kell' },
    });
    fireEvent.change(screen.getByLabelText('Alpha #1 gunnery'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Alpha #1 piloting'), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText('Bravo #1 unit'), {
      target: { value: 'locust-lct-1v' },
    });
    fireEvent.change(screen.getByLabelText('Bravo #1 pilot'), {
      target: { value: 'Natasha Kerensky' },
    });
    fireEvent.change(screen.getByLabelText('Bravo #1 gunnery'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Bravo #1 piloting'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        rosterMode: 'custom',
        fogOfWar: false,
        rosterPresetId: 'assault-vs-heavy',
        unitBootstrap: expect.arrayContaining([
          expect.objectContaining({
            unitId: 'alpha-1-awesome-aws-8q',
            unitRef: 'awesome-aws-8q',
            side: 'player',
            pilotRef: 'Morgan Kell',
            gunnery: 3,
            piloting: 4,
          }),
          expect.objectContaining({
            unitId: 'bravo-1-locust-lct-1v',
            unitRef: 'locust-lct-1v',
            side: 'opponent',
            pilotRef: 'Natasha Kerensky',
            gunnery: 2,
            piloting: 3,
          }),
        ]),
      }),
    );
  });
});

describe('hosted create availability', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each(['preview', 'available'] as const)(
    'discloses %s without disabling creation',
    (status) => {
      jest.replaceProperty(modeAvailability.hosted, 'status', status);
      render(<CreateMatchForm onSubmit={jest.fn()} />);
      expect(
        screen.getByRole('button', { name: 'Create match' }),
      ).toBeEnabled();
      if (status === 'available')
        expect(
          screen.queryByText(modeAvailability.hosted.sentence),
        ).not.toBeInTheDocument();
      else
        expect(
          screen.getByText(modeAvailability.hosted.sentence),
        ).toBeVisible();
    },
  );
});
