import React from 'react';

import type { IQuirkCatalogEntry } from '@/utils/gameplay/quirkModifiers';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  getTechHintFromToken,
  resolveEquipmentId,
} from '@/services/units/unitLoaderService/equipmentResolution';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { getAerospaceArcs } from '@/types/construction/aerospaceArcLabels';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { unplacedWeaponQuirks } from '@/utils/serialization/carriedWeaponQuirks';
import {
  offeredAerospaceQuirks,
  offeredCarriedWeaponQuirks,
  offeredVehicleQuirks,
  takesWeaponQuirks,
} from '@/utils/serialization/designQuirkRules';

import { QuirkEditorCard, WeaponQuirkControls } from './QuirkEditorCard';

interface IFamilyQuirksCardProps {
  readonly className?: string;
  readonly readOnly: boolean;
}

type CardMount = Parameters<
  typeof unplacedWeaponQuirks
>[0]['equipment'][number];

/** A mount's catalog item. An aircraft mount keeps the file's own id and name. */
function catalogItem(mount: CardMount) {
  const byId = getEquipmentLookupService().getById(mount.equipmentId);
  if (byId) return byId;
  const clan = getTechHintFromToken(mount.name) === 'clan';
  return resolveEquipmentId(
    mount.name,
    clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
    clan ? TechBaseMode.CLAN : TechBaseMode.INNER_SPHERE,
    undefined,
  ).equipmentDef;
}

/** The quirked and quirkable weapons of a vehicle or aircraft, for its card. */
function carriedWeapons(
  unit: Parameters<typeof offeredCarriedWeaponQuirks>[0],
  equipment: readonly CardMount[],
  weaponQuirks: Readonly<Record<string, readonly string[]>> | undefined,
  locationName: (location: string) => string,
) {
  const seen: Record<string, number> = {};
  const weapons = equipment.flatMap((mount) => {
    const item = mount.isAmmo ? undefined : catalogItem(mount);
    if (!item || !takesWeaponQuirks({ ...item, equipmentId: item.id }))
      return [];
    const name = `${mount.name} — ${locationName(mount.location)}`;
    // Two of a kind in one location are numbered, so their rows read apart.
    seen[name] = (seen[name] ?? 0) + 1;
    const label = seen[name] > 1 ? `${name} (${seen[name]})` : name;
    return [{ id: mount.id, label, mount, item }];
  });
  const placed = weapons.flatMap(({ mount }) =>
    mount.weaponQuirks?.equipmentId === mount.equipmentId
      ? [[mount.id, mount.weaponQuirks.ids] as const]
      : [],
  );
  const shown: Readonly<Record<string, readonly string[]>> = {
    ...unplacedWeaponQuirks({ equipment, weaponQuirks }),
    ...Object.fromEntries(placed),
  };
  return {
    weaponQuirks: shown,
    weaponLabel: (key: string) => weapons.find(({ id }) => id === key)?.label,
    weapons,
    offered: (weaponId: string): readonly IQuirkCatalogEntry[] => {
      const { item } = weapons.find(({ id }) => id === weaponId)!;
      return offeredCarriedWeaponQuirks(
        unit,
        {
          equipmentId: item.id,
          category: item.category,
          heat: 'heat' in item ? Number(item.heat) : 0,
        },
        shown[weaponId] ?? [],
      );
    },
  };
}

export function VehicleQuirksCard({
  className,
  readOnly,
}: IFamilyQuirksCardProps): React.ReactElement | null {
  const quirks = useVehicleStore((s) => s.quirks) ?? [];
  const unitType = useVehicleStore((s) => s.unitType);
  const motionType = useVehicleStore((s) => s.motionType);
  const equipment = useVehicleStore((s) => s.equipment);
  const stored = useVehicleStore((s) => s.weaponQuirks);
  const addQuirk = useVehicleStore((s) => s.addQuirk);
  const removeQuirk = useVehicleStore((s) => s.removeQuirk);
  const addWeaponQuirk = useVehicleStore((s) => s.addWeaponQuirk);
  const removeWeaponQuirk = useVehicleStore((s) => s.removeWeaponQuirk);
  const { weaponQuirks, weaponLabel, weapons, offered } = carriedWeapons(
    { unitType, motionType },
    equipment,
    stored,
    (location) => location,
  );
  return (
    <QuirkEditorCard
      className={className}
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      weaponLabel={weaponLabel}
      offered={offeredVehicleQuirks(quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
      weaponControls={
        <WeaponQuirkControls
          weapons={weapons}
          offered={offered}
          onAdd={addWeaponQuirk}
        />
      }
    />
  );
}

export function AerospaceQuirksCard({
  className,
  readOnly,
}: IFamilyQuirksCardProps): React.ReactElement | null {
  const quirks = useAerospaceStore((s) => s.quirks) ?? [];
  const unitType = useAerospaceStore((s) => s.unitType);
  const equipment = useAerospaceStore((s) => s.equipment);
  const stored = useAerospaceStore((s) => s.weaponQuirks);
  const addQuirk = useAerospaceStore((s) => s.addQuirk);
  const removeQuirk = useAerospaceStore((s) => s.removeQuirk);
  const addWeaponQuirk = useAerospaceStore((s) => s.addWeaponQuirk);
  const removeWeaponQuirk = useAerospaceStore((s) => s.removeWeaponQuirk);
  const arcs = getAerospaceArcs(unitType === UnitType.SMALL_CRAFT);
  const { weaponQuirks, weaponLabel, weapons, offered } = carriedWeapons(
    { unitType },
    equipment,
    stored,
    (location) => arcs.find(({ arc }) => arc === location)?.label ?? location,
  );
  return (
    <QuirkEditorCard
      className={className}
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      weaponLabel={weaponLabel}
      offered={offeredAerospaceQuirks(unitType, quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
      weaponControls={
        <WeaponQuirkControls
          weapons={weapons}
          offered={offered}
          onAdd={addWeaponQuirk}
        />
      }
    />
  );
}
