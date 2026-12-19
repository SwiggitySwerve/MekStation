/**
 * Browser fullscreen belongs to the match. Entering it can resize the window
 * enough to replace the compact or desktop menu that requested it.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export interface IBattleFullscreen {
  readonly supported: boolean;
  readonly active: boolean;
  readonly toggle: () => Promise<void>;
  readonly exit: () => Promise<void>;
}

function canFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  return (
    document.fullscreenEnabled === true &&
    typeof document.documentElement.requestFullscreen === 'function'
  );
}

function isDocumentFullscreen(): boolean {
  return typeof document !== 'undefined' && document.fullscreenElement != null;
}

/** Leaves fullscreen if active; never rejects. */
async function exitFullscreenQuietly(): Promise<void> {
  if (
    !isDocumentFullscreen() ||
    typeof document.exitFullscreen !== 'function'
  ) {
    return;
  }
  try {
    await document.exitFullscreen();
  } catch {
    // The browser may already be leaving fullscreen; the exit still proceeds.
  }
}

export function useBattleFullscreen(
  sessionId: string | null,
): IBattleFullscreen {
  const [supported, setSupported] = useState(false);
  const [active, setActive] = useState(false);
  const owner = useRef<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    setSupported(canFullscreen());
    const sync = (): void => {
      setActive(isDocumentFullscreen());
      if (document.fullscreenElement !== document.documentElement)
        owner.current = null;
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (owner.current !== sessionId) return;
      owner.current = null;
      if (document.fullscreenElement === document.documentElement)
        void exitFullscreenQuietly();
    };
  }, [sessionId]);

  const toggle = useCallback(async () => {
    if (!sessionId) return;
    if (isDocumentFullscreen()) {
      await document.exitFullscreen();
      return;
    }
    // Start the request within the click gesture, before any await.
    owner.current = sessionId;
    try {
      await document.documentElement.requestFullscreen({
        navigationUI: 'hide',
      });
      // A page change can release this battle before the browser grants its
      // request. Only undo our late grant, never another element's fullscreen.
      if (
        owner.current === null &&
        document.fullscreenElement === document.documentElement
      ) {
        await exitFullscreenQuietly();
      }
    } catch (error) {
      if (owner.current === sessionId && !isDocumentFullscreen())
        owner.current = null;
      throw error;
    }
  }, [sessionId]);

  return { supported, active, toggle, exit: exitFullscreenQuietly };
}
