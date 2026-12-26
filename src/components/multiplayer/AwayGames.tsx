/**
 * Joining a game on a friend's computer at home from this MekStation: the
 * address and code they read out, and the games joined so far. The game opens
 * in the browser, on the friend's computer; this one keeps a copy of every
 * battle and puts it in the Replay Library.
 */
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import type {
  AwayAdmission,
  AwayGameState,
  IAwayGame,
  IWaitingForHost,
} from '@/lib/multiplayer/awayGame';

import { Button, buttonClasses, Input, Notice } from '@/components/ui';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { parseDoorAddress } from '@/lib/multiplayer/doorAddress';
import { DEVICE_WAIT_MS } from '@/lib/multiplayer/homeDoorDevices';
import { DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
import {
  DISPLAY_NAME_MAX_LENGTH,
  playName,
} from '@/services/vault/identityLimits';
import {
  ensureNoPassword,
  useIdentitySelector,
} from '@/stores/useIdentityStore';

const URL_PATH = '/api/multiplayer/away-games';
const REFRESH_MS = 5000;
const CHECK_MS = 2000;
const SHOWN = 5;

/** Keep newest first within each group, with playable games ahead of history. */
const PRIORITY: Record<AwayGameState, number> = {
  following: 0,
  'needs-code': 1,
  away: 2,
  finished: 3,
};

function GameState({
  state,
}: {
  readonly state: AwayGameState;
}): React.ReactElement {
  switch (state) {
    case 'following':
      return (
        <p className="text-text-theme-primary">
          <LogSign
            icon="network"
            word="Connected."
            title="Connected"
            className="text-emerald-400"
          />{' '}
          No code needed.
        </p>
      );
    case 'needs-code':
      return (
        <Notice tone="warning" title="Invitation Needed">
          Ask the host for a new Home Network code for this game. Check the
          address before joining.
        </Notice>
      );
    case 'away':
      return (
        <Notice tone="info" title="Waiting for the Host">
          Your friend’s computer isn’t answering. Trying again automatically.
        </Notice>
      );
    case 'finished':
      return (
        <p className="text-text-theme-secondary">
          <LogSign icon="check-circle" word="Finished." title="Finished" /> The
          battle is in your Replay Library.
        </p>
      );
  }
}

interface ISavedGameProps {
  readonly game: IAwayGame;
  readonly primary: boolean;
  readonly busy: boolean;
  readonly onReturn: () => void;
  readonly opening: boolean;
  readonly error: string | null;
}

function SavedGame({
  game,
  primary,
  busy,
  onReturn,
  opening,
  error,
}: ISavedGameProps): React.ReactElement {
  const description = useId();
  const { state, savedBattles } = game;
  return (
    <li
      data-testid={`away-game-${game.matchId}`}
      className="space-y-2 py-4 [overflow-wrap:anywhere] first:pt-0 last:pb-0"
    >
      <div id={description} className="space-y-1">
        <h3 className="text-text-theme-primary text-base font-semibold">
          {state === 'finished' ? 'Played' : 'Return'} as {game.displayName}
        </h3>
        <p className="text-text-theme-secondary">
          <KindSign kind={game.kind} /> Host at {game.address}
        </p>
        <GameState state={state} />
      </div>
      {state !== 'finished' && savedBattles > 0 && (
        <p className="text-text-theme-secondary">
          {savedBattles} {savedBattles === 1 ? 'battle is' : 'battles are'} in
          your Replay Library.
        </p>
      )}
      {game.notice && (
        <p className="text-text-theme-secondary">{game.notice}</p>
      )}
      {game.campaignKeptAt && (
        <Link
          prefetch={false}
          href={`/multiplayer/joined/${encodeURIComponent(game.matchId)}`}
          className={buttonClasses('secondary') + ' w-full'}
          aria-describedby={description}
        >
          Read the Campaign
        </Link>
      )}
      {(state === 'following' || state === 'needs-code') && (
        <Button
          type="button"
          variant={primary ? 'primary' : 'secondary'}
          fullWidth
          disabled={busy}
          aria-describedby={description}
          onClick={onReturn}
        >
          {opening
            ? 'Opening…'
            : state === 'following'
              ? 'Open the Game'
              : 'Enter Code'}
        </Button>
      )}
      <Notice tone="warning">{error}</Notice>
      {state === 'following' && (
        <p className="text-text-theme-secondary">
          A copy of each battle is kept here once it is over.
        </p>
      )}
    </li>
  );
}

async function ask<T>(body?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch(URL_PATH, {
    cache: 'no-store',
    signal,
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const data = (await res.json()) as T & { readonly error?: string };
  if (!res.ok) throw new Error(data.error ?? 'That did not work.');
  return data;
}

async function openGame(
  matchId: string,
  expected?: string,
  signal?: AbortSignal,
): Promise<void> {
  if (expected !== undefined && expected !== matchId)
    throw new Error(DIFFERENT_GAME);
  const { url } = await ask<{ url: string }>({ matchId }, signal);
  if (!signal?.aborted) window.open(url, '_blank', 'noopener');
}

interface IAwayGamesProps {
  readonly onHasReturn?: (hasReturn: boolean) => void;
  readonly secondary?: boolean;
}

export function AwayGames({
  onHasReturn,
  secondary,
}: IAwayGamesProps): React.ReactElement {
  const [games, setGames] = useState<readonly IAwayGame[]>([]);
  const codeField = useRef<HTMLInputElement>(null);
  const hasReturn = games.some((game) => game.state !== 'finished');
  useEffect(() => {
    onHasReturn?.(hasReturn);
  }, [hasReturn, onHasReturn]);

  const deviceName = useIdentitySelector(
    (state) => state.publicIdentity?.displayName ?? state.suggestedName ?? '',
  );
  // The name follows the device's until the player types another one.
  const [typed, setForm] = useState<{
    readonly address: string;
    readonly code: string;
    readonly name?: string;
    readonly returnMatchId?: string;
  }>({ address: '', code: '' });
  const form = { name: playName(deviceName), ...typed };
  const [returning, setReturning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<IWaitingForHost | null>(null);
  const [password, setPassword] = useState('');
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const hasIdentity = useIdentitySelector((state) => state.hasIdentity);
  const lacksPassword = useIdentitySelector((state) => state.lacksPassword);
  const canAsk =
    !lacksPassword &&
    parseDoorAddress(form.address) !== null &&
    form.name.trim().length > 0 &&
    form.name.trim().length <= DISPLAY_NAME_MAX_LENGTH;
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const { games } = await ask<{ games: readonly IAwayGame[] }>();
      setGames(
        games
          .toSorted((a, b) => PRIORITY[a.state] - PRIORITY[b.state])
          .slice(0, SHOWN),
      );
    } catch {
      // The list is asked for again; joining says what is wrong.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Runs one request, then shows its problem or the new list. */
  async function run(
    request: () => Promise<void>,
    matchId: string | null = null,
  ): Promise<void> {
    setReturning(matchId);
    setBusy(true);
    setError(null);
    try {
      await request();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That did not work.');
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  async function requestSeat(): Promise<void> {
    if (!hasIdentity)
      await ensureNoPassword('Enter your vault password first.');
    setPassword('');
    const result = await ask<AwayAdmission>({
      action: 'ask',
      address: form.address,
      name: form.name,
      returnMatchId: form.returnMatchId,
      password: password || undefined,
    });
    setForm({ ...typed, code: '' });
    if ('game' in result) {
      await openGame(result.game.matchId, form.returnMatchId);
    } else setWaiting(result);
  }

  useEffect(() => {
    if (!waiting) return;
    const { requestId } = waiting;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = setTimeout(() => {
      controller.abort();
      setWaiting(null);
      setError('The request timed out. Ask again or use the code.');
    }, DEVICE_WAIT_MS);

    async function check(): Promise<void> {
      try {
        const reply = await ask<AwayAdmission>(
          { action: 'check', requestId },
          signal,
        );
        if (signal.aborted) return;
        if (!('game' in reply)) {
          timer = setTimeout(() => void check(), CHECK_MS);
          return;
        }
        await openGame(reply.game.matchId, typed.returnMatchId, signal);
        if (!signal.aborted) {
          setWaiting(null);
          void refresh();
        }
      } catch (reason) {
        if (signal.aborted) return;
        setWaiting(null);
        setError(
          reason instanceof Error
            ? reason.message
            : 'Try joining with the code.',
        );
      }
    }

    timer = setTimeout(() => void check(), CHECK_MS);
    return () => {
      clearTimeout(timeout);
      clearTimeout(timer);
      controller.abort();
    };
  }, [waiting, refresh, typed.returnMatchId]);

  function returnTo(game: IAwayGame): void {
    setWaiting(null);
    setPassword('');
    if (game.state === 'following') {
      void run(() => openGame(game.matchId), game.matchId);
    } else if (game.state === 'needs-code') {
      setError(null);
      setForm({
        address: game.address,
        name: game.displayName,
        code: '',
        returnMatchId: game.matchId,
      });
      codeField.current?.focus();
    }
  }

  const field = (key: 'address' | 'code' | 'name') => ({
    variant: 'compact' as const,
    value: form[key],
    required: true,
    autoComplete: 'off',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...typed, [key]: event.target.value }),
  });

  const joinPrimary =
    hasReturn &&
    !secondary &&
    Boolean(form.address.trim() && form.name.trim() && form.code.trim());
  const saved = games.length > 0 && (
    <ul
      className="divide-border-theme-subtle my-4 divide-y text-sm"
      aria-label="Games You Joined"
    >
      {games.map((game, index) => (
        <SavedGame
          key={game.matchId}
          game={game}
          primary={!secondary && !joinPrimary && index === 0}
          busy={busy}
          opening={busy && returning === game.matchId}
          error={returning === game.matchId ? error : null}
          onReturn={() => returnTo(game)}
        />
      ))}
    </ul>
  );

  return (
    <div data-testid="away-games">
      {hasReturn && (
        <>
          {saved}
          <h3 className="border-border-theme-subtle text-text-theme-primary mb-2 border-t pt-4 text-base font-semibold">
            Join a Game
          </h3>
        </>
      )}
      <p id="home-source" className="text-text-theme-secondary mb-4 text-sm">
        Find the address and code under Home Network on your friend’s computer.
        Enter the address to ask to join without a code.
      </p>
      {waiting ? (
        <div className="space-y-3">
          <p role="status" className="text-text-theme-primary text-sm">
            Waiting for the host. Check that both screens show{' '}
            <strong data-testid="away-check-word">{waiting.word}</strong> before
            the host presses Allow.
          </p>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setWaiting(null)}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              setPassword('');
              const { game } = await ask<{ game: IAwayGame }>(form);
              await openGame(game.matchId, form.returnMatchId);
              setForm({ address: form.address, name: form.name, code: '' });
            });
          }}
        >
          <Input
            label="Address"
            aria-describedby="home-source"
            placeholder="Example: 192.168.1.20:3816"
            maxLength={60}
            {...field('address')}
          />
          <div className="grid gap-4 lg:grid-cols-2 lg:gap-3">
            <Input
              ref={codeField}
              label="Code"
              aria-describedby="home-source"
              placeholder="Example: ABCD EFGH"
              maxLength={16}
              {...field('code')}
            />
            <Input
              label="Your Name"
              maxLength={DISPLAY_NAME_MAX_LENGTH}
              {...field('name')}
            />
          </div>
          <p id="home-result" className="text-text-theme-secondary text-sm">
            The game opens in your browser.
            {games[0]?.state !== 'following' &&
              ' A copy of each battle stays here.'}
          </p>
          {canAsk && asksPassword && (
            <Input
              variant="compact"
              type="password"
              autoComplete="current-password"
              label="Device Password"
              description="Your vault password stays on this computer. Joining with a code needs no password."
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
          {canAsk && (
            <Button
              type="button"
              fullWidth
              variant={
                secondary || hasReturn || form.code ? 'secondary' : 'primary'
              }
              disabled={busy}
              aria-describedby="home-result"
              onClick={() => void run(requestSeat)}
            >
              Ask to Join
            </Button>
          )}
          <Button
            type="submit"
            variant={joinPrimary ? 'primary' : 'secondary'}
            aria-describedby="home-result"
            fullWidth
            disabled={busy}
          >
            {busy && !returning ? 'Joining…' : 'Join Game'}
          </Button>
          {form.returnMatchId && (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled={busy}
              onClick={() => {
                setError(null);
                setForm({ address: '', code: '' });
              }}
            >
              Join a Different Game
            </Button>
          )}
        </form>
      )}
      <Notice tone="warning" className="mt-3">
        {!games.some((game) => game.matchId === returning) && error}
      </Notice>
      {!hasReturn && saved}
    </div>
  );
}
