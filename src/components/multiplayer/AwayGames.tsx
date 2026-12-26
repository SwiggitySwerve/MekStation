/**
 * Joining a game on a friend's computer at home from this MekStation: the
 * address and code they read out, and the games joined so far. The game opens
 * in the browser, on the friend's computer; this one keeps a copy of every
 * battle and puts it in the Replay Library.
 */
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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
  DEVICE_DECLINED,
  DEVICE_TRY_LATER,
  GUEST_LIST_FULL,
  INVITATION_CODE_HELP,
  DEVICE_WAIT_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { BATTLE_STARTED, DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
import {
  DISPLAY_NAME_MAX_LENGTH,
  playName,
} from '@/services/vault/identityLimits';
import {
  ensureNoPassword,
  useIdentitySelector,
} from '@/stores/useIdentityStore';

import { gameIsOpen, openGameTab, type IGameTab } from './gameTab';

const URL_PATH = '/api/multiplayer/away-games';
const REFRESH_MS = 5000;
const CHECK_MS = 2000;
const SHOWN = 5;
/** A short local join time. The year appears only when it is not this one. */
function minuteText(joined: Date, seconds = false): string {
  return joined.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds && { second: '2-digit' }),
    ...(joined.getFullYear() !== new Date().getFullYear() && {
      year: 'numeric',
    }),
  });
}
type Entry = IAwayGame | 'different' | 'draft' | null;

/** Keep newest first within each group, with playable games ahead of history. */
const PRIORITY: Record<AwayGameState, number> = {
  following: 0,
  'needs-code': 1,
  away: 2,
  finished: 3,
};

const invitation = 'Ask the host for a new invitation code.';
const status: Record<AwayGameState, React.ReactElement> = {
  following: (
    <p className="text-text-theme-secondary">
      <LogSign icon="network" word="Home Network." title="Home Network" />{' '}
      <span>Host responded.</span> You may need approval again.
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

/** The join time, with seconds only where another listed game reads the same. */
function joinTime(game: IAwayGame, games: readonly IAwayGame[]): string {
  const text = (one: IAwayGame) => minuteText(new Date(one.joinedAt));
  return minuteText(
    new Date(game.joinedAt),
    games.some(
      (other) => other.matchId !== game.matchId && text(other) === text(game),
    ),
  );
}

/** Distinguish only matching returns in this list. A host can reuse a name and address. */
function seatLabel(
  game: IAwayGame,
  games: readonly IAwayGame[],
): { label: string; order?: string } | null {
  const peers = games.filter(
    (other) =>
      other.state !== 'finished' && other.displayName === game.displayName,
  );
  if (peers.length < 2 || !peers.includes(game)) return null;
  const kind = LOG_KINDS[game.kind].word;
  const sameKind = peers.filter((other) => other.kind === game.kind);
  if (sameKind.length === 1) return { label: kind };
  if (sameKind.length === 2) {
    const other = sameKind[0] === game ? sameKind[1] : sameKind[0];
    const [here, there] = [game, other].map(({ joinedAt }) =>
      Math.floor(Date.parse(joinedAt) / 1000),
    );
    if (Number.isFinite(here - there) && here !== there)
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

const TAB_NOT_OPENED =
  'Your browser did not open a tab for the game. Open it here.';
const GAME_IS_OPEN =
  'This game is already open in another tab. Go to that tab, or close it to open the game again.';

interface IAwayGamesProps {
  readonly onJoined?: () => void;
  readonly onHasReturn?: (hasReturn: boolean) => void;
  readonly onJoiningChange?: (joining: boolean) => void;
  readonly onWaitingChange?: (waiting: boolean) => void;
  readonly secondary?: boolean;
}

export function AwayGames({
  onJoined,
  onHasReturn,
  onJoiningChange,
  onWaitingChange,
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
  // After a check word the host may already have reserved a place. Only
  // another Ask can collect it here. Keep this choice across failed retries.
  const [requestOnly, setRequestOnly] = useState(false);
  // The tab a click opened, until it goes to its game or is not needed.
  const [tab, setTab] = useState<IGameTab | null>(null);
  useEffect(() => {
    if (!tab) return;
    window.addEventListener('pagehide', tab.close);
    return () => {
      window.removeEventListener('pagehide', tab.close);
      tab.close();
    };
  }, [tab]);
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

  /**
   * Opens the game's tab in this click, runs one request for it, then shows
   * the problem or the new list.
   */
  async function run(
    request: (tab: IGameTab) => Promise<void>,
    matchId: string | null = null,
  ): Promise<void> {
    const opening = openGameTab();
    setTab(opening);
    setReturning(matchId);
    setBusy(true);
    setError(null);
    try {
      await request(opening);
    } catch (reason) {
      setTab(null);
      setError(reason instanceof Error ? reason.message : 'That did not work.');
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  const openGame = useCallback(
    async (
      matchId: string,
      opening: IGameTab,
      signal?: AbortSignal,
      onReady?: () => void,
    ): Promise<void> => {
      const { url } = await ask<{ url: string }>({ matchId }, signal);
      if (signal?.aborted) return;
      onReady?.();
      if (!opening.go(matchId, url)) {
        setReturning(matchId);
        setError(TAB_NOT_OPENED);
      }
      setTab(null);
    },
    [],
  );

  // Only a new admission moves the hub. Reopening a saved seat stays put.
  const joinGame = useCallback(
    async (
      game: IAwayGame,
      opening: IGameTab,
      signal?: AbortSignal,
    ): Promise<void> => {
      if (typed.returnMatchId && typed.returnMatchId !== game.matchId)
        throw new Error(DIFFERENT_GAME);
      await openGame(game.matchId, opening, signal, () => {
        setWaiting(null);
        setRequestOnly(false);
        setEntry(null);
        setForm((draft) => ({ ...draft, code: '', returnMatchId: undefined }));
        // Its row says so when the tab does not open.
        setGames((list) => [
          game,
          ...list.filter((other) => other.matchId !== game.matchId),
        ]);
        onJoined?.();
      });
    },
    [typed.returnMatchId, onJoined, openGame],
  );

  async function requestSeat(opening: IGameTab): Promise<void> {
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
      await joinGame(result.game, opening);
    } else {
      setRequestOnly(true);
      setWaiting(result);
    }
  }

  useEffect(() => {
    if (!waiting || !tab) return;
    const { requestId } = waiting;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = setTimeout(() => {
      controller.abort();
      setWaiting(null);
      setTab(null);
      setError(DEVICE_APPROVAL_UNCONFIRMED);
    }, DEVICE_WAIT_MS);

    async function check(opening: IGameTab): Promise<void> {
      try {
        const reply = await ask<AwayAdmission>(
          { action: 'check', requestId },
          signal,
        );
        if (signal.aborted) return;
        if (!('game' in reply)) {
          timer = setTimeout(() => void check(opening), CHECK_MS);
          return;
        }
        await joinGame(reply.game, opening, signal);
        void refresh();
      } catch (reason) {
        if (signal.aborted) return;
        setWaiting(null);
        setTab(null);
        setError(
          reason instanceof Error
            ? reason.message
            : DEVICE_APPROVAL_UNCONFIRMED,
        );
      }
    }

    timer = setTimeout(() => void check(tab), CHECK_MS);
    return () => {
      clearTimeout(timeout);
      clearTimeout(timer);
      controller.abort();
    };
  }, [waiting, tab, refresh, joinGame]);

  function returnTo(game: IAwayGame): void {
    setWaiting(null);
    setPassword('');
    if (game.state === 'following') {
      if (gameIsOpen(game.matchId)) {
        setReturning(game.matchId);
        setError(GAME_IS_OPEN);
        return;
      }
      void run((opening) => openGame(game.matchId, opening), game.matchId);
    } else if (game.state === 'needs-code') {
      setRequestOnly(false);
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
      if (error === BATTLE_STARTED && key !== 'name') setError(null);
      setForm({ ...typed, [key]: event.target.value });
    },
  });

  const formError = games.some((game) => game.matchId === returning)
    ? null
    : error;
  const listed = games.find((game) => game.matchId === selected?.matchId);
  const mismatch = selected && formError === DIFFERENT_GAME;
  const wrongSeat =
    mismatch && listed ? seatLabel(listed, games)?.label : undefined;
  // The host sees neither the guest's battle numbers nor the earlier advice.
  const chosenAt = selected && new Date(selected.joinedAt);
  const problem =
    mismatch && retried && chosenAt && Number.isFinite(chosenAt.getTime())
      ? `Ask the host to open the ${selected.kind} you joined ${joinTime(selected, games)}.`
      : requestOnly
        ? formError?.replace(INVITATION_CODE_HELP, '').trim()
        : formError;
  const warning = retried ? 'Still a Different Game' : 'Check the Game';
  const advice = requestOnly
    ? 'Ask again when the host has opened the game you chose.'
    : form.code.trim()
      ? 'Change the code only if the host gives you another.'
      : canAsk
        ? 'Ask again without a code or use the current invitation code.'
        : 'Enter the current invitation code.';
  const retryAsk = canAsk && mismatch && !form.code.trim();
  const started = formError === BATTLE_STARTED;
  const requestProblem =
    requestOnly ||
    started ||
    formError === DEVICE_APPROVAL_UNCONFIRMED ||
    formError === DEVICE_DECLINED ||
    formError === DEVICE_TRY_LATER ||
    formError === GUEST_LIST_FULL;
  const codeFirst = Boolean(formError && !mismatch && !requestProblem);
  // With an address to ask at, the notice and the link below say the rest.
  const source = requestOnly
    ? canAsk
      ? ''
      : 'Check the address and your name to ask again.'
    : started
      ? canAsk
        ? 'Choose Ask to Join so the host can move your seat here.'
        : 'Open the host’s game page in a browser and request a seat move.'
      : selected
        ? 'Check the address under Home Network on the host’s screen.'
        : 'The address and code are under the host’s Home Network.';
  const explainRequest = !requestOnly && !formError && !lacksPassword;
  const progress = retried ? 'Retrying…' : 'Joining…';
  const retryCode = !requestOnly && mismatch && !retryAsk;
  const joinLabel = retryCode ? 'Retry With Code' : 'Join With Code';
  const instructions = mismatch
    ? 'home-error home-source home-confirm'
    : formError
      ? 'home-error home-source'
      : 'home-source';
  const multiple = active > 1;
  const folded = hasReturn && !entry && !formError;
  const fresh =
    entry !== 'different'
      ? undefined
      : requestOnly
        ? 'Ask Again'
        : 'New Invitation';
  const title = selected ? `Return as ${selected.displayName}` : fresh;
  const savedFirst = hasReturn && !title && !waiting && !formError;
  const formTitle =
    title ?? (savedFirst && !folded ? 'New Invitation' : undefined);
  const checkName =
    fresh && typed.name === undefined ? 'Check your name.' : undefined;
  const ready = form.address.trim() && form.name.trim() && form.code.trim();
  const required = form.address.trim()
    ? 'An invitation code is required.'
    : 'Address and code are required.';
  // Keep the local room code secondary while a guest asks or waits here.
  const joining = !folded && Boolean(canAsk || ready || waiting);
  useEffect(() => {
    onJoiningChange?.(joining);
  }, [joining, onJoiningChange]);
  const homePrimary = !secondary && (hasReturn || joining);
  // Enter Code leads with the code until a try fails.
  const enteringCode = Boolean(selected && !formError && !requestOnly);
  const askPrimary =
    canAsk &&
    !enteringCode &&
    homePrimary &&
    (requestProblem || !hasReturn || multiple || Boolean(title)) &&
    !codeFirst &&
    (started || !form.code.trim());
  const joinPrimary =
    !started &&
    homePrimary &&
    Boolean(ready || enteringCode) &&
    (!mismatch || listed?.state === 'needs-code');

  useEffect(() => {
    if (!entry || entry === 'draft') return;
    const field = entry === 'different' ? addressField : codeField;
    field.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, [entry]);

  useEffect(() => {
    onWaitingChange?.(Boolean(waiting));
  }, [waiting, onWaitingChange]);

  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && (requestProblem || codeFirst)) {
      const retry = requestProblem ? askButton : codeField;
      retry.current?.focus({ preventScroll: true });
    }
    wasWaiting.current = Boolean(waiting);
    if (!waiting && !formError) return;
    // The hub moves this section when a request starts or ends.
    const frame = requestAnimationFrame(() => {
      panel.current?.scrollIntoView?.({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [waiting, formError, requestProblem, codeFirst]);

  function switchGame(): void {
    setRequestOnly(false);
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
  // Said once: below the saved games, or with the form when there are none.
  const copyBelowSaved = hasReturn && others.length > 0;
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
    const distinction = seatLabel(game, games);
    const action = open
      ? `Open as ${name}`
      : multiple || title
        ? `Enter Code for ${name}`
        : 'Enter Code';
    const label = distinction ? `${action} · ${distinction.label}` : action;
    const actionable = !inForm && (open || state === 'needs-code');
    const details =
      title && state === 'needs-code' ? (
        <p className="text-amber-400">{invitation}</p>
      ) : (
        status[state]
      );
    const kind = LOG_KINDS[game.kind].word;
    const saved = state === 'finished' ? 'Played' : title ? 'Saved' : 'Return';
    const battle = distinction?.label ?? (title && kind);
    const heading = `${battle ? `${battle} · ` : ''}${saved} as ${name}`;
    const time = Number.isFinite(joined.getTime()) && (
      <time dateTime={game.joinedAt}>
        {distinction?.order ? '' : 'Joined '}
        {joinTime(game, games)}
      </time>
    );
    return (
      <Row
        key={game.matchId}
        data-testid={`away-game-${game.matchId}`}
        className={inForm ? 'space-y-1' : 'space-y-2 py-2 first:pt-0 last:pb-0'}
      >
        <Notice tone="warning">{sameGame && error}</Notice>
        <div id={id} className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            {inForm ? (
              distinction && (
                <strong className="text-text-theme-primary">
                  {distinction.label}
                </strong>
              )
            ) : (
              <h3 className="text-text-theme-primary text-base font-semibold">
                {heading}
              </h3>
            )}
            {distinction?.order && <span>{distinction.order}</span>}
          </div>
          <div
            className={`flex flex-wrap gap-x-2 ${savedFirst && !multiple ? 'text-base' : ''}`}
          >
            <p>
              <KindSign kind={game.kind} word="" title={kind} /> Host at{' '}
              {game.address}
            </p>
            {time}
          </div>
          {!inForm && details}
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
        {actionable && (
          <Button
            className="scroll-mb-24"
            type="button"
            variant={
              primary || (sameGame && error === TAB_NOT_OPENED)
                ? 'primary'
                : 'secondary'
            }
            fullWidth
            disabled={busy}
            aria-describedby={id}
            onClick={() => returnTo(game)}
          >
            {busy && sameGame ? 'Opening…' : label}
          </Button>
        )}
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
      {copyBelowSaved && (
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

  const guidance = (mismatch || source) && (
    <p id="home-source">
      {mismatch ? advice : source}
      {explainRequest &&
        (canAsk
          ? ' Ask to join without a code.'
          : ' To ask, enter the address and your name.')}
    </p>
  );
  const retryCondition = (
    <strong id="home-confirm" className="text-text-theme-primary block">
      Retry when the host confirms.
    </strong>
  );
  const request = !lacksPassword && (
    <>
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
      {retryAsk && retryCondition}
      <Button
        type="button"
        fullWidth
        ref={askButton}
        variant={askPrimary ? 'primary' : 'secondary'}
        disabled={busy || !canAsk}
        aria-describedby={instructions}
        onClick={() => {
          setRetried(Boolean(mismatch));
          void run(requestSeat);
        }}
      >
        {retryAsk && selected
          ? `Retry as ${form.name.trim() || selected.displayName}`
          : 'Ask to Join'}
      </Button>
    </>
  );

  // The game's tab covers this page while the host decides, so it says it too.
  const waitingText = waiting && (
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
        Read the word to the host. It must match on both screens before they
        press Allow.
      </p>
    </div>
  );

  return (
    <div
      data-testid="away-games"
      className="text-text-theme-secondary text-sm [overflow-wrap:anywhere]"
    >
      {tab?.body &&
        createPortal(
          <main className="text-text-theme-secondary mx-auto max-w-lg space-y-3 p-4">
            {waitingText ?? (
              <h3 className="text-text-theme-primary text-base font-semibold">
                Opening the Game…
              </h3>
            )}
            <p>The game opens in this tab. Leave it open.</p>
          </main>,
          tab.body,
        )}
      {savedFirst && saved}
      <div
        hidden={folded}
        ref={panel}
        className="scroll-mt-16 space-y-2 md:scroll-mt-24"
      >
        {!waiting && formTitle && (
          <h3 className="text-text-theme-primary text-base font-semibold">
            {formTitle}
          </h3>
        )}
        {!waiting && editing && savedGame(editing)}
        {formError && (
          <Notice tone="warning" title={mismatch ? warning : undefined}>
            <div id="home-error">
              {wrongSeat && <strong>{wrongSeat}. </strong>}
              <span>{problem}</span>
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
            {waitingText}
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setWaiting(null);
                setTab(null);
              }}
            >
              Cancel Request
            </Button>
            {editing && savedGame(editing)}
          </div>
        ) : (
          <>
            {!requestProblem && !retryCode && guidance}
            <form
              className="space-y-2"
              aria-label={formTitle}
              onSubmit={(event) => {
                event.preventDefault();
                if (requestOnly || started) return;
                setRetried(Boolean(mismatch));
                void run(async (opening) => {
                  setPassword('');
                  const { game } = await ask<{ game: IAwayGame }>(form);
                  await joinGame(game, opening);
                });
              }}
            >
              <div
                className={
                  title || formError
                    ? 'grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2'
                    : 'space-y-2'
                }
              >
                <Input
                  ref={addressField}
                  label="Address"
                  aria-describedby="home-source"
                  placeholder="Example: 192.168.1.20"
                  maxLength={60}
                  {...field('address')}
                />
                <Input
                  label="Your Name"
                  description={checkName}
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  {...field('name')}
                />
              </div>
              {!codeFirst && request}
              {retryCode && guidance}
              {!requestOnly && (
                <div
                  role="group"
                  aria-labelledby="home-join"
                  className={
                    retryCode
                      ? 'space-y-2'
                      : 'grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2'
                  }
                >
                  <Input
                    ref={codeField}
                    label="Invitation Code"
                    aria-describedby={instructions}
                    placeholder="ABCD EFGH"
                    maxLength={16}
                    {...field('code')}
                  />
                  {retryCode && retryCondition}
                  <Button
                    id="home-join"
                    type="submit"
                    variant={joinPrimary ? 'primary' : 'secondary'}
                    aria-describedby={
                      formError ? `${instructions} home-result` : 'home-result'
                    }
                    fullWidth
                    disabled={busy || started}
                  >
                    {busy && !returning ? progress : joinLabel}
                  </Button>
                </div>
              )}
              {codeFirst && request}
              {requestProblem && guidance}
              {(requestOnly || form.returnMatchId) && otherInvitation}
              <p id="home-result" className="text-text-theme-secondary text-sm">
                {(title || canAsk) &&
                  !requestProblem &&
                  !retryAsk &&
                  !ready && (
                    <span className="sr-only">
                      {form.name.trim() ? required : 'All fields are required.'}
                    </span>
                  )}{' '}
                The game opens in a new tab.
                {!copyBelowSaved && ' A copy of each battle stays here.'}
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
