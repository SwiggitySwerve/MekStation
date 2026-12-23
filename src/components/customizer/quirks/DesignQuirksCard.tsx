import React, { useState } from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { Button } from '@/components/ui/Button';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { useUnitStore } from '@/stores/useUnitStore';
import { EquipmentCategory } from '@/types/equipment';
import {
  offeredUnitQuirks,
  offeredWeaponQuirks,
} from '@/utils/serialization/designQuirkRules';
import { unitQuirkIds } from '@/utils/serialization/designQuirks';

const WEAPON_CATEGORIES: readonly EquipmentCategory[] = [
  EquipmentCategory.ENERGY_WEAPON,
  EquipmentCategory.BALLISTIC_WEAPON,
  EquipmentCategory.MISSILE_WEAPON,
  EquipmentCategory.ARTILLERY,
  EquipmentCategory.PHYSICAL_WEAPON,
];

/** A weapon's name, location and first slot; a save needs the slot. */
function mountLabel(mount: IMountedEquipmentInstance): string {
  const slot = mount.slots?.[0];
  return mount.location && slot !== undefined
    ? `${mount.name} — ${mount.location}, slot ${slot + 1}`
    : `${mount.name} — not placed, so its quirks are not saved`;
}

const SELECT_CLASS =
  'border-border-theme bg-surface-base text-text-theme-primary min-h-11 w-full min-w-0 rounded border px-2 text-sm';

/** A labelled choice of quirks with its Add button. */
function QuirkPicker({
  label,
  quirks,
  onAdd,
}: {
  readonly label: string;
  readonly quirks: ReturnType<typeof offeredUnitQuirks>;
  readonly onAdd: (id: string) => void;
}): React.ReactElement {
  const [chosen, setChosen] = useState('');
  const selected = quirks.find((quirk) => quirk.id === chosen);
  return (
    <div className="min-w-0 space-y-1">
      <label className="text-text-theme-secondary block min-w-0 text-xs">
        {label}
        <select
          className={SELECT_CLASS}
          value={selected?.id ?? ''}
          onChange={(event) => setChosen(event.target.value)}
        >
          <option value="">Choose a quirk</option>
          {quirks.map((quirk) => (
            <option key={quirk.id} value={quirk.id}>
              {quirk.name} ({quirk.isPositive ? 'Good' : 'Bad'})
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <p className="text-text-theme-secondary text-xs">
          {selected.combatEffect}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        className="min-h-11"
        aria-label={`Add ${label}`}
        disabled={!selected}
        onClick={() => {
          if (selected) onAdd(selected.id);
          setChosen('');
        }}
      >
        Add
      </Button>
    </div>
  );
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
    (mount) =>
      WEAPON_CATEGORIES.includes(mount.category) &&
      mount.location !== undefined,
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
    <UnitQuirkSummary
      className={className}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      weaponLabel={(key) => {
        const mount = quirked.find((item) => item.instanceId === key);
        return mount && mountLabel(mount);
      }}
      onRemove={readOnly ? undefined : removeQuirk}
      onRemoveWeapon={readOnly ? undefined : removeWeaponQuirk}
    >
      {readOnly ? null : (
        <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
          <QuirkPicker
            label="Unit Quirk"
            quirks={offeredUnitQuirks(design, quirks)}
            onAdd={addQuirk}
          />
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
        </div>
      )}
    </UnitQuirkSummary>
  );
}
