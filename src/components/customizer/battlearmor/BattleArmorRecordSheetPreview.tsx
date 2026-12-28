/**
 * BattleArmorRecordSheetPreview — on-canvas battle armor record sheet preview
 *
 * Battle armor equivalent of the mech `RecordSheetPreview`: reads ONLY the
 * battle armor store, builds an `IBattleArmorRecordSheetUnitInput` object, and
 * renders it through `RecordSheetService.extractData` → `renderPreview`.
 */

import React, { useMemo } from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { PAPER_DIMENSIONS, PaperSize } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from '../preview/RecordSheetCanvasPreview';
import { buildBattleArmorUnitObject } from './buildBattleArmorUnitObject';

interface BattleArmorRecordSheetPreviewProps {
  /** Paper size for rendering. */
  paperSize?: PaperSize;
  scale?: number;
  /** CSS class name. */
  className?: string;
}

/**
 * Renders a live battle armor record sheet onto a canvas. Mounted only inside
 * a `BattleArmorStoreContext`.
 */
export function BattleArmorRecordSheetPreview({
  paperSize = PaperSize.LETTER,
  className = '',
}: BattleArmorRecordSheetPreviewProps): React.ReactElement {
  const source = useBattleArmorStore((s) => s);

  const unitObject = useMemo(
    () => buildBattleArmorUnitObject({ ...source, source }),
    [source],
  );

  const drawing = useRecordSheetCanvasRenderer({
    unitObject,
    paperSize,
    errorMessage: 'Error rendering battle armor record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  return (
    <RecordSheetCanvasPreview
      {...drawing}
      testId="battlearmor-record-sheet-canvas"
      width={width}
      height={height}
      className={className}
    />
  );
}
