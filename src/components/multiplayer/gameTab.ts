/**
 * The browser tab of a game on a friend's computer. A browser allows a new tab
 * only for a few seconds after a click, and a host needs longer to compare the
 * words. So the click opens the tab, and the host's answer sends it to the game.
 */

/** The game tabs this page opened, by battle. A reload forgets them. */
const opened = new Map<string, Window>();

const OPEN_GAME = 'mekstation:open-game';
const ANSWER_MS = 1500;

/**
 * Asks the tab that got this game to open its new address, and resolves to
 * whether it does. Only a page of that same door hears it. Nobody answers when
 * the tab shows something else or the host has an older MekStation.
 */
function reuse(matchId: string, url: string): Promise<boolean> {
  const tab = opened.get(matchId);
  if (!tab || tab.closed) return Promise.resolve(false);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve(false), ANSWER_MS);
    port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    tab.postMessage({ type: OPEN_GAME, url }, new URL(url).origin, [port2]);
  });
}

/**
 * The game's side of `reuse`. The address must be this door's own entry, which
 * any page can open in a new tab anyway; its pass is checked there.
 */
export function onOpenGame(open: (url: string) => void): () => void {
  const listen = ({ data, ports }: MessageEvent): void => {
    if (data?.type !== OPEN_GAME || !URL.canParse(data.url)) return;
    const { origin, pathname } = new URL(data.url);
    if (origin !== window.location.origin || pathname !== '/door/enter') return;
    ports[0]?.postMessage(true);
    open(data.url);
  };
  window.addEventListener('message', listen);
  return () => window.removeEventListener('message', listen);
}

export interface IGameTab {
  /** Where this page can write until the game opens. */
  readonly body: HTMLElement | null;
  /** Sends the game to the tab it already has, else to this one, if any. */
  go(matchId: string, url: string): Promise<'opened' | 'reused' | 'no-tab'>;
  /** Closes a tab that has not gone to its game. */
  close(): void;
}

/** Call this directly in the click: the browser refuses it a few seconds later. */
export function openGameTab(): IGameTab {
  // The desktop app's own blank window is only for printing. The app hands an
  // address to the system's browser instead, which no click has to allow.
  if (window.electronAPI)
    return {
      body: null,
      async go(_matchId, url) {
        window.open(url, '_blank', 'noopener');
        return 'opened';
      },
      close: () => undefined,
    };

  let tab = window.open('', '_blank');
  // The player may have opened another site in it. Firefox would replace it.
  const unused = (): Window | null => {
    try {
      return tab?.location.href === 'about:blank' ? tab : null;
    } catch {
      return null;
    }
  };
  if (tab) {
    // The game's page is another computer's. It gets no way back to this one.
    tab.opener = null;
    dress(tab.document);
  }
  return {
    body: tab?.document.body ?? null,
    async go(matchId, url) {
      if (await reuse(matchId, url)) return 'reused';
      const free = unused();
      if (!free || free.closed) return 'no-tab';
      free.location.replace(url);
      opened.set(matchId, free);
      tab = null;
      return 'opened';
    },
    close() {
      unused()?.close();
      tab = null;
    },
  };
}

/** Gives the blank page this app's title, colours and typeface. */
function dress(page: Document): void {
  page.title = 'MekStation';
  page.documentElement.lang = document.documentElement.lang;
  page.documentElement.className = document.documentElement.className;
  page.body.className = document.body.className;
  for (const style of document.head.querySelectorAll(
    'link[rel="stylesheet"], style',
  ))
    page.head.append(page.importNode(style, true));
}
