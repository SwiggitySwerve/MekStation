import { expect, type Locator } from '@playwright/test';

/** Check the ink, since a weapon name can paint outside its own flex box. */
export async function expectReadableWeapons(
  panel: Locator,
  layout?: 'summary' | 'stats',
) {
  const section = panel.getByTestId('weapons-section');
  await expect(section.getByTestId(/^weapon-row-/).first()).toBeVisible();
  await expect(section.getByRole('columnheader')).toHaveCount(5);
  const { problems, summary } = await section.evaluate(async (root) => {
    await document.fonts.ready;
    const errors: string[] = [];
    const table = root.querySelector('[role="table"]')!;
    const summary =
      getComputedStyle(table).getPropertyValue('--weapon-columns').trim() ===
      '2';
    const hiddenInk = (node: Element) => {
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
    for (const row of root.querySelectorAll<HTMLElement>(
      '[data-weapon-headings], [data-testid^="weapon-row-"]',
    )) {
      if (!row.getClientRects().length) continue;
      const label = row.dataset.testid ?? 'Headings';
      if (row.dataset.testid) {
        columns.add(Math.round(row.getBoundingClientRect().left));
        for (const field of ['name', 'location', 'heat', 'damage', 'range']) {
          const cells = row.querySelectorAll(
            `[data-testid^="weapon-${field}-"]`,
          );
          if (
            cells.length !== 1 ||
            !cells[0].textContent?.trim() ||
            !cells[0].checkVisibility()
          ) {
            errors.push(`${label}: missing or duplicate ${field}`);
          } else if (
            hiddenInk(cells[0]) !==
            (summary && ['heat', 'damage'].includes(field))
          ) {
            errors.push(`${label}: unexpected ${field} visibility`);
          }
        }
        const ammo = row.querySelector('[data-ammo-low]');
        if (
          ammo &&
          (!ammo.checkVisibility() ||
            hiddenInk(ammo) !==
              (summary && ammo.getAttribute('data-ammo-low') === 'false'))
        ) {
          errors.push(`${label}: unexpected ammunition visibility`);
        }
        for (const warning of row.querySelectorAll(
          '[data-testid^="weapon-jammed-"], [data-testid^="weapon-destroyed-"]',
        )) {
          if (!warning.checkVisibility() || hiddenInk(warning))
            errors.push(`${label}: missing warning`);
        }
      } else if (hiddenInk(row) !== summary) {
        errors.push('Unexpected weapon heading visibility');
      }
      const bounds = row.getBoundingClientRect();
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
    if (columns.size !== (summary ? 2 : 1))
      errors.push(`Unexpected mount columns: ${columns.size}`);
    return { problems: errors, summary };
  });
  if (layout) expect(summary).toBe(layout === 'summary');
  expect
    .soft(problems, 'Weapon names, locations, stats and headings')
    .toEqual([]);
  return summary;
}
