import { renderHook } from '@testing-library/react';

import { useBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

const exit = jest.fn(async () => {});
let element: Element | null = null;

beforeEach(() => {
  exit.mockClear();
  element = null;
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => element,
  });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exit,
  });
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: async () => {
      element = document.documentElement;
    },
  });
});

/** Enters full screen on the battle at `path`, then closes the battle there. */
async function close(id: string, path: string): Promise<void> {
  window.history.pushState({}, '', `/gameplay/games/${id}`);
  const battle = renderHook(() => useBattleFullscreen(id));
  await battle.result.current.toggle();
  window.history.pushState({}, '', path);
  battle.unmount();
}

it('keeps full screen while the sandbox battle loads again', async () => {
  await close('sandbox', '/gameplay/games/sandbox');
  expect(exit).not.toHaveBeenCalled();
});

it('gives the reloaded sandbox battle the full screen to leave', async () => {
  element = document.documentElement;
  window.history.pushState({}, '', '/gameplay/games/sandbox');
  const next = renderHook(() => useBattleFullscreen('sandbox'));
  window.history.pushState({}, '', '/gameplay');
  next.unmount();
  expect(exit).toHaveBeenCalledTimes(1);
});

it.each([
  ['sandbox', '/gameplay/sandbox'],
  ['other', '/gameplay/games/other'],
])('leaves full screen with the %s battle at %s', async (id, path) => {
  await close(id, path);
  expect(exit).toHaveBeenCalledTimes(1);
});

it('takes over no full screen that another battle did not start', () => {
  element = document.documentElement;
  window.history.pushState({}, '', '/gameplay/games/other');
  const battle = renderHook(() => useBattleFullscreen('other'));
  window.history.pushState({}, '', '/gameplay');
  battle.unmount();
  expect(exit).not.toHaveBeenCalled();
});
