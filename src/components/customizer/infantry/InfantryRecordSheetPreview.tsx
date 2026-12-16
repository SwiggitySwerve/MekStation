/**
 * InfantryRecordSheetPreview — on-canvas infantry record sheet preview
 *
 * Infantry equivalent of the mech `RecordSheetPreview`: reads ONLY the
 * infantry store, builds an `IInfantryRecordSheetUnitInput` object, and
 * renders it through `RecordSheetService.extractData` → `renderPreview`.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 *        Requirement: Record Sheet Preview Component Is Unit-Type Aware
 */

import React, { useMemo } from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';
import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../preview/RecordSheetCanvasPreview';
import { buildInfantryUnitObject } from './buildInfantryUnitObject';

interface InfantryRecordSheetPreviewProps {
  /** Paper size for rendering. */
  paperSize?: PaperSize;
  /** Legacy scale input; shared zoom controls own the displayed scale. */
  scale?: number;
  /** CSS class name. */
  className?: string;
}

/**
 * Renders a live infantry record sheet onto a canvas. Mounted only inside an
 * `InfantryStoreContext`.
 */
export function InfantryRecordSheetPreview({
  paperSize = PaperSize.LETTER,
  scale = 0.75,
  className = '',
}: InfantryRecordSheetPreviewProps): React.ReactElement {
  const source = useInfantryStore((s) => s);
  const unitObject = useMemo(
    () => buildInfantryUnitObject({ ...source, source }),
    [source],
  );

  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize,
    errorMessage: 'Error rendering infantry record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  return (
    <RecordSheetCanvasPreview
      {...drawing}
      testId="infantry-record-sheet-canvas"
      width={width}
      height={height}
      scale={scale}
      className={className}
    />
  );
}
