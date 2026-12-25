interface SessionRouter {
  push: (href: string) => Promise<boolean> | boolean | void;
}

interface GameSessionNavigationOptions {
  readonly spectator?: boolean;
}

export function resolveSpectatorRouteMode(
  spectator: string | readonly string[] | undefined,
  asPath: string,
): boolean {
  const queryValue = Array.isArray(spectator) ? spectator[0] : spectator;
  if (queryValue !== undefined) {
    return queryValue === '1';
  }

  return (
    new URLSearchParams(asPath.split('?')[1] ?? '').get('spectator') === '1'
  );
}

export function gameSessionHref(
  sessionId: string,
  options: GameSessionNavigationOptions = {},
): string {
  const href = `/gameplay/games/${encodeURIComponent(sessionId)}`;
  return options.spectator ? `${href}?spectator=1` : href;
}

async function readScript(file: string): Promise<string> {
  return (await fetch(`/_next/${file}`)).text();
}

/**
 * Brings the battle page's files into the browser's cache before the route
 * change, which has only seconds before it becomes a full page load. Next's
 * own prefetch stops at the file its build manifest names. Turbopack makes
 * that file a list of the page's real files, so those are fetched here.
 */
export async function prefetchGameSession(
  sessionId: string,
  router: { prefetch: (href: string) => Promise<void> },
  options: GameSessionNavigationOptions = {},
): Promise<void> {
  await router.prefetch(gameSessionHref(sessionId, options));
  const { __BUILD_MANIFEST: manifest } = window as {
    __BUILD_MANIFEST?: Record<string, readonly string[] | undefined>;
  };
  const named = manifest?.['/gameplay/games/[id]'] ?? [];
  const lists = (await Promise.all(named.map(readScript))).filter((text) =>
    text.startsWith('__turbopack_load_page_chunks__('),
  );
  const files = lists.flatMap(
    (text) => text.match(/static\/chunks\/[^"]+\.js/g) ?? [],
  );
  await Promise.all(files.map(readScript));
}

export function navigateToGameSession(
  sessionId: string,
  router?: SessionRouter,
  options: GameSessionNavigationOptions = {},
): ReturnType<SessionRouter['push']> {
  const href = gameSessionHref(sessionId, options);

  if (router) {
    return router.push(href);
  }

  if (typeof window === 'undefined') {
    return;
  }

  if (`${window.location.pathname}${window.location.search}` === href) {
    return;
  }

  window.location.assign(href);
}
