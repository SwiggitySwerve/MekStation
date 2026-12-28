/**
 * A part from after the design's year only warns: the design opens, changes and
 * saves. A real construction error still refuses the save.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { useUnitValidation } from '@/hooks/useUnitValidation';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitStoreContext } from '@/stores/unit/useUnitStore';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import zeusX from '../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Zeus-X ZEU-X.json';
import { Harness } from './readinessHarness.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { create: jest.fn(), save: jest.fn() },
}));
jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: async () => ({
      isValid: true,
      isCanonicalConflict: false,
      isCustomConflict: false,
    }),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const yearWarnings = (year: number) => [
  `Warning: CASE II exists from 3064, this design is from ${year}`,
  `Warning: Composite exists from 3061, this design is from ${year}`,
  // The armor of the arms and legs only.
  `Warning: Reactive exists from 3063, this design is from ${year}`,
];

function EditorMessages(): React.ReactElement {
  const rules =
    useUnitValidation({ debounceMs: 0 }).result?.results.flatMap((rule) => [
      ...rule.errors,
      ...rule.warnings,
    ]) ?? [];
  return (
    <ul>
      {rules.map(({ severity, message }) => (
        <li key={message}>{`${severity}: ${message}`}</li>
      ))}
    </ul>
  );
}

/** Opens a design in a tab of its own, with the editor's messages and Save. */
function open(design: unknown, published: boolean) {
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(design),
    published,
  );
  const store = createUnitFromFullState(state);
  const { id, name, tonnage, techBase, unitType } = state;
  const tab = { id, name, tonnage, techBase, unitType };
  useTabManagerStore.setState({ tabs: [tab], activeTabId: id });
  function Editor(): React.ReactElement {
    return (
      <UnitStoreContext.Provider value={store}>
        <EditorMessages />
        <Harness tab={tab} />
      </UnitStoreContext.Provider>
    );
  }
  return { store, ...render(<Editor />) };
}

const messages = () =>
  screen.getAllByRole('listitem').map((item) => item.textContent);

/** Saves through the dialog and gives back the design the library was sent. */
async function save(): Promise<unknown> {
  const { create } = jest.mocked(customUnitApiService);
  create.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  const button = await screen.findByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(button).not.toBeInTheDocument());
  return JSON.parse(JSON.stringify(create.mock.calls[0][0]));
}

beforeEach(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  jest
    .mocked(customUnitApiService.create)
    .mockResolvedValue({ success: true, id: 'copy', version: 1 });
});

afterEach(() => {
  clearAllStores();
  localStorage.clear();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});

it('saves a copy of the Zeus-X, opens it, changes it and saves it again', async () => {
  const published = open(zeusX, true);
  expect(messages()).toEqual(yearWarnings(3054));
  const copy = await save();
  published.unmount();
  clearAllStores();

  const own = open(copy, false);
  expect(messages()).toEqual(yearWarnings(3054));
  act(() => own.store.getState().setYear(3055));
  expect(messages()).toEqual(yearWarnings(3055));
  expect(await save()).toMatchObject({ year: 3055 });
});

it('still refuses a design that is too heavy', async () => {
  const { store } = open(zeusX, true);
  const { armorTonnage } = store.getState();
  act(() => store.setState({ armorTonnage: armorTonnage + 40 }));
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  expect(
    await screen.findByText(/^Fix \d+ construction errors? before saving/),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});
