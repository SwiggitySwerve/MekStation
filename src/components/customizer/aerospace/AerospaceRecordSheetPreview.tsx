/**
 * AerospaceRecordSheetPreview — on-canvas aerospace record sheet preview
 *
 * Aerospace equivalent of the mech `RecordSheetPreview`: reads ONLY the
 * aerospace store, builds an `IAerospaceRecordSheetUnitInput` object, and
 * renders it through `RecordSheetService.extractData` → `renderPreview`.
 *
 * @spec openspec/changes/wire-non-mech-customizer-preview/specs/record-sheet-export/spec.md
 *        Requirement: Record Sheet Preview Component Is Unit-Type Aware
 */

import React from 'react';

import { PAPER_DIMENSIONS, PaperSize } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../preview/RecordSheetCanvasPreview';
import { useAerospaceRecordSheetUnit } from './useAerospaceRecordSheetUnit';

interface AerospaceRecordSheetPreviewProps {
  /** Paper size for rendering. */
  paperSize?: PaperSize;
  /** Display scale factor. */
  scale?: number;
  /** CSS class name. */
  className?: string;
}

/**
 * Renders a live aerospace record sheet onto a canvas. Mounted only inside an
 * `AerospaceStoreContext`.
 */
export function AerospaceRecordSheetPreview({
  paperSize = PaperSize.LETTER,
  scale = 0.75,
  className = '',
}: AerospaceRecordSheetPreviewProps): React.ReactElement {
  const unitObject = useAerospaceRecordSheetUnit();

  const canvasTestId = 'aerospace-record-sheet-canvas';
  const canvasRef = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize,
    errorMessage: 'Error rendering aerospace record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  return (
    <RecordSheetCanvasPreview
      canvasRef={canvasRef}
      testId={canvasTestId}
      width={width}
      height={height}
      scale={scale}
      className={className}
    />
  );
}
