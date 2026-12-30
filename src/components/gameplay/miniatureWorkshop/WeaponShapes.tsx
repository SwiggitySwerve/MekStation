/**
 * The weapons drawn on an unarmed body, each with the shapes it can have
 * there. A shape is a look of this device. It changes no equipment.
 * @spec docs/miniature-weapon-mounts.md
 */
import React, { useId } from 'react';

import { Button, Select } from '@/components/ui';
import { titleCase } from '@/utils/gameplay/ammoFeedOrder';

import type { IFittedWeapon, IWeaponFit } from '../miniatureSwaps/fitWeapons';

import {
  resetWeaponShapes,
  setWeaponShape,
} from '../miniatureAssets/preferences';
import { mountPlacement } from './StockControls';

/** Name and place, numbered where a place holds the same weapon twice. */
function weaponLabels(weapons: readonly IFittedWeapon[]): readonly string[] {
  const plain = ({ mount }: IFittedWeapon, number = '') =>
    mount.name + number + ' · ' + mountPlacement(mount);
  const all = weapons.map((w) => plain(w));
  return weapons.map((w, i) => {
    const twins = all.filter((label) => label === all[i]).length;
    const nth = all.slice(0, i + 1).filter((label) => label === all[i]).length;
    return twins > 1 ? plain(w, ' ' + nth) : all[i];
  });
}

export function WeaponShapes({
  designId,
  fit,
  standard,
}: {
  readonly designId: string;
  readonly fit: IWeaponFit;
  /** The same weapons as they are without the player's choices. */
  readonly standard: IWeaponFit;
}): React.ReactElement | null {
  const title = useId();
  const { weapons, leftOff } = fit;
  if (!weapons.length) return null;
  const labels = weaponLabels(weapons);
  const rows = weapons.map((weapon, i) => {
    const usual =
      standard.weapons.find((w) => w.seat === weapon.seat)?.shape ??
      weapon.options[0];
    return {
      weapon,
      usual,
      label: labels[i],
      shapes: [usual, ...weapon.options.filter((s) => s !== usual)],
    };
  });
  return (
    <div role="group" aria-labelledby={title} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={title}
          className="text-text-theme-primary text-sm font-semibold"
        >
          Weapon Shapes
        </h3>
        {rows.some(({ weapon, usual }) => weapon.shape !== usual) && (
          <Button type="button" onClick={() => resetWeaponShapes(designId)}>
            Reset Weapon Shapes
          </Button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map(({ weapon, usual, label, shapes }) => (
          <Select
            key={weapon.seat.id}
            variant="compact"
            label={label}
            value={weapon.shape.id}
            disabled={shapes.length < 2}
            options={shapes.map((shape) => ({
              value: shape.id,
              label: titleCase(shape.name, ' '),
            }))}
            onChange={({ currentTarget: { value } }) =>
              setWeaponShape(
                designId,
                weapon.seat.id,
                value === usual.id ? '' : value,
              )
            }
          />
        ))}
      </div>
      {leftOff.length > 0 && (
        <p className="text-text-theme-secondary text-sm">
          Not Shown On This Model: {leftOff.map((m) => m.name).join(', ')}.
        </p>
      )}
    </div>
  );
}
