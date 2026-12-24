import React, { useState } from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { useUnitStore } from '@/stores/useUnitStore';
import { EquipmentCategory } from '@/types/equipment';
import { isTAG } from '@/utils/gameplay/specialWeaponMechanics/defensiveSystems';
import {
  offeredUnitQuirks,
  offeredWeaponQuirks,
} from '@/utils/serialization/designQuirkRules';
import { unitQuirkIds } from '@/utils/serialization/designQuirks';

import { QuirkEditorCard, QuirkPicker, SELECT_CLASS } from './QuirkEditorCard';

const WEAPON_CATEGORIES: readonly EquipmentCategory[] = [
  EquipmentCategory.ENERGY_WEAPON,
  EquipmentCategory.BALLISTIC_WEAPON,
  EquipmentCategory.MISSILE_WEAPON,
  EquipmentCategory.ARTILLERY,
  EquipmentCategory.PHYSICAL_WEAPON,
];

/** A TAG is a weapon that the catalog files under electronics. */
const takesQuirks = (mount: IMountedEquipmentInstance): boolean =>
  WEAPON_CATEGORIES.includes(mount.category) || isTAG(mount.equipmentId);

/** A weapon's name, location and first slot; a save needs the slot. */
function mountLabel(mount: IMountedEquipmentInstance): string {
  const slot = mount.slots?.[0];
  return mount.location && slot !== undefined
    ? `${mount.name} — ${mount.location}, slot ${slot + 1}`
    : `${mount.name} — not placed, so its quirks are not saved`;
}

/** The quirks of the design being edited, with controls to add and remove. */
export function DesignQuirksCard({
  className,
  readOnly = false,
}: {
  readonly className?: string;
  readonly readOnly?: boolean;
}): React.ReactElement | null {
  const state = {
    quirks: useUnitStore((s) => s.quirks),
    namedWeaponQuirks: useUnitStore((s) => s.namedWeaponQuirks),
    equipment: useUnitStore((s) => s.equipment),
    bvContext: useUnitStore((s) => s.bvContext),
  };
  const design = {
    configuration: useUnitStore((s) => s.configuration),
    tonnage: useUnitStore((s) => s.tonnage),
    isOmni: useUnitStore((s) => s.isOmni),
    armActuators: useUnitStore((s) => s.armActuators),
    equipment: state.equipment ?? [],
  };
  const addQuirk = useUnitStore((s) => s.addQuirk);
  const removeQuirk = useUnitStore((s) => s.removeQuirk);
  const addWeaponQuirk = useUnitStore((s) => s.addWeaponQuirk);
  const removeWeaponQuirk = useUnitStore((s) => s.removeWeaponQuirk);
  const [weaponId, setWeaponId] = useState('');

  const quirks = unitQuirkIds(state);
  const weapons = (state.equipment ?? []).filter(
    (mount) => takesQuirks(mount) && mount.location !== undefined,
  );
  const weapon = weapons.find((mount) => mount.instanceId === weaponId);
  const quirked = (state.equipment ?? []).filter(
    (mount) => mount.weaponQuirks?.equipmentId === mount.equipmentId,
  );
  const weaponQuirks = {
    ...Object.fromEntries(
      quirked.map((mount) => [mount.instanceId, mount.weaponQuirks!.ids]),
    ),
    ...state.namedWeaponQuirks,
  };

  return (
    <QuirkEditorCard
      className={className}
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      weaponLabel={(key) => {
        const mount = quirked.find((item) => item.instanceId === key);
        return mount && mountLabel(mount);
      }}
      offered={offeredUnitQuirks(design, quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
      weaponControls={
        <div className="min-w-0 space-y-2">
          <label className="text-text-theme-secondary block min-w-0 text-xs">
            Weapon
            <select
              className={SELECT_CLASS}
              value={weapon?.instanceId ?? ''}
              onChange={(event) => setWeaponId(event.target.value)}
            >
              <option value="">Choose a weapon</option>
              {weapons.map((mount) => (
                <option key={mount.instanceId} value={mount.instanceId}>
                  {mountLabel(mount)}
                </option>
              ))}
            </select>
          </label>
          {weapon && (
            <QuirkPicker
              label="Weapon Quirk"
              quirks={offeredWeaponQuirks(
                design,
                weapon,
                weaponQuirks[weapon.instanceId] ?? [],
              )}
              onAdd={(id) => addWeaponQuirk(weapon.instanceId, id)}
            />
          )}
        </div>
      }
    />
  );
}
