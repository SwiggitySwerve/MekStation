import React from 'react';

import { PAPER_DIMENSIONS, PaperSize } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../preview/RecordSheetCanvasPreview';
import { useVehicleRecordSheetUnit } from './useVehicleRecordSheetUnit';

interface VehicleRecordSheetPreviewProps {
  /** Paper size for rendering. */
  paperSize?: PaperSize;
  scale?: number;
  /** CSS class name. */
  className?: string;
}

/**
 * Renders a live vehicle record sheet onto a canvas, re-rendering whenever the
 * vehicle store changes. Mounted only inside a `VehicleStoreContext`.
 */
export function VehicleRecordSheetPreview({
  paperSize = PaperSize.LETTER,
  className = '',
}: VehicleRecordSheetPreviewProps): React.ReactElement {
  const unitObject = useVehicleRecordSheetUnit();

  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize,
    errorMessage: 'Error rendering vehicle record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  return (
    <RecordSheetCanvasPreview
      {...drawing}
      testId="vehicle-record-sheet-canvas"
      width={width}
      height={height}
      className={className}
    />
  );
}
