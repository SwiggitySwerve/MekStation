/** Editing the scenario rules on the encounter page. */
import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';
import { logger } from '@/utils/logger';

import type { EncounterEdit } from '../useEncounterEdits';

import { EncounterRulesSection } from '../EncounterRulesSection';

const encounter: IEncounter = {
  id: 'enc-1',
  name: 'Night Raid',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 6,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  optionalRules: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

const destroyAllWithin = (turnLimit: number) => ({
  victoryConditions: [
    { type: VictoryConditionType.DestroyAll },
    { type: VictoryConditionType.TurnLimit, turnLimit },
  ],
});

it('keeps quick typing and saves one after another, in order', async () => {
  const finish: (() => void)[] = [];
  const onSave = jest.fn(
    () => new Promise<void>((resolve) => finish.push(resolve)),
  );
  render(<EncounterRulesSection encounter={encounter} onSave={onSave} />);
  fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
  const limit = screen.getByLabelText('Max Turns');

  await act(async () => {
    fireEvent.change(limit, { target: { value: '1' } });
    fireEvent.change(limit, { target: { value: '15' } });
  });

  expect(limit).toHaveValue(15);
  expect(onSave.mock.calls).toEqual([[destroyAllWithin(1)]]);

  await act(async () => finish[0]());
  expect(limit).toHaveValue(15);
  expect(onSave.mock.calls).toEqual([
    [destroyAllWithin(1)],
    [destroyAllWithin(15)],
  ]);

  // The save was refused: the page shows what is stored.
  await act(async () => finish[1]());
  expect(limit).toHaveValue(null);
  expect(limit).toHaveAttribute('placeholder', 'No limit');
});

it('sets up a mission with a turn limit, and shows it again', async () => {
  const onSave = jest.fn(async () => undefined);
  const { rerender } = render(
    <EncounterRulesSection encounter={encounter} onSave={onSave} />,
  );
  fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
  const objective = screen.getByLabelText('Primary Objective');
  await act(async () => {
    fireEvent.change(objective, { target: { value: 'mission:Base Defense' } });
  });
  const victoryConditions = [
    {
      type: VictoryConditionType.Mission,
      mission: { kind: 'base' as const, attacker: 'opponent' as const },
    },
    { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
  ];
  expect(onSave).toHaveBeenLastCalledWith({ victoryConditions });

  rerender(
    <EncounterRulesSection
      encounter={{ ...encounter, victoryConditions }}
      onSave={onSave}
    />,
  );
  expect(screen.getByLabelText('Primary Objective')).toHaveDisplayValue(
    'Base Defense',
  );
  expect(screen.getByTestId('mission-summary')).toHaveTextContent(
    'Keep your base',
  );
});

it('keeps what was typed when the page is left and opened again', async () => {
  const finish: (() => void)[] = [];
  let stored = encounter;
  const onSave = jest.fn(async (edit: EncounterEdit) => {
    await new Promise<void>((resolve) => finish.push(resolve));
    stored = { ...stored, ...edit } as IEncounter;
  });
  const open = () => {
    const page = render(
      <EncounterRulesSection encounter={stored} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
    return page;
  };
  const type = (value: string) =>
    act(async () => {
      fireEvent.change(screen.getByLabelText('Max Turns'), {
        target: { value },
      });
    });

  const first = open();
  await type('1');
  await type('12');
  await type('123');
  await type('12');
  first.unmount();

  open();
  expect(screen.getByLabelText('Max Turns')).toHaveValue(12);
  await type('8');

  // Let the saves finish in the worst order: the newest request first.
  while (finish.length > 0) await act(async () => finish.pop()?.());
  expect(stored).toMatchObject(destroyAllWithin(8));
  // Texts typed while a save runs go out as one save.
  expect(onSave).toHaveBeenCalledTimes(2);
});

it.each([
  [
    'Cripple Threshold %',
    [{ type: VictoryConditionType.Cripple, threshold: 50 }],
  ],
  [
    'Max Turns',
    [
      {
        type: VictoryConditionType.Mission,
        mission: { kind: 'base' as const, attacker: 'opponent' as const },
      },
      { type: VictoryConditionType.TurnLimit, turnLimit: 50 },
    ],
  ],
])('lets %s be emptied and typed again', async (label, victoryConditions) => {
  const onSave = jest.fn(() => new Promise<void>(() => {}));
  render(
    <EncounterRulesSection
      encounter={{ ...encounter, id: label, victoryConditions }}
      onSave={onSave}
    />,
  );
  fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
  const field = screen.getByLabelText(label);

  fireEvent.change(field, { target: { value: '' } });
  expect(field).toHaveValue(null);
  // Left empty, the field shows the stored number again.
  fireEvent.blur(field);
  expect(field).toHaveValue(50);
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(field, { target: { value: '' } });
  fireEvent.change(field, { target: { value: '75' } });
  expect(field).toHaveValue(75);
  fireEvent.change(field, { target: { value: '750' } });
  fireEvent.blur(field);
  expect(field).toHaveValue(label === 'Max Turns' ? 99 : 100);
});

it('still sends what is typed after a save that throws', async () => {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  const onSave = jest.fn().mockRejectedValueOnce(new Error('broken'));
  render(<EncounterRulesSection encounter={encounter} onSave={onSave} />);
  fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
  const limit = screen.getByLabelText('Max Turns');

  await act(async () => {
    fireEvent.change(limit, { target: { value: '1' } });
    fireEvent.change(limit, { target: { value: '15' } });
  });
  await act(async () => {
    fireEvent.change(limit, { target: { value: '20' } });
  });

  expect(onSave.mock.calls).toEqual([
    [destroyAllWithin(1)],
    [destroyAllWithin(15)],
    [destroyAllWithin(20)],
  ]);
  jest.restoreAllMocks();
});
