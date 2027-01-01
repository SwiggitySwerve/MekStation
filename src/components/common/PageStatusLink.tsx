import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';

/**
 * With less of the watched line in view, the bar cuts its letters. A short page
 * can stop scrolling there, so waiting for the last pixel would show no status.
 */
const READABLE = 0.75;

/** The button of the page's own line, which moves to the header with it. */
export interface IPageStatusAction {
  /** Whether the button takes the place of the link. */
  readonly due: boolean;
  /** It runs: the button stays, and keeps the focus, but does nothing. */
  readonly busy: boolean;
  readonly label: string;
  readonly onPress: () => void;
  /** The same button in the page, which `onCovered` tells when to hide. */
  readonly inPage: React.RefObject<HTMLButtonElement | null>;
  readonly onCovered: (covered: boolean) => void;
}

/**
 * A page's status in the app header, only while the header covers the page's
 * own line. It leads back to that line, or is the line's button while that is
 * due. The page mounts one at a time.
 */
export function PageStatusLink({
  watch,
  targetId,
  label,
  destination,
  name,
  icon,
  color,
  action,
}: {
  /** The element that says the same in the page. */
  readonly watch: React.RefObject<HTMLElement | null>;
  /** The heading the link jumps to. */
  readonly targetId: string;
  readonly label: string;
  /** A short, visible destination when the status alone gives no next step. */
  readonly destination?: string;
  /** What a screen reader says: the label and where the link leads. */
  readonly name: string;
  readonly icon: AppIconName;
  readonly color: string;
  readonly action?: IPageStatusAction;
}): React.ReactElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [above, setAbove] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const offered = above && !!action?.due;
  const inPage = action?.inPage;
  const onCovered = action?.onCovered;
  // The focus goes along when the button and what stood there trade places.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (!focused || !inPage) return;
    if (
      offered
        ? focused === inPage.current || focused === link.current
        : focused === button.current
    )
      (offered ? button : above ? link : inPage).current?.focus({
        preventScroll: true,
      });
  }, [above, inPage, offered]);
  useEffect(() => {
    const target = document.getElementById('page-status');
    if (
      !watch.current ||
      !target ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    // The top bar keeps the room, so neither scrolling nor a new state moves the menu.
    setSlot(target);
    const observer = new IntersectionObserver(
      ([entry]) => {
        const covered =
          entry.intersectionRatio < READABLE &&
          entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);
        setAbove(covered);
        onCovered?.(covered);
      },
      { root: watch.current.closest('main'), threshold: READABLE },
    );
    observer.observe(watch.current);
    return () => observer.disconnect();
  }, [onCovered, watch]);
  return (
    slot &&
    createPortal(
      <>
        <a
          ref={link}
          hidden={offered}
          href={above ? `#${targetId}` : undefined}
          aria-hidden={!above}
          aria-label={name}
          className={`focus-visible:outline-accent rounded-control text-text-theme-primary hover:bg-surface-raised flex min-h-11 min-w-11 items-center justify-center gap-1 text-sm focus-visible:outline-2 md:mr-1 ${above ? '' : 'invisible'}`}
        >
          <AppIcon name={icon} size="inline" className={color} />
          <span className="max-w-32 leading-4 text-balance max-[380px]:sr-only">
            {destination ? (
              <>
                <span className={`block ${color}`}>{label}</span>{' '}
                <span className="underline underline-offset-2">
                  {destination}
                </span>
              </>
            ) : (
              label
            )}
          </span>
        </a>
        {action && (
          <Button
            ref={button}
            type="button"
            hidden={!offered}
            variant={action.busy ? 'secondary' : 'primary'}
            className="!transition-none aria-disabled:cursor-not-allowed max-[380px]:px-1 md:mr-1"
            onClick={action.busy ? undefined : action.onPress}
            aria-disabled={action.busy}
            aria-describedby={targetId}
          >
            {action.label}
          </Button>
        )}
      </>,
      slot,
    )
  );
}
