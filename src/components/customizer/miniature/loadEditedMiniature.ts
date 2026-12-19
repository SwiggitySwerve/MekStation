/**
 * The workshop's model renderer is a large client-only chunk. The editor loads
 * it the first time someone opens the Model panel, never on page load.
 *
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import type React from 'react';

import type { IEditedMiniatureProps } from '@/components/gameplay/miniatureWorkshop/loadout/types';
export type { IEditedMiniatureProps } from '@/components/gameplay/miniatureWorkshop/loadout/types';

export function loadEditedMiniature(): Promise<{
  default: React.ComponentType<IEditedMiniatureProps>;
}> {
  return import('@/components/gameplay/miniatureWorkshop/EditedMiniature').then(
    (module) => ({ default: module.EditedMiniature }),
  );
}
