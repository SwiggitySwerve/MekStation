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

import { errorKind, observePresses } from './actionNames';
import { divide, type ActionPart, type ISpan } from './actionParts';
import { readBrowserReports } from './browserReports';
import { observeCode, observeRequests } from './observeRequests';
import { SHARED_SCREEN_ID } from './timingSwitch';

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
  name?: string;
  /** A press can start a page load or send a multiplayer order. */
  source: 'press' | 'page' | 'order' | 'update';
  /** An acknowledgement can arrive before the server changes the board. */
  update?: 'received' | 'shown';
  readonly page: string;
  readonly start: number;
  /** Parts that are still running keep the action open. */
  running: number;
  /** A background download can still fail after the result is on screen. */
  downloads: number;
  readonly spans: ISpan[];
  readonly errors: IActionError[];
  /** What changed since the last painted frame. */
  changed?: 'look' | 'content';
  /** Something was under way since the last painted frame. */
  busy: boolean;
  /** A reply can move an existing piece without adding any nodes. */
  mutated: boolean;
  /** A battle order: the battle tells when it is over. */
  order: boolean;
  first?: number;
  painted?: number;
  shown?: number;
  quietFrames: number;
  /** The one frame this action waits for. */
  frame?: number;
  /** Writes its record down, once. */
  finish?: () => void;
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
  /** The last press, until its click. */
  let pressed: IAction | null = null;
  const reports = readBrowserReports(performance.now());

  /** Records that wait for the browser's reports. */
  const waiting = new Set<() => void>();

  const keep = (record: IActionRecord) => {
    records = [...records, record].slice(-KEPT_RECORDS);
    store(records);
  };

  function observeChanges(mutations: MutationRecord[]): void {
    if (!action || !mutations.length) return;
    const owner = action;
    owner.mutated = true;
    const code = {
      begin: () => begin('code', owner),
      fail: (error: IActionError) => fail(error, owner),
    };
    owner.changed ??= 'look';
    for (const { type, addedNodes } of mutations) {
      if (type !== 'attributes') owner.changed = 'content';
      if (addedNodes.length) observeCode(addedNodes, code);
    }
  }
  const changes = new MutationObserver(observeChanges);

  /** Starts a part of the open action; without one it records nothing. */
  function begin(part: ActionPart | 'battle', owner = action): () => void {
    if (!owner) return () => {};
    // divide clips an open span to the end of an interrupted action.
    // 'battle' only keeps the action open while other parts do the work.
    const span =
      part === 'battle'
        ? null
        : { part, start: performance.now(), end: Infinity };
    if (span) owner.spans.push(span);
    let ended = false;
    owner.running += 1;
    owner.busy = true;
    return () => {
      if (ended) return;
      ended = true;
      owner.running -= 1;
      if (span) span.end = performance.now();
    };
  }

  function open(
    name: string | undefined,
    start: number,
    source: IAction['source'] = 'press',
  ): void {
    if (action) cut(action);
    // Skip the whole shared board, including keyboard and portal interactions.
    // Even counting the presses can give away a sealed order.
    if (document.getElementById(SHARED_SCREEN_ID)) return;
    watch({
      name,
      source,
      page: currentPage(),
      start,
      running: 0,
      downloads: 0,
      spans: [],
      errors: [],
      busy: false,
      mutated: false,
      order: false,
      quietFrames: 0,
    });
  }

  function watch(opened: IAction): void {
    action = opened;
    changes.observe(document, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    opened.frame = requestAnimationFrame(() => frame(opened));
  }

  /** An update came between a press and its click: the click takes over again. */
  function resume(press: IAction): void {
    // Assistive tools can click long after an unrelated press.
    const old = performance.now() - press.start > LONGEST_MS;
    if (press === action || old) return;
    if (action) cut(action);
    // The whole record replaces the one the update interrupted.
    if (press.finish) waiting.delete(press.finish);
    records = records.filter(({ errors }) => errors !== press.errors);
    watch(press);
  }

  /** Looks after each painted frame whether the result is there. */
  function frame(watched: IAction): void {
    if (action !== watched) return;
    const { changed, update } = watched;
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
        if (update === 'received') watched.update = 'shown';
        watched.first ??= now;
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
    watched.frame = requestAnimationFrame(() => frame(watched));
  }

  /** The player goes on: only what was still to come is missing. */
  function cut(left: IAction): void {
    // Leaving or pressing again can beat the observer's first delivery.
    observeChanges(changes.takeRecords());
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
    cancelAnimationFrame(closed.frame!);
    const { name, page, start, shown, painted, errors } = closed;
    // Keep even an unnamed press if a request can still fail after it.
    const brought = closed.source === 'update' ? closed.mutated : name || shown;
    if (
      !brought &&
      errors.length === 0 &&
      closed.downloads === 0 &&
      !closed.spans.some(
        (span) =>
          (span.part === 'server' || span.part === 'code') &&
          span.end === Infinity,
      )
    )
      return;
    const end = unfinished
      ? performance.now()
      : (shown ?? painted ?? performance.now());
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
    closed.finish = finish;
    waiting.add(finish);
    setTimeout(finish, REPORT_WAIT_MS);
  }

  /** A request can fail after another press has closed its action. */
  function fail(error: IActionError, owner = action): void {
    if (owner) {
      if (owner.errors.length >= KEPT_ERRORS) return;
      owner.errors.push(error);
      // A finished record shares its action's errors. Refresh the saved copy too.
      if (owner !== action && records.some((r) => r.errors === owner.errors))
        store(records);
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

  function report(kind: 'uncaught' | 'rejection', error: unknown): void {
    const what = errorKind(error);
    fail({ kind, what });
    logger.diagnostic({
      level: 'error',
      service: 'timing',
      event: kind === 'uncaught' ? 'uncaught-error' : 'unhandled-rejection',
      metadata: { what },
    });
  }
  window.addEventListener('error', ({ error }) => {
    // The browser's own notices, such as a late resize, carry no error.
    if (error) report('uncaught', error);
  });
  window.addEventListener('unhandledrejection', ({ reason }) => {
    report('rejection', reason);
  });

  observeRequests((download) => {
    const owner = action;
    return {
      begin: () => {
        if (!download) return begin('server', owner);
        // The board takes orders before its models finish downloading.
        if (owner) owner.downloads++;
        return () => {
          if (owner) owner.downloads--;
        };
      },
      fail: (error) => fail(error, owner),
    };
  });

  listenToTiming((part: TimingPart) => {
    if (part === 'update') {
      // Frames delivered together can build one picture. Once the reply is
      // visible, the next order needs its own arrival time on this screen.
      if (
        !action ||
        action.source === 'press' ||
        (action.update === 'shown' && !action.busy && !action.running)
      )
        open('Update from Server', performance.now(), 'update');
      if (action && action.source !== 'page') action.update = 'received';
      return begin('screen');
    }
    // The acknowledgement can precede the visible reply. Keep the connection
    // to the sending press even after its server wait ends.
    if (part === 'server' && action?.source === 'press')
      action.source = 'order';
    if (action && part !== 'server') action.order = true;
    return begin(part);
  });

  let turnPage: (() => void) | undefined;
  Router.events.on('routeChangeStart', () => {
    turnPage?.();
    if (action?.source === 'press') action.source = 'page';
    turnPage = begin('battle');
  });
  const turned = () => turnPage?.();
  Router.events.on('routeChangeComplete', turned);
  Router.events.on('routeChangeError', turned);

  observePresses(
    (name, start) => {
      open(name, start);
      pressed = action;
    },
    () => begin('press'),
    (name) => {
      if (pressed) resume(pressed);
      pressed = null;
      if (name && action?.source === 'press') action.name = name;
    },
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
  open('Open Page', 0, 'page');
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
