import {
  insetFitViewport,
  measureFitInsets,
} from '../useMapInteraction.fitInsets';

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

// @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
it('reserves the painted parts of a grouped order instead of the empty corner of its grid', () => {
  const root = document.createElement('div');
  root.innerHTML =
    '<div data-map-fit-inset="group"><div id="effects"></div><div style="display:contents"><button>Move</button><div id="dial"></div></div></div>';
  const measured = (
    selector: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => {
    const node = root.querySelector(selector)!;
    node.getBoundingClientRect = () =>
      ({ left: x, top: y, width, height }) as DOMRect;
  };
  measured('[data-map-fit-inset]', 10, 210, 720, 140);
  measured('#effects', 552, 247, 178, 53);
  measured('button', 552, 306, 178, 44);
  measured('#dial', 405, 210, 140, 140);
  expect(measureFitInsets(root, { left: 0, top: 0 })).toEqual([
    { x: 552, y: 247, width: 178, height: 53 },
    { x: 552, y: 306, width: 178, height: 44 },
    { x: 405, y: 210, width: 140, height: 140 },
  ]);
});
