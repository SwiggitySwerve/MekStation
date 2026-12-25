import {
  computeFitPageZoom,
  computeZoomForMode,
  computeFitWidthZoom,
  RECORD_SHEET_PREVIEW_MAX_FIT_WIDTH,
  RECORD_SHEET_PREVIEW_VIEWPORT_PADDING,
} from '../recordSheetPreviewZoom';

const LETTER = { width: 612, height: 792 };

describe('computeFitWidthZoom', () => {
  it('returns null until the viewer has a measurable size', () => {
    expect(computeFitWidthZoom(0, LETTER.width)).toBeNull();
  });
});

describe('computeZoomForMode', () => {
  it('leaves manual zoom to the caller', () => {
    expect(computeZoomForMode('manual', 800, 900, 612, 792)).toBeNull();
  });
});

describe('computeFitPageZoom', () => {
  it('is limited by viewer height when the viewer is short', () => {
    const zoom = computeFitPageZoom(1200, 620, LETTER.width, LETTER.height);
    expect(zoom).toBeCloseTo(
      (620 - RECORD_SHEET_PREVIEW_VIEWPORT_PADDING) / LETTER.height,
      3,
    );
  });

  it('applies the same width cap as fit-width', () => {
    const zoom = computeFitPageZoom(2400, 4000, LETTER.width, LETTER.height);
    expect(zoom).toBeCloseTo(
      RECORD_SHEET_PREVIEW_MAX_FIT_WIDTH / LETTER.width,
      3,
    );
  });
});
