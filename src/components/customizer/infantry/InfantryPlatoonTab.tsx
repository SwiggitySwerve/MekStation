/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { InfantryBuildTab } from './InfantryBuildTab';

export function InfantryPlatoonTab({
  readOnly,
}: {
  readOnly?: boolean;
}): React.ReactElement {
  return <InfantryBuildTab readOnly={readOnly} platoonOnly />;
}
