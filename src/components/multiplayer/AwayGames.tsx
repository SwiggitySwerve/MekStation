/**
 * Joining a game on a friend's computer at home from this MekStation: the
 * address and code they read out, and the games joined so far. The game opens
 * in the browser, on the friend's computer; this one keeps a copy of every
 * battle and puts it in the Replay Library.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import type { AwayGameState, IAwayGame } from '@/lib/multiplayer/awayGame';

import { Button, buttonClasses, Input, Notice } from '@/components/ui';
import { type AppIconName } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import {
  DISPLAY_NAME_MAX_LENGTH,
  playName,
} from '@/services/vault/identityLimits';
import { useIdentitySelector } from '@/stores/useIdentityStore';

const URL_PATH = '/api/multiplayer/away-games';
const REFRESH_MS = 5000;
const SHOWN = 5;

/** The states one word says are drawn as an icon before the sentence. */
const STATE_SIGNS: Partial<
  Record<AwayGameState, { icon: AppIconName; word: string }>
> = {
  following: { icon: 'network', word: 'Connected.' },
  finished: { icon: 'check-circle', word: 'Finished.' },
};

const STATE_TEXT: Readonly<Record<AwayGameState, string>> = {
  following: 'A copy of each battle is kept here once it is over.',
  away: 'Your friend’s computer does not answer. It is asked again by itself.',
  'needs-code': 'Your friend opened the game again. Join with the new code.',
  finished: 'The battle is in your Replay Library.',
};

/** What this game says about itself; a campaign counts its saved battles. */
function GameState({ game }: { readonly game: IAwayGame }): React.ReactElement {
  const { state, savedBattles } = game;
  const sign = STATE_SIGNS[state];
  const saved =
    state !== 'finished' && savedBattles > 0
      ? ` ${savedBattles} ${savedBattles === 1 ? 'battle is' : 'battles are'} in your Replay Library.`
      : '';
  return (
    <p className="text-text-theme-secondary">
      {sign && <LogSign {...sign} title={sign.word} />}
      {sign && ' '}
      {STATE_TEXT[state] + saved}
    </p>
  );
}

async function ask<T>(body?: object): Promise<T> {
  const res = await fetch(URL_PATH, {
    cache: 'no-store',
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

export function AwayGames(): React.ReactElement {
  const [games, setGames] = useState<readonly IAwayGame[]>([]);
  const deviceName = useIdentitySelector(
    (state) => state.publicIdentity?.displayName ?? state.suggestedName ?? '',
  );
  // The name follows the device's until the player types another one.
  const [typed, setForm] = useState<{
    readonly address: string;
    readonly code: string;
    readonly name?: string;
  }>({ address: '', code: '' });
  const form = { name: playName(deviceName), ...typed };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setGames((await ask<{ games: readonly IAwayGame[] }>()).games);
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
  async function run(request: () => Promise<void>): Promise<void> {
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

  async function openGame(matchId: string): Promise<void> {
    const { url } = await ask<{ url: string }>({ matchId });
    window.open(url, '_blank', 'noopener');
  }

  const field = (key: keyof typeof form) => ({
    variant: 'compact' as const,
    value: form[key],
    required: true,
    autoComplete: 'off',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...typed, [key]: event.target.value }),
  });

  return (
    <div data-testid="away-games">
      <p id="home-source" className="text-text-theme-secondary mb-4 text-sm">
        Use the address and code from Home Network on your friend’s computer.
      </p>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const { game } = await ask<{ game: IAwayGame }>(form);
            setForm({ ...typed, code: '' });
            await openGame(game.matchId);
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
          The game opens in your browser. A copy of each battle stays here.
        </p>
        <Button
          type="submit"
          aria-describedby="home-result"
          fullWidth
          disabled={busy}
        >
          {busy ? 'Joining…' : 'Join Game'}
        </Button>
      </form>
      <Notice tone="warning" className="mt-3">
        {error}
      </Notice>
      {games.length > 0 && (
        <ul className="mt-4 text-sm" aria-label="Games You Joined">
          {games.slice(0, SHOWN).map((game) => (
            <li
              key={game.matchId}
              className="border-border-theme-subtle flex flex-wrap items-center justify-between gap-2 border-t py-3"
            >
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-text-theme-primary">
                  <KindSign
                    kind={game.kind === 'campaign' ? 'campaign' : 'battle'}
                  />{' '}
                  at {game.address} as {game.displayName}
                </p>
                <GameState game={game} />
                {game.notice && (
                  <p className="text-text-theme-secondary">{game.notice}</p>
                )}
              </div>
              {game.campaignKeptAt && (
                <Link
                  prefetch={false}
                  href={`/multiplayer/joined/${encodeURIComponent(game.matchId)}`}
                  className={buttonClasses('ghost')}
                >
                  Read the Campaign
                </Link>
              )}
              {game.state === 'following' && (
                <Button
                  disabled={busy}
                  onClick={() => void run(() => openGame(game.matchId))}
                >
                  Open the Game
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
