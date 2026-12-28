import React from 'react';

import { AppIcon, type AppIconName } from './AppIcon';

/** Someone or something a log line is about, in its own colour. */
export interface ILogParty {
  readonly name: React.ReactNode;
  readonly color?: string;
}

/** What one line of any log can say. Only `text` is always there. */
export interface ILogLine {
  readonly icon?: AppIconName;
  readonly iconClassName?: string;
  readonly actor?: ILogParty;
  readonly text: React.ReactNode;
  readonly target?: ILogParty;
  /** Stands between the text and the target; an arrow when left out. */
  readonly targetSign?: React.ReactNode;
  /** Follows the sentence, such as the dice of a shot. */
  readonly detail?: React.ReactNode;
  /** The outcome, amount or date at the right edge. */
  readonly result?: React.ReactNode;
  /** Nothing came of it. */
  readonly muted?: boolean;
}

/** An icon in place of a word every reader of this log knows. The word stays
 * for screen readers. */
export function LogSign({
  icon,
  word,
  className = '',
  marked = false,
  title,
}: {
  readonly icon: AppIconName;
  readonly word: string;
  readonly className?: string;
  /** A search found the word. */
  readonly marked?: boolean;
  /** The word on hover. */
  readonly title?: string;
}): React.ReactElement {
  const Sign = marked ? 'mark' : 'span';
  // `relative` keeps the hidden word inside a scrolling table around it;
  // without it the word widens the whole page.
  return (
    <Sign
      title={title}
      className={`relative ${
        marked
          ? 'bg-tactical-primary text-tactical-surface rounded-tag'
          : className
      }`}
    >
      <span className="sr-only">{word}</span>
      <AppIcon
        name={icon}
        size="inline"
        className="inline-block align-[-0.15em]"
      />
    </Sign>
  );
}

interface ILogRowProps
  extends
    ILogLine,
    Omit<React.HTMLAttributes<HTMLElement>, 'onSelect' | 'color'> {
  /** The word on hover of the row's icon. */
  readonly iconTitle?: string;
  /** The line the reader is at. */
  readonly current?: boolean;
  /** Makes the whole line a button. */
  readonly onSelect?: () => void;
  readonly rowRef?: React.Ref<HTMLElement>;
}

function Party({ name, color }: ILogParty): React.ReactElement {
  return (
    <span className="font-semibold" style={color ? { color } : undefined}>
      {name}
    </span>
  );
}

/** The heading over a group of lines: a turn, a day, a month. */
export function LogHeading({
  className = '',
  children,
  ...rest
}: React.HTMLAttributes<HTMLHeadingElement>): React.ReactElement {
  return (
    <h3
      className={`bg-surface-deep text-text-theme-secondary px-2 py-1 text-xs leading-4 font-semibold ${className}`}
      {...rest}
    >
      {children}
    </h3>
  );
}

/**
 * How logs are written: Log.RULES.md.
 *
 * One line of a log, the same in every log of the app: icon, who, what, to
 * whom, and the outcome at the right edge. 24px high, 36px for a finger; long
 * text wraps.
 */
export function LogRow({
  icon,
  iconClassName = '',
  iconTitle,
  actor,
  text,
  target,
  targetSign,
  detail,
  result,
  muted = false,
  current = false,
  onSelect,
  rowRef,
  className = '',
  ...rest
}: ILogRowProps): React.ReactElement {
  const Row = (onSelect ? 'button' : 'div') as React.ElementType;
  return (
    <Row
      ref={rowRef}
      {...(onSelect && { type: 'button', onClick: onSelect })}
      aria-current={current || undefined}
      className={`rounded-control flex min-h-6 w-full items-center gap-1 border-l-2 px-2 py-0.5 text-left text-xs leading-4 font-normal pointer-coarse:min-h-9 ${
        current ? 'border-accent bg-surface-raised' : 'border-transparent'
      } ${onSelect ? 'hover:bg-surface-raised/60 focus-visible:ring-accent cursor-pointer focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset' : ''} ${
        muted ? 'text-text-theme-secondary' : 'text-text-theme-primary'
      } ${className}`}
      {...rest}
    >
      {icon && (
        <span className={`shrink-0 ${iconClassName}`} title={iconTitle}>
          <AppIcon name={icon} size="inline" aria-hidden="true" />
        </span>
      )}{' '}
      <span className="min-w-0 flex-1 break-words">
        {actor && <Party {...actor} />} {text}
        {target && (
          <>
            {' '}
            {targetSign ?? (
              <>
                <span aria-hidden="true">→</span>
                <span className="sr-only">at</span>
              </>
            )}{' '}
            <Party {...target} />
          </>
        )}
        {detail && <> {detail}</>}
      </span>{' '}
      {result && (
        <span className="max-w-3/5 shrink-0 text-right tabular-nums">
          {result}
        </span>
      )}
    </Row>
  );
}
