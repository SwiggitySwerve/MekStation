export type RecordSheetPreviewZoomMode =
  | 'manual'
  | 'fit-width'
  | 'fit-page'
  | 'actual';

export const MIN_RECORD_SHEET_PREVIEW_ZOOM = 0.2;
export const MAX_RECORD_SHEET_PREVIEW_ZOOM = 3;
export const RECORD_SHEET_PREVIEW_ZOOM_STEP = 0.15;
export const RECORD_SHEET_PREVIEW_VIEWPORT_PADDING = 48;
/**
 * Widest the sheet is drawn by the fit modes, so a very wide viewer shows a
 * readable sheet with gutters instead of an enormous one.
 */
export const RECORD_SHEET_PREVIEW_MAX_FIT_WIDTH = 920;

/** Phone paper uses an 8px gutter on each side. */
export const PHONE_SHEET_VIEWPORT_PADDING = 16;

/** Zoom of the 100% (actual size) mode: one CSS pixel per paper point. */
export const RECORD_SHEET_PREVIEW_ACTUAL_ZOOM = 1;

/** The zoom as the readout shows it, e.g. "150%" (toolbar readout). */
export function formatZoomPercent(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

function fitAvailableWidth(viewportWidth: number, padding: number): number {
  return Math.min(viewportWidth - padding, RECORD_SHEET_PREVIEW_MAX_FIT_WIDTH);
}

export function clampRecordSheetPreviewZoom(zoom: number): number {
  return Math.min(
    MAX_RECORD_SHEET_PREVIEW_ZOOM,
    Math.max(MIN_RECORD_SHEET_PREVIEW_ZOOM, zoom),
  );
}

export function computeFitWidthZoom(
  viewportWidth: number,
  pageWidth: number,
  padding = RECORD_SHEET_PREVIEW_VIEWPORT_PADDING,
): number | null {
  const availableWidth = fitAvailableWidth(viewportWidth, padding);
  if (availableWidth <= 0 || pageWidth <= 0) return null;
  return clampRecordSheetPreviewZoom(availableWidth / pageWidth);
}

export function computeFitPageZoom(
  viewportWidth: number,
  viewportHeight: number,
  pageWidth: number,
  pageHeight: number,
  padding = RECORD_SHEET_PREVIEW_VIEWPORT_PADDING,
): number | null {
  const availableWidth = fitAvailableWidth(viewportWidth, padding);
  const availableHeight = viewportHeight - padding;
  if (
    availableWidth <= 0 ||
    availableHeight <= 0 ||
    pageWidth <= 0 ||
    pageHeight <= 0
  ) {
    return null;
  }
  return clampRecordSheetPreviewZoom(
    Math.min(availableWidth / pageWidth, availableHeight / pageHeight),
  );
}

export function computeZoomForMode(
  mode: RecordSheetPreviewZoomMode,
  viewportWidth: number,
  viewportHeight: number,
  pageWidth: number,
  pageHeight: number,
  padding = RECORD_SHEET_PREVIEW_VIEWPORT_PADDING,
): number | null {
  if (mode === 'fit-width') {
    return computeFitWidthZoom(viewportWidth, pageWidth, padding);
  }
  if (mode === 'actual') {
    return RECORD_SHEET_PREVIEW_ACTUAL_ZOOM;
  }
  if (mode === 'fit-page') {
    return computeFitPageZoom(
      viewportWidth,
      viewportHeight,
      pageWidth,
      pageHeight,
      padding,
    );
  }
  return null;
}
