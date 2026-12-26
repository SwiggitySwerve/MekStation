/**
 * The browser tab of a game on a friend's computer. A browser allows a new tab
 * only for a few seconds after a click, and a host needs longer to compare the
 * words. So the click opens the tab, and the host's answer sends it to the game.
 */

/** The game tabs this page opened and when they last got an address, by battle. */
const opened = new Map<string, { readonly tab: Window; sentAt: number }>();

const OPEN_GAME = 'mekstation:open-game';
const ANSWER_MS = 1500;
/** A page that got its address this recently may still be loading. */
const LOADING_MS = 10_000;

/**
 * Posts from an empty frame that is gone before the message arrives. A message
 * names the window it came from, and the game's page, another computer's, must
 * not get hold of this one. False when a policy forbids the frame its script.
 */
function postUnnamed(
  ...message: [tab: Window, data: unknown, origin: string, port: MessagePort]
): boolean {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  try {
    const page = frame.contentWindow as unknown as {
      document: Document;
      post(...args: typeof message): void;
    };
    const script = page.document.createElement('script');
    script.text =
      'function post(tab, data, origin, port) { tab.postMessage(data, origin, [port]); }';
    page.document.body.append(script);
    page.post(...message);
    return true;
  } catch {
    return false;
  } finally {
    frame.remove();
  }
}

/**
 * Asks the tab that got this game to open its new address, and resolves to
 * whether the game stays in that tab. Only a page of that same door hears it.
 * Nobody answers when the tab shows something else or is still loading, or when
 * the host has an older MekStation.
 */
function reuse(matchId: string, url: string): Promise<boolean> {
  const game = opened.get(matchId);
  if (!game || game.tab.closed) return Promise.resolve(false);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      clearTimeout(timer);
      game.sentAt = Date.now();
      resolve(true);
    };
    const loading = Date.now() - game.sentAt < LOADING_MS;
    const timer = setTimeout(
      () => resolve(loading && !game.tab.closed),
      ANSWER_MS,
    );
    const data = { type: OPEN_GAME, url };
    if (postUnnamed(game.tab, data, new URL(url).origin, port2)) return;
    clearTimeout(timer);
    resolve(false);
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
      opened.set(matchId, { tab: free, sentAt: Date.now() });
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
