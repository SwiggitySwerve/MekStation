/**
 * AerospacePreviewTab — Preview tab body for the aerospace customizer
 *
 * Aerospace equivalent of the mech `PreviewTab`: reads ONLY the aerospace
 * store, builds an `IAerospaceRecordSheetUnitInput` object, and wires the
 * Download-PDF / Print toolbar actions to `RecordSheetService`.
 *
 * @spec openspec/changes/wire-non-mech-customizer-preview/specs/record-sheet-export/spec.md
 *        Requirement: Customizer Non-Mech Preview And Export Path
 */

import React, { useState } from 'react';

import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { useRecordSheetToolbarActions } from '../preview/RecordSheetCanvasPreview';
import { AerospaceRecordSheetPreview } from './AerospaceRecordSheetPreview';
import { useAerospaceRecordSheetUnit } from './useAerospaceRecordSheetUnit';

interface AerospacePreviewTabProps {
  /** Read-only mode (ignored for preview). */
  _readOnly?: boolean;
  /** CSS class name. */
  className?: string;
}

/**
 * Aerospace Preview tab — toolbar + on-canvas record sheet for the active
 * aerospace fighter. Mounted only inside an `AerospaceStoreContext`.
 */
export function AerospacePreviewTab({
  _readOnly = false,
  className = '',
}: AerospacePreviewTabProps): React.ReactElement {
  const [paperSize, setPaperSize] = useState<PaperSize>(PaperSize.LETTER);
  const unitObject = useAerospaceRecordSheetUnit();

  const previewScale = 0.75;
  const toolbarActions = useRecordSheetToolbarActions(
    unitObject,
    paperSize,
    setPaperSize,
  );

  return (
    <PreviewTabFrame
      className={className}
      testId="aerospace-preview-tab"
      toolbarActions={toolbarActions}
    >
      <AerospaceRecordSheetPreview paperSize={paperSize} scale={previewScale} />
    </PreviewTabFrame>
  );
}
