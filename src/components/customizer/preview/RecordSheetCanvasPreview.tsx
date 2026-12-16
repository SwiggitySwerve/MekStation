import React from 'react';

import type { IRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import {
  getRecordSheetService,
  type RecordSheetService,
} from '@/services/printing/RecordSheetService';
import { PaperSize, PAPER_DIMENSIONS } from '@/types/printing';
import { logger } from '@/utils/logger';

import type { PreviewToolbarActions } from './PreviewTabFrame';

import { RecordSheetActionError } from './RecordSheetActionError';
import { recordSheetIssue, type IRecordSheetIssue } from './recordSheetIssue';
import { RecordSheetPreviewZoomControls } from './RecordSheetPreviewZoomControls';
import {
  RecordSheetPreviewZoomContext,
  useRecordSheetPreviewZoom,
  type RecordSheetPreviewZoom,
} from './useRecordSheetPreviewZoom';

interface RenderUnitRecordSheetPreviewInput extends UseRecordSheetCanvasRendererInput {
  canvas: HTMLCanvasElement;
  onError?: (issue: IRecordSheetIssue) => void;
}

interface UseRecordSheetCanvasRendererInput {
  service?: RecordSheetService;
  unitObject: IRecordSheetUnitInput;
  paperSize: PaperSize;
  errorMessage: string;
}

export async function exportUnitRecordSheetPDF(
  unitObject: IRecordSheetUnitInput,
  paperSize: PaperSize,
  service = getRecordSheetService(),
): Promise<void> {
  const data = service.extractData(unitObject);
  await service.exportPDF(data, {
    paperSize,
    includePilotData: false,
  });
}

export async function printUnitRecordSheet(
  unitObject: IRecordSheetUnitInput,
  paperSize: PaperSize,
  service = getRecordSheetService(),
): Promise<void> {
  const data = service.extractData(unitObject);
  await service.printRecordSheet(data, paperSize);
}

export async function renderUnitRecordSheetPreview({
  canvas,
  unitObject,
  paperSize,
  errorMessage,
  onError,
  service = getRecordSheetService(),
}: RenderUnitRecordSheetPreviewInput): Promise<void> {
  try {
    const data = service.extractData(unitObject);
    await service.renderPreview(canvas, data, paperSize);
  } catch (error) {
    if (onError) {
      logger.warn(errorMessage, error);
      onError(recordSheetIssue(error, 'paper'));
      return;
    }
    // Callers that render directly to a canvas have no React error surface.
    logger.error(errorMessage, error);
    drawRecordSheetRenderError(canvas, paperSize);
  }
}

export function drawRecordSheetRenderError(
  canvas: HTMLCanvasElement,
  paperSize: PaperSize,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width, height } = PAPER_DIMENSIONS[paperSize];
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 20px sans-serif';
  ctx.fillText('Record sheet unavailable', width / 2, height / 2 - 14);
  ctx.fillStyle = '#475569';
  ctx.font = '14px sans-serif';
  ctx.fillText(
    'The sheet could not be drawn. Reload the page to try again.',
    width / 2,
    height / 2 + 14,
  );
}

function commitStagedRecordSheetPreview(
  target: HTMLCanvasElement,
  staging: HTMLCanvasElement,
): void {
  target.width = staging.width;
  target.height = staging.height;
  if (staging.width === 0 || staging.height === 0) return;
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(staging, 0, 0);
}

export function useRecordSheetToolbarActions(
  unitObject: IRecordSheetUnitInput,
  paperSize: PaperSize,
  onPaperSizeChange: (paperSize: PaperSize) => void,
  service?: RecordSheetService,
): PreviewToolbarActions {
  const readSheet = React.useCallback(
    () => (service ?? getRecordSheetService()).extractData(unitObject),
    [unitObject, service],
  );
  const onExportPDF = React.useCallback(async () => {
    await exportUnitRecordSheetPDF(unitObject, paperSize, service);
  }, [unitObject, paperSize, service]);

  const onPrint = React.useCallback(async () => {
    await printUnitRecordSheet(unitObject, paperSize, service);
  }, [unitObject, paperSize, service]);

  return React.useMemo(
    () => ({
      readSheet,
      onExportPDF,
      onPrint,
      paperSize,
      onPaperSizeChange,
    }),
    [readSheet, onExportPDF, onPrint, paperSize, onPaperSizeChange],
  );
}

interface IRecordSheetDrawing {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  failure?: { issue: IRecordSheetIssue; retry: () => void };
}

export function useRecordSheetCanvasRenderer({
  unitObject,
  paperSize,
  errorMessage,
  service,
}: UseRecordSheetCanvasRendererInput): IRecordSheetDrawing {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [error, setError] = React.useState<IRecordSheetIssue>();
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const staging = document.createElement('canvas');
    setError(undefined);
    void (async () => {
      let failed = false;
      await renderUnitRecordSheetPreview({
        canvas: staging,
        service,
        unitObject,
        paperSize,
        errorMessage,
        onError(issue) {
          failed = true;
          if (active) setError(issue);
        },
      });
      if (!active || failed) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      commitStagedRecordSheetPreview(canvas, staging);
    })();
    return () => {
      active = false;
    };
  }, [attempt, errorMessage, paperSize, unitObject, service]);

  return {
    canvasRef,
    failure: error
      ? { issue: error, retry: () => setAttempt((value) => value + 1) }
      : undefined,
  };
}

interface RecordSheetCanvasPreviewProps extends IRecordSheetDrawing {
  testId: string;
  width: number;
  height: number;
  scale?: number;
  className?: string;
}

/**
 * Scrollable sheet viewer. Inside a `PreviewTabFrame` it follows the zoom the
 * toolbar controls; on its own it keeps a control row under the sheet.
 */
export function RecordSheetCanvasPreview(
  props: RecordSheetCanvasPreviewProps,
): React.ReactElement {
  const sharedZoom = React.useContext(RecordSheetPreviewZoomContext);
  return sharedZoom ? (
    <RecordSheetViewer {...props} zoomState={sharedZoom} />
  ) : (
    <StandaloneRecordSheetViewer {...props} />
  );
}

function StandaloneRecordSheetViewer(
  props: RecordSheetCanvasPreviewProps,
): React.ReactElement {
  const zoomState = useRecordSheetPreviewZoom(props.width, props.height);
  const { zoom, mode, zoomIn, zoomOut, fitToWidth, fitToPage, actualSize } =
    zoomState;
  return (
    <RecordSheetViewer
      {...props}
      zoomState={zoomState}
      footer={
        <RecordSheetPreviewZoomControls
          className="border-border-theme-subtle bg-surface-base border-t p-1.5 sm:justify-end"
          zoom={zoom}
          mode={mode}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onFitToWidth={fitToWidth}
          onFitToPage={fitToPage}
          onActualSize={actualSize}
        />
      }
    />
  );
}

function RecordSheetViewer({
  canvasRef,
  failure,
  testId,
  width,
  height,
  className = '',
  zoomState,
  footer,
}: RecordSheetCanvasPreviewProps & {
  zoomState: RecordSheetPreviewZoom;
  footer?: React.ReactNode;
}): React.ReactElement {
  const { containerRef, zoom } = zoomState;

  return (
    <div
      className={`record-sheet-preview ${className}`}
      style={{
        position: 'relative',
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {failure && (
        <div className="min-h-0 overflow-y-auto p-3">
          <RecordSheetActionError
            issue={failure.issue}
            retryLabel="Retry paper preview"
            onRetry={failure.retry}
          />
        </div>
      )}
      <div
        aria-hidden={failure ? true : undefined}
        style={{
          flex: 1,
          minHeight: 0,
          display: failure ? 'none' : 'flex',
          position: 'relative',
        }}
      >
        <div
          ref={containerRef}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            overflow: 'auto',
            backgroundColor: 'var(--surface-deep)',
          }}
        >
          {/* The padding lives on this wrapper (not the scroll container) so a
              zoomed sheet keeps the same 24px gutter on its right edge when it
              scrolls. Phones trim the top gutter so the sheet starts higher. */}
          <div className="shrink-0 p-6 max-sm:p-2" style={{ margin: '0 auto' }}>
            <canvas
              aria-label="Paper record sheet"
              ref={canvasRef}
              data-testid={testId}
              style={{
                display: 'block',
                flexShrink: 0,
                width: width * zoom,
                height: height * zoom,
                // A hairline edge and a deep drop shadow lift the white sheet
                // off the dark viewer.
                boxShadow:
                  '0 0 0 1px rgba(255, 255, 255, 0.08), 0 10px 28px rgba(0, 0, 0, 0.6)',
                backgroundColor: '#fff',
              }}
            />
          </div>
        </div>
      </div>
      {footer}
    </div>
  );
}
