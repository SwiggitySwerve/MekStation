import React from 'react';
import { createPortal } from 'react-dom';

import {
  type INotification,
  useBattleNotifications,
  useNotificationTimeout,
} from '@/components/common/BattleNotifications';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { GameSide } from '@/types/gameplay';
import { trapFocus } from '@/utils/accessibility';

import { sideColor } from '../sideLook';
import styles from './BattleWindow.module.css';
import { useCommandFeedback } from './useCommandFeedback';

// For native elements and map controls that keep their own tag and ref.
export const battleWindowClass = styles.window;
export const battleActionClass = styles.action;

type Place = 'round' | 'orders' | 'unit' | 'hex' | 'tools' | 'playback';

interface IWindowProps extends React.ComponentPropsWithRef<'div'> {
  readonly at: Place;
}

/** Callers own placement and focus. Only the outer frame paints glass. */
export function BattleWindow({
  at,
  className = '',
  ...props
}: IWindowProps): React.ReactElement {
  return (
    <div
      {...props}
      data-battle-window={at}
      className={`${styles.window} ${className}`}
    />
  );
}

const BlockingWindow = React.createContext(false);
export function useBlockingWindow(): boolean {
  return React.useContext(BlockingWindow);
}

/** The board underneath is inert while a pause or rewind needs an answer. */
export function BattleBlocker({
  at,
  children,
  ...props
}: IWindowProps): React.ReactElement {
  return (
    <BlockingWindow.Provider value={true}>
      <BattleWindow
        at={at}
        role={at === 'round' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        tabIndex={-1}
        {...props}
      >
        {children}
      </BattleWindow>
    </BlockingWindow.Provider>
  );
}

export function BattleHeading({
  icon,
  label,
  unit,
  fullUnit = unit,
  side,
  children,
  id,
  title = label,
}: React.PropsWithChildren<{
  readonly icon: AppIconName | React.ReactElement;
  readonly label: string;
  readonly title?: string;
  readonly unit?: string;
  readonly fullUnit?: string;
  readonly side?: GameSide;
  readonly id?: string;
}>): React.ReactElement {
  return (
    <BattleRow data-battle-heading="">
      {typeof icon === 'string' ? <AppIcon name={icon} size="inline" /> : icon}
      <h3
        id={id}
        className="min-w-0 truncate font-semibold"
        aria-label={title}
        title={fullUnit ? title + ' · ' + fullUnit : title}
      >
        <span data-heading-action="">{label}</span>
        {unit && side && (
          <>
            <span
              aria-hidden="true"
              className="mx-1 inline-flex align-middle"
              style={{
                color: sideColor(
                  side,
                  'var(--tactical-allied)',
                  'var(--tactical-opposing)',
                ),
              }}
            >
              <AppIcon
                name={
                  side === GameSide.Opponent ? 'opposing-mark' : 'allied-mark'
                }
                className="size-2"
              />
            </span>
            {unit}
          </>
        )}
      </h3>
      {children}
    </BattleRow>
  );
}

/** Native top layer for interactions that must keep the board inert.
 * The caller can still own focus return, hotkeys and the scroll position. */
export function BattleLayer({
  at,
  className = '',
  ...props
}: React.ComponentPropsWithRef<'dialog'> & {
  readonly at: Place;
}): React.ReactElement {
  return (
    <dialog
      data-battle-window={at}
      className={[styles.window, styles.layer, className].join(' ')}
      {...props}
    />
  );
}

/**
 * A clipped standalone toolbar has no battle panel to hold its question.
 * Its native top layer uses the same frame, content and controls as the board.
 */
export function BattleDialog({
  label,
  at = 'orders',
  describedBy,
  testId,
  children,
  onCancel,
}: {
  readonly label: string;
  readonly at?: Place;
  readonly describedBy?: string;
  readonly testId?: string;
  readonly children: React.ReactNode;
  readonly onCancel: () => void;
}): React.ReactElement | null {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const trigger = document.activeElement;
    el.showModal?.();
    if (!el.open) el.open = true;
    const release = trapFocus(el);
    return () => {
      release();
      el.close?.();
      if (
        trigger instanceof HTMLElement &&
        trigger.isConnected &&
        document.activeElement !== trigger
      )
        trigger.focus({ preventScroll: true });
    };
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <BattleLayer
      at={at}
      data-testid={testId}
      ref={dialog}
      aria-label={label}
      aria-describedby={describedBy}
      aria-modal="true"
      className={styles.dialog}
      onClick={(event) => {
        // Native dialog backdrops dispatch their click on the dialog itself.
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX >= box.right ||
          event.clientY < box.top ||
          event.clientY >= box.bottom
        )
          onCancel();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {children}
    </BattleLayer>,
    document.body,
  );
}

export function BattleQuestion(
  props: React.ComponentPropsWithRef<'div'>,
): React.ReactElement {
  return (
    <BattleSection
      role="dialog"
      aria-modal={false}
      tabIndex={-1}
      {...props}
      data-battle-question=""
    />
  );
}

export function BattleSection({
  className = '',
  ...props
}: React.ComponentPropsWithRef<'div'>): React.ReactElement {
  return (
    <div
      {...props}
      className={`${styles.section} ${className}`}
      data-battle-section=""
    />
  );
}

export function BattleRow({
  className = '',
  ...props
}: React.ComponentPropsWithRef<'div'>): React.ReactElement {
  return (
    <div
      {...props}
      className={`${styles.line} ${className}`}
      data-battle-row=""
    />
  );
}

type ActionProps = React.ComponentPropsWithRef<'button'> & {
  readonly label: string;
  readonly tone?: 'primary' | 'danger';
  readonly iconSize?: 'control' | 'toolbar';
} & (
    | { readonly icon: AppIconName; readonly compass?: never }
    | { readonly compass: 'N' | 'S' | 'E' | 'W'; readonly icon?: never }
  );

export function BattleAction({
  icon,
  compass,
  label,
  tone,
  iconSize = 'control',
  className = '',
  ...props
}: ActionProps): React.ReactElement {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-battle-action={tone ?? 'quiet'}
      className={`${styles.action} ${className}`}
      {...props}
    >
      {icon === undefined ? compass : <AppIcon name={icon} size={iconSize} />}
    </button>
  );
}

const importance = {
  blocked: 0,
  refusal: 1,
  recovery: 2,
  contact: 3,
  waiting: 4,
  news: 5,
};
type Priority = keyof typeof importance;
interface IEntry {
  readonly id: string;
  readonly priority: Priority;
  readonly mount: (host: HTMLLIElement | null) => void;
  readonly dismiss: () => void;
}
interface IFeed {
  readonly entries: readonly IEntry[];
  readonly refusal?: IEntry;
  readonly register: (entry: IEntry) => () => void;
}
const Feed = React.createContext<IFeed | null>(null);

/** Keep source state and context (including the viewer) with each publisher.
 * Only the order and the list item live at the round bar. */
export function BattleMessageProvider({
  children,
}: React.PropsWithChildren): React.ReactElement {
  const [entries, setEntries] = React.useState<readonly IEntry[]>([]);
  // A temporary rejection can cover an ongoing draft error. Reveal it again
  // when the rejection expires, but only if the draft still exists.
  const [refusals, setRefusals] = React.useState<readonly IEntry[]>([]);
  const refusal = refusals.at(-1);
  const register = React.useCallback((entry: IEntry) => {
    if (entry.priority === 'refusal') {
      setRefusals((current) => [...current, entry]);
      return () =>
        setRefusals((current) => current.filter((item) => item !== entry));
    }
    setEntries((current) =>
      [...current, entry].sort(
        (a, b) => importance[a.priority] - importance[b.priority],
      ),
    );
    return () =>
      setEntries((current) => current.filter((item) => item.id !== entry.id));
  }, []);
  const feed = React.useMemo(
    () => ({ entries, register, refusal }),
    [entries, register, refusal],
  );
  return (
    <Feed.Provider value={feed}>
      <CommandFeedback />
      <BattleNotifications />
      {children}
    </Feed.Provider>
  );
}

/** News waits behind the count. Questions remain in view.
 * Keep the same list items mounted when folding, including any active vote. */
function useBattleMessages(): readonly IEntry[] {
  const feed = React.useContext(Feed);
  return feed?.entries ?? EMPTY_FEED;
}
const EMPTY_FEED: readonly IEntry[] = [];

// A visible blocker, refusal or wait is already readable on the map.
function foldedCount(entries: readonly IEntry[]): number {
  return entries.length && entries[0].priority !== 'news' ? 1 : 0;
}

export function useHasFoldedMessages(): boolean {
  const entries = useBattleMessages();
  return entries.length > foldedCount(entries);
}

export function MessageToggle({
  open,
  onClick,
  onEmpty,
}: {
  readonly open: boolean;
  readonly onClick: React.MouseEventHandler<HTMLButtonElement>;
  readonly onEmpty?: () => void;
}): React.ReactElement | null {
  const entries = useBattleMessages();
  const [seen, setSeen] = React.useState<readonly IEntry[]>([]);
  React.useLayoutEffect(() => {
    if (open && entries.length === 0) onEmpty?.();
    if (open || !entries.length) setSeen(entries);
  }, [open, entries, onEmpty]);
  const hidden = entries.slice(foldedCount(entries));
  const count = hidden.filter((entry) => !seen.includes(entry)).length;
  if (!entries.length || (!open && !count)) return null;
  const label = open
    ? 'Close messages'
    : 'Show ' + count + ' unread message' + (count === 1 ? '' : 's');
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={open}
      aria-controls="compact-battle-panel"
      aria-live="polite"
      aria-describedby={
        open
          ? undefined
          : hidden
              .filter((item) => !seen.includes(item))
              .map((item) => item.id)
              .join(' ')
      }
      data-message-toggle=""
      data-map-fit-inset
      className={styles.action}
      onClick={onClick}
    >
      <AppIcon
        name={
          open
            ? 'chevron-up'
            : hidden[0].priority === 'news'
              ? 'inbox'
              : 'warning'
        }
        size="inline"
      />
      {!open && count}
    </button>
  );
}

export function BattleMessages({
  expanded,
}: {
  readonly expanded: boolean;
}): React.ReactElement | null {
  const entries = useBattleMessages();
  if (!entries.length) return null;
  return (
    <MessageList folded={!expanded && foldedCount(entries) === 0}>
      {entries.map(({ id, mount }, index) => (
        <li key={id} id={id} hidden={!expanded && index > 0} ref={mount} />
      ))}
    </MessageList>
  );
}

function MessageList({
  folded = false,
  children,
}: React.PropsWithChildren<{ readonly folded?: boolean }>): React.ReactElement {
  return (
    <div
      className={styles.messages}
      hidden={folded}
      data-map-label-inset={!folded || undefined}
    >
      <ol aria-label="Battle messages">{children}</ol>
    </div>
  );
}

interface IMessageProps extends React.ComponentPropsWithoutRef<'div'> {
  readonly priority?: Priority;
  readonly onDismiss?: () => void;
  readonly dismissLabel?: string;
}

export function BattleMessage({
  priority = 'news',
  onDismiss,
  dismissLabel = 'Dismiss message',
  children,
  ...props
}: IMessageProps): React.ReactElement | null {
  const id = React.useId();
  const [host, mount] = React.useState<HTMLLIElement | null>(null);
  const register = React.useContext(Feed)?.register;
  const dismiss = React.useRef(onDismiss);
  dismiss.current = onDismiss;
  React.useLayoutEffect(
    () =>
      register?.({ id, priority, mount, dismiss: () => dismiss.current?.() }),
    [register, id, priority],
  );
  const row = (
    <BattleRow
      role={importance[priority] <= importance.refusal ? 'alert' : 'status'}
      data-battle-message={priority}
      {...props}
    >
      {children}
      {onDismiss && (
        <BattleAction icon="close" label={dismissLabel} onClick={onDismiss} />
      )}
    </BattleRow>
  );
  // The same publisher can appear in a pre-battle view without a round bar.
  return !register ? row : host && createPortal(row, host);
}

/**
 * A rejected order stays by its source, even when a question owns the round
 * bar. Remember the trigger before dispatch, including for late server replies.
 * Draft validation without a dismiss action follows the draft itself.
 */
export function BattleRefusals({
  root,
}: {
  readonly root: React.RefObject<HTMLElement | null>;
}): React.ReactElement | null {
  const refusal = React.useContext(Feed)?.refusal;
  const trigger = React.useRef<Element | null>(null);
  const windowRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const board = root.current;
    if (!board) return;
    const capture = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const action = event.target.closest(
        'button, [role="button"], [data-hex]',
      );
      if (
        !action ||
        action.matches(':disabled, [aria-disabled="true"]') ||
        windowRef.current?.contains(action)
      )
        return;
      trigger.current = action;
      refusal?.dismiss();
    };
    // Shortcuts and portalled dialogs can issue orders without a board click.
    const reset = () => {
      trigger.current = null;
    };
    const document = board.ownerDocument;
    document.addEventListener('keydown', reset, true);
    document.addEventListener('click', reset, true);
    board.addEventListener('click', capture, true);
    return () => {
      document.removeEventListener('keydown', reset, true);
      document.removeEventListener('click', reset, true);
      board.removeEventListener('click', capture, true);
    };
  }, [root, refusal]);

  React.useLayoutEffect(() => {
    const box = windowRef.current;
    const board = root.current;
    if (!box || !board) return;
    const anchor = trigger.current;
    const place = () => {
      const bounds = board.getBoundingClientRect();
      const source = anchor?.getBoundingClientRect();
      if (!source?.width || !source.height) {
        box.style.removeProperty('left');
        box.style.removeProperty('top');
        return;
      }
      const gap = 8;
      const left = Math.min(
        source.right - bounds.left - box.offsetWidth,
        bounds.width - box.offsetWidth - gap,
      );
      const above = source.top - bounds.top - box.offsetHeight - gap;
      const below = source.bottom - bounds.top + gap;
      box.style.left = Math.max(gap, left) + 'px';
      box.style.top =
        Math.max(
          gap,
          Math.min(
            above >= gap ? above : below,
            bounds.height - box.offsetHeight - gap,
          ),
        ) + 'px';
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(board);
    if (anchor) observer.observe(anchor);
    return () => observer.disconnect();
  }, [root, refusal]);
  if (!refusal) return null;
  return (
    <BattleWindow
      at="orders"
      ref={windowRef}
      className={styles.refusal}
      data-map-label-inset=""
    >
      <ol aria-label="Order feedback">
        <li key={refusal.id} ref={refusal.mount} />
      </ol>
    </BattleWindow>
  );
}

function NotificationRow({
  notice,
  dismiss,
}: {
  readonly notice: INotification;
  readonly dismiss: (id: string) => void;
}): React.ReactElement {
  const close = React.useCallback(
    () => dismiss(notice.id),
    [dismiss, notice.id],
  );
  useNotificationTimeout(notice, close);
  const { variant, action } = notice;
  const warning = variant === 'error' || variant === 'warning';
  return (
    <BattleMessage
      priority={warning ? 'recovery' : 'waiting'}
      onDismiss={close}
      dismissLabel="Dismiss notification"
    >
      <AppIcon
        name={warning ? 'warning' : variant === 'success' ? 'check' : 'info'}
        size="inline"
      />
      <span>{notice.message}</span>
      {action && (
        <BattleAction
          icon="arrow-right"
          label={action.label}
          onClick={() => {
            action.onClick();
            close();
          }}
        />
      )}
    </BattleMessage>
  );
}

/** Guided and replay viewers have a header in place of a round bar. */
export function BattleNotifications({
  viewer = false,
}: {
  /** A header already supplies the glass. Replay has a separate row below it. */
  readonly viewer?: boolean | 'header';
}): React.ReactElement | null {
  const notices = useBattleNotifications();
  if (!notices?.pending.length) return null;
  const rows = notices.pending.map((notice) => {
    const row = (
      <NotificationRow
        key={notice.id}
        notice={notice}
        dismiss={notices.dismiss}
      />
    );
    return viewer ? <li key={notice.id}>{row}</li> : row;
  });
  if (!viewer) return <>{rows}</>;
  if (viewer === 'header') return <MessageList>{rows}</MessageList>;
  return (
    <BattleWindow
      at="round"
      data-map-fit-inset
      className="pointer-events-auto mx-auto max-h-24 w-fit max-w-full overflow-y-auto"
    >
      <MessageList>{rows}</MessageList>
    </BattleWindow>
  );
}

function CommandFeedback(): React.ReactElement {
  const { messages, dismiss } = useCommandFeedback();
  return (
    <>
      {messages.map(({ message, recovery }) => (
        <BattleMessage
          key={message}
          priority={recovery ? 'recovery' : 'refusal'}
          onDismiss={() => dismiss(message)}
        >
          <span>{message}</span>
        </BattleMessage>
      ))}
    </>
  );
}
