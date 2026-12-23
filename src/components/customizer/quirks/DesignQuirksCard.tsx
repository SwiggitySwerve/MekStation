import React from 'react';

import type { IUnitContract } from '@/types/contracts';

import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { useUnitStore } from '@/stores/useUnitStore';

/** The quirks of the design being edited. */
export function DesignQuirksCard({
  className,
}: {
  readonly className?: string;
}): React.ReactElement | null {
  const source = useUnitStore((s) => s.bvContext?.source) as
    | Pick<IUnitContract, 'quirks' | 'weaponQuirks'>
    | undefined;
  return (
    <UnitQuirkSummary
      className={className}
      quirks={source?.quirks}
      weaponQuirks={source?.weaponQuirks}
    />
  );
}
