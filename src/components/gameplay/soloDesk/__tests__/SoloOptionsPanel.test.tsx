/**
 * The campaign options a Solo owner can change, sent as one closed command
 * at the desk's head.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';

import { recoveryDesk } from '../recovery/__tests__/soloRecoveryFixture';
import { SoloOptionsPanel } from '../SoloOptionsPanel';

const desk: ISoloOperationDesk = {
  ...recoveryDesk,
  options: { medicalSystem: MedicalSystem.STANDARD, useFatigue: false },
};

it('shows the options with what they do and sends each change by keyboard', async () => {
  const onSave = jest.fn(() => Promise.resolve(true));
  render(<SoloOptionsPanel desk={desk} busy={false} onSave={onSave} />);
  expect(
    screen.getByRole('heading', { name: 'Campaign Options' }),
  ).toBeInTheDocument();
  const fatigue = screen.getByRole('switch', { name: 'Fatigue' });
  expect(fatigue).toHaveAccessibleDescription(/recover each Monday/);
  const medical = screen.getByRole('combobox', { name: 'Medical System' });
  expect(medical).toHaveAccessibleDescription(/Standard heals a wound/);

  fatigue.focus();
  await userEvent.keyboard(' ');
  expect(onSave).toHaveBeenLastCalledWith({
    kind: 'SetOptions',
    expected: desk.head,
    medicalSystem: MedicalSystem.STANDARD,
    useFatigue: true,
  });
  await userEvent.selectOptions(medical, 'Advanced');
  expect(onSave).toHaveBeenLastCalledWith({
    kind: 'SetOptions',
    expected: desk.head,
    medicalSystem: MedicalSystem.ADVANCED,
    useFatigue: false,
  });
  const vehicles = screen.getByRole('switch', { name: 'Enemy Vehicles' });
  expect(vehicles).toHaveAccessibleDescription(/tanks and VTOLs/);
  await userEvent.click(vehicles);
  expect(onSave).toHaveBeenLastCalledWith({
    kind: 'SetOptions',
    expected: desk.head,
    ...desk.options,
    enemyVehicles: true,
  });
  const aircraft = screen.getByRole('switch', { name: 'Enemy Aircraft' });
  expect(aircraft).toHaveAccessibleDescription(/fighters/);
  await userEvent.click(aircraft);
  expect(onSave).toHaveBeenLastCalledWith({
    kind: 'SetOptions',
    expected: desk.head,
    ...desk.options,
    enemyAircraft: true,
  });
});

it('is off while a request runs and absent while the desk has no options', () => {
  const onSave = jest.fn(() => Promise.resolve(true));
  const { rerender, container } = render(
    <SoloOptionsPanel desk={desk} busy onSave={onSave} />,
  );
  expect(screen.getByRole('switch', { name: 'Fatigue' })).toBeDisabled();
  expect(screen.getByRole('combobox')).toBeDisabled();
  rerender(
    <SoloOptionsPanel desk={recoveryDesk} busy={false} onSave={onSave} />,
  );
  expect(container).toBeEmptyDOMElement();
});

it('offers Alternate only where the desk can roll its checks', async () => {
  const onSave = jest.fn(() => Promise.resolve(true));
  const { rerender } = render(
    <SoloOptionsPanel desk={desk} busy={false} onSave={onSave} />,
  );
  expect(screen.queryByRole('option', { name: 'Alternate' })).toBeNull();
  rerender(
    <SoloOptionsPanel
      desk={{ ...desk, alternateMedical: true }}
      busy={false}
      onSave={onSave}
    />,
  );
  await userEvent.selectOptions(screen.getByRole('combobox'), 'Alternate');
  expect(onSave).toHaveBeenLastCalledWith({
    kind: 'SetOptions',
    expected: desk.head,
    medicalSystem: MedicalSystem.ALTERNATE,
    useFatigue: false,
  });
});
