import { insetFitViewport } from '../useMapInteraction.fitInsets';

// The 375 px layout's map panel: the shortcut hint sits top-left and the
// control row spans the bottom.
const PHONE = { width: 375, height: 224 };
const HINT = { x: 8, y: 8, width: 170, height: 26 };
const ROW = { x: 8, y: 164, width: 359, height: 52 };

describe('insetFitViewport', () => {
  it('keeps the whole viewport with no overlays', () => {
    expect(insetFitViewport(PHONE, [])).toEqual({
      x: 0,
      y: 0,
      width: 375,
      height: 224,
    });
  });

  it('cuts a top strip down to the bottom of a top-left hint', () => {
    expect(insetFitViewport(PHONE, [HINT])).toEqual({
      x: 0,
      y: 34,
      width: 375,
      height: 190,
    });
  });

  it('cuts a bottom strip up to the top of a full-width control row', () => {
    expect(insetFitViewport(PHONE, [ROW])).toEqual({
      x: 0,
      y: 0,
      width: 375,
      height: 164,
    });
  });

  it('cuts both strips when the hint and the row are present', () => {
    expect(insetFitViewport(PHONE, [HINT, ROW])).toEqual({
      x: 0,
      y: 34,
      width: 375,
      height: 130,
    });
  });

  it('cuts a side strip for a tall column (the lg control column)', () => {
    const desktop = { width: 1000, height: 600 };
    const column = { x: 940, y: 200, width: 44, height: 392 };
    expect(insetFitViewport(desktop, [column])).toEqual({
      x: 0,
      y: 0,
      width: 940,
      height: 600,
    });
  });

  it('ignores overlays outside the viewport and empty ones', () => {
    const outside = [
      { x: 0, y: -40, width: 375, height: 40 },
      { x: 0, y: 224, width: 375, height: 30 },
      { x: 400, y: 10, width: 50, height: 50 },
      { x: -60, y: 10, width: 60, height: 50 },
      { x: 20, y: 20, width: 0, height: 0 },
    ];
    expect(insetFitViewport(PHONE, outside)).toEqual({
      x: 0,
      y: 0,
      width: 375,
      height: 224,
    });
  });

  it('returns null when the overlays leave no usable area', () => {
    const tiny = { width: 120, height: 60 };
    const top = { x: 0, y: 0, width: 120, height: 32 };
    const bottom = { x: 0, y: 28, width: 120, height: 32 };
    expect(insetFitViewport(tiny, [top, bottom])).toBeNull();
  });
});
