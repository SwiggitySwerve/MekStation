import React from 'react';

import { InfantryFieldGunsSection } from './InfantryFieldGunsSection';

export interface InfantryFieldGunsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function InfantryFieldGunsTab({
  readOnly = false,
  className = '',
}: InfantryFieldGunsTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="infantry-field-guns-tab">
      <InfantryFieldGunsSection readOnly={readOnly} />
    </div>
  );
}

export default InfantryFieldGunsTab;
