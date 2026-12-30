import React from 'react';

import { LogSign } from '@/components/ui/Log';
import { IWeaponStatus } from '@/types/gameplay';
import { mapSheetRangeText } from '@/utils/gameplay/artillery/artilleryWeapons';

import { recordSheetWeaponLocationLabels } from './recordSheetLiveFacts';
import { weaponDisplayName, type WeaponNameMode } from './weaponDisplayName';
import styles from './WeaponRow.module.css';

interface WeaponRowProps {
  weapon: IWeaponStatus;
  /** Quad legs sit in the arm and leg slots, so they label as legs. */
  isQuad?: boolean;
  /** A battle sheet can show full mount and weapon names on demand. */
  names?: WeaponNameMode;
}

/**
 * Loc cell: a record-sheet code with the full name for assistive tech and
 * hover. An unknown location wraps as written, including on touch screens.
 */
function WeaponLocation({
  weapon,
  isQuad,
  expanded,
}: {
  weapon: IWeaponStatus;
  isQuad: boolean;
  expanded: boolean;
}): React.ReactElement {
  const { short, full } = recordSheetWeaponLocationLabels(
    weapon.location,
    isQuad,
  );
  return (
    <span
      className={`text-text-theme-secondary ${styles.location}`}
      role="cell"
      title={full}
      data-location={weapon.location}
      data-testid={`weapon-location-${weapon.id}`}
    >
      {expanded || short === full ? (
        full
      ) : (
        <>
          <span aria-hidden="true">{short}</span>
          <span className="sr-only">{full}</span>
        </>
      )}
    </span>
  );
}

/** Keep the remaining rounds beside their weapon. Low and empty are distinct. */
function InlineAmmoCounter({
  weapon,
}: {
  weapon: IWeaponStatus;
}): React.ReactElement | null {
  if (weapon.ammoRemaining === undefined) return null;
  const max = weapon.ammoMax;
  const low =
    max !== undefined && max > 0 && weapon.ammoRemaining / max <= 0.25;
  const empty = weapon.ammoRemaining === 0;
  const capacity = max !== undefined ? `/${max}` : '';
  const color = empty
    ? 'text-tactical-danger'
    : low
      ? 'text-tactical-primary'
      : 'text-tactical-text';
  return (
    <span
      role="img"
      aria-label={`Ammo ${weapon.ammoRemaining}${capacity}`}
      className={`${color} text-xs`}
      data-testid={`weapon-ammo-${weapon.id}`}
      data-ammo-low={low || empty}
    >
      <LogSign icon="ammo" word="Ammo" title="Ammo" /> {weapon.ammoRemaining}
      {capacity && <span data-ammo-capacity>{capacity}</span>}
    </span>
  );
}

/** A destroyed mount takes precedence over its earlier jam. */
function WeaponStatusBadges({
  weapon,
}: {
  weapon: IWeaponStatus;
}): React.ReactElement | null {
  if (!weapon.destroyed && !weapon.jammed) return null;
  return (
    <>
      {weapon.destroyed && (
        <span
          className={`${styles.status} border-tactical-danger/50 bg-tactical-danger/15 text-tactical-danger rounded-tag border px-2 py-px text-xs font-semibold tracking-wide uppercase`}
          data-testid={`weapon-destroyed-${weapon.id}`}
        >
          Destroyed
        </span>
      )}
      {weapon.jammed && !weapon.destroyed && (
        <span
          className={`${styles.status} border-tactical-primary/50 bg-tactical-primary/15 text-tactical-primary rounded-tag border px-2 py-px text-xs font-semibold tracking-wide uppercase`}
          data-testid={`weapon-jammed-${weapon.id}`}
        >
          Jammed
        </span>
      )}
    </>
  );
}

export function WeaponRow({
  weapon,
  isQuad = false,
  names,
}: WeaponRowProps): React.ReactElement {
  const name =
    names === 'compact'
      ? weaponDisplayName(
          weapon.name,
          weapon.ammoRemaining === undefined ? undefined : 'with-ammo',
        )
      : weapon.name;
  const rowClasses =
    !names && weapon.destroyed
      ? 'opacity-50'
      : !names && weapon.jammed
        ? 'opacity-70'
        : weapon.firedThisTurn && !weapon.destroyed && !weapon.jammed
          ? 'bg-tactical-primary/[0.08]'
          : '';
  const strike = weapon.destroyed ? 'line-through' : '';
  const sheets = mapSheetRangeText(weapon.id, weapon.name);

  return (
    <div
      className={`${styles.row} hover:bg-tactical-text/[0.03] cursor-default tabular-nums ${rowClasses}`}
      role="row"
      data-testid={`weapon-row-${weapon.id}`}
      data-destroyed={weapon.destroyed}
      data-jammed={weapon.jammed ?? false}
      data-map-sheets={sheets ? true : undefined}
    >
      <div role="rowheader" className={styles.identity}>
        <span className={styles.designation}>
          <span
            className={`font-semibold ${strike}`}
            data-testid={`weapon-name-${weapon.id}`}
            title={name === weapon.name ? undefined : weapon.name}
            aria-hidden={name !== weapon.name || undefined}
          >
            {name}
          </span>
          {name !== weapon.name && (
            <span className="sr-only">{weapon.name}</span>
          )}
          <WeaponStatusBadges weapon={weapon} />
        </span>
        <InlineAmmoCounter weapon={weapon} />
      </div>
      <WeaponLocation
        weapon={weapon}
        isQuad={isQuad}
        expanded={names === 'full'}
      />
      <span role="cell" data-testid={`weapon-heat-${weapon.id}`}>
        {weapon.heat}
      </span>
      <span role="cell" data-testid={`weapon-damage-${weapon.id}`}>
        {weapon.damage}
      </span>
      <span role="cell" data-testid={`weapon-range-${weapon.id}`}>
        {sheets ??
          `${weapon.ranges.short}/${weapon.ranges.medium}/${weapon.ranges.long}`}
      </span>
    </div>
  );
}
