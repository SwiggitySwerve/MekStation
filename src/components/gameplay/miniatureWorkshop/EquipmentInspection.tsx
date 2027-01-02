/**
 * Display the current loadout without inventing a position inside a solid mesh.
 * @spec src/components/gameplay/miniatureWorkshop/RULES.md
 */
import React from 'react';

import { Button, pressedTint } from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';

import type { IMiniatureMount } from './loadout/types';

import { mountStyle } from './loadout/mountStyle';
import { mountLabel } from './loadout/view';

export function InternalsToggle({
  enabled,
  onChange,
}: {
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}): React.ReactElement {
  return (
    <Button
      type="button"
      aria-pressed={enabled}
      className={pressedTint}
      title="Show internal equipment"
      onClick={() => onChange(!enabled)}
    >
      Internals
      <span aria-hidden="true" className="min-w-[2ch] font-semibold">
        {enabled ? 'On' : 'Off'}
      </span>
    </Button>
  );
}

function MountList({
  name,
  items,
  selected,
  groupIdentical = false,
}: {
  readonly name: string;
  readonly items: readonly IMiniatureMount[];
  readonly selected?: string;
  readonly groupIdentical?: boolean;
}) {
  const rows = new Map<string, IMiniatureMount[]>();
  for (const item of items) {
    const key = groupIdentical
      ? JSON.stringify([item.equipmentId, mountLabel(item)])
      : item.instanceId;
    const group = rows.get(key);
    if (group) group.push(item);
    else rows.set(key, [item]);
  }
  return (
    <ul
      aria-label={name}
      className="text-text-theme-secondary space-y-1 text-sm break-words"
    >
      {Array.from(rows, ([key, group]) => (
        <li
          key={key}
          aria-current={
            group.some((item) => item.instanceId === selected) || undefined
          }
          className="aria-[current=true]:text-tactical-primary aria-[current=true]:font-semibold"
        >
          {group.length > 1 && group.length + ' × '}
          {mountLabel(group[0])}
        </li>
      ))}
    </ul>
  );
}

export function InternalEquipment({
  equipment,
  selected,
}: {
  readonly equipment: readonly IMiniatureMount[];
  readonly selected?: string;
}): React.ReactElement {
  const items = equipment.filter((mount) => mountStyle(mount).internal);
  return (
    <div className="border-tactical-border space-y-1 border-l-2 pl-2 text-sm">
      {items.length ? (
        <>
          <p className="text-text-theme-primary font-semibold">
            Internal equipment · {items.length}
          </p>
          <MountList
            name="Internal equipment"
            groupIdentical
            items={items}
            selected={selected}
          />
        </>
      ) : (
        <p className="text-text-theme-secondary">
          No internal equipment in this loadout.
        </p>
      )}
    </div>
  );
}

export function WeaponOmissions({
  items,
}: {
  readonly items: readonly IMiniatureMount[];
}): React.ReactElement | null {
  if (!items.length) return null;
  return (
    <details className="border-warning border-l-2 pl-2 text-sm">
      <summary
        className={
          CONTROL_HEIGHT +
          ' text-warning cursor-pointer py-3 font-semibold md:pointer-fine:py-1'
        }
      >
        {items.length} {items.length === 1 ? 'weapon' : 'weapons'} missing from
        preview
      </summary>
      <p className="text-text-theme-primary mb-1">
        No position fits. The loadout is unchanged.
      </p>
      <MountList name="Weapons missing from preview" items={items} />
    </details>
  );
}
