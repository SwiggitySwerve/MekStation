import React from 'react';

import type { ICombatRangeHex } from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { CombatC3ContextRows } from './HexMapDisplay.combatC3Context';
import { CombatCoverContextRows } from './HexMapDisplay.combatCoverContext';
import { CombatEnvironmentContextRows } from './HexMapDisplay.combatEnvironmentContext';
import { CombatIndirectFireContextRows } from './HexMapDisplay.combatIndirectFireContext';
import { CombatLosContextRows } from './HexMapDisplay.combatLosContext';
import { CombatMinimumRangeContextRows } from './HexMapDisplay.combatMinimumRangeContext';
import { CombatReasonContextRows } from './HexMapDisplay.combatReasonContext';
import { CombatVisibilityContextRows } from './HexMapDisplay.combatVisibilityContext';
import { CombatWeaponImpactRows } from './HexMapDisplay.combatWeaponImpacts';
import { CombatWeaponOptionRows } from './HexMapDisplay.combatWeaponOptions';
import { CombatToHitModifierRows } from './HexMapDisplay.toHitModifierRows';
import {
  formatCombatWeaponImpactLabel,
  formatCombatWeaponLabel,
  formatToHitModifierLabel,
} from './HexMapDisplay.tooltipFormatters';

/** The combat rows from the weapon list to the reason, for both hover tooltips. */
export function CombatDetailRows({
  combatInfo,
  projection,
  testIdPrefix,
}: {
  readonly combatInfo: ICombatRangeHex;
  readonly projection?: ITacticalMapHexProjection;
  readonly testIdPrefix: string;
}): React.ReactElement {
  const weaponLabel = formatCombatWeaponLabel(combatInfo);
  const weaponImpactLabel = formatCombatWeaponImpactLabel(combatInfo);
  const modifierLabel = formatToHitModifierLabel(combatInfo);

  return (
    <>
      {weaponLabel && (
        <div data-testid={`${testIdPrefix}-weapons`}>{weaponLabel}</div>
      )}
      <CombatWeaponOptionRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-weapon-options`}
      />
      <CombatEnvironmentContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-environment-context`}
      />
      {weaponImpactLabel && (
        <div data-testid={`${testIdPrefix}-weapon-impact`}>
          {weaponImpactLabel}
        </div>
      )}
      <CombatWeaponImpactRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-weapon-impact-detail`}
      />
      <CombatVisibilityContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-visibility`}
      />
      <CombatCoverContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-cover`}
      />
      <CombatMinimumRangeContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-minimum-range`}
      />
      <CombatIndirectFireContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-indirect-fire`}
      />
      <CombatC3ContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-c3-context`}
      />
      <CombatLosContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-los-context`}
      />
      {modifierLabel && (
        <div data-testid={`${testIdPrefix}-modifiers`}>{modifierLabel}</div>
      )}
      <CombatToHitModifierRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-to-hit-modifiers`}
      />
      <CombatReasonContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId={`${testIdPrefix}-reason`}
      />
    </>
  );
}
