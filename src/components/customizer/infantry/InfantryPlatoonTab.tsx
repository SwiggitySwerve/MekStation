import React from 'react';

import { InfantryBuildTab } from './InfantryBuildTab';

export function InfantryPlatoonTab({
  readOnly,
}: {
  readOnly?: boolean;
}): React.ReactElement {
  return <InfantryBuildTab readOnly={readOnly} platoonOnly />;
}
