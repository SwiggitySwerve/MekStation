/** Browser checks shared by phone layouts.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { expect, type Locator, type Page } from '@playwright/test';

const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
];

/** Local axe-core, scoped to one surface so unrelated page chrome is not judged here. */
export async function expectNoAxeViolations(
  page: Page,
  scope: Locator,
): Promise<void> {
  if (!(await page.evaluate(() => 'axe' in window)))
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const violations = await scope.evaluate(async (element, tags) => {
    const axe = (
      window as typeof window & {
        axe: {
          run(
            context: Element,
            options: { runOnly: { type: string; values: string[] } },
          ): Promise<{
            violations: {
              id: string;
              nodes: { target: string[]; failureSummary: string }[];
            }[];
          }>;
        };
      }
    ).axe;
    const result = await axe.run(element, {
      runOnly: { type: 'tag', values: tags },
    });
    return result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.slice(0, 4),
    }));
  }, WCAG_TAGS);
  expect(violations).toEqual([]);
}

/** Every visible control in the surface is at least 44 px and fully on screen. */
export async function expectTouchTargets(surface: Locator): Promise<void> {
  const failures = await surface.evaluate((root) =>
    Array.from(
      root.querySelectorAll<HTMLElement>(
        'button, a[href], select, input, summary',
      ),
    )
      .filter((node) => node.getClientRects().length)
      .flatMap((node) => {
        const box = node.getBoundingClientRect();
        const name = node.getAttribute('aria-label') ?? node.textContent;
        return box.width < 43.5 ||
          box.height < 43.5 ||
          box.left < -0.5 ||
          box.right > innerWidth + 0.5
          ? [`${name}: ${box.width} × ${box.height} at ${box.left}`]
          : [];
      }),
  );
  expect(failures).toEqual([]);
}

/**
 * A page-width check misses text clipped inside a table, panel or tab.
 * Check layout boxes and the actual rendered text against clipping ancestors.
 * SVG boards have their own camera and coordinate-space checks.
 */
export async function expectContentFits(scope: Locator): Promise<void> {
  const issues = await scope.evaluate((root) => {
    const failures: string[] = [];
    const record = (node: Element, reason: string) => {
      const name =
        node.getAttribute('aria-label') ??
        node.getAttribute('data-testid') ??
        node.textContent?.trim().slice(0, 40);
      failures.push(node.tagName + ' ' + name + ' — ' + reason);
    };
    for (const node of [root, ...root.querySelectorAll('*')]) {
      if (
        !(node instanceof HTMLElement) ||
        node.closest('svg,.sr-only,option,optgroup,template,script,style') ||
        node.getClientRects().length === 0
      )
        continue;
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'contents')
        continue;
      const box = node.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1)
        record(node, 'box outside viewport');
      // The camera renders a measured margin for drag previews. Its SVG is the
      // only element allowed to paint outside the frame, never its controls.
      const camera = node.matches(
        '[data-testid=hex-map-container],[data-testid=map-camera-layer]',
      )
        ? node.querySelector<SVGElement>('[style*="--map-overscan"]')
        : null;
      const margin = camera
        ? parseFloat(camera.style.getPropertyValue('--map-overscan')) || 0
        : 0;
      if (node.clientWidth && node.scrollWidth > node.clientWidth + margin + 1)
        record(
          node,
          'content exceeds box by ' +
            (node.scrollWidth - node.clientWidth) +
            'px',
        );
      for (const child of node.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim())
          continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        let left = 0,
          right = innerWidth;
        for (let p: HTMLElement | null = node; p; p = p.parentElement) {
          if (getComputedStyle(p).overflowX !== 'visible') {
            const bound = p.getBoundingClientRect();
            left = Math.max(left, bound.left);
            right = Math.min(right, bound.right);
          }
          if (p.matches('dialog[open]')) break;
        }
        for (const line of range.getClientRects()) {
          if (line.left < left - 1 || line.right > right + 1)
            record(
              node,
              'text at ' +
                Math.round(line.left) +
                '..' +
                Math.round(line.right) +
                ' clipped by ' +
                Math.round(left) +
                '..' +
                Math.round(right),
            );
        }
      }
      if (failures.length >= 10) break;
    }
    return failures;
  });
  expect(issues).toEqual([]);
}
