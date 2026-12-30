import { expect, type Locator } from '@playwright/test';

/** Check the ink, since a weapon name can paint outside its own flex box. */
export async function expectReadableWeapons(panel: Locator): Promise<void> {
  const section = panel.getByTestId('weapons-section');
  await expect(section.getByTestId(/^weapon-row-/).first()).toBeVisible();
  await expect(section.getByRole('columnheader')).toHaveCount(5);
  const problems = await section.evaluate(async (root) => {
    await document.fonts.ready;
    const errors: string[] = [];
    const table = root.querySelector('[role="table"]')!;
    const hiddenInk = (node: Element) => {
      if (
        !node.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        })
      )
        return true;
      for (
        let el: Element | null = node;
        el && el !== table;
        el = el.parentElement
      ) {
        if (
          el.classList.contains('sr-only') ||
          getComputedStyle(el).clipPath === 'inset(50%)'
        )
          return true;
      }
      return false;
    };
    const columns = new Set<number>();
    let bottom = -Infinity;
    const stacked = root.hasAttribute('data-full-names') && innerWidth === 320;
    for (const row of root.querySelectorAll<HTMLElement>(
      '[data-weapon-headings], [data-testid^="weapon-row-"]',
    )) {
      const label = row.dataset.testid ?? 'Headings';
      const bounds = row.getBoundingClientRect();
      if (!bounds.width || !bounds.height) errors.push(`${label}: missing row`);
      if (stacked) {
        const name = row.querySelector(
          '[data-testid^="weapon-name-"], [role="columnheader"]:first-child',
        );
        const readings = row.querySelectorAll(
          '[role="cell"], [data-ammo-low], [role="columnheader"]:not(:first-child)',
        );
        if (
          !name ||
          [...readings].some(
            (el) =>
              el.getBoundingClientRect().top <
              name.getBoundingClientRect().bottom - 0.5,
          )
        )
          errors.push(
            `${label}: full name must be above location, ammo and stats`,
          );
      }
      if (row.dataset.testid) {
        columns.add(Math.round(bounds.left));
        if (bounds.top < bottom) errors.push(`${label}: overlapping mounts`);
        bottom = bounds.bottom;
        for (const field of ['name', 'location', 'heat', 'damage', 'range']) {
          const cells = row.querySelectorAll(
            `[data-testid^="weapon-${field}-"]`,
          );
          if (cells.length !== 1 || !cells[0].textContent?.trim()) {
            errors.push(`${label}: missing or duplicate ${field}`);
          } else if (hiddenInk(cells[0])) {
            errors.push(`${label}: unexpected ${field} visibility`);
          }
        }
        const ammo = row.querySelector('[data-ammo-low]');
        if (ammo && hiddenInk(ammo)) {
          errors.push(`${label}: unexpected ammunition visibility`);
        }
        for (const warning of row.querySelectorAll(
          '[data-testid^="weapon-jammed-"], [data-testid^="weapon-destroyed-"]',
        )) {
          if (hiddenInk(warning)) errors.push(`${label}: missing warning`);
        }
      } else if (hiddenInk(row) || [...row.children].some(hiddenInk)) {
        errors.push('Unexpected weapon heading visibility');
      }
      const fragments: { parent: Element; rect: DOMRect }[] = [];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (!node.textContent?.trim() || hiddenInk(parent)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (!rect.width) continue;
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)
            errors.push(`${label}: ${node.textContent} outside row`);
          for (const other of fragments) {
            if (parent.contains(other.parent) || other.parent.contains(parent))
              continue;
            const b = other.rect;
            if (Math.min(b.bottom, rect.bottom) - Math.max(b.top, rect.top) < 2)
              continue;
            const gap = Math.max(b.left - rect.right, rect.left - b.right);
            if (gap < 6)
              errors.push(
                `${label}: ${other.parent.textContent} and ${parent.textContent} only ${gap.toFixed(1)}px apart`,
              );
          }
          fragments.push({ parent, rect });
        }
      }
    }
    if (columns.size !== 1)
      errors.push(`Unexpected mount columns: ${columns.size}`);
    return errors;
  });
  expect
    .soft(problems, 'Weapon names, locations, stats and headings')
    .toEqual([]);
}
