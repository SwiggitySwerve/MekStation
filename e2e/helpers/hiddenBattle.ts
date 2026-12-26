/** Plays a battle with hidden information until an enemy is found. */
import type { Page } from '@playwright/test';

/** The battle as the page holds it. */
export const readHiddenBattle = (page: Page) =>
  page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const { turn, phase, units, fogView } = session!.currentState;
    return {
      turn,
      phase,
      units: Object.keys(units),
      enemies: session!.units.filter(({ side }) => side === 'opponent').length,
      contacts: Object.values(fogView?.contacts ?? {}),
      detail: session!.config.fogDetail,
      all: JSON.stringify(session),
    };
  });

/** One step for the player: a unit goes forward, else the phase goes on. */
export async function playStep(page: Page): Promise<void> {
  const goFirst = page.getByRole('button', { name: 'Go first', exact: true });
  if (await goFirst.isVisible()) return goFirst.click();
  const acted = await page.evaluate(() => {
    const { gameplay } = window.__ZUSTAND_STORES__!;
    const battle = gameplay.getState().interactiveSession!;
    const id = battle.getActiveUnitId();
    const { phase, units } = battle.getState();
    if (phase === 'initiative' || !id || units[id]?.side !== 'player')
      return false;
    const { facing, position } = units[id];
    type Walk = Parameters<typeof battle.applyMovement>[3];
    for (let steps = 5; phase === 'movement' && steps > 0; steps--)
      if (battle.getActiveUnitId() === id)
        battle.applyMovement(
          id,
          { q: position.q, r: position.r - steps },
          facing,
          'walk' as Walk,
        );
    if (battle.getActiveUnitId() === id) battle.passActivation(id);
    gameplay.setState({ session: battle.getSession() });
    return true;
  });
  if (acted) return;
  const goOn = page.getByTestId('sp-advance-phase-button');
  if ((await goOn.isVisible()) && (await goOn.isEnabled()))
    // The phase can go on by itself between the look and the click.
    await goOn.click({ timeout: 2_000 }).catch(() => undefined);
}
