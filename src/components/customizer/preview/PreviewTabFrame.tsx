/** @spec openspec/specs/record-sheet-export/spec.md */
import React from 'react';

import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing';
import { BREAKPOINTS, useMediaQuery } from '@/utils/responsive';

import { DismissUnitLoadConfirmation } from '../shared/useUnitLoadFeedback';
import { PreviewToolbar } from './PreviewToolbar';
import { QuickSheet, type ReadQuickSheet } from './QuickSheet';
import {
  DrawDotsContext,
  SheetExportBlockContext,
} from './RecordSheetActionError';
import { PHONE_SHEET_VIEWPORT_PADDING } from './recordSheetPreviewZoom';
import { RecordSheetPreviewZoomControls } from './RecordSheetPreviewZoomControls';
import {
  RecordSheetPreviewZoomContext,
  useRecordSheetPreviewZoom,
} from './useRecordSheetPreviewZoom';

export interface PreviewToolbarActions {
  readSheet: ReadQuickSheet;
  onExportPDF: () => Promise<void>;
  onPrint: () => Promise<void>;
  paperSize: PaperSize;
  onPaperSizeChange: (paperSize: PaperSize) => void;
}

interface PreviewTabFrameProps {
  className?: string;
  testId?: string;
  pageCount?: number;
  toolbarActions: PreviewToolbarActions;
  onDrawDots?: () => void;
  onUsePublished?: () => void;
  children: React.ReactNode;
}

export function PreviewTabFrame({
  className = '',
  testId,
  pageCount: pageTotal = 1,
  toolbarActions,
  onDrawDots,
  onUsePublished,
  children,
}: PreviewTabFrameProps): React.ReactElement {
  // Every family enters this frame, including editors with local section state.
  const dismissLoadConfirmation = React.useContext(DismissUnitLoadConfirmation);
  React.useEffect(() => {
    dismissLoadConfirmation?.();
  }, [dismissLoadConfirmation]);
  const phone = useMediaQuery(`(max-width: ${BREAKPOINTS.sm - 1}px)`);
  const [phoneView, setPhoneView] = React.useState<'quick' | 'paper'>('quick');
  const [exportBlocked, setExportBlocked] = React.useState(false);
  const showPaper = !phone || phoneView === 'paper';
  const { width, height } = PAPER_DIMENSIONS[toolbarActions.paperSize];
  const zoomState = useRecordSheetPreviewZoom(
    width,
    height,
    showPaper,
    phone ? PHONE_SHEET_VIEWPORT_PADDING : undefined,
  );
  const pageCount =
    pageTotal > (phone ? 1 : 0)
      ? `${pageTotal} ${pageTotal === 1 ? 'page' : 'pages'}`
      : undefined;
  const { readSheet, ...actions } = toolbarActions;
  const drawDots = React.useCallback(() => {
    onDrawDots?.();
    setPhoneView('paper');
  }, [onDrawDots]);

  return (
    <div
      className={`preview-tab bg-surface-base flex h-full min-h-0 min-w-0 flex-col ${className}`}
      data-testid={testId}
    >
      <DrawDotsContext.Provider value={onDrawDots ? drawDots : undefined}>
        <PreviewToolbar
          {...actions}
          exportBlocked={exportBlocked}
          onUsePublished={onUsePublished}
          phoneView={phone ? phoneView : undefined}
          onPhoneViewChange={setPhoneView}
          pageCount={
            onUsePublished
              ? [pageCount, 'Local dots'].filter(Boolean).join(' · ')
              : pageCount
          }
          sheetWidth={Math.round(width * zoomState.zoom)}
          zoomControls={
            showPaper && (
              <RecordSheetPreviewZoomControls
                zoom={zoomState.zoom}
                mode={zoomState.mode}
                onZoomIn={zoomState.zoomIn}
                onZoomOut={zoomState.zoomOut}
                onFitToWidth={zoomState.fitToWidth}
                onFitToPage={zoomState.fitToPage}
                onActualSize={zoomState.actualSize}
              />
            )
          }
        />
        <SheetExportBlockContext.Provider value={setExportBlocked}>
          {showPaper ? (
            <RecordSheetPreviewZoomContext.Provider value={zoomState}>
              <div className="min-h-0 flex-1">{children}</div>
            </RecordSheetPreviewZoomContext.Provider>
          ) : (
            <QuickSheet readSheet={readSheet} />
          )}
        </SheetExportBlockContext.Provider>
      </DrawDotsContext.Provider>
    </div>
  );
}
