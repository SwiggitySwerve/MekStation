/** The home door's state from this computer's server, asked again and again. */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IHomeDoorStatus } from '@/lib/multiplayer/homeDoorStatus';

const URL_PATH = '/api/multiplayer/home-door';
const REFRESH_MS = 2000;

export interface IDoorState {
  readonly addresses: readonly { name: string; address: string }[];
  readonly status: IHomeDoorStatus;
}

export interface IForgetNotice {
  readonly name: string | undefined;
  begin(): (name: string) => void;
}

/** The battle menu can unmount before or after Forget gets its answer. */
export function useForgetNotice(
  matchId: string | undefined,
  waiting: boolean,
): IForgetNotice {
  const [notice, setNotice] = useState<{
    matchId?: string;
    name?: string;
  } | null>(null);
  useEffect(() => {
    // On resume, retire both the notice and any reply still on its way.
    setNotice((current) =>
      waiting && current?.matchId === matchId ? current : null,
    );
  }, [matchId, waiting]);
  return {
    name: notice?.matchId === matchId ? notice?.name : undefined,
    begin(): (name: string) => void {
      const pending = { matchId };
      setNotice(pending);
      return (name: string) => {
        setNotice((current) =>
          current === pending ? { matchId, name } : current,
        );
      };
    },
  };
}

export function useHomeDoor() {
  const [state, setState] = useState<IDoorState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revision = useRef(0);

  /** The answer, or null after an error. Only a request with `init` shows one. */
  const ask = useCallback(
    async <T = unknown>(
      init?: RequestInit,
      path = URL_PATH,
    ): Promise<(IDoorState & Partial<T>) | null> => {
      const startedAt = revision.current;
      try {
        const res = await fetch(path, { cache: 'no-store', ...init });
        const data = (await res.json()) as IDoorState &
          Partial<T> & { error?: string };
        if (!res.ok) {
          if (init) setError(data.error ?? 'That did not work.');
          return null;
        }
        // An old poll must not undo a newer snapshot, especially after Forget.
        if (!init && startedAt !== revision.current) return null;
        revision.current++;
        setState(data);
        if (init) setError(null);
        return data;
      } catch {
        if (init) setError('The server did not answer.');
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    void ask();
    const timer = setInterval(() => void ask(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [ask]);

  return { state, error, ask };
}
