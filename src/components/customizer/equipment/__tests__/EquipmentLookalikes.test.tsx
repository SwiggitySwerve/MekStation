/**
 * No equipment list offers two rows with the same accessible text for different
 * items, over the real catalog. What is left is named in STILL_ALIKE: pairs the
 * technology cannot tell apart (doubled catalog records, battle armor or
 * infantry versions beside the 'Mech one).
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
  // Two catalog records of one item: a hand-written one and one from MegaMek's registry.
  'Anti-Personnel Gauss Rifle Ammo [Clan]: apgaussrifle clapgaussrifle-ammo-registry',
  'Barracuda (Tele-Operated) Ammo [Inner Sphere]: ammo-barracuda-t ammo-barracuda-t-registry',
  'Barracuda Ammo [Inner Sphere and Clan]: ammo-barracuda ammo-barracuda-registry',
  'Heavy N-Gauss Ammo [Inner Sphere and Clan]: ammo-heavy-n-gauss ammo-heavy-n-gauss-registry',
  'LB 2-X AC Ammo [Clan]: clan-lb-2-x-ac clan-lb-2-x-ac-ammo-registry',
  'LRM 12 Ammo [Clan]: clan-ammo-protomech-lrm-12 clan-ammo-protomech-lrm-12-registry',
  'LRM 2 Ammo [Clan]: clan-ammo-protomech-lrm-2 clan-ammo-protomech-lrm-2-registry',
  'LRM 3 Ammo [Clan]: clan-ammo-protomech-lrm-3 clan-ammo-protomech-lrm-3-registry',
  'LRM 4 Ammo [Clan]: clan-ammo-protomech-lrm-4 clan-ammo-protomech-lrm-4-registry',
  'LRM 6 Ammo [Clan]: clan-ammo-protomech-lrm-6 clan-ammo-protomech-lrm-6-registry',
  'Light Machine Gun Ammo [Clan]: clan-light-machine-gun-ammo-proto clan-light-machine-gun-ammo-proto-registry',
  'Light N-Gauss Ammo [Inner Sphere and Clan]: ammo-light-n-gauss ammo-light-n-gauss-registry',
  'Long Tom Cannon [Inner Sphere and Clan]: islongtomcannon-registry long-tom',
  'Machine Gun Ammo [Clan]: clan-machine-gun-ammo-proto clan-machine-gun-ammo-proto-registry',
  'Medium N-Gauss Ammo [Inner Sphere and Clan]: ammo-medium-n-gauss ammo-medium-n-gauss-registry',
  'NAC/10 Ammo [Inner Sphere and Clan]: ammo-nac-10 ammo-nac-10-registry',
  'NAC/20 Ammo [Inner Sphere and Clan]: ammo-nac-20 ammo-nac-20-registry',
  'NAC/25 Ammo [Inner Sphere and Clan]: ammo-nac-25 ammo-nac-25-registry',
  'NAC/30 Ammo [Inner Sphere and Clan]: ammo-nac-30 ammo-nac-30-registry',
  'NAC/35 Ammo [Inner Sphere and Clan]: ammo-nac-35 ammo-nac-35-registry',
  'NAC/40 Ammo [Inner Sphere and Clan]: ammo-nac-40 ammo-nac-40-registry',
  'Nail/Rivet Gun [Inner Sphere and Clan]: nail-rivet-gun nail-rivet-gun-registry',
  'Narc (I-OS) [Clan]: clnarcbeacon-i-os-registry narcbeacon-i-os',
  'Narc (OS) [Clan]: clnarcbeacon-os-registry narcbeacon-os',
  'Naval Gauss (Heavy) [Inner Sphere and Clan]: naval-gauss-heavy naval-gauss-heavy-registry',
  'Naval Gauss (Light) [Inner Sphere and Clan]: naval-gauss-light naval-gauss-light-registry',
  'Naval Gauss (Medium) [Inner Sphere and Clan]: naval-gauss-medium naval-gauss-medium-registry',
  'Plasma Cannon Ammo [Clan]: clan-plasma-cannon-ammo clplasmacannonammo-registry',
  'Primitive Prototype LRM 10 [Inner Sphere]: primitive-prototype-lrm-10 primitive-prototype-lrm-10-registry',
  'Primitive Prototype LRM 15 [Inner Sphere]: primitive-prototype-lrm-15 primitive-prototype-lrm-15-registry',
  'Primitive Prototype LRM 20 [Inner Sphere]: primitive-prototype-lrm-20 primitive-prototype-lrm-20-registry',
  'Primitive Prototype LRM 5 [Inner Sphere]: primitive-prototype-lrm-5 primitive-prototype-lrm-5-registry',
  'Primitive Prototype SRM 2 [Inner Sphere]: primitive-prototype-srm-2 primitive-prototype-srm-2-registry',
  'Primitive Prototype SRM 4 [Inner Sphere]: primitive-prototype-srm-4 primitive-prototype-srm-4-registry',
  'Primitive Prototype SRM 6 [Inner Sphere]: primitive-prototype-srm-6 primitive-prototype-srm-6-registry',
  'ProtoMech AC/2 Ammo [Clan]: clan-protomech-ac-2 clan-protomech-ac-2-ammo-registry',
  'Prototype Gauss Rifle [Inner Sphere]: gaussrifleprototype isgaussrifleprototype-registry',
  'Prototype Narc Missile Beacon [Inner Sphere]: isnarcbeaconprototype-registry narcbeaconprototype',
  'Prototype Streak SRM 4 [Clan]: clstreaksrm4prototype-registry streaksrm4prototype',
  'Prototype Streak SRM 6 [Clan]: clstreaksrm6prototype-registry streaksrm6prototype',
  'Rocket Launcher 1 [Inner Sphere]: isbarl1-registry rl1',
  'Rocket Launcher 2 [Inner Sphere]: isbarl2-registry rl2',
  'Rocket Launcher 4 [Inner Sphere]: isbarl4-registry rl4',
  'Rocket Launcher 5 [Inner Sphere]: isbarl5-registry rl-5',
  'SRM 1 Ammo [Clan]: clan-ammo-srm-1 clan-ammo-srm-1-registry',
  'SRM 2 (I-OS) [Clan]: clsrm2-ios-registry srm2-ios',
  'SRM 3 Ammo [Clan]: clan-ammo-srm-3 clan-ammo-srm-3-registry',
  'SRM 4 (I-OS) [Clan]: clsrm4-ios-registry srm4-ios',
  'SRM 5 Ammo [Clan]: clan-ammo-srm-5 clan-ammo-srm-5-registry',
  'SRM 6 (I-OS) [Clan]: clsrm6-ios-registry srm6-ios',
  'Standard iATM/3 Ammo [Clan]: clan-ammo-iatm-3 clan-ammo-iatm-3-registry',
  'Streak LRM 5 Ammo [Clan]: clan-streak-lrm-5 clan-streak-lrm-5-ammo-registry',
  'Streak SRM 1 Ammo [Clan]: clan-streak-srm-1 clan-streak-srm-1-ammo-registry',
  'Streak SRM 2 (I-OS) [Clan]: clstreaksrm2-ios-registry streaksrm2-ios',
  'Streak SRM 2 (OS) [Clan]: clstreaksrm2-os-registry streaksrm2-os',
  'Streak SRM 2 Ammo [Clan]: clan-streak-srm-2 clan-streak-srm-2-ammo-registry',
  'Streak SRM 3 Ammo [Clan]: clan-streak-srm-3 clan-streak-srm-3-ammo-registry',
  'Streak SRM 4 (I-OS) [Clan]: clstreaksrm4-ios-registry streaksrm4-ios',
  'Streak SRM 4 (OS) [Clan]: clstreaksrm4-os-registry streaksrm4-os',
  'Streak SRM 4 Ammo [Clan]: clan-streak-srm-4 clan-streak-srm-4-ammo-registry',
  'Streak SRM 5 Ammo [Clan]: clan-streak-srm-5 clan-streak-srm-5-ammo-registry',
  'Streak SRM 6 (I-OS) [Clan]: clstreaksrm6-ios-registry streaksrm6-ios',
  'Streak SRM 6 (OS) [Clan]: clstreaksrm6-os-registry streaksrm6-os',
  'Streak SRM 6 Ammo [Clan]: clan-streak-srm-6 clan-streak-srm-6-ammo-registry',
  // A battle armor weapon beside the 'Mech or unrestricted record of its name.
  'ER Medium Laser [Inner Sphere]: er-medium-laser isbaermediumlaser-registry',
  'ER Small Laser [Inner Sphere]: er-small-laser isbaersmalllaser-registry',
  'LRM 2 (OS) [Clan]: balrm2os cllrm2os-registry',
  'LRM 3 (OS) [Clan]: balrm3os cllrm3os-registry',
  'LRM 4 (OS) [Clan]: balrm4os cllrm4os-registry',
  'LRM 5 (OS) [Clan]: balrm5-os clbalrm5-os-registry cllrm5-os-registry',
  'MRM 1 (OS) [Inner Sphere]: bamrm1os mrm-1-os-registry',
  'MRM 1 [Inner Sphere]: bamrm1 mrm-1-registry',
  'MRM 2 (OS) [Inner Sphere]: bamrm2os mrm-2-os-registry',
  'MRM 2 [Inner Sphere]: bamrm2 mrm-2-registry',
  'MRM 3 (OS) [Inner Sphere]: bamrm3os mrm-3-os-registry',
  'MRM 3 [Inner Sphere]: bamrm3 mrm-3-registry',
  'MRM 4 (OS) [Inner Sphere]: bamrm4os mrm-4-os-registry',
  'MRM 4 [Inner Sphere]: bamrm4 mrm-4-registry',
  'MRM 5 (OS) [Inner Sphere]: bamrm5os mrm-5-os-registry',
  'MRM 5 [Inner Sphere]: bamrm5 mrm-5-registry',
  'Medium Laser [Inner Sphere]: isbamediumlaser-registry medium-laser',
  'Medium Pulse Laser [Inner Sphere]: isbamediumpulselaser-registry medium-pulse-laser',
  'SRM 1 (OS) [Clan]: basrm1os clsrm1os-registry',
  'SRM 2 (OS) [Clan]: basrm2-os clbasrm2-os-registry clsrm2-os-registry',
  'SRM 2 (OS) [Inner Sphere]: isbasrm2os-registry issrm2os-registry',
  'SRM 3 (OS) [Clan]: basrm3-os clbasrm3-os-registry clsrm3os-registry',
  'SRM 4 (OS) [Clan]: basrm4-os clsrm4-os-registry',
  'SRM 4 (OS) [Inner Sphere]: isbasrm4os-registry issrm4os-registry',
  'SRM 5 (OS) [Clan]: basrm5os clsrm5os-registry',
  'SRM 6 (OS) [Clan]: basrm6-os clsrm6-os-registry',
  'SRM 6 (OS) [Inner Sphere]: isbasrm6os-registry issrm6os-registry',
  'Small Laser [Inner Sphere]: isbasmalllaser-registry small-laser',
  'Small Pulse Laser [Inner Sphere]: isbasmallpulselaser-registry small-pulse-laser',
  // A battle armor weapon beside the infantry weapon of its name.
  'Machine Gun (Light) [Inner Sphere and Clan]: balightmg machine-gun-light-registry',
  'Mortar (Heavy) [Inner Sphere and Clan]: clbaheavymortar-registry infantryheavymortar-registry',
  'Mortar (Light) [Inner Sphere and Clan]: clbalightmortar-registry infantrylightmortar-registry',
  'Plasma Rifle (Man-Portable) [Inner Sphere]: isbaplasmarifle-registry plasma-rifle-man-portable-registry',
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
