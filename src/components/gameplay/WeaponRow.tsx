import React from 'react';

import { IWeaponStatus } from '@/types/gameplay';
import { mapSheetRangeText } from '@/utils/gameplay/artillery/artilleryWeapons';

import { recordSheetWeaponLocationLabels } from './recordSheetLiveFacts';

interface WeaponRowProps {
  weapon: IWeaponStatus;
  /** Quad legs sit in the arm and leg slots, so they label as legs. */
  isQuad?: boolean;
}

/**
 * Loc cell: a record-sheet code with the full name for assistive tech and
 * hover. `data-location` keeps the exact source id. An unknown location
 * shows its source string, truncated only visually.
 */
function WeaponLocation({
  weapon,
  isQuad,
  className,
  testIdSuffix,
}: {
  weapon: IWeaponStatus;
  isQuad: boolean;
  className: string;
  testIdSuffix: string;
}): React.ReactElement {
  const { short, full } = recordSheetWeaponLocationLabels(
    weapon.location,
    isQuad,
  );
  return (
    <span
      className={`text-text-theme-secondary truncate ${className}`}
      title={full}
      data-location={weapon.location}
      data-testid={`weapon-location-${weapon.id}${testIdSuffix}`}
    >
      {short === full ? (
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

/**
 * Per `add-interactive-combat-core-ui` § 7.2: compact inline ammo
 * renderer reused by both mobile and desktop layouts. When
 * `ammoMax` is known the renderer shows `N/M rds`, low at 25% or
 * below; when only `ammoRemaining` is available it falls back to the legacy "N rds"
 * shape so callers that haven't adopted `ammoMax` keep working.
 */
function InlineAmmoCounter({
  weapon,
  testIdSuffix,
}: {
  weapon: IWeaponStatus;
  testIdSuffix: string;
}): React.ReactElement | null {
  if (weapon.ammoRemaining === undefined) return null;
  const max = weapon.ammoMax;
  const low =
    max !== undefined && max > 0 && weapon.ammoRemaining / max <= 0.25;
  const empty = weapon.ammoRemaining === 0;
  const color = empty
    ? 'text-tactical-danger'
    : low
      ? 'text-tactical-primary'
      : 'text-text-theme-secondary';
  return (
    <span
      className={`${color} text-xs`}
      data-testid={`weapon-ammo-${weapon.id}${testIdSuffix}`}
      data-ammo-low={low || empty}
    >
      {weapon.ammoRemaining}
      {max !== undefined ? `/${max}` : ''} rds
    </span>
  );
}

/**
 * Per `add-interactive-combat-core-ui` § 7.3: DESTROYED and JAMMED
 * badges rendered inline next to the weapon name. They are
 * rendered as pill-shaped spans so they read correctly at small
 * text sizes AND carry stable data-testids the smoke tests key
 * against. A destroyed weapon shows DESTROYED only.
 */
function WeaponStatusBadges({
  weapon,
}: {
  weapon: IWeaponStatus;
}): React.ReactElement | null {
  if (!weapon.destroyed && !weapon.jammed) return null;
  return (
    <span className="flex items-center gap-1">
      {weapon.destroyed && (
        <span
          className="border-tactical-danger/50 bg-tactical-danger/15 text-tactical-danger rounded-sm border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase"
          data-testid={`weapon-destroyed-${weapon.id}`}
        >
          Destroyed
        </span>
      )}
      {weapon.jammed && !weapon.destroyed && (
        <span
          className="border-tactical-primary/50 bg-tactical-primary/15 text-tactical-primary rounded-sm border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase"
          data-testid={`weapon-jammed-${weapon.id}`}
        >
          Jammed
        </span>
      )}
    </span>
  );
}

export function WeaponRow({
  weapon,
  isQuad = false,
}: WeaponRowProps): React.ReactElement {
  // Per `add-interactive-combat-core-ui` § 7.3: jammed weapons stay
  // visible like destroyed ones (only a destroyed weapon's name is struck
  // through, so the two states stay visually distinguishable in the list).
  const rowClasses = weapon.destroyed
    ? 'opacity-50'
    : weapon.jammed
      ? 'opacity-70'
      : weapon.firedThisTurn
        ? 'bg-tactical-primary/[0.08]'
        : '';
  const strike = weapon.destroyed ? 'line-through' : '';
  const sheets = mapSheetRangeText(weapon.id, weapon.name);

  return (
    <div
      className={`hover:bg-tactical-text/[0.03] px-3 py-3 tabular-nums md:flex md:items-center md:px-2.5 md:py-1.5 ${rowClasses}`}
      style={{ cursor: 'default' }}
      data-testid={`weapon-row-${weapon.id}`}
      data-destroyed={weapon.destroyed}
      data-jammed={weapon.jammed ?? false}
    >
      <div className="md:hidden">
        <div className="mb-2 flex items-center gap-3">
          <span
            className={`flex-1 text-base font-medium ${strike}`}
            data-testid={`weapon-name-${weapon.id}`}
          >
            {weapon.name}
          </span>
          <WeaponStatusBadges weapon={weapon} />
          <WeaponLocation
            weapon={weapon}
            isQuad={isQuad}
            className="max-w-[40%] text-sm"
            testIdSuffix="-mobile"
          />
        </div>
        <div className="text-text-theme-secondary flex items-center gap-4 pl-8 text-sm">
          <span data-testid={`weapon-heat-${weapon.id}-mobile`}>
            {weapon.heat}H
          </span>
          <span data-testid={`weapon-damage-${weapon.id}-mobile`}>
            {weapon.damage}D
          </span>
          <span>
            {sheets
              ? `Range: ${sheets}`
              : `S/M/L: ${weapon.ranges.short}/${weapon.ranges.medium}/${weapon.ranges.long}`}
          </span>
          <InlineAmmoCounter weapon={weapon} testIdSuffix="-mobile" />
        </div>
      </div>

      <div className="hidden md:contents">
        {/* The badge stays inside the name column, so the columns line up. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-sm">
          <span
            className={strike}
            data-testid={`weapon-name-${weapon.id}-desktop`}
          >
            {weapon.name}
          </span>
          <WeaponStatusBadges weapon={weapon} />
        </span>
        <WeaponLocation
          weapon={weapon}
          isQuad={isQuad}
          className="w-16 shrink-0 text-xs"
          testIdSuffix=""
        />
        <span
          className="text-text-theme-secondary w-8 text-center text-xs"
          data-testid={`weapon-heat-${weapon.id}`}
        >
          {weapon.heat}H
        </span>
        <span
          className="text-text-theme-secondary w-8 text-center text-xs"
          data-testid={`weapon-damage-${weapon.id}`}
        >
          {weapon.damage}D
        </span>
        <span className="text-text-theme-secondary w-20 text-xs">
          {sheets ??
            `${weapon.ranges.short}/${weapon.ranges.medium}/${weapon.ranges.long}`}
        </span>
        <span className="w-20 text-right">
          <InlineAmmoCounter weapon={weapon} testIdSuffix="" />
        </span>
      </div>
    </div>
  );
}
