/**
 * Live BattleMech record-sheet canvas.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import React, { useMemo, useRef } from 'react';

import type { IUnitConfig } from '@/services/printing/recordsheet/types';
import type { RecordSheetService } from '@/services/printing/RecordSheetService';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing';

import {
  RecordSheetCanvasPreview,
  useRecordSheetCanvasRenderer,
} from './RecordSheetCanvasPreview';
import { buildBattleMechPreviewProjection } from './recordSheetPreview.logic';
import { RecordSheetPreviewUnavailable } from './RecordSheetPreviewUnavailable';
import { usePreviewUnitState } from './usePreviewUnitState';

interface RecordSheetPreviewProps {
  paperSize?: PaperSize;
  scale?: number;
  className?: string;
  /** Prebuilt projection shared with PDF and print actions. */
  unitConfig?: IUnitConfig;
  service?: RecordSheetService;
}

export function RecordSheetPreview({
  paperSize = PaperSize.LETTER,
  scale = 0.8,
  className = '',
  unitConfig,
  service,
}: RecordSheetPreviewProps): React.ReactElement {
  const {
    isReady: equipmentRegistryReady,
    status: equipmentRegistryStatus,
    error: equipmentRegistryError,
    retry: retryEquipmentRegistry,
  } = useEquipmentRegistry();

  // Same unit state as PreviewTab: the one owner's BV projection input plus the sheet-only fields.
  const previewState = usePreviewUnitState();

  const resolvedUnitConfig = useMemo(
    () =>
      unitConfig ??
      buildBattleMechPreviewProjection(previewState, equipmentRegistryReady)
        .unitConfig,
    [unitConfig, previewState, equipmentRegistryReady],
  );

  const drawing = useRecordSheetCanvasRenderer({
    unitObject: resolvedUnitConfig,
    service,
    paperSize,
    errorMessage: 'Error rendering BattleMech record sheet preview:',
  });
  const { width, height } = PAPER_DIMENSIONS[paperSize];

  if (equipmentRegistryStatus === 'failed') {
    return (
      <RecordSheetPreviewUnavailable
        className={`record-sheet-preview ${className}`}
        error={equipmentRegistryError}
        onRetry={retryEquipmentRegistry}
      />
    );
  }

  return (
    <RecordSheetCanvasPreview
      className={className}
      {...drawing}
      testId="battlemech-record-sheet-canvas"
      width={width}
      height={height}
      scale={scale}
    />
  );
}

export function useRecordSheetCanvas(): React.RefObject<HTMLCanvasElement | null> {
  return useRef<HTMLCanvasElement | null>(null);
}
