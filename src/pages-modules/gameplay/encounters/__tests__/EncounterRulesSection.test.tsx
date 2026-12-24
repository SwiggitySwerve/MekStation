/** Editing the scenario rules on the encounter page. */
import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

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
