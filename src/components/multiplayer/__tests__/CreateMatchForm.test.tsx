import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import { CreateMatchForm } from '../CreateMatchForm';

describe('CreateMatchForm', () => {
  it('submits fog disabled by default', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create Match' }));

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
      '1 vs 1 (2 Players)',
      '2 vs 2 (4 Players)',
      '3 vs 3 (6 Players)',
      '4 vs 4 (8 Players)',
    ]);
    expect(players).toHaveAccessibleDescription(
      "2 to 8 seats with one 'Mech each; at least one needs a person. Friends join with the room code, the computer can take open seats, and up to 16 people can watch.",
    );
    expect(screen.getByLabelText('Map Radius')).toHaveAccessibleDescription(
      '4 to 20 hexes',
    );
    expect(screen.getByLabelText('Turn Limit')).toHaveAccessibleDescription(
      '5 to 50 turns',
    );
  });

  it('says what each side gets for the chosen size', () => {
    render(<CreateMatchForm onSubmit={jest.fn()} />);
    const mechs = screen.getByLabelText("'Mechs");
    const sides = () =>
      document
        .getElementById(mechs.getAttribute('aria-describedby') ?? '')
        ?.textContent?.replace(/\u00a0/g, ' ');

    expect(sides()).toBe('Alpha: Atlas AS7-D · Bravo: Marauder MAD-3R');
    fireEvent.change(screen.getByLabelText('Players'), {
      target: { value: '4v4' },
    });
    expect(sides()).toBe('Alpha: 4 × Atlas AS7-D · Bravo: 4 × Marauder MAD-3R');
  });

  it('hosts a match without quirks when the player says so', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Use Design Quirks' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create Match' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].optionalRules).toEqual(['quirks_off']);
  });

  it('submits the selected roster preset as explicit match bootstrap', async () => {
    const onSubmit = jest.fn();
    render(<CreateMatchForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("'Mechs"), {
      target: { value: 'atlas-mirror' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Match' }));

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

    fireEvent.change(screen.getByLabelText("'Mechs"), {
      target: { value: 'custom' },
    });
    fireEvent.change(screen.getByLabelText("Alpha 1 'Mech"), {
      target: { value: 'awesome-aws-8q' },
    });
    fireEvent.change(screen.getByLabelText('Alpha 1 Pilot'), {
      target: { value: 'Morgan Kell' },
    });
    fireEvent.change(screen.getByLabelText('Alpha 1 Gunnery'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Alpha 1 Piloting'), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText("Bravo 1 'Mech"), {
      target: { value: 'locust-lct-1v' },
    });
    fireEvent.change(screen.getByLabelText('Bravo 1 Pilot'), {
      target: { value: 'Natasha Kerensky' },
    });
    fireEvent.change(screen.getByLabelText('Bravo 1 Gunnery'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Bravo 1 Piloting'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Match' }));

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
