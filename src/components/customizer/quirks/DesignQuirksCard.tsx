import React from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { useUnitStore } from '@/stores/useUnitStore';
import {
  offeredUnitQuirks,
  offeredWeaponQuirks,
  takesWeaponQuirks,
} from '@/utils/serialization/designQuirkRules';
import { unitQuirkIds } from '@/utils/serialization/designQuirks';

import { QuirkEditorCard, WeaponQuirkControls } from './QuirkEditorCard';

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

  const quirks = unitQuirkIds(state);
  const weapons = (state.equipment ?? []).filter(
    (mount) => takesWeaponQuirks(mount) && mount.location !== undefined,
  );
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
        <WeaponQuirkControls
          weapons={weapons.map((mount) => ({
            id: mount.instanceId,
            label: mountLabel(mount),
          }))}
          offered={(id) =>
            offeredWeaponQuirks(
              design,
              weapons.find((mount) => mount.instanceId === id)!,
              weaponQuirks[id] ?? [],
            )
          }
          onAdd={addWeaponQuirk}
        />
      }
    />
  );
}
