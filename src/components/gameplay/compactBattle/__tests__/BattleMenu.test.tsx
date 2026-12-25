import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  BattleFullscreenButton,
  BattleMenu as Menu,
  type IBattleMenuProps,
} from '../BattleMenu';
import { useBattleFullscreen } from '../useBattleFullscreen';

function BattleMenu(props: Omit<IBattleMenuProps, 'fullscreen'>) {
  const fullscreen = useBattleFullscreen('battle');
  return <Menu fullscreen={fullscreen} {...props} />;
}

function FullscreenButton() {
  const fullscreen = useBattleFullscreen('battle');
  return <BattleFullscreenButton fullscreen={fullscreen} />;
}

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush, ...mockRoute }),
}));
let mockRoute: { pathname?: string; query?: Record<string, string> } = {};

type RequestFullscreen = (options?: FullscreenOptions) => Promise<void>;

interface IFullscreenHarness {
  readonly request: jest.Mock<
    ReturnType<RequestFullscreen>,
    Parameters<RequestFullscreen>
  >;
  readonly exit: jest.Mock<Promise<void>, []>;
  setElement(element: Element | null, notify?: boolean): void;
}

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const originalRequest = document.documentElement.requestFullscreen;
const originalExit = document.exitFullscreen;

function installFullscreen({
  enabled = true,
  reject = false,
}: { enabled?: boolean; reject?: boolean } = {}): IFullscreenHarness {
  let element: Element | null = null;
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    get: () => enabled,
  });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => element,
  });
  const setElement = (next: Element | null, notify = true): void => {
    element = next;
    if (notify) document.dispatchEvent(new Event('fullscreenchange'));
  };
  const request = jest.fn<
    ReturnType<RequestFullscreen>,
    Parameters<RequestFullscreen>
  >(() => {
    if (reject) return Promise.reject(new TypeError('denied'));
    setElement(document.documentElement);
    return Promise.resolve();
  });
  const exit = jest.fn(() => {
    setElement(null);
    return Promise.resolve();
  });
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: request,
  });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exit,
  });
  return { request, exit, setElement };
}

function removeFullscreen(): void {
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    get: () => undefined,
  });
}

afterEach(() => {
  mockPush.mockReset();
  mockRoute = {};
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: originalRequest,
  });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: originalExit,
  });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => null,
  });
});

describe('BattleMenu', () => {
  it('lays out reachable 44px targets in a 240px scrollable column', () => {
    installFullscreen();
    render(<BattleMenu onHelp={jest.fn()} />);

    const menu = screen.getByRole('group', { name: 'Battle menu' });
    expect(menu).toHaveClass('w-60', 'overflow-y-auto', 'max-h-full');
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveClass('min-h-11');
      expect(button).toHaveAttribute('type', 'button');
    }
  });

  it('opens help', () => {
    const onHelp = jest.fn();
    render(<BattleMenu onHelp={onHelp} />);

    fireEvent.click(screen.getByRole('button', { name: 'Help' }));

    expect(onHelp).toHaveBeenCalledTimes(1);
  });

  describe('fullscreen', () => {
    it('is offered only where the document can go fullscreen', () => {
      removeFullscreen();
      render(<FullscreenButton />);

      expect(
        screen.queryByRole('button', { name: /fullscreen/i }),
      ).not.toBeInTheDocument();
    });

    it('is not offered when fullscreen is disabled for the document', () => {
      installFullscreen({ enabled: false });
      render(<FullscreenButton />);

      expect(
        screen.queryByRole('button', { name: /fullscreen/i }),
      ).not.toBeInTheDocument();
    });

    it('enters from the click gesture and exits again', async () => {
      const harness = installFullscreen();
      render(<FullscreenButton />);
      const toggle = screen.getByRole('button', { name: 'Enter fullscreen' });
      expect(toggle).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(toggle);
      // Requested synchronously within the user gesture, on the whole document.
      expect(harness.request).toHaveBeenCalledTimes(1);
      expect(harness.request.mock.contexts[0]).toBe(document.documentElement);
      await act(async () => {});
      const exitToggle = screen.getByRole('button', {
        name: 'Exit fullscreen',
      });
      expect(exitToggle).toHaveAttribute('aria-pressed', 'true');

      await act(async () => {
        fireEvent.click(exitToggle);
      });
      expect(harness.exit).toHaveBeenCalledTimes(1);
      expect(
        screen.getByRole('button', { name: 'Enter fullscreen' }),
      ).toBeInTheDocument();
    });

    it('follows fullscreen changes made outside the menu, such as Escape', () => {
      const harness = installFullscreen();
      render(<FullscreenButton />);

      act(() => harness.setElement(document.documentElement));
      expect(
        screen.getByRole('button', { name: 'Exit fullscreen' }),
      ).toBeInTheDocument();

      act(() => harness.setElement(null));
      expect(
        screen.getByRole('button', { name: 'Enter fullscreen' }),
      ).toBeInTheDocument();
    });

    it('reports a refused request and keeps the battle usable', async () => {
      installFullscreen({ reject: true });
      render(<FullscreenButton />);

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Enter fullscreen' }),
        );
      });

      expect(screen.getByRole('status')).toHaveTextContent(
        'Fullscreen is not available here. The battle still fits this screen.',
      );
      expect(
        screen.getByRole('button', { name: 'Enter fullscreen' }),
      ).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('Back to Games', () => {
    it.each(['rejected', 'cancelled'])(
      'keeps exit usable when routing is %s',
      async (reason) => {
        if (reason === 'rejected')
          mockPush.mockRejectedValueOnce(new Error('offline'));
        else mockPush.mockResolvedValueOnce(false);
        mockPush.mockResolvedValueOnce(true);
        render(<BattleMenu onHelp={jest.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Leave battle' }));
        });
        expect(await screen.findByRole('alert')).toHaveTextContent(
          /could not return to games/i,
        );
        expect(
          screen.getByRole('button', { name: 'Stay in battle' }),
        ).toBeEnabled();
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Leave battle' }));
        });
        expect(mockPush).toHaveBeenCalledTimes(2);
      },
    );
    it('dismisses an unfinished confirmation when the panel closes', () => {
      const { rerender } = render(<BattleMenu onHelp={jest.fn()} open />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));
      rerender(<BattleMenu onHelp={jest.fn()} open={false} />);
      rerender(<BattleMenu onHelp={jest.fn()} open />);
      expect(
        screen.getByRole('button', { name: 'Back to Games' }),
      ).toBeEnabled();
    });
    it('releases fullscreen on unmount only when this battle requested it', async () => {
      const harness = installFullscreen();
      const first = render(<FullscreenButton />);
      act(() => harness.setElement(document.documentElement));
      first.unmount();
      expect(harness.exit).not.toHaveBeenCalled();
      harness.setElement(null);
      const second = render(<FullscreenButton />);
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Enter fullscreen' }),
        );
      });
      second.unmount();
      expect(harness.exit).toHaveBeenCalledTimes(1);
    });
    // The Fullscreen API grants a request later, outside the click. The spec
    // sets fullscreenElement and resolves the promise in one task, then fires
    // fullscreenchange on the next rendering update; both orders are covered.
    it.each([
      ['the promise settles before fullscreenchange', 'promise-first'],
      ['fullscreenchange fires before the promise settles', 'event-first'],
    ])(
      'releases fullscreen granted after this battle left, when %s',
      async (_label, order) => {
        const harness = installFullscreen();
        const pending = deferred();
        harness.request.mockImplementationOnce(() => pending.promise);
        const view = render(<FullscreenButton />);
        fireEvent.click(
          screen.getByRole('button', { name: 'Enter fullscreen' }),
        );
        view.unmount();
        expect(harness.exit).not.toHaveBeenCalled();

        await act(async () => {
          if (order === 'promise-first') {
            harness.setElement(document.documentElement, false);
            pending.resolve();
            await pending.promise;
            document.dispatchEvent(new Event('fullscreenchange'));
          } else {
            harness.setElement(document.documentElement);
            pending.resolve();
            await pending.promise;
          }
        });

        expect(harness.exit).toHaveBeenCalledTimes(1);
        expect(document.fullscreenElement).toBeNull();
      },
    );
    it('leaves unrelated fullscreen alone after a late request is refused', async () => {
      const harness = installFullscreen();
      const pending = deferred();
      harness.request.mockImplementationOnce(() => pending.promise);
      const view = render(<FullscreenButton />);
      fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }));
      view.unmount();

      await act(async () => {
        pending.reject(new TypeError('denied'));
        await pending.promise.catch(() => undefined);
      });
      const video = document.createElement('video');
      document.body.append(video);
      act(() => harness.setElement(video));

      expect(harness.exit).not.toHaveBeenCalled();
      expect(document.fullscreenElement).toBe(video);
      video.remove();
    });
    it('links to the game master tools of the same local battle, and back', () => {
      mockRoute = {
        pathname: '/gameplay/games/[id]',
        query: { id: 'battle-1', campaignId: 'c-1' },
      };
      const view = render(<BattleMenu onHelp={jest.fn()} />);
      expect(
        screen.getByRole('link', { name: 'Game Master Tools' }),
      ).toHaveAttribute(
        'href',
        '/gameplay/games/battle-1?campaignId=c-1&mode=gm',
      );

      mockRoute = {
        pathname: '/gameplay/games/[id]',
        query: { id: 'battle-1', campaignId: 'c-1', gm: '1' },
      };
      view.rerender(<BattleMenu onHelp={jest.fn()} />);
      expect(
        screen.getByRole('link', { name: 'Close Game Master Tools' }),
      ).toHaveAttribute('href', '/gameplay/games/battle-1?campaignId=c-1');
    });

    it.each([
      ['a spectated battle', { id: 'battle-1', spectator: 'true' }],
      ['a battle shared with a peer', { id: 'p2p-ABC234-1' }],
    ])('offers no game master tools in %s', (_name, query) => {
      mockRoute = { pathname: '/gameplay/games/[id]', query };
      render(<BattleMenu onHelp={jest.fn()} />);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('asks for confirmation before leaving and promises nothing is saved', () => {
      render(<BattleMenu onHelp={jest.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));

      expect(mockPush).not.toHaveBeenCalled();
      const confirm = screen.getByRole('group', { name: 'Leave this battle?' });
      expect(confirm).not.toHaveTextContent(/sav/i);
      expect(
        screen.getByRole('button', { name: 'Stay in battle' }),
      ).toHaveFocus();
    });

    it('stays in the battle when the player declines', () => {
      render(<BattleMenu onHelp={jest.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));

      fireEvent.click(screen.getByRole('button', { name: 'Stay in battle' }));

      expect(mockPush).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('group', { name: 'Leave this battle?' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Back to Games' }),
      ).toHaveFocus();
    });

    it('leaves through the router once confirmed, exiting fullscreen first', async () => {
      const harness = installFullscreen();
      render(<BattleMenu onHelp={jest.fn()} />);
      act(() => harness.setElement(document.documentElement));

      fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Leave battle' }));
      });

      expect(harness.exit).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith('/gameplay/games');
    });

    it('still leaves when exiting fullscreen is refused', async () => {
      const harness = installFullscreen();
      harness.exit.mockImplementation(() => Promise.reject(new Error('nope')));
      render(<BattleMenu onHelp={jest.fn()} />);
      act(() => harness.setElement(document.documentElement));

      fireEvent.click(screen.getByRole('button', { name: 'Back to Games' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Leave battle' }));
      });

      expect(mockPush).toHaveBeenCalledWith('/gameplay/games');
    });
  });
});
