import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';

import { AerospaceArmorTab } from '@/components/customizer/aerospace/AerospaceArmorTab';
import { CatalogSummaryLine } from '@/components/customizer/equipment/CatalogSummaryLine';
import { getCatalogCapacityNotice } from '@/components/customizer/equipment/EquipmentBrowser.model';
import { useArmorTonnageInput } from '@/components/customizer/shared/useArmorTonnageInput';
import { ArmorTabTonnageStepper } from '@/components/customizer/tabs/ArmorTabTonnageStepper';
import { VehicleArmorTab } from '@/components/customizer/vehicle/VehicleArmorTab';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceMotionType,
  GroundMotionType,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

jest.mock('@/stores/useAerospaceStore', () => ({
  useAerospaceStore: jest.fn(),
  useAerospaceStoreApi: jest.fn(),
}));

jest.mock('@/stores/useVehicleStore', () => ({
  useVehicleStore: jest.fn(),
  useVehicleStoreApi: jest.fn(),
}));

jest.mock('@/components/customizer/aerospace/AerospaceArmorDiagram', () => ({
  AerospaceArmorDiagram: () => <div data-testid="aerospace-armor-diagram" />,
}));

jest.mock('@/components/customizer/vehicle/VehicleArmorDiagram', () => ({
  VehicleArmorDiagram: () => <div data-testid="vehicle-armor-diagram" />,
}));

const mockUseAerospaceStore = useAerospaceStore as jest.MockedFunction<
  typeof useAerospaceStore
>;
const mockUseVehicleStore = useVehicleStore as jest.MockedFunction<
  typeof useVehicleStore
>;

describe('ArmorTabTonnageStepper precision and input UX', () => {
  it('normalizes step +/- float drift and avoids -0', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <ArmorTabTonnageStepper
        value={0.6}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Decrease armor tonnage' }),
    );
    expect(onChange).toHaveBeenLastCalledWith(0.1);

    rerender(
      <ArmorTabTonnageStepper
        value={1.15}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Increase armor tonnage' }),
    );
    expect(onChange).toHaveBeenLastCalledWith(1.65);

    rerender(
      <ArmorTabTonnageStepper
        value={0.5}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Decrease armor tonnage' }),
    );
    const zeroCall = onChange.mock.calls.at(-1)?.[0];
    expect(zeroCall).toBe(0);
    expect(Object.is(zeroCall, -0)).toBe(false);
  });

  it('disables steppers and avoids fabricating 0.0 or invalid input value on NaN', () => {
    const onChange = jest.fn();
    render(
      <ArmorTabTonnageStepper
        value={Number.NaN}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Decrease armor tonnage' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Increase armor tonnage' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('spinbutton', { name: 'Armor Tonnage' }),
    ).toHaveDisplayValue('');
  });

  it('preserves raw typing UX and source state on blank/invalid input while normalizing -0', () => {
    const onChange = jest.fn();
    render(
      <ArmorTabTonnageStepper
        value={10}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole('spinbutton', { name: 'Armor Tonnage' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveDisplayValue('');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '-0' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(Object.is(onChange.mock.calls[0][0], -0)).toBe(false);
    expect(onChange.mock.calls[0][0]).toBe(0);

    fireEvent.blur(input);
    expect(input).toHaveDisplayValue('10.0');
  });

  it('clamps negative typed input to 0 even when useArmorTonnageInput has no max cap', () => {
    const onChange = jest.fn();
    render(
      <ArmorTabTonnageStepper
        value={10}
        max={11}
        disabled={false}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole('spinbutton', { name: 'Armor Tonnage' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-5' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(Object.is(onChange.mock.calls[0][0], -0)).toBe(false);
  });
});

describe('useArmorTonnageInput invalid input and zero-cap guards', () => {
  function changeInput(
    hook: ReturnType<typeof useArmorTonnageInput>,
    value: string,
    valueAsNumber: number,
  ) {
    act(() => {
      hook.onChange?.({
        currentTarget: { value, valueAsNumber },
      } as React.ChangeEvent<HTMLInputElement>);
    });
  }

  it('clamps negative input to 0 when max is omitted and preserves legitimate 0 cap', () => {
    const onChange = jest.fn();
    const { result, rerender } = renderHook(
      ({ tons, max }: { tons: number; max?: number }) =>
        useArmorTonnageInput(tons, onChange, max),
      { initialProps: { tons: 0, max: undefined as number | undefined } },
    );

    expect(result.current.value).toBe('0.0');
    changeInput(result.current, '-5', -5);
    expect(onChange).toHaveBeenLastCalledWith(0);

    onChange.mockClear();
    rerender({ tons: 0, max: 0 });
    changeInput(result.current, '2', 2);
    expect(onChange).toHaveBeenLastCalledWith(0);
    changeInput(result.current, '0', 0);
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('rejects invalid max caps and negative source tonnage safely', () => {
    const onChange = jest.fn();
    const { result, rerender } = renderHook(
      ({ tons, max }: { tons: number; max?: number }) =>
        useArmorTonnageInput(tons, onChange, max),
      { initialProps: { tons: -5, max: -1 as number | undefined } },
    );

    expect(result.current.value).toBe('');
    changeInput(result.current, '2', 2);
    expect(onChange).not.toHaveBeenCalled();

    rerender({ tons: 2, max: Number.NaN });
    changeInput(result.current, '2', 2);
    expect(onChange).not.toHaveBeenCalled();

    rerender({ tons: 2, max: Number.POSITIVE_INFINITY });
    changeInput(result.current, '2', 2);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('AerospaceArmorTab tonnage input normalization', () => {
  const makeAeroState = (overrides: Record<string, unknown> = {}) => ({
    tonnage: 50,
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 10.300000000000001,
    armorAllocation: {
      [AerospaceLocation.NOSE]: 10,
      [AerospaceLocation.LEFT_WING]: 10,
      [AerospaceLocation.RIGHT_WING]: 10,
      [AerospaceLocation.AFT]: 10,
    },
    aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
    smallCraftArmorType: undefined,
    structuralIntegrity: 7,
    motionType: AerospaceMotionType.AERODYNE,
    techBase: TechBase.INNER_SPHERE,
    setArmorType: jest.fn(),
    setArmorTonnage: jest.fn(),
    setArcArmor: jest.fn(),
    autoAllocateArmor: jest.fn(),
    clearAllArmor: jest.fn(),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('formats drifted armorTonnage without mutating source state and preserves typing UX', () => {
    const state = makeAeroState();
    mockUseAerospaceStore.mockImplementation((selector) =>
      selector(state as never),
    );
    render(<AerospaceArmorTab />);

    const input = screen.getByTestId('aerospace-armor-tonnage-input');
    expect(input).toHaveDisplayValue('10.3');
    expect(state.setArmorTonnage).not.toHaveBeenCalled();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveDisplayValue('');
    expect(state.setArmorTonnage).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '8' } });
    expect(input).toHaveDisplayValue('8');
    // Pinned MegaMek 48fcb2f64 TestAero.java:187-197 / MML 62bf1936 UnitUtil.java:861-865:
    // 50 t ASF max is 400 pts = 25.0 t Standard, so 8 t is legal and unclamped.
    expect(input).toHaveAttribute('max', '25');
    expect(state.setArmorTonnage).toHaveBeenCalledWith(8);
    // The draft can exceed the armor limit. Only the clamped value reaches the store.
    fireEvent.change(input, { target: { value: '30' } });
    expect(input).toHaveDisplayValue('30');
    expect(state.setArmorTonnage).toHaveBeenLastCalledWith(25);
    fireEvent.change(input, { target: { value: '2.05' } });
    expect(state.setArmorTonnage).toHaveBeenLastCalledWith(2.05);

    fireEvent.change(input, { target: { value: '-0' } });
    const zeroArg = state.setArmorTonnage.mock.calls.at(-1)?.[0];
    expect(zeroArg).toBe(0);
    expect(Object.is(zeroArg, -0)).toBe(false);

    fireEvent.blur(input);
    expect(input).toHaveDisplayValue('10.3');
  });

  it('leaves non-finite armorTonnage blank instead of NaN or fabricated 0.0', () => {
    const state = makeAeroState({ armorTonnage: Number.NaN });
    mockUseAerospaceStore.mockImplementation((selector) =>
      selector(state as never),
    );
    render(<AerospaceArmorTab />);

    expect(
      screen.getByTestId('aerospace-armor-tonnage-input'),
    ).toHaveDisplayValue('');
    expect(screen.queryByText('NaN')).not.toBeInTheDocument();
  });
});

describe('VehicleArmorTab tonnage input normalization', () => {
  const makeVehicleState = (overrides: Record<string, unknown> = {}) => ({
    tonnage: 50,
    unitType: UnitType.VEHICLE,
    motionType: GroundMotionType.TRACKED,
    turret: null,
    secondaryTurret: null,
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: false,
    barRating: 10,
    armorTechRating: 'C',
    armorTonnage: 10.300000000000001,
    armorAllocation: { Front: 20, Left: 10, Right: 10, Rear: 10 },
    setArmorType: jest.fn(),
    setArmorTonnage: jest.fn(),
    setLocationArmor: jest.fn(),
    autoAllocateArmor: jest.fn(),
    clearAllArmor: jest.fn(),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('formats drifted armorTonnage without mutating source state and preserves typing UX', () => {
    const state = makeVehicleState();
    mockUseVehicleStore.mockImplementation((selector) =>
      selector(state as never),
    );
    render(<VehicleArmorTab />);

    const input = screen.getByTestId('vehicle-armor-tonnage-input');
    expect(input).toHaveDisplayValue('10.3');
    expect(state.setArmorTonnage).not.toHaveBeenCalled();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveDisplayValue('');
    expect(state.setArmorTonnage).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '8' } });
    expect(input).toHaveDisplayValue('8');
    expect(state.setArmorTonnage).toHaveBeenCalledWith(8);

    fireEvent.change(input, { target: { value: '-0' } });
    const zeroArg = state.setArmorTonnage.mock.calls.at(-1)?.[0];
    expect(zeroArg).toBe(0);
    expect(Object.is(zeroArg, -0)).toBe(false);

    fireEvent.blur(input);
    expect(input).toHaveDisplayValue('10.3');
  });

  it('leaves non-finite armorTonnage blank instead of NaN or fabricated 0.0', () => {
    const state = makeVehicleState({ armorTonnage: Number.NaN });
    mockUseVehicleStore.mockImplementation((selector) =>
      selector(state as never),
    );
    render(<VehicleArmorTab />);

    expect(
      screen.getByTestId('vehicle-armor-tonnage-input'),
    ).toHaveDisplayValue('');
    expect(screen.queryByText('NaN')).not.toBeInTheDocument();
  });
});

describe('CatalogSummaryLine unavailable weight state', () => {
  it('renders unavailable weight with error styling instead of 0.0 t free', () => {
    const capacity = getCatalogCapacityNotice({
      remainingWeight: Number.NaN,
      remainingSlots: 10,
      tonnage: 50,
    });
    render(<CatalogSummaryLine resultSummary="12 items" capacity={capacity} />);
    const el = screen.getByTestId('equipment-catalog-capacity');
    expect(el).toHaveAttribute('data-capacity-state', 'unavailable');
    expect(el).toHaveTextContent('Weight unavailable');
    expect(el).not.toHaveTextContent('0.0 t free');
    expect(
      screen.queryByTestId('equipment-catalog-limit'),
    ).not.toBeInTheDocument();
  });
});
