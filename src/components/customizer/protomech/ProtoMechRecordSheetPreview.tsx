/**
 * ProtoMechRecordSheetPreview — on-canvas protomech record sheet preview
 *
 * ProtoMech equivalent of the mech `RecordSheetPreview`: reads ONLY the
 * protomech store, builds an `IProtoMechRecordSheetUnitInput` object, and
 * renders it through `RecordSheetService.extractData` → `renderPreview`.
 */

import React from 'react';

import { PAPER_DIMENSIONS, PaperSize } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../preview/RecordSheetCanvasPreview';
import { useProtoMechUnitObject } from './useProtoMechUnitObject';

interface ProtoMechRecordSheetPreviewProps {
  /** Paper size for rendering. */
  paperSize?: PaperSize;
  /** Display scale factor. */
  scale?: number;
  /** CSS class name. */
  className?: string;
}

/**
 * Renders a live protomech record sheet onto a canvas. Mounted only inside a
 * `ProtoMechStoreContext`.
 */
export function ProtoMechRecordSheetPreview({
  paperSize = PaperSize.LETTER,
  scale = 0.75,
  className = '',
}: ProtoMechRecordSheetPreviewProps): React.ReactElement {
  const unitObject = useProtoMechUnitObject();

  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize,
    errorMessage: 'Error rendering protomech record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  return (
    <RecordSheetCanvasPreview
      {...drawing}
      testId="protomech-record-sheet-canvas"
      width={width}
      height={height}
      scale={scale}
      className={className}
    />
  );
}
