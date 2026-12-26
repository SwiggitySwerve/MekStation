import { expect, type Page } from '@playwright/test';

import { goFirst, pass } from './helpers/gmTwoPlayerMatchFlow';
import { battleAdvance, battlePhase } from './helpers/sharedBattle';

// One DOM read avoids waiting for a control the previous order just removed.
// Count the available orders, since a downed pilot may skip an activation.
export async function nextOrder(players: Page[], ordersOnly = false) {
  for (const page of players) {
    const order = pass(page);
    for (const action of ordersOnly
      ? [order]
      : [goFirst(page), order, battleAdvance(page)]) {
      if (
        await action
          .filter({ visible: true })
          .evaluateAll(
            (nodes) => nodes.length === 1 && nodes[0].matches(':enabled'),
          )
      )
        return { actor: page, action, choosing: action === order };
    }
  }
  const phone = players[2];
  const orders = phone.getByTestId('compact-orders');
  if (
    (await orders.isVisible()) &&
    !(await phone.getByTestId('compact-panel').isVisible())
  )
    await orders.tap();
  else await new Promise((r) => setTimeout(r, 250));
}

// The sender can show the decision while another seat still offers Roll.
// A roll keeps the same phase, so require a positive acknowledgement on
// every surface before scanning any of them for the winner's choice.
export async function waitForTurnUpdate(
  players: Page[],
  phase: string,
  label: string,
) {
  await Promise.all(
    players.map(async (page) => {
      if (label.includes('Roll Initiative')) {
        await expect(
          page.getByRole('region', { name: 'Initiative order' }),
        ).toBeVisible({ timeout: 15000 });
      } else {
        await expect(battlePhase(page)).not.toContainText(
          phase.split('\n')[0],
          { timeout: 15000 },
        );
      }
    }),
  );
}
