/** Earlier versions saved the state of the side trays per battle. Nothing reads it any more. */
import { render } from '@testing-library/react';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const session = H.createDemoSession();
const key = `tactical-shell:${session.id}`;
const saved = JSON.stringify({
  leftTrayCollapsed: false,
  rightTrayPinned: true,
  bottomDockActiveTab: 'weapons',
});

/** The parts on the screen, in order, and all its words. */
function drawn(): readonly unknown[] {
  const { container, unmount } = render(
    <H.GameplayLayout
      session={session}
      interactiveSession={H.createInteractiveSessionStub(session)}
      selectedUnitId={null}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn
      unitWeapons={H.createDemoWeapons()}
      maxArmor={H.createDemoMaxArmor()}
      maxStructure={H.createDemoMaxStructure()}
      pilotNames={H.createDemoPilotNames()}
      heatSinks={H.createDemoHeatSinks()}
      unitSpas={H.createDemoUnitSpas()}
      playerSide={H.GameSide.Player}
    />,
  );
  const parts = [...container.querySelectorAll('[data-testid]')].map((part) =>
    part.getAttribute('data-testid'),
  );
  const screen = [parts, container.textContent];
  unmount();
  return screen;
}

it('ignores a tray state saved by an earlier version', () => {
  const fresh = drawn();
  sessionStorage.setItem(key, saved);

  expect(drawn()).toEqual(fresh);
  expect(sessionStorage.getItem(key)).toBe(saved);
});
