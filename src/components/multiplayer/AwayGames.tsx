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
import { KindSign, LOG_KINDS } from '@/components/ui/LogKind';
import { parseDoorAddress } from '@/lib/multiplayer/doorAddress';
import {
  DEVICE_APPROVAL_UNCONFIRMED,
  DEVICE_TRY_LATER,
  GUEST_LIST_FULL,
  DEVICE_WAIT_MS,
} from '@/lib/multiplayer/homeDoorDevices';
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
const joinTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});
type Entry = IAwayGame | 'different' | 'draft' | null;

/** Keep newest first within each group, with playable games ahead of history. */
const PRIORITY: Record<AwayGameState, number> = {
  following: 0,
  'needs-code': 1,
  away: 2,
  finished: 3,
};

const invitation = 'Ask the host for a new Home Network code.';
const status: Record<AwayGameState, React.ReactElement> = {
  following: (
    <p className="text-text-theme-secondary">
      <LogSign icon="network" word="Home Network." title="Home Network" /> Host
      responded for this saved game.
    </p>
  ),
  'needs-code': (
    <Notice
      tone="warning"
      title="Invitation Needed"
      className="[&_p]:text-text-theme-primary [&_p]:text-base"
    >
      <span className="text-balance">{invitation}</span>
    </Notice>
  ),
  away: (
    <Notice tone="info" title="Waiting for the Host">
      Your friend’s computer isn’t answering. Trying again automatically.
    </Notice>
  ),
  finished: (
    <p className="text-text-theme-secondary">
      <LogSign icon="check-circle" word="Finished." title="Finished" /> The
      battle is in your Replay Library.
    </p>
  ),
};

/** Distinguish only matching returns in this list. A host can reuse a name and address. */
function seatLabel(
  game: IAwayGame,
  games: readonly IAwayGame[],
): { label: string; order?: string } | null {
  const peers = games.filter(
    (other) =>
      other.state !== 'finished' &&
      other.displayName === game.displayName &&
      other.address === game.address,
  );
  if (peers.length < 2 || !peers.includes(game)) return null;
  const kind = LOG_KINDS[game.kind].word;
  const sameKind = peers.filter((other) => other.kind === game.kind);
  if (sameKind.length === 1) return { label: kind };
  if (sameKind.length === 2) {
    const other = sameKind[0] === game ? sameKind[1] : sameKind[0];
    const here = Date.parse(game.joinedAt);
    const there = Date.parse(other.joinedAt);
    if (
      Number.isFinite(here - there) &&
      joinTime.format(here) !== joinTime.format(there)
    )
      return {
        label: `${kind} ${here > there ? 2 : 1}`,
        order: here > there ? 'Joined Later' : 'Joined Earlier',
      };
  }
  return {
    label: `${kind} ${sameKind.indexOf(game) + 1} of ${sameKind.length}`,
  };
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
  onJoined?: () => void,
  signal?: AbortSignal,
): Promise<void> {
  if (expected !== undefined && expected !== matchId)
    throw new Error(DIFFERENT_GAME);
  const { url } = await ask<{ url: string }>({ matchId }, signal);
  if (signal?.aborted) return;
  window.open(url, '_blank', 'noopener');
  onJoined?.();
}

interface IAwayGamesProps {
  readonly onJoined?: () => void;
  readonly onHasReturn?: (hasReturn: boolean) => void;
  readonly onJoiningChange?: (joining: boolean) => void;
  readonly secondary?: boolean;
}

export function AwayGames({
  onJoined,
  onHasReturn,
  onJoiningChange,
  secondary,
}: IAwayGamesProps): React.ReactElement {
  const [games, setGames] = useState<readonly IAwayGame[]>([]);
  const askButton = useRef<HTMLButtonElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const addressField = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // A list refresh can remove the selected seat while its invitation is open.
  const [entry, setEntry] = useState<Entry>(null);
  const selected = typeof entry === 'object' ? entry : null;
  const active = games.filter((game) => game.state !== 'finished').length;
  const hasReturn = active > 0;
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
  const [retried, setRetried] = useState(false);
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

  // Only a new admission moves the hub. Reopening a saved seat stays put.
  const joinGame = useCallback(
    (game: IAwayGame, signal?: AbortSignal) =>
      openGame(game.matchId, typed.returnMatchId, onJoined, signal),
    [typed.returnMatchId, onJoined],
  );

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
      await joinGame(result.game);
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
      setError(DEVICE_APPROVAL_UNCONFIRMED);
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
        await joinGame(reply.game, signal);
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
            : DEVICE_APPROVAL_UNCONFIRMED,
        );
      }
    }

    timer = setTimeout(() => void check(), CHECK_MS);
    return () => {
      clearTimeout(timeout);
      clearTimeout(timer);
      controller.abort();
    };
  }, [waiting, refresh, joinGame]);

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
      setRetried(false);
      setEntry(game);
    }
  }

  const field = (key: 'address' | 'code' | 'name') => ({
    variant: 'compact' as const,
    value: form[key],
    required: true,
    autoComplete: 'off',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      if (!entry) setEntry('draft');
      setForm({ ...typed, [key]: event.target.value });
    },
  });

  const formError = games.some((game) => game.matchId === returning)
    ? null
    : error;
  const listed = games.find((game) => game.matchId === selected?.matchId);
  const mismatch = selected && formError === DIFFERENT_GAME;
  const warning = retried ? 'Still a Different Game' : 'Check the Game';
  const advice = form.code.trim()
    ? 'Change the code only if the host gives you another.'
    : canAsk
      ? 'Ask again without a code or use the current Home Network code.'
      : 'Enter the current Home Network code.';
  const retryAsk = canAsk && mismatch && !form.code.trim();
  const requestProblem =
    formError === DEVICE_APPROVAL_UNCONFIRMED ||
    formError === DEVICE_TRY_LATER ||
    formError === GUEST_LIST_FULL;
  const codeFirst = Boolean(formError && !mismatch && !requestProblem);
  const source = selected
    ? 'Check the address under Home Network on the host’s screen.'
    : 'Find the address and code under Home Network on your friend’s computer.';
  const explainRequest = !formError && !lacksPassword;
  const progress = retried ? 'Retrying…' : 'Joining…';
  const joinLabel = selected
    ? `${mismatch ? 'Retry' : 'Join Game'} as ${form.name.trim() || selected.displayName}`
    : 'Join Game';
  const result = formError
    ? 'home-error home-source home-result'
    : 'home-result';
  const multiple = active > 1;
  const folded = hasReturn && !entry && !formError;
  const fresh =
    entry === 'different' ? 'Join With Another Invitation' : undefined;
  const title = selected ? `Return as ${selected.displayName}` : fresh;
  const savedFirst = hasReturn && !title && !waiting && !formError;
  const formTitle =
    title ?? (savedFirst && !folded ? 'Another Invitation' : undefined);
  const checkName = fresh && 'Check your name.';
  const ready = form.address.trim() && form.name.trim() && form.code.trim();
  const required = form.address.trim()
    ? `A code is required for ${joinLabel}.`
    : `Address and code are required for ${joinLabel}.`;
  // Keep the local room code secondary while a guest asks or waits here.
  const joining = Boolean(canAsk || ready || waiting);
  useEffect(() => {
    onJoiningChange?.(joining);
  }, [joining, onJoiningChange]);
  const homePrimary = !secondary && (hasReturn || joining);
  const askPrimary =
    homePrimary &&
    (requestProblem || !hasReturn || multiple || Boolean(title)) &&
    !codeFirst &&
    !form.code.trim();
  const joinPrimary =
    homePrimary &&
    Boolean(ready) &&
    (!mismatch || listed?.state === 'needs-code');

  useEffect(() => {
    if (!entry || entry === 'draft') return;
    const field = entry === 'different' ? addressField : codeField;
    field.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, [entry]);

  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && (requestProblem || codeFirst)) {
      const retry = requestProblem ? askButton : codeField;
      retry.current?.focus({ preventScroll: true });
    }
    wasWaiting.current = Boolean(waiting);
    if (waiting || formError)
      panel.current?.scrollIntoView?.({ block: 'start' });
  }, [waiting, formError, requestProblem, codeFirst]);

  function switchGame(): void {
    setError(null);
    setForm({ address: '', code: '' });
    setPassword('');
    setRetried(false);
    setEntry('different');
  }

  // A refreshed game may be playable again. Keep its live status and action.
  const current = listed ?? selected;
  const editing = current?.state === 'needs-code' ? current : null;
  const others = games.filter((game) => game.matchId !== editing?.matchId);
  const listId = useId();
  const primary = savedFirst && !multiple && !secondary && !joinPrimary;
  function savedGame(game: IAwayGame, index?: number): React.ReactElement {
    const id = `${listId}-${index ?? 'selected'}`;
    const inForm = game === editing;
    const sameGame = returning === game.matchId;
    const { state, savedBattles, displayName: name } = game;
    const joined = new Date(game.joinedAt);
    const Row = inForm ? 'div' : 'li';
    const open = state === 'following';
    const action = open ? 'Open the Game' : 'Enter Code';
    const seat = open ? 'as' : 'for';
    const label = multiple || title ? `${action} ${seat} ${name}` : action;
    const distinction = seatLabel(game, games);
    const actionable = !inForm && (open || state === 'needs-code');
    const compact = title && !distinction && actionable;
    const actionButton = actionable && (
      <Button
        className="scroll-mb-24"
        type="button"
        variant={primary ? 'primary' : 'secondary'}
        fullWidth
        disabled={busy}
        aria-describedby={compact ? `${id}-status ${id}` : id}
        onClick={() => returnTo(game)}
      >
        {busy && sameGame ? 'Opening…' : label}
      </Button>
    );
    return (
      <Row
        key={game.matchId}
        data-testid={`away-game-${game.matchId}`}
        className={inForm ? 'space-y-1' : 'space-y-2 py-2 first:pt-0 last:pb-0'}
      >
        <Notice tone="warning">{sameGame && error}</Notice>
        {compact && (
          <div id={`${id}-status`} className="text-amber-400">
            {open ? status.following : invitation}
          </div>
        )}
        {compact && actionButton}
        <div id={id} className="space-y-1">
          {!inForm && !compact && (
            <h3 className="text-text-theme-primary text-base font-semibold">
              {state === 'finished' ? 'Played' : title ? 'Saved' : 'Return'} as{' '}
              {name}
            </h3>
          )}
          <p className={savedFirst && !multiple ? 'text-base' : undefined}>
            <KindSign kind={game.kind} />{' '}
            {distinction && (
              <strong className="text-text-theme-primary mr-2">
                {distinction.label}
              </strong>
            )}
            Host at {game.address}
          </p>
          {(multiple || inForm) && Number.isFinite(joined.getTime()) && (
            <time className="block" dateTime={game.joinedAt}>
              <span>{distinction?.order ?? 'Joined'}</span>{' '}
              {joinTime.format(joined)}
            </time>
          )}
          {!inForm && !compact && status[state]}
        </div>
        {state !== 'finished' && savedBattles > 0 && (
          <p>
            {savedBattles} {savedBattles === 1 ? 'battle is' : 'battles are'} in
            your Replay Library.
          </p>
        )}
        {game.notice && <p>{game.notice}</p>}
        {game.campaignKeptAt && (
          <Link
            prefetch={false}
            href={`/multiplayer/joined/${encodeURIComponent(game.matchId)}`}
            className={buttonClasses('secondary') + ' w-full'}
            aria-describedby={id}
          >
            Read the Campaign
          </Link>
        )}
        {!compact && actionButton}
      </Row>
    );
  }

  const saved = others.length > 0 && (
    <>
      {!savedFirst && hasReturn && (
        <h3 className="border-border-theme-subtle text-text-theme-primary mt-2 border-t pt-2 text-base font-semibold">
          Saved Games
        </h3>
      )}
      <ul
        className="divide-border-theme-subtle mt-2 mb-3 divide-y"
        aria-label="Games You Joined"
      >
        {others.map(savedGame)}
      </ul>
      {games[0]?.state === 'following' && (
        <p>A copy of each battle is kept here once it is over.</p>
      )}
    </>
  );

  const otherInvitation = (
    <Button
      type="button"
      variant="ghost"
      className="mt-2 scroll-mb-24"
      fullWidth
      disabled={busy}
      onClick={switchGame}
    >
      Join a Different Game by Invitation
    </Button>
  );

  const request = canAsk && (
    <>
      {asksPassword && (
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
      <Button
        type="button"
        fullWidth
        ref={askButton}
        variant={askPrimary ? 'primary' : 'secondary'}
        disabled={busy}
        aria-describedby={formError ? 'home-error home-source' : 'home-source'}
        onClick={() => {
          setRetried(Boolean(mismatch));
          void run(requestSeat);
        }}
      >
        {retryAsk ? joinLabel : 'Ask to Join'}
      </Button>
    </>
  );

  return (
    <div
      data-testid="away-games"
      className="text-text-theme-secondary text-sm [overflow-wrap:anywhere]"
    >
      {savedFirst && saved}
      <div
        hidden={folded}
        ref={panel}
        className="scroll-mt-16 space-y-2 md:scroll-mt-24"
      >
        {formTitle && (
          <h3 className="text-text-theme-primary text-lg font-semibold">
            {formTitle}
          </h3>
        )}
        {editing && savedGame(editing)}
        {formError && (
          <Notice tone="warning" title={mismatch ? warning : undefined}>
            <div id="home-error">
              <span>{formError}</span>
              {mismatch && !listed && (
                <p>
                  This game is no longer listed. Retry keeps the selected game.
                </p>
              )}
            </div>
          </Notice>
        )}
        {waiting ? (
          <div className="space-y-3">
            <div role="status" className="text-text-theme-primary space-y-2">
              <h3 className="text-base font-semibold">
                Waiting for the Host · {form.name.trim()}
              </h3>
              <div>
                <span className="text-text-theme-secondary">Check Word</span>
                <strong
                  className="text-accent block text-3xl"
                  data-testid="away-check-word"
                >
                  {waiting.word}
                </strong>
              </div>
              <p>
                Read this word to the host. It must match on both screens before
                they press Allow.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setWaiting(null)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <>
            <p id="home-source">
              {mismatch && <strong>Retry when the host confirms. </strong>}
              {mismatch ? advice : source}
              {explainRequest &&
                (canAsk
                  ? ' Ask to join without a code.'
                  : ' Enter the address and your name to see Ask to Join.')}
            </p>
            <form
              className="space-y-2"
              aria-label={formTitle}
              onSubmit={(event) => {
                event.preventDefault();
                setRetried(Boolean(mismatch));
                void run(async () => {
                  setPassword('');
                  const { game } = await ask<{ game: IAwayGame }>(form);
                  await joinGame(game);
                  setForm({ address: form.address, name: form.name, code: '' });
                  setEntry(null);
                });
              }}
            >
              <Input
                ref={addressField}
                label="Address"
                aria-describedby="home-source"
                placeholder="Example: 192.168.1.20:3816"
                maxLength={60}
                {...field('address')}
              />
              <Input
                label="Your Name"
                description={checkName}
                maxLength={DISPLAY_NAME_MAX_LENGTH}
                {...field('name')}
              />
              {!codeFirst && request}
              <fieldset className="min-w-0 [&_label]:sr-only">
                <legend className="text-text-theme-primary mb-1 font-medium">
                  {mismatch && !retryAsk ? 'Retry With Code' : 'Join With Code'}
                </legend>
                <div
                  className={
                    title
                      ? 'space-y-2'
                      : 'grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2'
                  }
                >
                  <Input
                    ref={codeField}
                    label="Code"
                    aria-describedby={
                      formError
                        ? 'home-error home-source home-code'
                        : 'home-source home-code'
                    }
                    placeholder="ABCD EFGH"
                    maxLength={16}
                    {...field('code')}
                  />
                  <Button
                    type="submit"
                    variant={joinPrimary ? 'primary' : 'secondary'}
                    aria-describedby={result}
                    fullWidth
                    disabled={busy}
                  >
                    {busy && !returning
                      ? progress
                      : retryAsk
                        ? 'Join With a Code'
                        : joinLabel}
                  </Button>
                </div>
                <span id="home-code" className="sr-only">
                  Invitation Code
                </span>
              </fieldset>
              {codeFirst && request}
              {form.returnMatchId && otherInvitation}
              <p id="home-result" className="text-text-theme-secondary text-sm">
                {(title || canAsk) &&
                  !requestProblem &&
                  !retryAsk &&
                  !ready &&
                  (form.name.trim()
                    ? required
                    : 'All fields are required.')}{' '}
                The game opens in your browser.
                {games[0]?.state !== 'following' &&
                  ' A copy of each battle stays here.'}
              </p>
            </form>
          </>
        )}
      </div>
      {folded && otherInvitation}
      {!savedFirst && saved}
    </div>
  );
}
