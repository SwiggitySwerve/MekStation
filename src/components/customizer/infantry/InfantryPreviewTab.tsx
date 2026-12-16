/**
 * InfantryPreviewTab — Preview tab body for the infantry customizer
 *
 * Infantry equivalent of the mech `PreviewTab`: reads ONLY the infantry store,
 * builds an `IInfantryRecordSheetUnitInput` object, and wires the Download-PDF
 * / Print toolbar actions to `RecordSheetService`.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 *        Requirement: Customizer Non-Mech Preview And Export Path
 */

import React, { useMemo, useState } from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';
import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { useRecordSheetToolbarActions } from '../preview/RecordSheetCanvasPreview';
import { buildInfantryUnitObject } from './buildInfantryUnitObject';
import { InfantryRecordSheetPreview } from './InfantryRecordSheetPreview';

interface InfantryPreviewTabProps {
  /** Read-only mode (ignored for preview). */
  _readOnly?: boolean;
  /** CSS class name. */
  className?: string;
}

/**
 * Infantry Preview tab — toolbar + on-canvas record sheet for the active
 * infantry platoon. Mounted only inside an `InfantryStoreContext`.
 */
export function InfantryPreviewTab({
  _readOnly = false,
  className = '',
}: InfantryPreviewTabProps): React.ReactElement {
  const [paperSize, setPaperSize] = useState<PaperSize>(PaperSize.LETTER);

  const source = useInfantryStore((s) => s);
  const unitObject = useMemo(
    () => buildInfantryUnitObject({ ...source, source }),
    [source],
  );

  const toolbarActions = useRecordSheetToolbarActions(
    unitObject,
    paperSize,
    setPaperSize,
  );

  return (
    <PreviewTabFrame
      className={className}
      testId="infantry-preview-tab"
      toolbarActions={toolbarActions}
    >
      <InfantryRecordSheetPreview paperSize={paperSize} />
    </PreviewTabFrame>
  );
}
