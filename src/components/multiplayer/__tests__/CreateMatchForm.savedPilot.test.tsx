import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IAdaptedUnit } from '@/engine/types';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { buildHostGameUnitFromAdapted } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { usePilotStore } from '@/stores/usePilotStore';
import { GameSide } from '@/types/gameplay';
import { IPilot, PilotStatus } from '@/types/pilot';

import { CreateMatchForm, ICreateMatchFormValue } from '../CreateMatchForm';

function pilot(
  id: string,
  name: string,
  gunnery: number,
  extra: Partial<IPilot> = {},
): IPilot {
  return {
    id,
    name,
    status: PilotStatus.Active,
    skills: { gunnery, piloting: gunnery + 1 },
    abilities: [],
    ...extra,
  } as IPilot;
}

const ROOKIE = pilot('pilot-rookie', 'Rookie Ray', 5);
const ACE = pilot('pilot-ace', 'Ace Ann', 2, {
  abilities: [
    { abilityId: 'edge_when_aero_ko', acquiredDate: '3050-01-01' },
    {
      abilityId: 'weapon_specialist',
      acquiredDate: '3050-01-01',
      designation: {
        kind: 'weapon_type',
        weaponTypeId: 'medium-laser',
        displayLabel: 'Medium Laser',
      },
    },
  ],
} as Partial<IPilot>);
const DEAD = pilot('pilot-dead', 'Dead Dan', 1, { status: PilotStatus.KIA });
const GONE = pilot('pilot-gone', 'Gone Gus', 1, {
  status: PilotStatus.Retired,
});

const loadPilots = jest.fn().mockResolvedValue(undefined);

function renderCustom(
  pilots: readonly IPilot[],
  error: string | null = null,
): jest.Mock {
  usePilotStore.setState({
    pilots: [...pilots],
    loadPilots,
    isLoading: false,
    error,
  });
  const onSubmit = jest.fn();
  render(<CreateMatchForm onSubmit={onSubmit} />);
  fireEvent.click(screen.getByLabelText('Custom'));
  return onSubmit;
}

async function submit(onSubmit: jest.Mock): Promise<ICreateMatchFormValue> {
  fireEvent.click(screen.getByRole('button', { name: 'Create match' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  return onSubmit.mock.calls.at(-1)?.[0] as ICreateMatchFormValue;
}

function choose(seat: string, pilotId: string): void {
  fireEvent.change(screen.getByLabelText(`${seat} Saved Pilot`), {
    target: { value: pilotId },
  });
}

function optionNames(seat: string): (string | null)[] {
  const select = screen.getByLabelText(
    `${seat} Saved Pilot`,
  ) as HTMLSelectElement;
  return Array.from(select.options, (option) => option.textContent);
}

describe('CreateMatchForm saved pilots', () => {
  it('offers fit pilots, best gunnery first, after Typed Pilot', () => {
    renderCustom([ROOKIE, DEAD, ACE, GONE]);

    expect(loadPilots).toHaveBeenCalled();
    expect(optionNames('Alpha #1')).toEqual([
      'Typed Pilot',
      'Ace Ann (2/3)',
      'Rookie Ray (5/6)',
    ]);
  });

  it('sends the chosen pilot through the real request schema and seed', async () => {
    const onSubmit = renderCustom([ACE]);
    choose('Alpha #1', ACE.id);

    expect(screen.getByLabelText('Alpha #1 pilot')).toHaveValue('Ace Ann');
    expect(screen.getByLabelText('Alpha #1 pilot')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Alpha #1 gunnery')).toBeDisabled();
    expect(screen.getByLabelText('Alpha #1 piloting')).toBeDisabled();

    const value = await submit(onSubmit);
    const body = CreateMultiplayerMatchBodySchema.parse({
      config: { mapRadius: value.mapRadius, turnLimit: value.turnLimit },
      layout: value.layout,
      unitBootstrap: value.unitBootstrap,
    });
    const entry = body.unitBootstrap![0];
    expect(entry).toMatchObject({
      pilotRef: 'Ace Ann',
      gunnery: 2,
      piloting: 3,
      abilities: ['edge_when_aero_ko', 'weapon_specialist'],
      designatedWeaponType: expect.any(String),
    });

    const unit = buildHostGameUnitFromAdapted(
      entry,
      GameSide.Player,
      { id: entry.unitRef, weapons: [] } as unknown as IAdaptedUnit,
      [],
    );
    expect(unit).toMatchObject({
      pilotRef: 'Ace Ann',
      abilities: ['edge_when_aero_ko', 'weapon_specialist'],
      designatedWeaponType: entry.designatedWeaponType,
      edgePointsRemaining: 1,
    });
  });

  it('restores the typed fields when Typed Pilot is chosen again', async () => {
    const onSubmit = renderCustom([ACE]);
    fireEvent.change(screen.getByLabelText('Alpha #1 pilot'), {
      target: { value: 'Morgan Kell' },
    });
    choose('Alpha #1', ACE.id);
    choose('Alpha #1', '');

    expect(screen.getByLabelText('Alpha #1 pilot')).not.toHaveAttribute(
      'readonly',
    );
    expect(screen.getByLabelText('Alpha #1 gunnery')).toBeEnabled();
    const [first] = (await submit(onSubmit)).unitBootstrap;
    expect(first).toMatchObject({
      pilotRef: 'Morgan Kell',
      gunnery: 4,
      piloting: 5,
    });
    expect(first).not.toHaveProperty('abilities');
  });

  it('keeps one pilot out of two seats and frees a removed seat', () => {
    renderCustom([ACE, ROOKIE]);
    fireEvent.change(screen.getByLabelText('Team layout'), {
      target: { value: '2v2' },
    });
    choose('Alpha #2', ACE.id);

    const taken = screen.getAllByRole('option', {
      name: 'Ace Ann (2/3) (Seat Taken)',
    });
    expect(taken).toHaveLength(3);
    taken.forEach((option) => expect(option).toBeDisabled());

    fireEvent.change(screen.getByLabelText('Team layout'), {
      target: { value: '1v1' },
    });
    expect(optionNames('Alpha #1')).toContain('Ace Ann (2/3)');
    choose('Alpha #1', ACE.id);
    fireEvent.change(screen.getByLabelText('Team layout'), {
      target: { value: '2v2' },
    });
    expect(screen.getByLabelText('Alpha #2 Saved Pilot')).toHaveValue('');
  });

  it('sends a name over the reference limit cut to fit', async () => {
    const onSubmit = renderCustom([pilot('pilot-long', 'x'.repeat(200), 3)]);
    choose('Alpha #1', 'pilot-long');

    const [first] = (await submit(onSubmit)).unitBootstrap;
    expect(first.pilotRef).toBe('x'.repeat(128));
  });

  it.each([
    [null, 'No saved pilots are available. Type each pilot below.'],
    ['boom', 'Saved pilots could not be loaded. Type each pilot below.'],
  ])(
    'shows a hint instead of an empty list (error %s)',
    async (error, hint) => {
      const onSubmit = renderCustom([], error);

      expect(screen.getByText(hint)).toBeVisible();
      expect(screen.queryByLabelText('Alpha #1 Saved Pilot')).toBeNull();
      const [first] = (await submit(onSubmit)).unitBootstrap;
      expect(first).toMatchObject({ pilotRef: 'Alpha 1 Pilot', gunnery: 4 });
    },
  );
});
