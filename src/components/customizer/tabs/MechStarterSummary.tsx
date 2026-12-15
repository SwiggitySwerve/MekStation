/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React, { useMemo } from 'react';

import type { IMechTemplate } from '@/stores/unitTemplates';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { createDefaultUnitState } from '@/stores/unitState';
import { getWeightClass } from '@/types/enums/WeightClass';
import { formatTons } from '@/utils/formatting';
import { tonnageDifference } from '@/utils/physical/tonnage';

/** Preview the real default structure, armor and engine without opening a tab or registering a store. */
export function MechStarterSummary({
  template,
}: {
  template: IMechTemplate;
}): React.ReactElement {
  const { tonnage, walkMP, year, techBase } = template;
  const draft = useMemo(
    () =>
      createDefaultUnitState({
        id: 'starter-preview',
        name: 'Mek',
        tonnage,
        walkMP,
        techBase,
      }),
    [tonnage, walkMP, techBase],
  );
  const stats = useUnitCalculations(
    tonnage,
    draft,
    draft.armorTonnage,
    draft.configuration,
  );
  const remaining = tonnageDifference(
    tonnage,
    stats.installedMass?.exact ?? stats.totalStructuralWeight,
  );
  return (
    <>
      <span className="block">
        {formatTons(tonnage, 0)} {getWeightClass(tonnage)} · {stats.walkMP}/
        {stats.runMP} MP · {draft.engineRating} engine
      </span>
      <span className="text-text-theme-secondary block text-xs">
        {techBase}
        {year ? ` · ${year}` : ''} ·{' '}
        <strong
          className={remaining < 0 ? 'text-error' : 'text-text-theme-primary'}
        >
          {remaining < 0
            ? `Over by ${formatTons(-remaining)}`
            : `${formatTons(remaining)} free`}
        </strong>
      </span>
    </>
  );
}
