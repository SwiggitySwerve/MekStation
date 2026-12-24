/**
 * Infantry BV Breakdown Dialog
 *
 * Shows the numbers an infantry Battle Value is made of, in the order the
 * calculator combines them: defensive, offensive, then the multipliers.
 */

import React from 'react';

import type { IInfantryBVBreakdown } from '@/types/unit/BVBreakdownTypes';

import {
  BreakdownDivider,
  BreakdownRow,
  BreakdownSectionTitle,
  BVBreakdownDialogFrame,
} from '../tabs/BVBreakdownDialogParts';

/** Below this a term is zero at the two decimals shown. */
const SHOWN_ZERO = 0.005;

/**
 * The offensive terms this platoon has, before the speed factor. A term that is
 * absent or zero is left out, as are both field gun rows without a field gun.
 */
function offensiveRows(
  breakdown: IInfantryBVBreakdown,
): readonly (readonly [string, number])[] {
  const hasFieldGun = breakdown.fieldGunWeaponBV > 0;
  const rows: readonly (readonly [string, number | undefined])[] = [
    ['Primary Weapons', breakdown['infantry.primaryWeaponBV']],
    ['Secondary Weapons', breakdown['infantry.secondaryWeaponBV']],
    ["Anti-'Mech Attacks", breakdown['infantry.antiMekWeaponBV'] || undefined],
    ['Other Weapon Bonuses', breakdown['infantry.weaponRemainderBV']],
    ['Field Gun Weapons', hasFieldGun ? breakdown.fieldGunWeaponBV : undefined],
    [
      'Field Gun Ammunition',
      hasFieldGun ? breakdown.fieldGunAmmoBV : undefined,
    ],
  ];
  return rows.flatMap(([label, value]) =>
    value === undefined ||
    (label === 'Other Weapon Bonuses' && Math.abs(value) < SHOWN_ZERO)
      ? []
      : [[label, value] as const],
  );
}

/**
 * The infantry breakdown dialog. Every number is read from the breakdown; the
 * weapon rows come from its per-weapon-group trace, which platoons built by the
 * editor carry.
 */
export function InfantryBVBreakdownDialog({
  breakdown,
  onClose,
}: {
  breakdown: IInfantryBVBreakdown;
  onClose: () => void;
}): React.ReactElement {
  const { structureBV, defensiveFactor, summaryModifier, baseBV } = breakdown;

  return (
    <BVBreakdownDialogFrame
      titleId="infantry-bv-dialog-title"
      onClose={onClose}
    >
      <BreakdownSectionTitle>Defensive</BreakdownSectionTitle>
      {structureBV !== undefined && (
        <BreakdownRow
          label="Troopers and Protection"
          value={structureBV.toFixed(2)}
          sub={`${breakdown.troopers} troopers`}
        />
      )}
      {defensiveFactor !== undefined && (
        <BreakdownRow
          label="Defensive Factor"
          value={`×${defensiveFactor.toFixed(3)}`}
          sub="movement and armor"
        />
      )}
      <BreakdownRow
        label="Defensive Total"
        value={breakdown.defensiveBV.toFixed(2)}
        highlight
      />

      <BreakdownDivider />

      <BreakdownSectionTitle>Offensive</BreakdownSectionTitle>
      {offensiveRows(breakdown).map(([label, value]) => (
        <BreakdownRow key={label} label={label} value={value.toFixed(2)} />
      ))}
      <BreakdownRow
        label="Speed Factor"
        value={`×${breakdown.motiveMultiplier.toFixed(3)}`}
        sub="movement"
      />
      <BreakdownRow
        label="Offensive Total"
        value={breakdown.platoonBV.toFixed(2)}
        highlight
      />

      <BreakdownDivider />

      <BreakdownSectionTitle>Total</BreakdownSectionTitle>
      {summaryModifier !== undefined && summaryModifier !== 1 && (
        <BreakdownRow
          label="Specialization Multiplier"
          value={`×${summaryModifier.toFixed(2)}`}
        />
      )}
      {baseBV !== undefined && (
        <BreakdownRow
          label="Base BV"
          value={baseBV.toFixed(2)}
          sub="defensive plus offensive"
        />
      )}
      <BreakdownRow
        label="Pilot Multiplier"
        value={`×${breakdown.pilotMultiplier.toFixed(2)}`}
      />
      <BreakdownRow label="Final BV" value={breakdown.final} highlight />
      <p className="text-text-theme-secondary text-xs">
        Base BV is rounded to a whole number before the pilot multiplier, and
        the result is rounded again.
      </p>
    </BVBreakdownDialogFrame>
  );
}
