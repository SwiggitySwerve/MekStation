import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

/**
 * With less of the watched line in view, the bar cuts its letters. A short page
 * can stop scrolling there, so waiting for the last pixel would show no status.
 */
const READABLE = 0.75;

/**
 * A page's status in the app header, only while the header covers the page's
 * own line. It leads back to that line. The page mounts one at a time.
 */
export function PageStatusLink({
  watch,
  targetId,
  label,
  destination,
  name,
  icon,
  color,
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
}): React.ReactElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [above, setAbove] = useState(false);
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
        setAbove(
          entry.intersectionRatio < READABLE &&
            entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0),
        );
      },
      { root: watch.current.closest('main'), threshold: READABLE },
    );
    observer.observe(watch.current);
    return () => observer.disconnect();
  }, [watch]);
  return (
    slot &&
    createPortal(
      <a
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
      </a>,
      slot,
    )
  );
}
