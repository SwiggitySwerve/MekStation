/**
 * Self-test for `e2e/helpers/layout.ts`.
 *
 * Every fixture here is a synthetic `page.setContent` document -- no app
 * routes, no server/store state. This is design D6's false-positive budget
 * made mechanical: `expectNoOverlap` is the noisiest check by nature, so its
 * true-positive/false-positive matrix is proven once, in isolation, rather
 * than trusted by review. Required to be green 3x consecutively
 * (`--project=chromium --workers=1`) before the sweep (task group 3) may
 * rely on these helpers.
 */

import { expect, test, type Page } from '@playwright/test';

import {
  expectClickable,
  expectNoHorizontalOverflow,
  expectNoOverlap,
  expectNonBlankRender,
  hexMapNonBoardMask,
  type LayoutOverlapTarget,
} from '../helpers/layout';

/** Wrap a body fragment in a minimal, margin-reset HTML document. */
function fixtureDocument(bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

/**
 * Run `action`, expecting it to reject, and return the rejection's message.
 * Throws (failing the test) if `action` resolves instead of rejecting --
 * a true/false-positive fixture that stops throwing is itself a regression.
 */
async function captureRejectionMessage(
  action: () => Promise<void>,
): Promise<string> {
  try {
    await action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('Expected the layout assertion to reject, but it resolved');
}

/** Saturated multi-hue fill: every sample is contrasted and the colours are many. */
const RAINBOW =
  'repeating-linear-gradient(45deg, #e74c3c 0px, #f1c40f 20px, #2ecc71 40px, #3498db 60px, #9b59b6 80px, #1abc9c 100px)';

/** A board layer that fills the map with RAINBOW. */
const RAINBOW_LAYER = `<div style="position:absolute;inset:0;background:${RAINBOW};"></div>`;

/**
 * A 40x20 patch of ten 2px rows, each a different saturated colour. The
 * helper samples every 8th pixel of a 400px-wide screenshot, so the patch
 * gives 5 columns x 20 rows = 100 contrasted samples and 10 + 1 colours:
 * between the 40 and 150 bars.
 */
const STRIPED_PATCH = `<div style="position:absolute;left:0;top:0;width:40px;height:20px;background:repeating-linear-gradient(180deg, #e74c3c 0 2px, #e67e22 2px 4px, #f1c40f 4px 6px, #2ecc71 6px 8px, #1abc9c 8px 10px, #3498db 10px 12px, #9b59b6 12px 14px, #e84393 14px 16px, #00cec9 16px 18px, #6c5ce7 18px 20px);"></div>`;

/** A full-width control row marked like the map's own (`data-map-fit-inset`). */
const FIT_INSET_STRIP = `<div data-testid="zoom-controls" data-map-fit-inset style="position:absolute;left:0;bottom:0;width:400px;height:60px;background:${RAINBOW};"></div>`;

/**
 * A 400x300 stand-in for the map's `hex-map-container`: a flat light
 * background, a camera layer holding `board` (blank when omitted), then
 * `overlays` on top. `outside` is page content placed before the container.
 */
function hexMapFixture({
  board = '',
  overlays = '',
  outside = '',
}: {
  readonly board?: string;
  readonly overlays?: string;
  readonly outside?: string;
}): string {
  return fixtureDocument(`${outside}
<div data-testid="hex-map-container" style="position:relative;width:400px;height:300px;overflow:hidden;background:#f1f5f9;">
  <div data-testid="map-camera-layer" style="position:absolute;inset:0;">${board}</div>
  ${overlays}
</div>`);
}

test.describe('Layout sweep helpers self-test', () => {
  test.describe('expectNoHorizontalOverflow', () => {
    test('fails naming the offending element when content is wider than the viewport', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 400, height: 300 });
      await page.setContent(
        fixtureDocument(
          '<div data-testid="overflow-offender" style="position:absolute;left:0;top:0;width:900px;height:40px;background:#c0392b;"></div>',
        ),
      );

      const message = await captureRejectionMessage(() =>
        expectNoHorizontalOverflow(page, 'overflow true-positive fixture'),
      );

      expect(message).toContain('overflow-offender');
    });

    test('passes a full-bleed position:fixed element (excluded by design)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 400, height: 300 });
      await page.setContent(
        fixtureDocument(
          '<div data-testid="full-bleed-header" style="position:fixed;left:0;right:0;top:0;height:32px;background:#2c3e50;"></div>' +
            '<div style="height:100px;background:#ecf0f1;"></div>',
        ),
      );

      await expectNoHorizontalOverflow(page, 'full-bleed-fixed fixture');
    });
  });

  test.describe('expectNoOverlap', () => {
    test('fails naming both elements when two absolutely-positioned siblings overlap', async ({
      page,
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="overlap-a" style="position:absolute;left:10px;top:10px;width:100px;height:100px;background:#e74c3c;"></div>' +
            '<div data-testid="overlap-b" style="position:absolute;left:60px;top:60px;width:100px;height:100px;background:#3498db;"></div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [
        { locator: page.getByTestId('overlap-a'), label: 'overlap-a' },
        { locator: page.getByTestId('overlap-b'), label: 'overlap-b' },
      ];

      const message = await captureRejectionMessage(() =>
        expectNoOverlap(targets, 'overlap true-positive fixture'),
      );

      expect(message).toContain('overlap-a');
      expect(message).toContain('overlap-b');
    });

    test('passes a parent/child pair (containment is not overlap)', async ({
      page,
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="overlap-parent" style="position:relative;width:200px;height:200px;background:#2ecc71;">' +
            '<div data-testid="overlap-child" style="position:absolute;left:20px;top:20px;width:60px;height:60px;background:#f1c40f;"></div>' +
            '</div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [
        {
          locator: page.getByTestId('overlap-parent'),
          label: 'overlap-parent',
        },
        { locator: page.getByTestId('overlap-child'), label: 'overlap-child' },
      ];

      await expectNoOverlap(targets, 'containment fixture');
    });

    test('passes two elements abutting within the 1px tolerance (no epsilon flap)', async ({
      page,
    }) => {
      // b's left edge sits 1px inside a's right edge (a genuine sub-pixel
      // overlap) -- the default tolerance=1 must forgive this, not flag it.
      await page.setContent(
        fixtureDocument(
          '<div data-testid="abut-a" style="position:absolute;left:0px;top:0px;width:100px;height:50px;background:#9b59b6;"></div>' +
            '<div data-testid="abut-b" style="position:absolute;left:99px;top:0px;width:100px;height:50px;background:#1abc9c;"></div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [
        { locator: page.getByTestId('abut-a'), label: 'abut-a' },
        { locator: page.getByTestId('abut-b'), label: 'abut-b' },
      ];

      await expectNoOverlap(targets, 'abutting fixture');
    });

    test('passes a genuinely overlapping pair declared in allowedOverlaps', async ({
      page,
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="badge" style="position:absolute;left:0px;top:0px;width:60px;height:60px;background:#e67e22;"></div>' +
            '<div data-testid="icon" style="position:absolute;left:40px;top:40px;width:60px;height:60px;background:#34495e;"></div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [
        { locator: page.getByTestId('badge'), label: 'badge' },
        { locator: page.getByTestId('icon'), label: 'icon' },
      ];

      await expectNoOverlap(targets, 'allowlisted-overlap fixture', {
        allowedOverlaps: [['badge', 'icon']],
      });
    });

    test('fails naming the missing target when a declared target is display:none', async ({
      page,
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="present-target" style="position:absolute;left:0px;top:0px;width:60px;height:60px;background:#16a085;"></div>' +
            '<div data-testid="vanished-target" style="display:none;width:60px;height:60px;background:#c0392b;"></div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [
        {
          locator: page.getByTestId('present-target'),
          label: 'present-target',
        },
        {
          locator: page.getByTestId('vanished-target'),
          label: 'vanished-target',
        },
      ];

      const message = await captureRejectionMessage(() =>
        expectNoOverlap(targets, 'declared-but-hidden fixture'),
      );

      expect(message).toContain('vanished-target');
      expect(message).toContain('no visible element');
    });

    test('passes a realistic flex-wrap toolbar (gap-separated, no overlaps)', async ({
      page,
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div style="display:flex;flex-wrap:wrap;gap:8px;width:220px;">' +
            '<button data-testid="fw-item-1" style="width:60px;height:32px;">One</button>' +
            '<button data-testid="fw-item-2" style="width:60px;height:32px;">Two</button>' +
            '<button data-testid="fw-item-3" style="width:60px;height:32px;">Three</button>' +
            '<button data-testid="fw-item-4" style="width:60px;height:32px;">Four</button>' +
            '</div>',
        ),
      );
      const targets: LayoutOverlapTarget[] = [1, 2, 3, 4].map((n) => ({
        locator: page.getByTestId(`fw-item-${n}`),
        label: `fw-item-${n}`,
      }));

      await expectNoOverlap(targets, 'flex-wrap fixture');
    });
  });

  test.describe('expectClickable', () => {
    test('fails a target below the 32x32px box floor', async ({ page }) => {
      await page.setContent(
        fixtureDocument(
          '<button data-testid="tiny-target" style="width:16px;height:16px;">x</button>',
        ),
      );

      const message = await captureRejectionMessage(() =>
        expectClickable(page.getByTestId('tiny-target'), 'tiny-target'),
      );

      expect(message).toContain('tiny-target');
    });

    test('fails a display:none target', async ({ page }) => {
      test.setTimeout(45_000);
      await page.setContent(
        fixtureDocument(
          '<button data-testid="hidden-target" style="display:none;width:60px;height:60px;">x</button>',
        ),
      );

      const message = await captureRejectionMessage(() =>
        expectClickable(page.getByTestId('hidden-target'), 'hidden-target'),
      );

      expect(message).toContain('hidden-target');
    });
  });

  test.describe('expectNonBlankRender', () => {
    test('fails a flat-color canvas fixture', async ({
      page,
    }: {
      page: Page;
    }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="flat-canvas" style="width:200px;height:200px;background:#336699;"></div>',
        ),
      );

      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(
          page.getByTestId('flat-canvas'),
          'flat-color fixture',
        ),
      );

      expect(message).toContain('flat-color fixture');
    });

    test('passes a multi-color canvas fixture', async ({ page }) => {
      await page.setContent(
        fixtureDocument(
          '<div data-testid="rainbow-canvas" style="width:200px;height:200px;background:repeating-linear-gradient(45deg, #e74c3c 0px, #f1c40f 20px, #2ecc71 40px, #3498db 60px, #9b59b6 80px, #1abc9c 100px);"></div>',
        ),
      );

      await expectNonBlankRender(
        page.getByTestId('rainbow-canvas'),
        'multi-color fixture',
      );
    });

    test('passes a blank board with unmasked high-contrast chrome inside the locator (the false pass a mask fixes)', async ({
      page,
    }) => {
      await page.setContent(hexMapFixture({ overlays: FIT_INSET_STRIP }));

      await expectNonBlankRender(
        page.getByTestId('hex-map-container'),
        'blank board, unmasked chrome',
      );
    });

    test('fails a blank board once the chrome inside the locator is masked', async ({
      page,
    }) => {
      await page.setContent(hexMapFixture({ overlays: FIT_INSET_STRIP }));

      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(
          page.getByTestId('hex-map-container'),
          'blank board, masked chrome',
          { mask: [page.getByTestId('zoom-controls')] },
        ),
      );

      expect(message).toContain('blank board, masked chrome');
    });

    test('passes a rendered board with the chrome masked', async ({ page }) => {
      await page.setContent(
        hexMapFixture({ board: RAINBOW_LAYER, overlays: FIT_INSET_STRIP }),
      );

      await expectNonBlankRender(
        page.getByTestId('hex-map-container'),
        'rendered board, masked chrome',
        { mask: [page.getByTestId('zoom-controls')] },
      );
    });

    test('fails a 100-contrasted-pixel render at the default bar of 150', async ({
      page,
    }) => {
      await page.setContent(hexMapFixture({ board: STRIPED_PATCH }));

      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(
          page.getByTestId('hex-map-container'),
          'small patch, default bar',
        ),
      );

      expect(message).toContain('small patch, default bar');
    });

    test('passes the same render with minContrastedPixels: 40', async ({
      page,
    }) => {
      await page.setContent(hexMapFixture({ board: STRIPED_PATCH }));

      await expectNonBlankRender(
        page.getByTestId('hex-map-container'),
        'small patch, bar 40',
        { minContrastedPixels: 40 },
      );
    });

    test('fails a masked blank board with many grey levels on contrast alone (the mask adds no contrast)', async ({
      page,
    }) => {
      // A grey gradient has more than 8 colours but no channel spread, so the
      // colour-count check passes and only the contrast count can reject it.
      // A contrasted mask colour would make this pass.
      await page.setContent(
        hexMapFixture({
          board:
            '<div style="position:absolute;inset:0;background:linear-gradient(90deg,#202020,#e0e0e0);"></div>',
          overlays: FIT_INSET_STRIP,
        }),
      );

      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(
          page.getByTestId('hex-map-container'),
          'grey blank, masked',
          { mask: [page.getByTestId('zoom-controls')] },
        ),
      );

      expect(message).toContain('visible terrain/token/overlay contrast');
    });
  });

  test.describe('hexMapNonBoardMask', () => {
    test('masks the map overlays and the app top bar, so a blank board fails', async ({
      page,
    }) => {
      await page.setContent(
        hexMapFixture({
          overlays: `${FIT_INSET_STRIP}
            <div data-testid="mp-legend" style="position:absolute;left:8px;top:8px;width:135px;height:180px;background:${RAINBOW};"></div>
            <div data-testid="hex-movement-tooltip" style="position:absolute;left:180px;top:100px;width:200px;height:30px;background:${RAINBOW};"></div>`,
          outside: `<header data-testid="app-top-bar" style="position:fixed;left:0;top:0;width:400px;height:40px;z-index:10;background:${RAINBOW};"></header>`,
        }),
      );
      const container = page.getByTestId('hex-map-container');
      const mask = hexMapNonBoardMask(container);

      // Unmasked, the chrome alone passes: today's false pass.
      await expectNonBlankRender(container, 'blank board, unmasked');
      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(container, 'blank board, hexMapNonBoardMask', {
          mask,
        }),
      );

      expect(message).toContain('blank board, hexMapNonBoardMask');
    });

    test('masks a shown minimap', async ({ page }) => {
      await page.setContent(
        hexMapFixture({
          overlays: `<div data-testid="minimap" style="position:absolute;right:8px;top:8px;width:200px;height:200px;background:${RAINBOW};"></div>`,
        }),
      );
      const container = page.getByTestId('hex-map-container');
      const mask = hexMapNonBoardMask(container);

      const message = await captureRejectionMessage(() =>
        expectNonBlankRender(container, 'blank board, shown minimap', {
          mask,
        }),
      );

      expect(message).toContain('blank board, shown minimap');
    });

    test('leaves a yielded (hidden) minimap unmasked, so the board under its box still counts', async ({
      page,
    }) => {
      // The board's only content sits exactly under the yielded minimap's box.
      // Playwright masks an element's box even when it is visibility:hidden,
      // so masking the yielded minimap would blank this board.
      await page.setContent(
        hexMapFixture({
          board: `<div style="position:absolute;right:0;top:0;width:280px;height:220px;background:${RAINBOW};"></div>`,
          overlays: `${FIT_INSET_STRIP}
            <div data-testid="minimap" data-minimap-yielded="true" style="position:absolute;right:0;top:0;width:280px;height:220px;visibility:hidden;background:#000;"></div>`,
        }),
      );
      const container = page.getByTestId('hex-map-container');

      await expectNonBlankRender(container, 'board under a yielded minimap', {
        mask: hexMapNonBoardMask(container),
      });
    });
  });
});
