import type { Page } from '@playwright/test';

import { goFirst, pass } from './helpers/gmTwoPlayerMatchFlow';
import { battleAdvance } from './helpers/sharedBattle';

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
