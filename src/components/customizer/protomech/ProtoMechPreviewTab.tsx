/**
 * ProtoMechPreviewTab — Preview tab body for the protomech customizer
 *
 * ProtoMech equivalent of the mech `PreviewTab`: reads ONLY the protomech
 * store, builds an `IProtoMechRecordSheetUnitInput` object, and wires the
 * Download-PDF / Print toolbar actions to `RecordSheetService`.
 */

import React, { useState } from 'react';

import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { useRecordSheetToolbarActions } from '../preview/RecordSheetCanvasPreview';
import { ProtoMechRecordSheetPreview } from './ProtoMechRecordSheetPreview';
import { useProtoMechUnitObject } from './useProtoMechUnitObject';

interface ProtoMechPreviewTabProps {
  /** Read-only mode (ignored for preview). */
  _readOnly?: boolean;
  /** CSS class name. */
  className?: string;
}

/**
 * ProtoMech Preview tab — toolbar + on-canvas record sheet for the active
 * protomech point. Mounted only inside a `ProtoMechStoreContext`.
 */
export function ProtoMechPreviewTab({
  _readOnly = false,
  className = '',
}: ProtoMechPreviewTabProps): React.ReactElement {
  const [paperSize, setPaperSize] = useState<PaperSize>(PaperSize.LETTER);

  const unitObject = useProtoMechUnitObject();

  const toolbarActions = useRecordSheetToolbarActions(
    unitObject,
    paperSize,
    setPaperSize,
  );

  return (
    <PreviewTabFrame
      className={className}
      testId="protomech-preview-tab"
      toolbarActions={toolbarActions}
    >
      <ProtoMechRecordSheetPreview paperSize={paperSize} scale={0.75} />
    </PreviewTabFrame>
  );
}
