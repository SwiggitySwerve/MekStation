import React from 'react';

import {
  clampRecordSheetPreviewZoom,
  computeZoomForMode,
  RECORD_SHEET_PREVIEW_ZOOM_STEP,
  type RecordSheetPreviewZoomMode,
} from './recordSheetPreviewZoom';

export interface RecordSheetPreviewZoom {
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly zoom: number;
  readonly mode: RecordSheetPreviewZoomMode;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fitToWidth: () => void;
  readonly fitToPage: () => void;
  readonly actualSize: () => void;
}

/**
 * Zoom state shared by the preview toolbar (controls) and the canvas viewer
 * (container to measure). Provided by `PreviewTabFrame`; a canvas rendered
 * outside a frame manages its own zoom and shows its own controls.
 */
export const RecordSheetPreviewZoomContext =
  React.createContext<RecordSheetPreviewZoom | null>(null);

/**
 * Opens fit-width so the sheet is readable at once on every screen; the fit
 * modes cap the drawn width on very wide viewers (see `recordSheetPreviewZoom`).
 * The 100% mode draws one CSS pixel per paper point and scrolls when the viewer
 * is narrower than the sheet.
 */
export function useRecordSheetPreviewZoom(
  pageWidth: number,
  pageHeight: number,
  visible = true,
  padding?: number,
): RecordSheetPreviewZoom {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [mode, setMode] =
    React.useState<RecordSheetPreviewZoomMode>('fit-width');
  const [zoom, setZoom] = React.useState(1);
  const modeRef = React.useRef(mode);
  modeRef.current = mode;

  const applyFit = React.useCallback(
    (selected: RecordSheetPreviewZoomMode) => {
      const container = containerRef.current;
      if (!container) return;
      const nextZoom = computeZoomForMode(
        selected,
        container.clientWidth,
        container.clientHeight,
        pageWidth,
        pageHeight,
        padding,
      );
      if (nextZoom === null) return;
      setZoom(nextZoom);
    },
    [pageHeight, pageWidth, padding],
  );

  React.useEffect(() => {
    if (!visible) return;
    const current = modeRef.current;
    if (current === 'manual') return;
    applyFit(current);
    // `mode` re-runs this when the user picks a fit mode.
  }, [applyFit, mode, visible]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!visible || !container || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      const selected = modeRef.current;
      if (selected === 'manual') return;
      applyFit(selected);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [applyFit, visible]);

  const zoomIn = React.useCallback(() => {
    setMode('manual');
    setZoom((value) =>
      clampRecordSheetPreviewZoom(value + RECORD_SHEET_PREVIEW_ZOOM_STEP),
    );
  }, []);

  const zoomOut = React.useCallback(() => {
    setMode('manual');
    setZoom((value) =>
      clampRecordSheetPreviewZoom(value - RECORD_SHEET_PREVIEW_ZOOM_STEP),
    );
  }, []);

  const fitToWidth = React.useCallback(() => {
    setMode('fit-width');
    applyFit('fit-width');
  }, [applyFit]);

  const fitToPage = React.useCallback(() => {
    setMode('fit-page');
    applyFit('fit-page');
  }, [applyFit]);

  const actualSize = React.useCallback(() => {
    setMode('actual');
    applyFit('actual');
  }, [applyFit]);

  return {
    containerRef,
    zoom,
    mode,
    zoomIn,
    zoomOut,
    fitToWidth,
    fitToPage,
    actualSize,
  };
}
