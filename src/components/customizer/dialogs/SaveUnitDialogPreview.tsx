import React from 'react';

import { DerivedValue } from '@/components/customizer/shared/EditorParts';
import { unitNameValidator } from '@/services/units/UnitNameValidator';

export function SaveUnitDialogPreview({
  chassis,
  variant,
}: {
  chassis: string;
  variant: string;
}): React.ReactElement | null {
  if (!chassis.trim() || !variant.trim()) return null;

  return (
    <DerivedValue label="Full Unit Name">
      {unitNameValidator.buildFullName(chassis.trim(), variant.trim())}
    </DerivedValue>
  );
}
