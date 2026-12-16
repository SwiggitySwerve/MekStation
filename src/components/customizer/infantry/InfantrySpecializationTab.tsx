/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';

import { useInfantryProtectionControls } from './InfantryBuildTab.logic';
import { InfantryProtectionSection } from './InfantryProtectionSection';

export interface InfantrySpecializationTabProps {
  readOnly?: boolean;
  className?: string;
}

export function InfantrySpecializationTab({
  readOnly = false,
  className = '',
}: InfantrySpecializationTabProps): React.ReactElement {
  const motive = useInfantryStore((s) => s.infantryMotive);
  const controls = useInfantryProtectionControls(motive);
  return (
    <div className={className} data-testid="infantry-specialization-tab">
      <InfantryProtectionSection readOnly={readOnly} {...controls} />
    </div>
  );
}

export default InfantrySpecializationTab;
