/**
 * No equipment list offers two rows with the same accessible text for different
 * items, over the real catalog. What is left is named in STILL_ALIKE: doubled
 * catalog records, which neither technology nor unit type can tell apart.
 */
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { EquipmentTableView } from '@/components/compendium/equipment/EquipmentViews';
import { EquipmentBrowser } from '@/components/customizer/equipment/EquipmentBrowser';
import { GlobalLoadoutTrayEquipmentItem } from '@/components/customizer/equipment/GlobalLoadoutTrayEquipmentItem';
import { MountedEquipmentRow } from '@/components/customizer/shared/MountedEquipment';
import { useUnitEditorLoadout } from '@/components/customizer/UnitEditorWithRoutingLoadout';
import { useEquipmentBrowser } from '@/hooks/useEquipmentBrowser';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { FIELD_GUN_CATALOG } from '@/utils/construction/infantry/fieldGuns';
import { getInfantryWeaponTable } from '@/utils/construction/infantry/weaponTable';
import { isProtoMechCatalogEquipment } from '@/utils/construction/protomech/equipmentLegality';
import { equipmentTechLabel } from '@/utils/equipment/equipmentTechSide';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

jest.mock('@/hooks/useEquipmentBrowser', () => ({
  useEquipmentBrowser: jest.fn(),
}));

const STILL_ALIKE: readonly string[] = [
  // Two catalog records of one battle armor launcher (CLBALRM5OS.java,
  // CLBASRM2OS.java, CLBASRM3OS.java).
  'LRM 5 (OS) [Clan]: balrm5-os clbalrm5-os-registry',
  'SRM 2 (OS) [Clan]: basrm2-os clbasrm2-os-registry',
  'SRM 3 (OS) [Clan]: basrm3-os clbasrm3-os-registry',
];

const lookup = getEquipmentLookupService();
beforeAll(() => lookup.initialize());

/** Items whose catalog name another item of the list also has: the only rows that can collide. */
function sharedNames(items: readonly IEquipmentItem[]): IEquipmentItem[] {
  const ids = new Map<string, Set<string>>();
  for (const item of items)
    ids.set(item.name, (ids.get(item.name) ?? new Set()).add(item.id));
  return items.filter((item) => ids.get(item.name)!.size > 1);
}

/** Catalog name and technology of rows read alike, with the items behind them. */
const collisions = new Map<string, Set<string>>();

function collect(
  rowTexts: readonly string[],
  items: readonly IEquipmentItem[],
): void {
  expect(rowTexts).toHaveLength(items.length);
  const byText = new Map<string, IEquipmentItem[]>();
  rowTexts.forEach((text, index) =>
    byText.set(text, [...(byText.get(text) ?? []), items[index]]),
  );
  byText.forEach((same) => {
    if (new Set(same.map((item) => item.id)).size < 2) return;
    const tech = [...new Set(same.map(equipmentTechLabel))].join(' / ');
    const key = `${same[0].name} [${tech}]`;
    const ids = collisions.get(key) ?? new Set();
    same.forEach((item) => ids.add(item.id));
    collisions.set(key, ids);
  });
}

const labels = (container: HTMLElement, selector: string): string[] =>
  Array.from(
    container.querySelectorAll(selector),
    (element) => element.getAttribute('aria-label') ?? '',
  );

describe('rows a player cannot tell apart', () => {
  const browsers: readonly (readonly [UnitType, number])[] = [
    UnitType.BATTLEMECH,
    UnitType.VEHICLE,
    UnitType.AEROSPACE,
    UnitType.PROTOMECH,
    UnitType.BATTLE_ARMOR,
  ].map((unitType) => [unitType, 0]);

  it.each(browsers)('in the %s equipment browser', (unitType) => {
    const offered = lookup.getBrowserEquipment(unitType);
    const candidates =
      unitType === UnitType.PROTOMECH
        ? offered.filter(isProtoMechCatalogEquipment)
        : offered;
    const rows = sharedNames(candidates);
    (useEquipmentBrowser as jest.Mock).mockReturnValue({
      candidates,
      paginatedEquipment: rows,
      totalItems: rows.length,
      totalPages: 1,
      currentPage: 1,
      isLoading: false,
      error: null,
      search: '',
      activeCategories: new Set(),
      showAllCategories: true,
      sortColumn: 'name',
      sortDirection: 'asc',
    });
    const { container } = render(
      <EquipmentBrowser onAddEquipment={jest.fn()} />,
    );
    collect(
      labels(container, '[data-catalog-column="actions"] > button').map(
        (text) => text.replace(/^Add /, ''),
      ),
      rows,
    );
    collect(
      labels(container, 'li button[data-catalog-column="name"]').map((text) =>
        text.replace(/^Details for /, ''),
      ),
      rows,
    );
    cleanup();
  });

  it('in the compendium equipment table', () => {
    const rows = sharedNames(lookup.getAllEquipment());
    const { container } = render(<EquipmentTableView equipment={rows} />);
    collect(
      labels(container, 'a[data-testid^="equipment-table-link-"]').map((text) =>
        text.replace(/^Open (.*) equipment details(?: \((.*)\))?$/, (...m) =>
          m[2] ? `${m[1]}, ${m[2]}` : m[1],
        ),
      ),
      rows,
    );
  });

  it('are only the named ones', () => {
    expect(
      [...collisions]
        .map(([key, ids]) => `${key}: ${[...ids].sort().join(' ')}`)
        .sort(),
    ).toEqual([...STILL_ALIKE].sort());
  });

  it('are none in the infantry weapon and field gun selects', () => {
    const unique = (names: readonly string[]) =>
      expect(new Set(names).size).toBe(names.length);
    unique(
      getInfantryWeaponTable().map(
        (w) => `${w.name}${w.isHeavy ? ' (Heavy)' : ''}`,
      ),
    );
    unique(FIELD_GUN_CATALOG.map((gun) => gun.name));
  });
});

describe('mounted rows of items that share a name', () => {
  it('names the technology of each under a unit type list', () => {
    render(
      <ul>
        {['isbaersmalllaser-registry', 'clbaersmalllaser-registry'].map(
          (id) => (
            <MountedEquipmentRow
              key={id}
              name="ER Small Laser"
              catalog={{ unitType: UnitType.BATTLE_ARMOR, equipmentId: id }}
              onRemove={jest.fn()}
              readOnly={false}
            />
          ),
        )}
      </ul>,
    );
    expect(
      screen.getByRole('button', {
        name: 'Remove ER Small Laser, Inner Sphere',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Remove ER Small Laser, Clan' }),
    ).toBeVisible();
    expect(screen.getByText('IS')).toBeVisible();
    expect(screen.getByText('Clan')).toBeVisible();
  });

  it('names the technology of each in the loadout tray', () => {
    const equipment: IMountedEquipmentInstance[] = [
      'ammo-lrm-5',
      'clan-ammo-lrm-5-registry',
    ].map((equipmentId, index) => ({
      instanceId: `mount-${index}`,
      equipmentId,
      name: 'LRM 5 Ammo',
      category: EquipmentCategory.AMMUNITION,
      weight: 1,
      criticalSlots: 1,
      heat: 0,
      techBase: lookup.getById(equipmentId)!.techBase,
      location: undefined,
      slots: undefined,
      isRearMounted: false,
      linkedAmmoId: undefined,
      isRemovable: true,
      isOmniPodMounted: false,
    }));
    const noop = jest.fn();
    const { result } = renderHook(() =>
      useUnitEditorLoadout({
        unitId: 'unit',
        isOmni: false,
        equipment,
        engineType: EngineType.STANDARD,
        engineRating: 200,
        gyroType: GyroType.STANDARD,
        removeEquipment: noop,
        clearAllEquipment: noop,
        clearEquipmentLocation: noop,
        updateEquipmentLocation: noop,
      }),
    );
    render(
      <>
        {result.current.loadoutEquipment.map((item) => (
          <GlobalLoadoutTrayEquipmentItem
            key={item.instanceId}
            item={item}
            isSelected={false}
            onSelect={noop}
            onRemove={noop}
            onContextMenu={noop}
          />
        ))}
      </>,
    );
    // The first record serves both technologies.
    for (const tech of ['Inner Sphere and Clan', 'Clan'])
      expect(
        screen.getByRole('button', {
          name: `Select LRM 5 Ammo, ${tech} in unallocated loadout`,
        }),
      ).toBeVisible();
  });
});
