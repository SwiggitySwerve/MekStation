/**
 * One record per player action: from the press until its result is on the
 * screen, divided into parts, with the errors and long blocks on the way.
 *
 * Switch on: `localStorage.setItem('mekstation-timings', 'on')`, then reload.
 * Read: `mekstationTimings.table()` in the browser's console, `.save()` for a
 * file, `.records()` in a test. Each action is also a measure in the browser's
 * own performance tools. Records stay in this tab; nothing is sent anywhere.
 *
 * An action stays open while something is under way: a request, code that
 * loads, a new page, a battle that goes on by itself. Then its result was on
 * the screen at the last frame that brought new content. A frame that only
 * moves or recolours what is there counts while something is under way, so an
 * effect that plays on does not. A battle says when the player can choose
 * again, which ends its actions at once. Elsewhere the page must stay still for
 * a moment, because it can wait for something that has no timing point.
 */
import Router from 'next/router';

import { downloadTextFile } from '@/utils/downloadTextFile';
import { logger } from '@/utils/logger';
import { listenToTiming, type TimingPart } from '@/utils/timing';

import { actionName } from './actionNames';
import { divide, type ActionPart, type ISpan } from './actionParts';
import { readBrowserReports } from './browserReports';

export interface IActionError {
  readonly kind: 'request' | 'broken off' | 'uncaught' | 'rejection';
  /** The kind of address or error. Never its text, which can name a unit. */
  readonly what: string;
}

export interface IActionRecord {
  readonly action: string;
  /** Page the action began on, as its route: ids stay out. */
  readonly page: string;
  /** Epoch milliseconds, to join the records of two screens. */
  readonly at: number;
  readonly ms: number;
  /** Until the first change was on the screen. */
  readonly firstMs: number;
  /** Until the computer began to act, if it did. */
  readonly beforeComputerMs?: number;
  readonly parts: Readonly<Record<ActionPart, number>>;
  /** Stretches of 50 ms and more in which the page could not answer. */
  readonly blocks: {
    readonly count: number;
    readonly longestMs: number;
    /** What each of them took beyond its first 50 ms, together. */
    readonly overMs: number;
  };
  readonly errors: readonly IActionError[];
  /** The next press came before the result, or it did not end in time. */
  readonly unfinished?: 'interrupted' | 'too long';
}

interface ITimings {
  readonly records: () => readonly IActionRecord[];
  readonly table: () => void;
  readonly save: () => void;
  readonly clear: () => void;
}

declare global {
  interface Window {
    mekstationTimings?: ITimings;
  }
}

interface IAction {
  readonly name?: string;
  /** A message from the server began it, not the player. */
  readonly fromServer: boolean;
  readonly page: string;
  readonly start: number;
  /** Parts that are still running keep the action open. */
  running: number;
  readonly spans: ISpan[];
  readonly errors: IActionError[];
  /** What changed since the last painted frame. */
  changed?: 'look' | 'content';
  /** Something was under way since the last painted frame. */
  busy: boolean;
  newContent: boolean;
  /** A battle order: the battle tells when it is over. */
  order: boolean;
  first?: number;
  painted?: number;
  shown?: number;
  quietFrames: number;
}

const STORE = 'mekstation-timing-records';
const KEPT_RECORDS = 200;
const NO_ACTION = 'No Action';
/** Painted frames with nothing under way that end an action. */
const STILL_FRAMES = 15;
const STILL_FRAMES_AFTER_ORDER = 2;
const KEPT_ERRORS = 50;
/** A press that changes nothing for this long had no result to wait for. */
const NO_CHANGE_MS = 1000;
const LONGEST_MS = 15_000;
/** The browser reports a long frame a little after it was painted. */
const REPORT_WAIT_MS = 150;

function readStored(): IActionRecord[] {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as IActionRecord[];
  } catch {
    return [];
  }
}

function store(records: readonly IActionRecord[]): void {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(records));
  } catch {
    // Full or closed storage: the records of this page are still in memory.
  }
}

/**
 * `/api/campaigns` of `/api/campaigns/4711/save`, `/miniatures` of a model:
 * what follows can be an id or name a unit.
 */
function addressKind(input: RequestInfo | URL): string {
  const address =
    typeof input === 'object' && 'url' in input ? input.url : String(input);
  const path = new URL(address, location.href).pathname.split('/');
  return path.slice(0, path[1] === 'api' ? 3 : 2).join('/');
}

function currentPage(): string {
  try {
    return Router.pathname;
  } catch {
    // Before the first page is up the router refuses to answer.
    return 'first page';
  }
}

const round = (ms: number) => Math.round(ms * 10) / 10;

export function startRecorder(): void {
  if (window.mekstationTimings) return;
  let records = readStored();
  let action: IAction | null = null;
  const reports = readBrowserReports(performance.now());

  /** Records that wait for the browser's reports. */
  const waiting = new Set<() => void>();

  const keep = (record: IActionRecord) => {
    records = [...records, record].slice(-KEPT_RECORDS);
    store(records);
  };

  const changes = new MutationObserver((mutations) => {
    if (!action) return;
    action.changed ??= 'look';
    for (const { type, addedNodes } of mutations) {
      if (type !== 'attributes') action.changed = 'content';
      addedNodes.forEach((node) => {
        const loads =
          (node instanceof HTMLScriptElement && node.src) ||
          (node instanceof HTMLLinkElement && node.rel === 'stylesheet');
        if (!loads) return;
        const end = begin('code');
        node.addEventListener('load', end, { once: true });
        node.addEventListener('error', end, { once: true });
      });
    }
  });

  /** Starts a part of the open action; without one it records nothing. */
  function begin(part: ActionPart | 'battle'): () => void {
    const owner = action;
    if (!owner) return () => {};
    const start = performance.now();
    let ended = false;
    owner.running += 1;
    owner.busy = true;
    return () => {
      if (ended) return;
      ended = true;
      owner.running -= 1;
      // The battle going on is no part of its own: what it does is.
      if (part !== 'battle')
        owner.spans.push({ part, start, end: performance.now() });
    };
  }

  function open(
    name: string | undefined,
    start: number,
    fromServer = false,
  ): void {
    if (action) cut(action);
    const opened: IAction = {
      name,
      fromServer,
      page: currentPage(),
      start,
      running: 0,
      spans: [],
      errors: [],
      busy: false,
      newContent: false,
      order: false,
      quietFrames: 0,
    };
    action = opened;
    changes.observe(document, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    requestAnimationFrame(() => frame(opened));
  }

  /** Looks after each painted frame whether the result is there. */
  function frame(watched: IAction): void {
    if (action !== watched) return;
    const { changed } = watched;
    const busy = watched.busy || watched.running > 0;
    watched.changed = undefined;
    watched.busy = false;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      if (action !== watched) return;
      const now = performance.now();
      watched.painted ??= now;
      if (changed) {
        watched.first ??= now;
        if (changed === 'content') watched.newContent = true;
        if (changed === 'content' || busy || watched.shown === undefined)
          watched.shown = now;
      }
      const still = !busy && (watched.order || changed !== 'content');
      watched.quietFrames = still ? watched.quietFrames + 1 : 0;
      const enough = watched.order ? STILL_FRAMES_AFTER_ORDER : STILL_FRAMES;
      if (now - watched.start > LONGEST_MS) close(watched, 'too long');
      else if (
        watched.quietFrames >= enough &&
        (watched.shown !== undefined || now - watched.start > NO_CHANGE_MS)
      )
        close(watched);
    };
    port2.postMessage(null);
    requestAnimationFrame(() => frame(watched));
  }

  /** The player goes on: only what was still to come is missing. */
  function cut(left: IAction): void {
    const underWay =
      left.running > 0 || left.busy || left.changed === 'content';
    close(
      left,
      underWay || left.shown === undefined ? 'interrupted' : undefined,
    );
  }

  function close(
    closed: IAction,
    unfinished?: IActionRecord['unfinished'],
  ): void {
    action = null;
    changes.disconnect();
    const { name, page, start, shown, painted, errors } = closed;
    // A heartbeat changes nothing, nor do most presses without a name.
    const brought = closed.fromServer ? closed.newContent : name || shown;
    if (!brought && errors.length === 0) return;
    const end = shown ?? painted ?? performance.now();
    const finish = () => {
      if (!waiting.delete(finish)) return;
      const { spans, blocks } = reports.take(start, end);
      const computer = closed.spans.find((span) => span.part === 'computer');
      const parts = divide(start, end, [...closed.spans, ...spans]);
      const record: IActionRecord = {
        action: name ?? 'Other Press',
        page,
        at: Math.round(performance.timeOrigin + start),
        ms: round(end - start),
        firstMs: round((closed.first ?? end) - start),
        ...(computer && { beforeComputerMs: round(computer.start - start) }),
        parts: Object.fromEntries(
          Object.entries(parts).map(([part, ms]) => [part, round(ms)]),
        ) as Record<ActionPart, number>,
        blocks: {
          count: blocks.length,
          longestMs: round(Math.max(0, ...blocks)),
          overMs: round(blocks.reduce((sum, ms) => sum + ms - 50, 0)),
        },
        errors,
        ...(unfinished && { unfinished }),
      };
      performance.measure(record.action, { start, end, detail: record });
      keep(record);
    };
    waiting.add(finish);
    setTimeout(finish, REPORT_WAIT_MS);
  }

  /** An error belongs to the open action, or stands alone. */
  function fail(error: IActionError): void {
    if (action) {
      if (action.errors.length < KEPT_ERRORS) action.errors.push(error);
      return;
    }
    // Errors in a row with no action share one record.
    const last = records.at(-1);
    if (last?.action === NO_ACTION && last.errors.length < KEPT_ERRORS) {
      records = [
        ...records.slice(0, -1),
        { ...last, errors: [...last.errors, error] },
      ];
      store(records);
      return;
    }
    keep({
      action: NO_ACTION,
      page: currentPage(),
      at: Date.now(),
      ms: 0,
      firstMs: 0,
      parts: divide(0, 0, []),
      blocks: { count: 0, longestMs: 0, overMs: 0 },
      errors: [error],
    });
  }

  const nameOf = (error: unknown) =>
    error instanceof Error ? error.name : typeof error;
  window.addEventListener('error', ({ error }) => {
    // The browser's own notices, such as a late resize, carry no error.
    if (!error) return;
    fail({ kind: 'uncaught', what: nameOf(error) });
    logger.diagnostic({
      level: 'error',
      service: 'timing',
      event: 'uncaught-error',
      error,
    });
  });
  window.addEventListener('unhandledrejection', ({ reason }) => {
    fail({ kind: 'rejection', what: nameOf(reason) });
    logger.diagnostic({
      level: 'error',
      service: 'timing',
      event: 'unhandled-rejection',
      error: reason,
    });
  });

  // The caller gets the request's own promise, so nothing runs later than it
  // would without the records.
  const request = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const what = addressKind(input);
    // The board is there and takes orders before its models are.
    const end = what.startsWith('/miniature') ? () => {} : begin('server');
    const answer = request(input, init);
    answer.then(
      ({ status }) => {
        end();
        if (status >= 400) fail({ kind: 'request', what: `${status} ${what}` });
      },
      (error: unknown) => {
        end();
        fail({
          kind: nameOf(error) === 'AbortError' ? 'broken off' : 'request',
          what,
        });
      },
    );
    return answer;
  };

  listenToTiming((part: TimingPart) => {
    if (part === 'update') {
      if (!action) open('Update from Server', performance.now(), true);
      return begin('screen');
    }
    if (action && part !== 'server') action.order = true;
    return begin(part);
  });

  let turnPage: (() => void) | undefined;
  Router.events.on('routeChangeStart', () => {
    turnPage?.();
    turnPage = begin('battle');
  });
  const turned = () => turnPage?.();
  Router.events.on('routeChangeComplete', turned);
  Router.events.on('routeChangeError', turned);

  // The click comes with the release, so a held press keeps its action open.
  let release: (() => void) | undefined;
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isTrusted) return;
      open(actionName(event.target), event.timeStamp);
      release = begin('press');
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, () => release?.(), true);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted && !event.repeat)
        open(actionName(event.target) ?? 'Key Press', event.timeStamp);
    },
    true,
  );

  window.addEventListener('pagehide', () => {
    if (action) cut(action);
    for (const finish of [...waiting]) finish();
  });

  window.mekstationTimings = {
    records: () => records,
    table: () =>
      // oxlint-disable-next-line no-console
      console.table(
        records.map(({ parts, blocks: long, errors, ...record }) => ({
          ...record,
          ...parts,
          longestBlock: long.longestMs,
          errors: errors.map(({ kind, what }) => `${kind} ${what}`).join(', '),
        })),
      ),
    save: () =>
      downloadTextFile({
        content: JSON.stringify(records, null, 2),
        filename: 'mekstation-timings.json',
        mimeType: 'application/json',
      }),
    clear: () => {
      records = [];
      store(records);
    },
  };

  // The page that is loading right now is an action too: its cover goes last.
  open('Open Page', 0);
  const uncover = begin('battle');
  const covered = () => {
    const cover = document.getElementById('__splash');
    if (cover && getComputedStyle(cover).display !== 'none')
      requestAnimationFrame(covered);
    else {
      // The cover goes by a style, which the observer does not see.
      if (action) action.changed = 'content';
      uncover();
    }
  };
  covered();
}
