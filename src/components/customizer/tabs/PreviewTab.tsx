/**
 * Live BattleMech record-sheet preview and export actions.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 * @spec openspec/specs/customizer-tabs/spec.md
 */

import React, { useMemo, useState } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { useUnitStoreApi } from '@/stores/useUnitStore';
import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { useRecordSheetToolbarActions } from '../preview/RecordSheetCanvasPreview';
import { RecordSheetPreview } from '../preview/RecordSheetPreview';
import { buildBattleMechPreviewProjection } from '../preview/recordSheetPreview.logic';
import { RecordSheetPreviewUnavailable } from '../preview/RecordSheetPreviewUnavailable';
import { usePreviewUnitState } from '../preview/usePreviewUnitState';

// Keep the choice across editor tabs, including an edit that changes the
// sheet projection. Closing the unit releases it. No player data is written.
const drawingChoices = new WeakMap<object, StoreApi<boolean>>();
function drawingFor(owner: object): StoreApi<boolean> {
  const saved = drawingChoices.get(owner);
  if (saved) return saved;
  const choice = createStore<boolean>(() => false);
  drawingChoices.set(owner, choice);
  return choice;
}

interface PreviewTabProps {
  /** Read-only mode (ignored for preview) */
  _readOnly?: boolean;
  /** CSS class name */
  className?: string;
}

export function PreviewTab({
  _readOnly = false,
  className = '',
}: PreviewTabProps): React.ReactElement {
  const [paperSize, setPaperSize] = useState<PaperSize>(PaperSize.LETTER);
  const {
    isReady: equipmentRegistryReady,
    status: equipmentRegistryStatus,
    error: equipmentRegistryError,
    retry: retryEquipmentRegistry,
  } = useEquipmentRegistry();

  // The sheet's unit state: the BV projection input from the one owner, plus the sheet-only fields.
  const previewState = usePreviewUnitState();

  const projection = useMemo(
    () =>
      buildBattleMechPreviewProjection(previewState, equipmentRegistryReady),
    // The calculation service resolves equipment definitions through the async
    // registry. Reproject when readiness changes even if editor state does not.
    [previewState, equipmentRegistryReady],
  );

  const choice = drawingFor(useUnitStoreApi());
  const drawn = useStore(choice);
  const service = useMemo(
    () => (drawn ? new RecordSheetService('drawn') : undefined),
    [drawn],
  );
  const toolbarActions = useRecordSheetToolbarActions(
    projection.unitConfig,
    paperSize,
    setPaperSize,
    service,
  );

  if (equipmentRegistryStatus === 'failed') {
    return (
      <RecordSheetPreviewUnavailable
        className={className}
        error={equipmentRegistryError}
        onRetry={retryEquipmentRegistry}
      />
    );
  }

  return (
    <PreviewTabFrame
      className={className}
      toolbarActions={toolbarActions}
      onDrawDots={drawn ? undefined : () => choice.setState(true)}
      onUsePublished={drawn ? () => choice.setState(false) : undefined}
    >
      <RecordSheetPreview
        paperSize={paperSize}
        scale={0.75}
        unitConfig={projection.unitConfig}
        service={service}
      />
    </PreviewTabFrame>
  );
}
