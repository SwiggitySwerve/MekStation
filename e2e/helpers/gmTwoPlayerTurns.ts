/**
 * Turn drivers for a live 1v1 on the networked surface (turn sequence v4).
 *
 * Every step clicks a real, enabled control and returns or waits on what
 * the server mirrored back. Nothing sleeps: each wait is a bounded poll on
 * rendered state, and a control is never clicked again until the state it
 * changes has visibly moved, so a slow broadcast cannot turn into a stale
 * second intent.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */

import { expect, type Locator, type Page } from '@playwright/test';

import { battleAdvance, declineActivation as pass } from './sharedBattle';

const STEP_TIMEOUT = 15_000;
/** Far above any pack's roster; a loop that reaches it is stuck, not slow. */
const MAX_PASSES = 32;

/** The initiative winner's "Go first" choice. */
export const goFirst = (page: Page): Locator =>
  page.getByRole('button', { name: 'Go first', exact: true });

/** The initiative winner's defer choice. */
export const defer = (page: Page): Locator =>
  page.getByRole('button', { name: 'Let the enemy go first' });

export { pass };

/** The shared battle's focus chip, which names the active chassis. */
export const focusChip = (page: Page): Locator =>
  page.getByTestId('compact-focus');

/**
 * The active seat's Hold position: the movement lock-in with an empty
 * route. Opens the orders panel only when the lock-in is not already on
 * the board, and fails rather than returning a control that would submit
 * a plotted move instead of a Stationary one.
 */
export async function holdPosition(page: Page): Promise<Locator> {
  const lock = page.getByTestId('movement-lock-in-btn');
  const orders = page.getByTestId('compact-orders');
  await expect(lock.or(orders).filter({ visible: true }).first()).toBeVisible({
    timeout: STEP_TIMEOUT,
  });
  if (!(await lock.isVisible())) await orders.click();
  await expect(lock).toHaveAccessibleName(/^Hold position/, {
    timeout: STEP_TIMEOUT,
  });
  await expect(lock).toBeEnabled();
  return lock;
}

/**
 * One DOM read with no auto-wait. `isEnabled()` waits for a control the
 * phase transition just detached and throws inside a poll instead of
 * answering false.
 */
function enabledOnce(control: Locator): Promise<boolean> {
  return control.evaluateAll(
    (nodes) => nodes.length === 1 && !(nodes[0] as HTMLButtonElement).disabled,
  );
}

/**
 * The single page whose `control` is enabled, polled until one is.
 * Two enabled at once breaks exclusive control and fails immediately.
 */
async function exclusiveSender(
  pages: readonly Page[],
  control: (page: Page) => Locator,
  what: string,
): Promise<Page> {
  const found: { sender?: Page } = {};
  await expect
    .poll(
      async () => {
        const live: Page[] = [];
        for (const page of pages) {
          if (await enabledOnce(control(page))) live.push(page);
        }
        if (live.length > 1) {
          throw new Error(`${live.length} players hold ${what} at once`);
        }
        found.sender = live[0];
        return found.sender !== undefined;
      },
      { timeout: STEP_TIMEOUT, message: `a player holds ${what}` },
    )
    .toBe(true);
  if (!found.sender) throw new Error(`No player holds ${what}`);
  return found.sender;
}

/**
 * Advance the phase from whichever side currently owns the control.
 *
 * Turn ownership (design D4) withholds the advance control from the
 * non-active side, so a spec that always clicked the host would hang
 * half the time. This polls for the enabled control instead of assuming
 * who holds it, clicks it once and does not pass any activation. Server
 * phases enable it on both seats, so the first listed page sends. Returns
 * the page that sent the command so callers can assert sender-only
 * refusals on that connection.
 */
export async function advancePhase(...pages: readonly Page[]): Promise<Page> {
  let activeIndex = -1;
  await expect
    .poll(
      async () => {
        for (let index = 0; index < pages.length; index += 1) {
          const page = pages[index];
          if (!page) continue;
          if (await enabledOnce(battleAdvance(page))) {
            activeIndex = index;
            return true;
          }
        }
        return false;
      },
      { timeout: STEP_TIMEOUT },
    )
    .toBe(true);
  const activePage = pages[activeIndex];
  if (!activePage) throw new Error('No player can advance the phase');
  const control = battleAdvance(activePage);
  await control.click();
  // A lock that asks for inline confirmation sends nothing until the
  // same control, now labelled "Confirm …", is clicked once more.
  // One DOM read: a lock that committed may already have unmounted.
  const confirming = await control.evaluateAll(
    (nodes) => nodes.length === 1 && nodes[0]!.hasAttribute('data-confirming'),
  );
  if (confirming) {
    await expect(control).toHaveAccessibleName(/^Confirm /);
    await control.click();
  }
  return activePage;
}

/** Click the one enabled Pass once and return the page that sent it. */
export async function passActivation(...pages: readonly Page[]): Promise<Page> {
  const sender = await exclusiveSender(pages, pass, 'Pass activation');
  await pass(sender).click();
  return sender;
}

/** Who is acting, as rendered: the page index and actor name, or none. */
async function activation(pages: readonly Page[]): Promise<string | null> {
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]!;
    if (!(await enabledOnce(pass(page)))) continue;
    const name = await pass(page).evaluateAll((nodes) =>
      nodes.length === 1 ? nodes[0]!.getAttribute('title') : null,
    );
    return `${index}:${name ?? ''}`;
  }
  return null;
}

/** The phase lock is offered and no unit is still waiting to act. */
async function lockReady(pages: readonly Page[]): Promise<boolean> {
  let lock = false;
  for (const page of pages) {
    if (await enabledOnce(pass(page))) return false;
    if (await enabledOnce(battleAdvance(page))) {
      lock = true;
    }
  }
  return lock;
}

/**
 * Pass every pending activation in the order the surfaces offer them,
 * then wait until an enabled phase lock is shown and no actor remains.
 *
 * After each click the loop waits for the rendered activation to change
 * (another seat, another unit, or the lock) before it looks again, so a
 * single activation is never passed twice. Limit: consecutive units of
 * one side with the same rendered name look unchanged, and that wait
 * fails loudly at its timeout rather than clicking again.
 */
export async function passActivations(
  ...pages: readonly Page[]
): Promise<void> {
  for (let passes = 0; passes <= MAX_PASSES; passes += 1) {
    const seen: { lock?: boolean } = {};
    await expect
      .poll(
        async () => {
          seen.lock = await lockReady(pages);
          return seen.lock || (await activation(pages)) !== null;
        },
        {
          timeout: STEP_TIMEOUT,
          message: 'an activation to pass or the phase lock',
        },
      )
      .toBe(true);
    if (seen.lock) return;
    const before = await activation(pages);
    // Changed between reads: look again rather than click unidentified.
    if (before === null) continue;
    await passActivation(...pages);
    await expect
      .poll(
        async () => {
          if (await lockReady(pages)) return true;
          const now = await activation(pages);
          return now !== null && now !== before;
        },
        {
          timeout: STEP_TIMEOUT,
          message: `pass of ${before} reached the surface`,
        },
      )
      .toBe(true);
  }
  throw new Error(`More than ${MAX_PASSES} activations without a phase lock`);
}

/**
 * After the roll, find whoever won initiative, checking that exactly one
 * mirror offers the order choice and the other waits.
 */
async function initiativeChoice(host: Page, guest: Page) {
  const offered = (page: Page) => goFirst(page).isVisible();
  await expect
    .poll(
      async () =>
        Promise.all([host, guest].map(offered)).then(
          (states) => states.filter(Boolean).length,
        ),
      { timeout: 20_000, message: 'exactly one initiative choice' },
    )
    .toBe(1);
  const [winner, loser] = (await offered(host)) ? [host, guest] : [guest, host];
  await expect(loser.getByLabel('Initiative order')).toContainText(
    'Enemy choosing the order',
  );
  await expect(defer(loser)).toHaveCount(0);
  await expect(goFirst(loser)).toHaveCount(0);
  await expect(winner.getByLabel('Initiative order')).toContainText(
    'You won initiative',
  );
  return { winner, loser };
}

/**
 * After the caller rolled initiative, have its winner let the other seat
 * act first. Returns the winner and the seat that moves first.
 */
export async function deferToOtherSeat(
  host: Page,
  guest: Page,
): Promise<{ winner: Page; first: Page }> {
  const { winner, loser } = await initiativeChoice(host, guest);
  await expect(defer(winner)).toBeEnabled();
  await defer(winner).click();
  return { winner, first: loser };
}

/**
 * Roll initiative, have the winner put the HOST first, and wait until
 * both surfaces show Movement with the host's Pass enabled.
 */
export async function advanceToMovement(
  host: Page,
  guest: Page,
): Promise<void> {
  await advancePhase(host, guest);
  const { winner } = await initiativeChoice(host, guest);
  const choice = winner === host ? goFirst(host) : defer(guest);
  await expect(choice).toBeEnabled();
  await choice.click();
  await expect(host.getByTestId('phase-name')).toHaveText('Movement', {
    timeout: 20_000,
  });
  await expect(guest.getByTestId('phase-name')).toHaveText('Movement', {
    timeout: 20_000,
  });
  await expect(pass(host)).toBeEnabled({ timeout: 20_000 });
}

/** Resolve the current phase from both mirrors. A new turn also needs an
 * order choice. No subsequent click races the other side's phase change. */
export async function completePhase(host: Page, guest: Page): Promise<void> {
  const phase = host.getByTestId('phase-name');
  const before = await phase.innerText();
  await expect(guest.getByTestId('phase-name')).toHaveText(before);
  if (before === 'Initiative') {
    await advanceToMovement(host, guest);
    return;
  }
  await passActivations(host, guest);
  await advancePhase(host, guest);
  await expect(phase).not.toHaveText(before, { timeout: STEP_TIMEOUT });
  await expect(guest.getByTestId('phase-name')).toHaveText(
    await phase.innerText(),
    {
      timeout: STEP_TIMEOUT,
    },
  );
}

/** Both Heat and End of turn accept either seat's advance. From here two
 * back-to-back commands are legal in either network arrival order. */
export async function advanceToHeat(host: Page, guest: Page): Promise<void> {
  for (const expected of ['Movement', 'Shooting', 'Melee']) {
    await expect(host.getByTestId('phase-name')).toHaveText(expected);
    await completePhase(host, guest);
  }
  await expect(host.getByTestId('phase-name')).toHaveText('Heat');
}
