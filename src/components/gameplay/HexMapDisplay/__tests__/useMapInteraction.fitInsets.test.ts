import { MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { compactMovementChip } from '../HexCell.compactMovementChip';
import { createTabletopProjection } from '../tabletopProjection';
import {
  buildMapViewBox,
  fitBoardCamera,
  cameraHexCenter,
} from '../useMapInteraction.camera';
import {
  insetFitViewport,
  measureFitFrame,
  measureFitInsets,
  measureLabelInsets,
} from '../useMapInteraction.fitInsets';
import { CameraFitRole } from '../useMapInteraction.focusPlacement';

// The 375 px layout's map panel: the shortcut hint sits top-left and the
// control row spans the bottom.
const PHONE = { width: 375, height: 224 };
const HINT = { x: 8, y: 8, width: 170, height: 26 };
const ROW = { x: 8, y: 164, width: 359, height: 52 };

describe('insetFitViewport', () => {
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

it('clears phone panels, the finished roster and notices, leaving the gap for names', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = '';
  battle.innerHTML = `
    <div id="map">
      <div data-map-label-inset="group">
        <aside id="result"></aside>
        <aside id="news"></aside>
      </div>
    </div>
    <section id="roster" data-map-label-inset></section>`;
  const map = battle.querySelector('#map')!;
  const viewport = { left: 10, top: 20 };
  const boxes = [
    { x: 270, y: 88, width: 178, height: 144 },
    { x: 250, y: 240, width: 220, height: 30 },
    { x: 54, y: 62, width: 148, height: 156 },
  ];
  ['result', 'news', 'roster'].forEach((id, index) => {
    const { x, y, width, height } = boxes[index];
    battle.querySelector('#' + id)!.getBoundingClientRect = () =>
      ({
        left: x + viewport.left,
        top: y + viewport.top,
        width,
        height,
      }) as DOMRect;
  });
  // Live and finished menus share space with labels at every size.
  battle.dataset.phoneBattle = 'true';
  expect(measureLabelInsets(map, viewport, [])).toEqual(boxes);
  expect(measureFitInsets(map, viewport)).toEqual([]);
  delete battle.dataset.phoneBattle;
  expect(measureLabelInsets(map, viewport, [])).toEqual(boxes);
  battle.dataset.finished = 'true';
  expect(measureLabelInsets(map, viewport, [])).toEqual(boxes);
  expect(measureFitInsets(map, viewport)).toEqual([]);
});

it('fits the upper unit below the measured result on a phone shortened by Close Now', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = '';
  battle.dataset.finished = 'true';
  battle.innerHTML = `
    <div id="map">
      <div data-map-fit-inset></div>
      <div data-map-fit-inset></div>
      <div data-map-label-inset="group">
        <aside data-battle-result></aside>
        <aside id="news"></aside>
      </div>
    </div>`;
  const root = battle.querySelector('#map')!;
  const viewport = { left: 0, top: 69, width: 390, height: 775 };
  const boxes = [
    { left: 115, top: 77, width: 160, height: 44 },
    { left: 8, top: 748, width: 140, height: 44 },
    { left: 106, top: 127, width: 178, height: 120 },
    { left: 95, top: 260, width: 200, height: 35 },
  ];
  root.querySelectorAll('[data-map-fit-inset],aside').forEach((el, i) => {
    el.getBoundingClientRect = () => boxes[i] as DOMRect;
  });
  const controls = measureFitInsets(root, viewport);
  const layers = {
    projectionMode: 'tabletop',
    isometricRotationStep: 0,
    tabletop: createTabletopProjection([], new Map(), 0),
  } as const;
  const viewBox = buildMapViewBox(hexagonOf(5));
  const units = [
    { q: 0, r: -4 },
    { q: 0, r: 4 },
  ];
  const { target, rotation } = fitBoardCamera(
    { hexes: units, viewBox, layers, viewport, insets: controls },
    'adaptive',
  )!;
  const scale = Math.min(
    viewport.width / viewBox.width,
    viewport.height / viewBox.height,
  );
  const upper = cameraHexCenter(units[0], {
    ...layers,
    isometricRotationStep: rotation,
  });
  const y =
    viewport.top +
    viewport.height / 2 +
    (upper.y * target.zoom + target.pan.y) * scale;
  // Clear the top of the miniature, not only its centre.
  expect(y - 30).toBeGreaterThan(boxes[2].top + boxes[2].height);
  expect(controls).toHaveLength(3);
  expect(controls[2]).toEqual({ x: 106, y: 58, width: 178, height: 120 });
  boxes[2].height = 68;
  expect(measureFitInsets(root, viewport)[2].height).toBe(68);
  const landscape = { ...viewport, width: 400, height: 320 };
  expect(measureFitInsets(root, landscape)).toEqual(controls.slice(0, 2));
  battle.dataset.panel = 'details';
  expect(measureFitInsets(root, { ...viewport, height: 555 })[2]).toEqual({
    x: 106,
    y: 58,
    width: 178,
    height: 68,
  });
  battle.dataset.panel = 'roster';
  expect(measureFitInsets(root, viewport)).toEqual(controls.slice(0, 2));
});

it('reserves space beside a hosted correction for its two step buttons on a short phone', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.panel = 'details';
  battle.innerHTML =
    '<div id="map"></div><section data-battle-panel="details"><div data-testid="networked-surface-side"></div><div data-correction-form><div data-gm-number></div></div></section>';
  const root = battle.querySelector('#map')!;
  const panel = battle.querySelector('section')!;
  const viewport = { left: 0, top: 0, width: 568, height: 320 };
  panel.getBoundingClientRect = () =>
    ({ left: 8, top: 82, width: 208, height: 176 }) as DOMRect;
  expect(measureFitInsets(root, viewport)[0].width).toBe(208 + 8 + 2 * 44);
  panel.querySelector('[data-gm-number]')!.remove();
  expect(measureFitInsets(root, viewport)[0].width).toBe(304);
  panel.querySelector('[data-correction-form]')!.remove();
  expect(measureFitInsets(root, viewport)[0].width).toBe(208);
});

it('keeps the phone weapon column reserved when rotating with the shot calculation open', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.phoneBattle = 'true';
  battle.innerHTML =
    '<div id="map"></div><section data-battle-panel="volley"></section>';
  const root = battle.querySelector('#map')!;
  const panel = battle.querySelector('section')!;
  const viewport = { left: 0, top: 0, width: 320, height: 568 };
  const column = { x: 162, y: 182, width: 154, height: 204 };
  panel.getBoundingClientRect = () =>
    ({ ...column, left: column.x, top: column.y }) as DOMRect;
  battle.dataset.panel = 'volley';
  expect(measureFitFrame(root, viewport)).toEqual({
    insets: [column],
    refitDetails: true,
  });
  expect(
    measureLabelInsets(root, viewport, measureFitInsets(root, viewport)),
  ).toEqual([{ ...column, window: true }]);
  delete battle.dataset.phoneBattle;
  expect(measureFitInsets(root, viewport)).toEqual([]);
  battle.dataset.phoneBattle = 'true';
  battle.dataset.panel = 'map';
  expect(measureFitFrame(root, viewport)).toEqual({
    insets: [],
    refitDetails: false,
  });
});

it.each(['physical-attack-panel', 'flight-orders'])(
  'reserves %s on narrow and wide boards without reframing other menus',
  (ordersId) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    battle.dataset.phoneBattle = 'true';
    battle.dataset.panel = 'orders';
    battle.innerHTML = `<div id="map"></div><section data-battle-panel="orders"><div data-testid="${ordersId}"></div></section>`;
    const root = battle.querySelector('#map')!;
    const panel = battle.querySelector('section')!;
    const viewport = { left: 0, top: 0, width: 480, height: 320 };
    const orders = { x: 228, y: 158, width: 244, height: 100 };
    panel.getBoundingClientRect = () =>
      ({ ...orders, left: orders.x, top: orders.y }) as DOMRect;
    expect(measureFitFrame(root, viewport)).toEqual({
      insets: [orders],
      refitDetails: true,
    });
    delete battle.dataset.phoneBattle;
    battle.dataset.battleRoot = 'desktop';
    expect(measureFitInsets(root, viewport)).toEqual([orders]);
    panel.replaceChildren();
    expect(measureFitInsets(root, viewport)).toEqual([]);
  },
);

it('reserves an inspected unit sheet only while it belongs to the focused camera', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.innerHTML =
    '<div id="map"></div><section data-battle-panel="unit"></section>';
  const map = battle.querySelector('#map')!;
  const sheet = battle.querySelector('section')!;
  const viewport = { left: 10, top: 20, width: 320, height: 568 };
  sheet.getBoundingClientRect = () => new DOMRect(14, 246, 312, 284);
  expect(measureFitInsets(map, viewport)).toEqual([]);
  battle.dataset.mapFocusInset = 'true';
  expect(measureFitFrame(map, viewport)).toEqual({
    insets: [{ x: 4, y: 226, width: 312, height: 284 }],
    refitDetails: true,
  });
  delete battle.dataset.mapFocusInset;
  expect(measureFitInsets(map, viewport)).toEqual([]);
});

it.each(['focused', 'finished', 'finished with roster'])(
  'holds the %s camera while a read-only unit record covers the board',
  (mode) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    if (mode === 'focused') battle.dataset.mapFocusInset = 'true';
    else battle.dataset.finished = '';
    battle.innerHTML = '<main><aside data-battle-result></aside></main>';
    const map = battle.querySelector('main')!;
    const viewport = { left: 0, top: 0, width: 320, height: 568 };
    const result = map.querySelector('aside')!;
    const roster = mode === 'finished with roster';
    if (roster) result.dataset.mapFitInset = '';
    result.getBoundingClientRect = () => new DOMRect(70, 48, 180, 92);
    const before = measureFitFrame(map, viewport);
    expect(before.refitDetails).toBe(false);
    expect(before.insets).toEqual(
      mode === 'focused'
        ? []
        : [{ x: 70, y: 48, width: 180, height: roster ? 182 : 92 }],
    );
    const sheet = battle.appendChild(document.createElement('section'));
    battle.dataset.panel = 'unit';
    sheet.dataset.battlePanel = 'unit';
    sheet.dataset.unitRecord = 'read-only';
    for (const height of [160, 284]) {
      sheet.getBoundingClientRect = () =>
        new DOMRect(4, 510 - height, 312, height);
      expect(measureFitFrame(map, viewport)).toEqual(before);
      expect(measureLabelInsets(map, viewport, [])).toContainEqual({
        x: 4,
        y: 510 - height,
        width: 312,
        height,
        window: true,
      });
    }
    delete sheet.dataset.unitRecord;
    expect(measureFitFrame(map, viewport)).toEqual({
      insets: [
        ...(roster ? [{ x: 70, y: 48, width: 180, height: 92 }] : []),
        { x: 4, y: 226, width: 312, height: 284 },
      ],
      refitDetails: true,
    });
  },
);

it('reserves a finished phone Details sheet only where it covers the field', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = '';
  battle.dataset.panel = 'details';
  battle.innerHTML =
    '<div id="map"><aside data-battle-result></aside></div><section data-battle-panel="details"><div data-viewer-role="guest-player"></div></section>';
  const map = battle.querySelector('#map')!;
  const result = map.querySelector('aside')!;
  const panel = battle.querySelector('section')!;
  result.getBoundingClientRect = () => new DOMRect(115, 78, 180, 92);
  panel.getBoundingClientRect = () => new DOMRect(18, 643, 336, 159);
  const portrait = { left: 10, top: 20, width: 390, height: 844 };
  expect(measureFitInsets(map, portrait)).toEqual([]);
  battle.dataset.finished = 'true';
  const card = { x: 105, y: 58, width: 180, height: 92 };
  expect(measureFitInsets(map, portrait)).toEqual([
    card,
    { x: 8, y: 623, width: 336, height: 159 },
  ]);
  expect(measureFitInsets(map, { ...portrait, height: 615 })).toEqual([card]);
  battle.dataset.battleRoot = 'compact';
  expect(measureFitInsets(map, { ...portrait, width: 900 })).toEqual([
    card,
    { x: 8, y: 623, width: 336, height: 159 },
  ]);
  const strip = panel.querySelector('div')!;
  strip.dataset.viewerRole = 'spectator';
  expect(measureFitFrame(map, portrait)).toEqual({
    insets: [card],
    refitDetails: false,
  });
  // A dock shortens the map and moves the rotation buttons up. Refresh
  // the controls in that smaller viewport without subtracting the dock twice.
  strip.dataset.viewerRole = 'host-gm';
  expect(measureFitFrame(map, { ...portrait, height: 615 })).toEqual({
    insets: [card],
    refitDetails: true,
  });
  strip.dataset.viewerRole = 'guest-player';
  battle.dataset.panel = 'menu';
  expect(measureFitInsets(map, portrait)).toEqual([]);
});

it.each([
  [390, 598],
  [390, 599],
  [480, 775],
  [540, 775],
])('fits a floating host sheet inside a %i × %i field', (width, height) => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.finished = 'true';
  battle.dataset.panel = 'details';
  battle.innerHTML =
    '<div id="map"></div><section data-battle-panel="details"><div data-viewer-role="host-gm"></div></section>';
  const map = battle.querySelector('#map')!;
  const panel = battle.querySelector('section')!;
  const viewport = { left: 0, top: 69, width, height };
  const y = height - 104 - 235.6875;
  panel.getBoundingClientRect = () =>
    new DOMRect(8, viewport.top + y, 336, 235.6875);
  expect(measureFitFrame(map, viewport)).toEqual({
    insets: [{ x: 8, y, width: 336, height: 235.6875 }],
    refitDetails: true,
  });
});

it('remeasures a finished phone rotated with Details still open', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.finished = 'true';
  battle.dataset.panel = 'details';
  battle.innerHTML =
    '<div id="map"><aside data-battle-result></aside></div><section data-battle-panel="details"><div data-viewer-role="guest-player"></div></section>';
  const map = battle.querySelector('#map')!;
  map.querySelector('aside')!.getBoundingClientRect = () =>
    new DOMRect(338, 58, 169, 120);
  battle.querySelector('section')!.getBoundingClientRect = () =>
    new DOMRect(60, 95, 262, 233);
  const viewport = { left: 0, top: 0, width: 844, height: 390 };
  expect(measureFitFrame(map, viewport)).toEqual({
    insets: [
      { x: 338, y: 58, width: 169, height: 120 },
      { x: 60, y: 95, width: 262, height: 233 },
    ],
    refitDetails: true,
  });
});

it('fits floating desktop Match Details for both players, leaving spectator framing alone', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'desktop';
  battle.dataset.finished = 'true';
  battle.dataset.panel = 'details';
  battle.innerHTML =
    '<div id="map"><aside data-battle-result></aside></div><section data-battle-panel="details"><div data-viewer-role="guest-player"></div></section>';
  const map = battle.querySelector('#map')!;
  const panel = battle.querySelector('section')!;
  const role = panel.querySelector('div')!;
  const viewport = { left: 0, top: 0, width: 1440, height: 900 };
  panel.getBoundingClientRect = () => new DOMRect(8, 670, 336, 168);
  for (const viewer of ['guest-player', 'host-gm']) {
    role.dataset.viewerRole = viewer;
    expect(measureFitInsets(map, viewport)).toEqual([
      { x: 8, y: 670, width: 336, height: 168 },
    ]);
  }
  role.dataset.viewerRole = 'spectator';
  expect(measureFitInsets(map, viewport)).toEqual([]);
});

it('moves the map beside the sandbox panel, except on a phone', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'desktop';
  battle.dataset.panel = 'sandbox';
  battle.innerHTML =
    '<div id="map"></div><section data-battle-panel="sandbox"></section>';
  const map = battle.querySelector('#map')!;
  const viewport = { left: 0, top: 0, width: 1440, height: 900 };
  battle.querySelector('section')!.getBoundingClientRect = () =>
    new DOMRect(8, 200, 336, 692);
  expect(measureFitInsets(map, viewport)).toEqual([
    { x: 8, y: 200, width: 336, height: 692 },
  ]);
  battle.dataset.phoneBattle = '';
  expect(measureFitInsets(map, viewport)).toEqual([]);
});

it('leaves the two result rows clear even before opening the roster on a short phone', () => {
  const root = document.createElement('div');
  root.innerHTML = '<div data-map-fit-inset data-battle-result></div>';
  const result = root.firstElementChild!;
  result.getBoundingClientRect = () =>
    ({ left: 320, top: 52, width: 240, height: 45 }) as DOMRect;
  const frame = measureFitFrame(root, {
    left: 0,
    top: 0,
    width: 568,
    height: 320,
  });
  expect(frame.insets).toEqual([{ x: 320, y: 52, width: 240, height: 135 }]);
  expect(
    measureFitFrame(root, { left: 0, top: 0, width: 390, height: 844 }).insets,
  ).toEqual(frame.insets);
});

it('keeps the reviewed hit and its roll clear of the finished shot summary', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.finished = '';
  battle.dataset.panel = 'log';
  battle.innerHTML =
    '<main><section data-layout="edge" data-map-label-inset></section></main>';
  const root = battle.firstElementChild!;
  root.firstElementChild!.getBoundingClientRect = () =>
    ({ left: 8, top: 58, width: 171, height: 138 }) as DOMRect;
  const viewport = { left: 0, top: 0, width: 460, height: 320 };
  expect(measureFitFrame(root, viewport)).toEqual({
    refitDetails: true,
    insets: [{ x: 8, y: 58, width: 171, height: 138 }],
  });
  delete battle.dataset.finished;
  expect(measureFitFrame(root, viewport).refitDetails).toBe(false);
});

it.each(['roster', 'goal', 'menu'])(
  'keeps the auto-fit camera still while %s displaces labels',
  (panel) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    battle.dataset.phoneBattle = 'true';
    battle.innerHTML =
      '<div id="map"><button data-map-fit-inset></button></div>';
    const map = battle.querySelector('#map')!;
    const viewport = { left: 0, top: 0, width: 568, height: 320 };
    map.querySelector('button')!.getBoundingClientRect = () =>
      new DOMRect(380, 8, 180, 44);
    const rest = measureFitFrame(map, viewport);
    battle.dataset.panel = panel;
    const body = document.createElement('section');
    body.dataset.battlePanel = panel;
    body.dataset.mapLabelInset = '';
    body.getBoundingClientRect = () => new DOMRect(321, 52, 239, 128);
    battle.append(body);
    expect(measureFitFrame(map, viewport)).toEqual(rest);
    expect(measureLabelInsets(map, viewport, rest.insets)).toEqual([
      ...rest.insets,
      { x: 321, y: 52, width: 239, height: 128, window: true },
    ]);
  },
);

it.each(['enemies', 'weapons'])(
  'keeps the space above the %s wheel for aiming on a small phone',
  (side) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    battle.dataset.shooting = 'true';
    battle.dataset.longTurnList = 'true';
    const map = battle.appendChild(document.createElement('main'));
    const wheel = map.appendChild(document.createElement('section'));
    wheel.dataset.wheelSide = side;
    wheel.dataset.mapFitInset = 'wheel';
    wheel.getBoundingClientRect = () => new DOMRect(124, 344, 192, 142);
    const viewport = { width: 320, height: 568, left: 0, top: 0 };
    expect(measureFitFrame(map, viewport).insets).toEqual([
      { x: 124, y: 344, width: 192, height: 142 },
    ]);
  },
);

it('frames a narrow shooting board below the pending list before it opens', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.shooting = 'true';
  const map = battle.appendChild(document.createElement('main'));
  const viewport = { width: 320, height: 568, left: 0, top: 0 };
  const atRest = measureFitFrame(map, viewport);
  expect(atRest.controls).toEqual([]);
  expect(atRest.insets).toContainEqual({
    x: 64,
    y: 48,
    width: 192,
    height: 164,
  });
  battle.dataset.panel = 'roster';
  expect(measureFitFrame(map, viewport)).toEqual(atRest);
  expect(measureFitFrame(map, { ...viewport, width: 1440 }).insets).toEqual([]);
  battle.dataset.panel = 'volley';
  expect(measureFitFrame(map, viewport).insets).toEqual([]);
  delete battle.dataset.panel;
  delete battle.dataset.shooting;
  expect(measureFitFrame(map, viewport).insets).toEqual([]);
});

it.each(['map', 'team', 'volley'])(
  'classifies only the open desktop %s panel as covering a unit',
  (panel) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'wide';
    battle.dataset.panel = panel;
    battle.innerHTML =
      '<main></main><section data-battle-panel="' + panel + '"></section>';
    const map = battle.querySelector('main')!;
    const sheet = battle.querySelector('section')!;
    sheet.getBoundingClientRect = () => new DOMRect(600, 50, 210, 280);
    const rail = { x: 8, y: 12, width: 44, height: 220 };
    const viewport = { left: 0, top: 0 };
    const frames = measureLabelInsets(map, viewport, [rail]);
    expect(frames).toEqual([
      rail,
      { x: 600, y: 50, width: 210, height: 280, window: true },
    ]);
    sheet.hidden = true;
    expect(measureLabelInsets(map, viewport, [rail])).toEqual([rail]);
  },
);

it.each([
  [320, 568, 64, 48, 192, 164],
  [390, 844, 59, 52, 272, 208],
])(
  'keeps raised units below a long roster at %i px before it opens',
  (width, height, x, y, w, h) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    battle.dataset.longTurnList = 'true';
    battle.innerHTML = '<main></main>';
    const map = battle.querySelector('main')!;
    const viewport = { width, height, left: 0, top: 0 };
    const atRest = measureFitFrame(map, viewport);
    expect(atRest.controls).toEqual([]);
    expect(atRest.insets).toEqual([{ x, y, width: w, height: h + 24 }]);
    battle.dataset.panel = 'roster';
    expect(measureFitFrame(map, viewport)).toEqual(atRest);
    battle.dataset.shooting = 'true';
    expect(measureFitFrame(map, viewport)).toEqual(atRest);
    expect(
      measureFitFrame(map, { ...viewport, width: 568, height: 320 }).insets,
    ).toEqual([]);
  },
);

it('keeps the Atlas prices readable below the folded or open movement list at 320 by 568', () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.longTurnList = 'true';
  battle.innerHTML =
    '<main></main><section data-battle-window="round" style="--move-roster-height: 135px"></section>';
  const map = battle.querySelector('main')!;
  const viewport = { width: 320, height: 568, left: 0, top: 0 };
  const closed = measureFitInsets(map, viewport);
  battle.dataset.panel = 'roster';
  expect(measureFitInsets(map, viewport)).toEqual(closed);
  const insets = [
    ...closed,
    { x: 71, y: 4, width: 180, height: 44 },
    { x: 180, y: 384, width: 136, height: 136 },
    { x: 4, y: 520, width: 200, height: 44 },
    { x: 272, y: 520, width: 44, height: 44 },
  ];
  // The four units and the outermost reachable hexes of the opening move.
  const units = [
    { q: -2, r: -5 },
    { q: -1, r: -5 },
    { q: -2, r: 5 },
    { q: -1, r: 5 },
  ];
  const destinations = [
    [-2, 2],
    [-5, 6],
    [0, 4],
    [-2, 7],
  ].map(([q, r]) => ({ q, r, fitRole: CameraFitRole.Destination }));
  const hexes = [...units, ...destinations];
  const terrain = new Map(
    hexes.map((coordinate) => [
      coordToKey(coordinate),
      { coordinate, elevation: coordinate.r < 0 ? 2 : 1, features: [] },
    ]),
  );
  const viewBox = buildMapViewBox(hexagonOf(10));
  const layers = {
    projectionMode: 'tabletop',
    isometricRotationStep: 0,
    tabletop: createTabletopProjection(hexes, terrain, 0),
  } as const;
  const { target, rotation } = fitBoardCamera(
    { hexes, viewBox, layers, viewport, insets, phone: true, around: true },
    'adaptive',
  )!;
  const k = viewport.width / viewBox.width;
  const scale = target.zoom * k;
  for (const hex of destinations) {
    expect(
      compactMovementChip(
        { hex, movementType: MovementType.Walk, mpCost: 2 },
        0,
        0,
        { scale },
      ),
    ).not.toBeNull();
  }
  for (const hex of hexes) {
    const point = cameraHexCenter(hex, {
      ...layers,
      isometricRotationStep: rotation,
    });
    const x = viewport.width / 2 + point.x * scale + target.pan.x * k;
    const y = viewport.height / 2 + point.y * scale + target.pan.y * k;
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(viewport.width);
    expect(y).toBeGreaterThan(48 + 135 + 28);
    expect(y).toBeLessThan(520);
    expect(x < 180 || y < 384).toBe(true);
  }
});

it('slides the firing line into the gap between a long roster and the torso controls', () => {
  const viewport = { width: 320, height: 568 };
  const viewBox = buildMapViewBox(hexagonOf(5));
  const layers = {
    projectionMode: 'tabletop',
    isometricRotationStep: 0,
    tabletop: createTabletopProjection([], new Map(), 0),
  } as const;
  const hexes = [-3, -2, -1, 0].flatMap((q) => [
    { q, r: -2 },
    { q: q + 2, r: 2 },
  ]);
  const insets = [
    { x: 64, y: 48, width: 192, height: 188 },
    { x: 154, y: 250, width: 162, height: 264 },
    { x: 4, y: 518, width: 312, height: 46 },
  ];
  const { target, rotation } = fitBoardCamera(
    { viewport, viewBox, hexes, layers, phone: true, aiming: true, insets },
    'adaptive',
  )!;
  const actor = cameraHexCenter(hexes[0], {
    ...layers,
    isometricRotationStep: rotation,
  });
  const k = Math.min(
    viewport.width / viewBox.width,
    viewport.height / viewBox.height,
  );
  expect(
    viewport.height / 2 + (actor.y * target.zoom + target.pan.y) * k,
  ).toBeGreaterThan(236);
});
