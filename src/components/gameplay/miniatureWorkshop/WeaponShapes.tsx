/**
 * The weapons drawn on an unarmed body, each with the shapes it can have
 * there. A shape is a look of this device. It changes no equipment.
 * @spec docs/miniature-weapon-mounts.md
 */
import React, { useId, useRef } from 'react';

import { Button, Select } from '@/components/ui';
import { titleCase } from '@/utils/gameplay/ammoFeedOrder';

import type { IFittedWeapon, IWeaponFit } from '../miniatureSwaps/fitWeapons';

import {
  resetWeaponShapes,
  setWeaponShape,
} from '../miniatureAssets/preferences';
import { WeaponOmissions } from './EquipmentInspection';
import { mountLabel } from './loadout/view';

/** Name and place, numbered where a place holds the same weapon twice. */
function weaponLabels(weapons: readonly IFittedWeapon[]): readonly string[] {
  const plain = ({ mount }: IFittedWeapon, number = '') =>
    mountLabel(mount, number);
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
  pending = false,
}: {
  readonly designId: string;
  readonly fit: IWeaponFit;
  /** Keep choices available during a swap. Only the loaded model can report omissions. */
  readonly pending?: boolean;
}): React.ReactElement | null {
  const title = useId();
  const fixedHint = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const { weapons } = fit;
  const leftOff = pending ? [] : fit.leftOff;
  if (!weapons.length) return <WeaponOmissions items={leftOff} />;
  const rear = weapons.filter(({ mount }) => mount.isRearMounted);
  const rearLocations = [
    ...new Set(rear.map(({ mount }) => mount.location).filter(Boolean)),
  ];
  // Keep rear mounts beside their summary on a phone. Only the display order
  // changes. The fitter and saved choices still use the original seats.
  const displayed = [
    ...rear,
    ...weapons.filter(({ mount }) => !mount.isRearMounted),
  ];
  const labels = weaponLabels(displayed);
  const rows = displayed.map(({ seat, shape, options }, i) => ({
    seat,
    shape,
    shapes: options,
    usual: options[0],
    label: labels[i],
  }));
  return (
    <div role="group" aria-labelledby={title} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          ref={heading}
          id={title}
          tabIndex={-1}
          className="text-text-theme-primary text-sm font-semibold"
        >
          Weapon Shapes
        </h3>
        <span className="text-text-theme-secondary text-sm tabular-nums">
          {weapons.length} {weapons.length === 1 ? 'weapon' : 'weapons'}
          {rear.length > 0 && ` · ${rear.length} rear`}
          {rearLocations.length > 0 && ` (${rearLocations.join(', ')})`}
        </span>
        {rows.some(({ shape, usual }) => shape !== usual) && (
          <Button
            type="button"
            onClick={() => {
              resetWeaponShapes(designId);
              // The button goes away. The keyboard stays with its section.
              heading.current?.focus();
            }}
          >
            Reset Weapon Shapes
          </Button>
        )}
      </div>
      {rows.some(({ shapes }) => shapes.length < 2) && (
        <p id={fixedHint} className="text-text-theme-secondary text-sm">
          Only one shape fits each fixed mount.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map(({ seat, shape, usual, label, shapes }) => (
          <Select
            key={seat.id}
            variant="compact"
            label={label}
            value={shape.id}
            disabled={shapes.length < 2}
            className="disabled:border-transparent disabled:bg-transparent disabled:bg-none disabled:pr-2 disabled:opacity-100"
            aria-describedby={shapes.length < 2 ? fixedHint : undefined}
            options={shapes.map(({ id, name }) => ({
              value: id,
              label:
                titleCase(name, ' ') + (shapes.length < 2 ? ' · Fixed' : ''),
            }))}
            onChange={({ currentTarget: { value } }) =>
              setWeaponShape(designId, seat.id, value === usual.id ? '' : value)
            }
          />
        ))}
      </div>
      <WeaponOmissions items={leftOff} />
    </div>
  );
}
