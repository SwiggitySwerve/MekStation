/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, within } from '@testing-library/react';

import {
  renderGalleryReview,
  summarizeGalleryReview,
  type IReviewRow,
  type IStockAlignment,
} from '../gallery/review';

const passing = {
  registration: true,
  removals: true,
  sections: true,
  custom: true,
  geometry: true,
  paired: 2,
  requested: 2,
};

function readings(
  count: number,
  override: Partial<IStockAlignment> = {},
): IStockAlignment[] {
  return Array.from({ length: count }, (_, i) =>
    (['board', 'studio'] as const).map((level) => ({
      level,
      instanceId: 'gun-' + i,
      seat: 'gun-' + i,
      style: 'PPC',
      source: 'Measured barrel',
      yaw: 0,
      pitch: 0,
      roll: 0,
      width: 1,
      height: 1,
      depth: 5,
      ...override,
    })),
  ).flat();
}
const first: IReviewRow = {
  referenceId: 'sample-1',
  chassis: 'Sample & Co',
  stockId: 'sample-1a',
  modelId: 'artist-a',
  configuration: 'Biped',
  variantIds: [
    'sample-1a',
    'sample-1b',
    'sample-1c',
    'sample-1d',
    'sample-1e',
    'sample-1f',
  ],
  variants: 6,
  clear: 4,
  seats: 11,
  removed: 2,
  issues: ['cut-open:head@23'],
  alignment: readings(3),
  checks: {
    ...passing,
    removals: false,
    geometry: false,
    paired: 1,
    requested: 3,
  },
  views: true,
};
const second: IReviewRow = {
  ...first,
  referenceId: 'another-2',
  chassis: 'Another',
  stockId: 'design-b',
  variantIds: ['design-b', 'design-c'],
  variants: 2,
  clear: 2,
  checks: passing,
  alignment: readings(2),
  issues: ['blocked:left-arm'],
};

const customFailure = {
  ...second,
  referenceId: 'custom',
  chassis: 'Custom',
  checks: { ...passing, custom: false, geometry: false },
};
const cutFailure = {
  ...second,
  referenceId: 'cuts',
  chassis: 'Cuts',
  checks: { ...passing, sections: false, geometry: false },
};
// No measurements from this row should count, even if stale fields remain.
const failed = {
  ...second,
  referenceId: 'failed',
  chassis: 'Fault',
  error: 'Broken mesh',
};

function openReview(rows: readonly IReviewRow[], hash = '') {
  history.replaceState(null, '', location.pathname + location.search + hash);
  document.open();
  document.write(renderGalleryReview(rows));
  document.close();
  return within(document.body);
}

function mockDrawing() {
  const drawImage = jest.fn();
  const drawing = {
    drawImage,
    globalCompositeOperation: 'source-over' as GlobalCompositeOperation,
  };
  const canvas2d: {
    getContext(
      type: '2d',
    ): Pick<
      CanvasRenderingContext2D,
      'drawImage' | 'globalCompositeOperation'
    > | null;
  } = HTMLCanvasElement.prototype;
  const context = jest.spyOn(canvas2d, 'getContext').mockReturnValue(drawing);
  return { context, drawing, drawImage };
}

function loaded(sheet: HTMLElement) {
  Object.defineProperties(sheet, {
    complete: { value: true },
    naturalWidth: { value: 1500 },
  });
  fireEvent.load(sheet);
}

const hero = { x: 110, y: 80, width: 58, height: 30 };
const front = { x: 264, y: 244, width: 26, height: 34 };
const [boardA, studioA, boardB, studioB] = readings(2, {
  focus: { hero, front },
});

describe('offline gallery review', () => {
  it('shows the pictured swap, keeps its zoom through loss and leaves stock readings independent', () => {
    const swap = {
      ...studioA,
      level: 'studio' as const,
      instanceId: 'swap-1',
      seat: 'lt-front',
      style: 'LRM 20',
      yaw: 6,
      pitch: 26,
      width: 5,
      depth: 3.25,
      lost: true,
      section: 'left-torso',
      bore: { yaw: 0, pitch: 0 },
    };
    const screen = openReview([
      {
        ...second,
        customAlignment: [swap, { ...swap, level: 'board', depth: 3.5 }],
      },
    ]);
    const stage = screen.getByRole('combobox', { name: /fit stage/i });
    const table = screen.getByRole('table', { name: /stock.*studio/i });
    expect(table).not.toHaveTextContent('LRM 20');
    fireEvent.change(stage, { target: { value: 'custom' } });
    expect(table).toHaveAccessibleName(/custom.*studio/i);
    expect(table).toHaveTextContent(/LRM 20.*left-torso.*lost.*3.25/i);
    expect(table).not.toHaveTextContent('PPC');
    fireEvent.click(screen.getByRole('button', { name: /zoom.*LRM 20/i }));
    const image = screen.getByRole('img');
    const before = image.style.width;
    expect(screen.getByText(/custom mount.*LRM 20/i)).toBeVisible();
    fireEvent.change(stage, { target: { value: 'damaged' } });
    expect(image.style.width).toBe(before);
    expect(table).toHaveTextContent('LRM 20');
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    expect(table).toHaveTextContent('3.50');
    fireEvent.change(stage, { target: { value: 'stock' } });
    expect(screen.getByText(/custom mount.*LRM 20/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /whole unit/i }));
    expect(table).toHaveAccessibleName(/stock.*board/i);
    expect(table).toHaveTextContent('PPC');
    expect(table).not.toHaveTextContent('LRM 20');
  });

  it('zooms the same projected stock area on both sides, every stage and the artist flip with one image', () => {
    const screen = openReview([{ ...second, alignment: [studioA, boardA] }]);
    const image = screen.getByRole('img');
    const { context, drawImage } = mockDrawing();
    const redraw = new MutationObserver(() => {});
    redraw.observe(image, { attributeFilter: ['src'] });
    const mount = screen.getByRole('button', { name: /zoom.*PPC.*gun-0/i });
    const crop = (x: number, y: number, width: number, height: number) => {
      expect(parseFloat(image.style.width)).toBeCloseTo((100 * 1500) / width);
      expect(parseFloat(image.style.left)).toBeCloseTo((-100 * x) / width);
      expect(parseFloat(image.style.top)).toBeCloseTo((-100 * y) / height);
    };
    try {
      loaded(image);
      fireEvent.click(screen.getByRole('button', { name: /side by side/i }));
      mount.focus();
      fireEvent.click(mount);
      expect(mount).toHaveFocus();
      expect(mount).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText(/stock mount.*PPC.*gun-0/i)).toBeVisible();
      // Twice the weapon width, centered at (139, 95), plus the camera origin.
      crop(605 + 81, 98 + 39.4, 116, 111.2);
      expect(drawImage).toHaveBeenLastCalledWith(
        image,
        5 + 81,
        expect.closeTo(98 + 39.4),
        116,
        expect.closeTo(111.2),
        0,
        0,
        290,
        278,
      );
      for (const [value, x] of [
        ['stripped', 305],
        ['custom', 905],
        ['damaged', 1205],
      ] as const) {
        fireEvent.change(screen.getByRole('combobox', { name: /fit stage/i }), {
          target: { value },
        });
        crop(x + 81, 98 + 39.4, 116, 111.2);
      }
      // The smaller front silhouette is near two edges. Keep the crop inside its cell.
      fireEvent.change(screen.getByRole('combobox', { name: /camera view/i }), {
        target: { value: 'front' },
      });
      crop(1205 + 203, 384 + 194.6, 87, 83.4);
      expect(drawImage).toHaveBeenLastCalledWith(
        image,
        5 + 203,
        expect.closeTo(384 + 194.6),
        87,
        expect.closeTo(83.4),
        0,
        0,
        290,
        278,
      );
      fireEvent.keyDown(mount, { key: 'a' });
      crop(5 + 203, 384 + 194.6, 87, 83.4);
      expect(image).toHaveAccessibleName(/artist model.*front.*PPC.*gun-0/i);
      const full = screen.getByRole('button', { name: /full sheet/i });
      fireEvent.click(full);
      expect(image).toHaveAccessibleName(/full sheet/i);
      expect(image.style.width).toBe('');
      expect(mount).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(full);
      crop(5 + 203, 384 + 194.6, 87, 83.4);
      fireEvent.click(screen.getByRole('button', { name: /whole unit/i }));
      expect(mount).toHaveAttribute('aria-pressed', 'false');
      expect(parseFloat(image.style.left) * 2.9).toBeCloseTo(-5);
      expect(parseFloat(image.style.top) * 2.78).toBeCloseTo(-384);
      expect(redraw.takeRecords()).toHaveLength(0);
      expect(document.querySelectorAll('img[src]')).toHaveLength(1);
    } finally {
      context.mockRestore();
      redraw.disconnect();
    }
  });

  it('tracks the same weapon by ID across reordered detail levels and resets on another chassis or a missing projection', () => {
    const tall = { x: 40, y: 65, width: 24, height: 69.5 };
    const alignment = [
      studioA,
      studioB,
      { ...boardB, focus: { hero } },
      { ...boardA, focus: { hero: tall } },
    ];
    const screen = openReview([
      { ...first, alignment },
      { ...second, alignment },
    ]);
    const level = screen.getByRole('combobox', { name: /detail level/i });
    const button = () =>
      screen.getByRole('button', { name: /zoom.*PPC.*gun-0/i });
    const reset = () => screen.queryByRole('button', { name: /whole unit/i });
    const studio = screen.getByRole('img');
    fireEvent.click(screen.getByRole('button', { name: /full sheet/i }));
    fireEvent.click(button());
    expect(studio).toHaveAccessibleName(/stock fit.*gun-0/i);
    fireEvent.change(level, { target: { value: 'board' } });
    fireEvent.error(studio);
    const board = screen.getByRole('img');
    expect(board).toHaveAttribute('src', 'sheets/sample-1.board.png');
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    expect(parseFloat(board.style.left) * 1.45).toBeCloseTo(-605);
    expect(parseFloat(board.style.top) * 1.39).toBeCloseTo(-(98 + 30.25));
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(reset()).toBeNull();
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button());
    const camera = screen.getByRole('combobox', { name: /camera view/i });
    fireEvent.change(camera, { target: { value: 'front' } });
    expect(reset()).toBeNull();
    expect(screen.queryByRole('button', { name: /zoom/i })).toBeNull();
    fireEvent.change(camera, { target: { value: 'hero' } });
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button());
    fireEvent.error(screen.getByRole('img'));
    expect(reset()).toBeNull();
    expect(screen.queryByRole('button', { name: /zoom/i })).toBeNull();
    fireEvent.change(level, { target: { value: 'studio' } });
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  it('distinguishes identical weapons sharing one socket even if sorting and levels reverse their rows', () => {
    const screen = openReview([
      {
        ...first,
        alignment: [
          studioA,
          { ...studioB, issue: 'Check fit' },
          boardA,
          boardB,
        ].map((m) => ({ ...m, seat: 'shared' })),
      },
      second,
    ]);
    const table = screen.getByRole('table');
    const label = /zoom.*PPC.*shared.*2 of 2/i;
    const secondWeapon = within(table).getByRole('button', { name: label });
    expect(within(table).getAllByRole('button')[0]).toBe(secondWeapon);
    expect(secondWeapon.closest('th')).toHaveTextContent('shared · 2 of 2');
    fireEvent.click(secondWeapon);
    expect(screen.getByText(/stock mount.*shared.*2 of 2/i)).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    const after = within(table).getByRole('button', { name: label });
    expect(within(table).getAllByRole('button')[1]).toBe(after);
    expect(after).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(after);
    expect(after).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves arrow keys to the scrollable table when a zoom button has focus', () => {
    const screen = openReview([{ ...first, alignment: [studioA] }, second]);
    const button = screen.getByRole('button', { name: /zoom.*gun-0/i });
    button.focus();
    fireEvent.keyDown(button, { key: 'ArrowRight' });
    expect(screen.getByText('Candidate 1 of 2')).toBeVisible();
    fireEvent.keyDown(button, { key: 'a' });
    expect(screen.getByRole('img')).toHaveAccessibleName(/artist model/i);
  });

  it('offers zoom only for unique, usable projected mounts on the displayed sheet', () => {
    const invalid = [
      { ...hero, x: Number.NaN },
      { ...hero, width: 0 },
      { ...hero, height: -1 },
      { ...hero, x: 301 },
      { ...hero, y: -100 },
    ].map((box, i) => ({
      ...studioA,
      instanceId: 'bad-' + i,
      focus: { hero: box },
    }));
    const screen = openReview([
      {
        ...first,
        alignment: [
          ...invalid,
          studioA,
          studioA,
          { ...studioA, instanceId: undefined },
          { ...studioA, instanceId: 'legacy', level: undefined },
          { ...studioB, issue: 'Check size' },
        ],
      },
      { ...second, views: false, alignment: [studioB] },
    ]);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('button')).toHaveLength(1);
    const mount = within(table).getByRole('button', { name: /zoom.*gun-1/i });
    fireEvent.click(mount);
    expect(mount).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    expect(screen.queryByRole('button', { name: /whole unit/i })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'studio' },
    });
    expect(screen.getByRole('img')).not.toHaveAccessibleName(/gun-1/);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByRole('table')).toHaveTextContent('gun-1');
    expect(screen.queryByRole('button', { name: /zoom/i })).toBeNull();
  });

  it('counts unsupported designs once and identifies only the affected pictured or alternate stock', () => {
    const rows = [
      {
        ...first,
        issues: [
          'sample-1b:missing-style:mount:recovered:hatchet:Right Arm@4,5',
          'sample-1a:missing-style:mount:recovered:mining-drill:Left Arm@3,4',
          'sample-1a:missing-style:mount:recovered:rock-cutter:Right Arm@4,5',
          'sample-1c:fitting:mount:recovered:tag:Head@3',
          'sample-1d:jet:Right Torso x2',
          'unrelated:missing-style:mount:other',
          'studio:strip-unresolved:missing-style:mount:other',
        ],
      },
      {
        ...second,
        clear: 1,
        checks: { ...passing, geometry: false },
        issues: [
          'design-c:missing-style:mount:recovered:talons:Left Leg@4,5|Right Leg@4,5',
        ],
      },
      { ...failed, variantIds: ['bad'], issues: ['bad:missing-style:claw'] },
      {
        ...second,
        referenceId: 'stale',
        checks: undefined,
        variantIds: ['stale'],
        issues: ['stale:missing-style:blade'],
      },
    ];
    const screen = openReview(rows);
    const category = screen.getByRole('combobox', { name: /filter/i });
    expect(
      screen.getByText('3 stock designs with unsupported weapons'),
    ).toBeVisible();
    fireEvent.change(category, { target: { value: 'unsupported' } });
    expect(screen.getByText('Candidate 1 of 2')).toBeVisible();
    const findings = screen.getByRole('region', {
      name: /stock variant issues/i,
    });
    expect(
      within(findings).getByText('Pictured stock · sample-1a'),
    ).toBeVisible();
    expect(findings).toHaveTextContent(
      /mining drill.*Left Arm.*rock cutter.*Right Arm/i,
    );
    expect(findings).toHaveTextContent(/artist.*remain/i);
    expect(findings).toHaveTextContent(
      /Other stock variants \(1\).*sample-1b.*hatchet.*Right Arm/i,
    );
    expect(findings).not.toHaveTextContent(/sample-1c|sample-1d|unrelated/);
    expect(screen.queryByText(/check stock weapon placement/i)).toBeNull();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(findings).not.toHaveTextContent(/pictured|design-b|hatchet/i);
    expect(findings).toHaveTextContent(
      /design-c.*talons.*Left Leg.*Right Leg/i,
    );
    expect(screen.getByText('1 of 2 stock fits clear')).toBeVisible();
    fireEvent.change(category, { target: { value: 'placement' } });
    expect(screen.getByText('No matches')).toBeVisible();
    fireEvent.change(category, { target: { value: 'unsupported' } });
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'mining drill' },
    });
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
  });

  it('does not label a stock design as pictured when the sheet failed to load', () => {
    const screen = openReview([
      {
        ...second,
        clear: 1,
        issues: ['design-b:missing-style:sword'],
      },
    ]);
    const image = screen.getByRole('img');
    fireEvent.error(image);
    expect(screen.getByText('Selected stock · design-b')).toBeVisible();
    expect(screen.queryByText(/pictured stock|stock shown/i)).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    expect(screen.getByText('Pictured stock · design-b')).toBeVisible();
    fireEvent.error(image);
    expect(screen.getByText('Pictured stock · design-b')).toBeVisible();
  });

  it('keeps incomplete roster data distinct from a weapon installed with the wrong facing', () => {
    const screen = openReview([
      {
        ...first,
        clear: 3,
        issues: [
          'sample-1a:unknown-facing:mount:Center Torso:thumper:0',
          'sample-1a:unknown-location:mount:unplaced',
          'sample-1b:category-style:unknown-gun',
          'sample-1c:roster-disagreement:sample-1c',
        ],
      },
      { ...second, clear: 1, issues: ['design-c:board:facing:gun@rt-front'] },
    ]);
    const category = screen.getByRole('combobox', { name: /filter/i });
    expect(
      screen.getByText('3 stock designs with incomplete data'),
    ).toBeVisible();
    expect(
      screen.getByText('1 stock design with placement errors'),
    ).toBeVisible();
    fireEvent.change(category, { target: { value: 'stock-data' } });
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    const findings = screen.getByRole('region', {
      name: /stock variant issues/i,
    });
    expect(findings).toHaveTextContent(
      /Unknown facing.*thumper.*Center Torso/i,
    );
    expect(findings).toHaveTextContent(/Unknown location.*unplaced/i);
    expect(findings).toHaveTextContent(/estimated.*unknown gun/i);
    expect(findings).toHaveTextContent(/stock lists disagree/i);
    expect(findings).not.toHaveTextContent(/unsupported|placement error/i);
    fireEvent.change(category, { target: { value: 'placement' } });
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    expect(findings).toHaveTextContent(
      /design-c.*placement error.*Board.*facing:gun@rt-front/i,
    );
    expect(findings).not.toHaveTextContent(/unknown facing/i);
    fireEvent.change(category, { target: { value: 'stock-placement' } });
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
  });

  it('keeps mixed failures in each filter without turning the custom probe or old diagnostics into a stock result', () => {
    const hostile = '</script><svg onload="document.title=0">';
    const screen = openReview([
      {
        ...second,
        views: false,
        clear: 1,
        checks: { ...passing, geometry: false },
        issues: [
          'design-b:missing-style:' + hostile,
          'design-b:unknown-facing:gun',
          'design-b:studio:cross-group:ct-front',
          'design-b:board:twist:ct-front@0',
        ],
      },
      { ...first, issues: ['sample-1b:missing-style:sword'] },
      customFailure,
      {
        ...second,
        referenceId: 'old',
        chassis: 'Legacy',
        issues: ['studio:blocked:ct-front'],
      },
    ]);
    const category = screen.getByRole('combobox', { name: /filter/i });
    const filter = (value: string) =>
      fireEvent.change(category, { target: { value } });
    for (const key of ['stock-placement', 'stock-data']) {
      filter(key);
      expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
      const findings = screen.getByRole('region', {
        name: /stock variant issues/i,
      });
      expect(findings).toHaveTextContent('Selected stock · design-b');
      expect(findings).not.toHaveTextContent('Pictured');
      expect(findings).toHaveTextContent(hostile);
      expect(findings).toHaveTextContent(
        /Studio.*cross-group:ct-front.*Board.*twist:ct-front@0/,
      );
      expect(document.querySelector('svg,[onload]')).toBeNull();
    }
    filter('unsupported');
    expect(screen.getByText('Candidate 1 of 2')).toBeVisible();
    filter('placement');
    expect(screen.getByText('Candidate 1 of 3')).toBeVisible();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(
      screen.getByText(/check stock weapon placement.*cause/i),
    ).toBeVisible();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(
      screen.queryByRole('region', { name: /stock variant issues/i }),
    ).toBeNull();
    expect(screen.getByText(/check custom weapon placement/i)).toBeVisible();
  });

  it('compares artist and fit side by side at one camera and scale from the only loaded image', () => {
    const screen = openReview([first, second]);
    const image = screen.getByRole('img');
    const { context, drawing, drawImage } = mockDrawing();
    const redraw = new MutationObserver(() => {});
    redraw.observe(image, { attributeFilter: ['src'] });
    const artistCrop = (source: HTMLElement, y: number) => {
      expect(drawing.globalCompositeOperation).toBe('copy');
      expect(drawImage).toHaveBeenLastCalledWith(
        source,
        5,
        y,
        290,
        278,
        0,
        0,
        290,
        278,
      );
    };
    try {
      loaded(image);
      const pair = screen.getByRole('button', { name: /side by side/i });
      fireEvent.click(pair);
      expect(pair).toHaveAttribute('aria-pressed', 'true');
      const left = screen.getByRole('img', {
        name: /artist model.*three-quarter/i,
      });
      expect(left).toBeInstanceOf(HTMLCanvasElement);
      expect(left).toHaveAttribute('width', '290');
      expect(left).toHaveAttribute('height', '278');
      expect(left.closest('a')).toHaveAttribute(
        'href',
        'sheets/sample-1.studio.png',
      );
      artistCrop(image, 98);
      expect(document.querySelector('#artist-title')).toHaveTextContent(
        /^Artist model$/,
      );
      expect(document.querySelector('#shown')).toHaveTextContent(/^Stock fit$/);
      expect(
        screen.getByRole('img', { name: /stock fit.*three-quarter/i }),
      ).toBe(image);
      fireEvent.change(screen.getByRole('combobox', { name: /camera view/i }), {
        target: { value: 'front' },
      });
      fireEvent.change(screen.getByRole('combobox', { name: /fit stage/i }), {
        target: { value: 'custom' },
      });
      artistCrop(image, 384);
      expect(left).toHaveAccessibleName(/artist model.*front/i);
      expect(image).toHaveAccessibleName(/custom swap.*front/i);
      expect(parseFloat(image.style.left) * 2.9).toBeCloseTo(-905, 6);
      expect(parseFloat(image.style.top) * 2.78).toBeCloseTo(-384, 6);
      expect(document.querySelectorAll('img[src]')).toHaveLength(1);
      expect(redraw.takeRecords()).toHaveLength(0);
      const full = screen.getByRole('button', { name: /full sheet/i });
      fireEvent.click(full);
      expect(screen.getByRole('img')).toHaveAccessibleName(/full sheet/i);
      expect(pair).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(full);
      expect(screen.getAllByRole('img')).toHaveLength(2);
      fireEvent.keyDown(document, { key: 'ArrowRight' });
      expect(left).not.toBeVisible();
      const next = screen.getByRole('img');
      loaded(next);
      expect(left).toBeVisible();
      artistCrop(next, 384);
      expect(left.closest('a')).toHaveAttribute(
        'href',
        'sheets/another-2.studio.png',
      );
      fireEvent.keyDown(document, { key: 'a' });
      expect(screen.getByRole('img')).toHaveAccessibleName(
        /artist model.*front/i,
      );
      fireEvent.keyDown(document, { key: 'a' });
      expect(screen.getByRole('img')).toHaveAccessibleName(
        /custom swap.*front/i,
      );
      fireEvent.click(pair);
      fireEvent.change(
        screen.getByRole('combobox', { name: /detail level/i }),
        {
          target: { value: 'board' },
        },
      );
      const board = screen.getByRole('img');
      fireEvent.load(next);
      expect(left).not.toBeVisible();
      fireEvent.error(board);
      expect(pair).toBeDisabled();
      expect(document.querySelector('img[src],a[href^="sheets/"]')).toBeNull();
      expect(screen.queryByRole('img')).toBeNull();
    } finally {
      context.mockRestore();
      redraw.disconnect();
    }
  });

  it('keeps the A comparison available if 2D canvas access is disabled', () => {
    const screen = openReview([first]);
    const context = jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    try {
      const pair = screen.getByRole('button', { name: /side by side/i });
      fireEvent.click(pair);
      expect(pair).toBeDisabled();
      expect(pair).toHaveAttribute('aria-pressed', 'false');
      fireEvent.keyDown(document, { key: 'a' });
      expect(screen.getByRole('img')).toHaveAccessibleName(/artist model/i);
    } finally {
      context.mockRestore();
    }
  });

  it('opens a direct chassis link first and updates it in place while preserving applicable filters', () => {
    const screen = openReview([first, second, customFailure], '#another-2');
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/another-2.studio.png',
    );
    const link = screen.getByRole('link', { name: /chassis link/i });
    expect(link).toHaveAttribute('href', '#another-2');
    const entries = history.length;
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(location.hash).toBe('#sample-1');
    expect(link).toHaveAttribute('href', '#sample-1');
    const category = screen.getByRole('combobox', { name: /filter/i });
    fireEvent.change(category, { target: { value: 'placement' } });
    const follow = (hash: string) => {
      history.replaceState(null, '', hash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    follow('#custom');
    expect(category).toHaveValue('placement');
    expect(screen.getByText('Candidate 2 of 2')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Custom' })).toBeVisible();
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'custom' },
    });
    follow('#another-2');
    expect(category).toHaveValue('all');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByText('Candidate 2 of 3')).toBeVisible();
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
    expect(history.length).toBe(entries);
    follow('#%E0%A4%A');
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/another-2.studio.png',
    );
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'no match' },
    });
    expect(location.hash).toBe('');
    expect(document.querySelector('a[href],img[src]')).toBeNull();
  });

  it('keeps local navigation usable if the browser denies file history changes', () => {
    const screen = openReview([first, second], '#../../untrusted');
    const blocked = jest
      .spyOn(history, 'replaceState')
      .mockImplementation(() => {
        throw new DOMException('Blocked', 'SecurityError');
      });
    try {
      fireEvent.keyDown(document, { key: 'ArrowRight' });
      expect(blocked).toHaveBeenCalled();
      expect(
        screen.getByRole('heading', { name: second.chassis }),
      ).toBeVisible();
      expect(
        screen.getByRole('link', { name: /chassis link/i }),
      ).toHaveAttribute('href', '#another-2');
      expect(screen.getByRole('img')).toHaveAttribute(
        'src',
        'sheets/another-2.studio.png',
      );
    } finally {
      blocked.mockRestore();
    }
  });

  it('finds measured turns on any axis from one degree, apart from uncertain or flagged mounts', () => {
    const measured = {
      seat: 'la-front',
      style: 'PPC',
      source: 'Measured barrel',
      yaw: 0,
      pitch: 0,
      roll: 0,
      width: 1,
      height: 1,
      depth: 6,
    };
    const turned = { ...measured, yaw: -1 };
    const issue = { ...turned, issue: 'Check socket' };
    const screen = openReview([
      {
        ...first,
        alignment: [
          { ...measured, pitch: -0.99 },
          { ...turned, source: 'Barrel envelope' },
          { ...turned, source: 'Fitted seat' },
          { ...turned, source: undefined },
          { ...turned, roll: null },
          issue,
        ],
      },
      { ...second, alignment: readings(2, { yaw: turned.yaw }) },
      {
        ...second,
        referenceId: 'pods',
        chassis: 'Pods',
        alignment: [
          { ...measured, level: 'studio' },
          { ...issue, level: 'board' },
          {
            ...measured,
            level: 'board',
            seat: 'lt-front',
            style: 'LRM 20',
            source: 'Measured launcher',
            pitch: 9.9,
          },
        ],
      },
      {
        ...second,
        referenceId: 'rolled',
        chassis: 'Rolled',
        alignment: readings(2, { roll: -5 }),
      },
      { ...failed, alignment: [turned] },
      {
        ...second,
        referenceId: 'missing',
        checks: undefined,
        alignment: [turned],
      },
    ]);
    const category = screen.getByRole('combobox', { name: /filter/i });
    expect(
      within(category).getByRole('option', { name: /turned.*measured.*1°/i }),
    ).toBeInTheDocument();
    fireEvent.change(category, { target: { value: 'turned' } });
    expect(screen.getByText('Candidate 1 of 3')).toBeVisible();
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
    expect(screen.getByText('Geometry clear')).toBeVisible();
    expect(screen.getByRole('table')).toHaveTextContent('Turned');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Pods' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /detail level/i })).toHaveValue(
      'board',
    );
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/pods.board.png',
    );
    const table = screen.getByRole('table');
    expect(table.querySelector('tbody tr')).toHaveTextContent(
      /LRM 20.*Turned.*9.9°/i,
    );
    expect(table).toHaveTextContent('Check socket');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Rolled' })).toBeVisible();
    fireEvent.change(category, { target: { value: 'alignment' } });
    expect(screen.getByText('Candidate 1 of 2')).toBeVisible();
    expect(screen.getByRole('heading', { name: first.chassis })).toBeVisible();
  });

  it('flips aligned views on the same image without reloading or losing the full-size file', () => {
    const screen = openReview([first, second]);
    const image = screen.getByRole('img');
    const stage = screen.getByRole('combobox', { name: /fit stage/i });
    const camera = screen.getByRole('combobox', { name: /camera view/i });
    const flip = screen.getByRole('button', { name: /compare artist/i });
    const full = screen.getByRole('button', { name: /full sheet/i });
    const link = image.closest('a')!;
    const redraw = new MutationObserver(() => {});
    redraw.observe(image, { attributeFilter: ['src'] });
    const crop = (x: number, y: number) => {
      expect(screen.getByRole('img')).toBe(image);
      expect(parseFloat(image.style.left) * 2.9).toBeCloseTo(-x, 6);
      expect(parseFloat(image.style.top) * 2.78).toBeCloseTo(-y, 6);
    };
    expect(stage).toHaveValue('stock');
    expect(camera).toHaveValue('hero');
    expect(link).toHaveAttribute('href', 'sheets/sample-1.studio.png');
    crop(605, 98);
    fireEvent.click(flip);
    expect(flip).toHaveAttribute('aria-pressed', 'true');
    expect(image).toHaveAccessibleName(/artist model.*three-quarter/i);
    crop(5, 98);
    fireEvent.change(camera, { target: { value: 'front' } });
    crop(5, 384);
    fireEvent.click(flip);
    crop(605, 384);
    for (const [value, x] of [
      ['stripped', 305],
      ['custom', 905],
      ['damaged', 1205],
    ] as const) {
      fireEvent.change(stage, { target: { value } });
      crop(x, 384);
      fireEvent.click(flip);
      crop(5, 384);
      fireEvent.click(flip);
      crop(x, 384);
    }
    expect(image).toHaveAccessibleName(/after damage.*front/i);
    fireEvent.click(full);
    expect(full).toHaveAttribute('aria-pressed', 'true');
    expect(link).toHaveClass('full');
    expect(link).toHaveAttribute('href', 'sheets/sample-1.studio.png');
    expect(image).toHaveAccessibleName(/full sheet/i);
    fireEvent.click(full);
    crop(1205, 384);
    expect(redraw.takeRecords()).toHaveLength(0);
    redraw.disconnect();
    expect(document.querySelectorAll('img[src]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(stage).toHaveValue('damaged');
    expect(camera).toHaveValue('front');
    expect(screen.getByRole('img')).toHaveAccessibleName(
      /design-b.*after damage.*front/i,
    );
  });

  it('supports quick keyboard comparisons and navigation without taking over editing controls or browser shortcuts', () => {
    const screen = openReview([first, second]);
    const flip = screen.getByRole('button', { name: /compare artist/i });
    const current = () => screen.getByRole('heading', { level: 2 }).textContent;
    for (const field of [
      screen.getByRole('searchbox'),
      ...screen.getAllByRole('combobox'),
    ]) {
      fireEvent.keyDown(field, { key: 'ArrowRight' });
      fireEvent.keyDown(field, { key: 'a' });
    }
    fireEvent.keyDown(document, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(document, { key: 'a', ctrlKey: true });
    expect(current()).toBe(first.chassis);
    expect(flip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(document, { key: 'a' });
    expect(flip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: 'a', repeat: true });
    expect(flip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(current()).toBe(second.chassis);
    expect(flip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(current()).toBe(second.chassis);
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(current()).toBe(first.chassis);
    fireEvent.click(
      screen.getByRole('checkbox', { name: /keyboard shortcuts/i }),
    );
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.keyDown(document, { key: 'a' });
    expect(current()).toBe(first.chassis);
    expect(flip).toHaveAttribute('aria-pressed', 'false');
  });

  it('separates the placement count from removal and ambiguous print identity', () => {
    const screen = openReview([
      {
        ...first,
        clear: 6,
        issues: ['strip-unlabeled:sample', 'studio:strip-ambiguous:arm:2/1'],
      },
    ]);
    expect(screen.getByText('6 of 6 stock fits clear')).toBeVisible();
    expect(screen.getByText(/placement.*independent.*removal/i)).toBeVisible();
    expect(screen.getByText(/check printed weapon removal/i)).toBeVisible();
    expect(screen.getByText(/verify.*artist.*variant/i)).toBeVisible();
    expect(screen.getByText(/ambiguous.*weapon/i)).toBeVisible();
  });

  it('filters and searches actionable alignment evidence, while keeping stale or absent results separate', () => {
    const measured = {
      seat: 'ra-front',
      style: 'Heavy PPC',
      yaw: 7.36,
      pitch: -3,
      roll: 0,
      width: 1.253,
      height: 2.64,
      depth: 6.563,
    };
    const flagged = {
      ...second,
      referenceId: 'probe-3',
      chassis: 'Probe',
      alignment: [
        { ...measured, issue: 'Check rotation and depth' },
        { ...measured, seat: 'la-front', issue: 'Check scale and position' },
        { ...measured, seat: 'lt-front', issue: 'Original weapon unmeasured' },
      ],
    };
    const screen = openReview([
      first,
      { ...second, alignment: readings(2, { style: measured.style }) },
      flagged,
      { ...failed, alignment: flagged.alignment },
    ]);
    const category = screen.getByRole('combobox', { name: /filter/i });
    fireEvent.change(category, { target: { value: 'alignment' } });
    expect(screen.getByRole('heading', { name: 'Probe' })).toBeVisible();
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    expect(screen.getByText('Needs attention')).toBeVisible();
    const table = screen.getByRole('table', { name: /stock.*alignment/i });
    expect(within(table).getByText(/rotation and depth/i)).toBeVisible();
    expect(within(table).getByText(/scale and position/i)).toBeVisible();
    expect(
      within(table).getByText(/original weapon unmeasured/i),
    ).toBeVisible();
    const row = within(table)
      .getByText(/ra-front/)
      .closest('tr')!;
    for (const value of ['7.4°', '-3.0°', '0.0°', '1.25', '2.64', '6.56'])
      expect(row).toHaveTextContent(value);
    expect(screen.getByText(/model units/i)).toBeVisible();
    fireEvent.change(category, { target: { value: 'all' } });
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'heavy ppc' },
    });
    expect(screen.getByText('Candidate 1 of 2')).toBeVisible();
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'la-front' },
    });
    expect(screen.getByRole('heading', { name: 'Probe' })).toBeVisible();
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'Fault' },
    });
    expect(screen.queryByRole('table')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /compare artist/i }),
    ).toBeNull();
    expect(document.querySelector('img[src],a[href]')).toBeNull();
  });

  it('treats untrusted measurement text as inert and refuses encoded or control-character paths', () => {
    const label =
      '</script><script>document.title="unsafe"</script><svg onload="alert(1)">';
    const screen = openReview([
      {
        ...first,
        alignment: [
          {
            seat: label,
            style: label,
            issue: label,
            yaw: 0,
            pitch: 0,
            roll: 0,
            width: 3,
            height: 4,
            depth: 5,
          },
        ],
      },
    ]);
    expect(screen.getByRole('table')).toHaveTextContent(label);
    expect(document.querySelector('svg,[onload],script[src]')).toBeNull();
    expect(document.title).toBe('Gallery fit review');
    for (const referenceId of [
      '%2e%2e%2fother',
      'bad\nname',
      'bad?name',
      'bad#name',
      'file:////host',
    ]) {
      expect(() => renderGalleryReview([{ ...first, referenceId }])).toThrow(
        /path/i,
      );
    }
  });

  it('cannot put markup from a malformed count into the gallery totals', () => {
    const unsafe = '<svg onload="alert(1)">';
    expect(() =>
      renderGalleryReview([{ ...first, clear: unsafe as unknown as number }]),
    ).toThrow(/total/i);
  });

  it('shows an isolated stock collar or detail-level mismatch in the size and placement filter', () => {
    const screen = openReview([
      second,
      {
        ...second,
        referenceId: 'scale',
        chassis: 'Off-center',
        checks: { ...passing, registration: false, geometry: false },
        issues: ['seat-detail:la-front'],
      },
    ]);
    fireEvent.change(screen.getByRole('combobox', { name: /filter/i }), {
      target: { value: 'placement' },
    });
    expect(screen.getByRole('heading', { name: 'Off-center' })).toBeVisible();
    expect(screen.getByText(/size and socket/i)).toBeVisible();
    expect(screen.getByText('Needs attention')).toBeVisible();
  });
  it('requires one matched, measured pair for every weapon on the pictured stock variant', () => {
    const [a, b, c, d] = readings(2);
    const missing = [
      undefined,
      [],
      [a, b],
      [a, b, c, c],
      [a, b, c, { ...d, instanceId: 'unknown' }],
      ...[
        { seat: 'elsewhere' },
        { style: 'Flamer' },
        { issue: 'Check socket' },
        { source: 'Barrel envelope' },
        { pitch: null },
        { width: 0 },
        { depth: null },
        { level: undefined },
      ].map((change) => [a, b, c, { ...d, ...change }]),
    ];
    const rows = missing.map((alignment, i) => ({
      ...second,
      referenceId: 'partial-' + i,
      alignment,
    }));
    const unarmed = {
      ...second,
      referenceId: 'unarmed',
      variants: 0,
      variantIds: [],
      clear: 0,
      checks: { ...passing, requested: 0, paired: 0 },
      alignment: [],
    };
    const all = [...rows, unarmed, second, failed];
    expect(summarizeGalleryReview(all)).toMatchObject({
      allStock: rows.length + 1,
      ready: 1,
    });
    const screen = openReview(all);
    const category = screen.getByRole('combobox', { name: /filter/i });
    fireEvent.change(category, { target: { value: 'geometry' } });
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    expect(
      screen.getByRole('combobox', { name: /candidate/i }),
    ).toHaveDisplayValue('Another · another-2');
    fireEvent.change(category, { target: { value: 'alignment' } });
    expect(screen.getByText(/incomplete stock measurements/i)).toBeVisible();
  });

  it.each(['Measured wrist rail', 'Measured grip', 'Measured pod'])(
    'recognizes both levels of a verified %s but keeps uncertain dimensions in review',
    (source) => {
      const alignment = readings(2, { source, roll: 14 });
      const valid = { ...second, alignment };
      const altered = (changes: Partial<IStockAlignment>) => ({
        ...valid,
        alignment: [{ ...alignment[0], ...changes }, ...alignment.slice(1)],
      });
      const results = summarizeGalleryReview([
        valid,
        altered({ pitch: null }),
        altered({ source: 'Measured barrel' }),
        altered({ depth: 0 }),
        altered({ issue: 'Check unverified contact' }),
        altered({ source: 'Fitted seat' }),
      ]);
      expect(results.ready).toBe(1);
      const html = renderGalleryReview([valid]);
      expect(html).toContain('"turned":true');
    },
  );

  it('counts every target but gives no credit for missing or failed measurements', () => {
    const unmeasured = { ...second, referenceId: 'missing', checks: undefined };
    expect(
      summarizeGalleryReview([
        first,
        second,
        customFailure,
        cutFailure,
        failed,
        unmeasured,
      ]),
    ).toEqual({
      bodies: 6,
      variants: 16,
      clear: 10,
      allStock: 3,
      ready: 1,
      registration: 4,
      failed: 1,
      paired: 7,
      requested: 9,
      removals: 3,
      sections: 3,
      custom: 3,
      geometry: 1,
    });
    const screen = openReview([first, second, failed, unmeasured]);
    expect(screen.getByText('6 of 12 stock variants clear')).toBeVisible();
    expect(
      screen.getByText('1 of 4 chassis clear on every stock variant'),
    ).toBeVisible();
    expect(
      screen.getByText('1 of 4 chassis ready for visual review'),
    ).toBeVisible();
    expect(screen.getByText('3 of 5 hardware removals paired')).toBeVisible();
    expect(
      screen.getByText('2 of 4 bodies passed damage checks'),
    ).toBeVisible();
    expect(
      screen.getByText('1 of 4 bodies passed geometry checks'),
    ).toBeVisible();
    expect(screen.getByText('Preparation errors (1)')).toBeVisible();
    expect(screen.getByText(/no release approval/i)).toBeVisible();
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'missing' },
    });
    expect(screen.getByText('Checks unavailable')).toBeVisible();
    expect(screen.queryByText('2 of 2 stock fits clear')).toBeNull();
  });

  it('searches every variant ID and identifies the stock model pictured', () => {
    const screen = openReview([first, second]);
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: ' DESIGN-C ' },
    });
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
    expect(screen.getByText(/stock shown · design-b/i)).toBeVisible();
    expect(screen.getByRole('img')).toHaveAccessibleName(/design-b/i);
    expect(screen.getByText('6 of 8 stock variants clear')).toBeVisible();
  });

  it('filters by measured checks, including custom-only failures, independently of issue text', () => {
    const screen = openReview([
      first,
      second,
      customFailure,
      cutFailure,
      failed,
    ]);
    const category = screen.getByRole('combobox', { name: /filter/i });
    const filter = (value: string) =>
      fireEvent.change(category, { target: { value } });
    const choices = () =>
      within(screen.getByRole('combobox', { name: /candidate/i }))
        .getAllByRole('option')
        .map((option) => option.textContent);
    filter('removals');
    expect(choices()).toEqual(['Sample & Co · sample-1']);
    expect(screen.getByText(/check printed weapon removal/i)).toBeVisible();
    expect(screen.getByText(/check stock weapon placement/i)).toBeVisible();
    filter('placement');
    expect(choices()).toEqual(['Sample & Co · sample-1', 'Custom · custom']);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText(/check custom weapon placement/i)).toBeVisible();
    filter('sections');
    expect(choices()).toEqual(['Cuts · cuts']);
    expect(screen.getByText(/check section cuts and damage/i)).toBeVisible();
    filter('geometry');
    expect(choices()).toEqual(['Another · another-2']);
    expect(screen.getByText('Geometry clear')).toBeVisible();
    filter('failed');
    expect(choices()).toEqual(['Fault · failed']);
    expect(screen.getByText('Preparation failed')).toBeVisible();
    expect(screen.getByText('Broken mesh')).toBeVisible();
    expect(screen.queryByText('Geometry clear')).toBeNull();
    expect(document.querySelector('img[src],a[href]')).toBeNull();
    expect(screen.getByText('10 of 14 stock variants clear')).toBeVisible();
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: first.chassis },
    });
    expect(screen.getByText(/no matches/i)).toBeVisible();
    filter('all');
    expect(screen.getByRole('heading', { name: first.chassis })).toBeVisible();
  });

  it('loads one sheet, preserves detail level and navigates the gallery in order', () => {
    const screen = openReview([first, second]);
    const image = screen.getByRole('img');
    const level = screen.getByRole('combobox', { name: /detail/i });
    expect(document.querySelectorAll('img[src]')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: first.chassis })).toBeVisible();
    expect(screen.getByRole('button', { name: /previous/i })).toBeDisabled();
    expect(image).toHaveAttribute('src', 'sheets/sample-1.studio.png');
    fireEvent.change(level, { target: { value: 'board' } });
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/sample-1.board.png',
    );
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/another-2.board.png',
    );
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
    expect(screen.getByRole('link', { name: /evidence/i })).toHaveAttribute(
      'href',
      'candidates/another-2.json',
    );
    fireEvent.click(screen.getByRole('button', { name: /previous/i }));
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/sample-1.board.png',
    );
  });

  it('searches names, stock IDs and diagnostics and clears stale evidence for failed or missing results', () => {
    const screen = openReview([
      first,
      { ...second, views: false },
      {
        ...first,
        referenceId: 'third',
        chassis: 'Fault',
        error: 'Missing studio input',
      },
    ]);
    const search = screen.getByRole('searchbox');
    const find = (value: string) =>
      fireEvent.input(search, { target: { value } });
    find(' DESIGN-b ');
    expect(screen.getByRole('heading', { name: second.chassis })).toBeVisible();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByRole('link', { name: /evidence/i })).toBeVisible();
    find('CUT-open');
    expect(screen.getByRole('heading', { name: first.chassis })).toBeVisible();
    find('Fault');
    expect(screen.getByText('Missing studio input')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.querySelector('img[src]')).toBeNull();
    find('no such model');
    expect(screen.getByText(/no matches/i)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Fault' })).toBeNull();
    find('');
    expect(screen.getByRole('img')).toBeVisible();
  });

  it('keeps hostile labels and diagnostics as text and local paths within the review folder', () => {
    const hostile = '</script><img src=x onerror="alert(1)"> & "';
    const rows = [
      { ...first, chassis: hostile, modelId: hostile, issues: [hostile] },
    ];
    const html = renderGalleryReview(rows);
    expect(html).toBe(renderGalleryReview(rows));
    expect(html).not.toContain(hostile);
    const screen = openReview(rows);
    expect(screen.getByRole('heading', { name: hostile })).toBeVisible();
    expect(document.querySelector('img[onerror],script[src]')).toBeNull();
    expect(document.querySelectorAll('img')).toHaveLength(1);
    expect(() =>
      renderGalleryReview([{ ...first, referenceId: '../other' }]),
    ).toThrow();
    expect(() =>
      renderGalleryReview([{ ...first, referenceId: '..\\other' }]),
    ).toThrow();
  });

  it('handles an empty queue without links or image requests', () => {
    const screen = openReview([]);
    expect(screen.getByText(/no matches/i)).toBeVisible();
    expect(document.querySelector('a[href],img[src]')).toBeNull();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
  });

  it('keeps the current diagnosis if a previous image request fails late', () => {
    const screen = openReview([first, { ...second, error: 'Corrupt input' }]);
    expect(screen.getByText('4 of 6 stock fits clear')).toBeVisible();
    const image = screen.getByRole('img');
    fireEvent.error(image);
    expect(
      screen.getByText(/Could not open sheets\/sample-1.studio.png/),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    fireEvent.error(image);
    expect(screen.getByText('Corrupt input')).toBeVisible();
  });

  it('clears a missing crop and lets the other detail level recover in place', () => {
    const screen = openReview([first]);
    const image = screen.getByRole('img');
    fireEvent.error(image);
    expect(
      screen.getByRole('button', { name: /compare artist/i }),
    ).toBeDisabled();
    expect(screen.queryByText(/stock fit · three-quarter/i)).toBeNull();
    expect(document.querySelector('img[src],a[href^="sheets/"]')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    expect(
      screen.getByRole('button', { name: /compare artist/i }),
    ).toBeEnabled();
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'sheets/sample-1.board.png',
    );
    fireEvent.error(image);
    expect(screen.getByText('Stock fit · Three-quarter')).toBeVisible();
    expect(screen.queryByText(/could not open/i)).toBeNull();
  });
});
