import { expect, type Locator } from '@playwright/test';

/** Check the ink, since a weapon name can paint outside its own flex box. */
export async function expectReadableWeapons(panel: Locator): Promise<void> {
  const section = panel.getByTestId('weapons-section');
  await expect(section.getByTestId(/^weapon-row-/).first()).toBeVisible();
  const problems = await section.evaluate(async (root) => {
    await document.fonts.ready;
    const errors: string[] = [];
    for (const row of root.querySelectorAll<HTMLElement>(
      '[data-weapon-headings], [data-testid^="weapon-row-"]',
    )) {
      if (!row.getClientRects().length) continue;
      const label = row.dataset.testid ?? 'Headings';
      if (row.dataset.testid) {
        for (const field of ['name', 'location', 'heat', 'damage', 'range']) {
          const visible = Array.from(
            row.querySelectorAll(`[data-testid^="weapon-${field}-"]`),
          ).filter((el) => el.getBoundingClientRect().width > 0);
          if (visible.length !== 1)
            errors.push(`${label}: missing or duplicate ${field}`);
        }
      }
      const bounds = row.getBoundingClientRect();
      const fragments: { parent: Element; rect: DOMRect }[] = [];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (!node.textContent?.trim() || parent.closest('.sr-only')) continue;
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
    return errors;
  });
  expect
    .soft(problems, 'Weapon names, locations, stats and headings')
    .toEqual([]);
}
