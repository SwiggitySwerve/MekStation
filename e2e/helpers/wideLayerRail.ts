import { expect, type Page } from '@playwright/test';

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
export async function expectWideLayerRail(
  page: Page,
  menuId?: string,
): Promise<void> {
  await expect
    .poll(
      () =>
        page.getByTestId('hex-map-container').evaluate((root, menuId) => {
          const rail = root.querySelector(
            '[data-testid="overlay-toggles"][data-map-fit-inset]',
          );
          const menu = document.querySelector('[data-testid="' + menuId + '"]');
          if (!rail || (menuId && !menu)) return ['missing rail or menu'];
          const map = root.getBoundingClientRect();
          const box = rail.getBoundingClientRect();
          const gap =
            box.top - (menu?.getBoundingClientRect().bottom ?? map.top + 56);
          const errors: string[] = [];
          const buttons = [...rail.querySelectorAll('button')];
          if (buttons.length < 5) errors.push('missing layer toggles');
          if (
            Math.abs(box.left - map.left - 12) > 1 ||
            box.width > 48 ||
            gap < 4 ||
            gap > 24
          )
            errors.push(
              'rail at ' +
                [box.left - map.left, box.top - map.top, box.width, gap].join(
                  ',',
                ),
            );
          let bottom = box.top;
          for (const button of buttons) {
            const r = button.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            if (
              r.width < 44 ||
              r.height < 44 ||
              r.top < bottom ||
              r.bottom > map.bottom ||
              Math.abs(r.left + r.width / 2 - box.left - box.width / 2) > 1 ||
              !button.contains(hit)
            )
              errors.push('inaccessible ' + button.getAttribute('data-testid'));
            bottom = r.bottom;
          }
          for (const node of root.querySelectorAll(
            '[data-map-fit-inset], [data-testid="tabletop-mech-base"], [data-testid="tabletop-label"] rect, [data-reachable="true"]',
          )) {
            if (node.contains(rail) || rail.contains(node)) continue;
            const r = node.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const center = node.hasAttribute('data-reachable');
            const dx = center ? r.width / 2 : 0;
            const dy = center ? r.height / 2 : 0;
            if (
              r.left + dx < box.right &&
              r.right - dx > box.left &&
              r.top + dy < box.bottom &&
              r.bottom - dy > box.top
            )
              errors.push(
                'covers ' +
                  (node.getAttribute('data-testid') ??
                    node.parentElement?.getAttribute('data-testid') ??
                    node.tagName),
              );
          }
          return errors;
        }, menuId),
      {
        message:
          'Map layers form a clear, clickable left rail below the battle menu',
      },
    )
    .toEqual([]);
}
