/**
 * The browser tab of a game on a friend's computer. A browser allows a new tab
 * only for a few seconds after a click, and a host needs longer to compare the
 * words. So the click opens the tab, and the host's answer sends it to the game.
 */

/** The game tabs this page opened, by battle. A reload forgets them. */
const opened = new Map<string, Window>();

/** Whether the tab that got this game is still there. */
export function gameIsOpen(matchId: string): boolean {
  return opened.get(matchId)?.closed === false;
}

export interface IGameTab {
  /** Where this page can write until the game opens. */
  readonly body: HTMLElement | null;
  /** Sends the tab to its game; false when there is no tab to send. */
  go(matchId: string, url: string): boolean;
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
      go(_matchId, url) {
        window.open(url, '_blank', 'noopener');
        return true;
      },
      close: () => undefined,
    };

  let tab = window.open('', '_blank');
  if (tab) {
    // The game's page is another computer's. It gets no way back to this one.
    tab.opener = null;
    dress(tab.document);
  }
  return {
    body: tab?.document.body ?? null,
    go(matchId, url) {
      if (!tab || tab.closed) return false;
      try {
        tab.location.replace(url);
      } catch {
        return false; // The player went elsewhere in it.
      }
      opened.set(matchId, tab);
      tab = null;
      return true;
    },
    close() {
      tab?.close();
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
