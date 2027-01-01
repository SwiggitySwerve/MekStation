import React from 'react';

import { AppIcon, type AppIconName } from './AppIcon';

export type NoticeTone = 'error' | 'warning' | 'info' | 'success';

interface NoticeProps {
  /** Nothing is drawn while there is neither text nor a title. */
  children?: React.ReactNode;
  tone?: NoticeTone;
  /** Keep the amber warning icon while the action carries the emphasis. */
  quietWarning?: boolean;
  title?: string;
  /** The title is the page's heading: there is nothing else on the page. */
  asPageHeading?: boolean;
  /** A button or link that helps, for example Retry. */
  action?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

const tones: Record<
  NoticeTone,
  { icon: AppIconName; box: string; mark: string }
> = {
  error: {
    icon: 'warning',
    box: 'border-red-500/50 bg-red-500/10',
    mark: 'text-red-400',
  },
  warning: {
    icon: 'warning',
    box: 'border-amber-500/50 bg-amber-500/10',
    mark: 'text-amber-400',
  },
  info: {
    icon: 'info',
    box: 'border-sky-500/50 bg-sky-500/10',
    mark: 'text-sky-400',
  },
  success: {
    icon: 'check',
    box: 'border-emerald-500/50 bg-emerald-500/10',
    mark: 'text-emerald-400',
  },
};

/** A message in the page: an error is announced at once, the rest politely. */
export function Notice({
  children,
  tone = 'error',
  quietWarning = false,
  title,
  asPageHeading = false,
  action,
  className = '',
  'data-testid': testId,
}: NoticeProps): React.ReactElement | null {
  if (!children && !title) return null;
  const { icon, box, mark } = tones[tone];
  const frame =
    quietWarning && tone === 'warning'
      ? '!border-edge-box !bg-surface-raised/50'
      : box;
  const Title = asPageHeading ? 'h1' : 'p';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      className={`text-text-theme-primary rounded-control flex flex-wrap items-center gap-x-3 gap-y-2 border px-3 py-2 text-sm ${frame} ${className}`}
    >
      <AppIcon name={icon} size="inline" className={mark} />
      <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
        {title && <Title className={`font-semibold ${mark}`}>{title}</Title>}
        {title && children ? <div>{children}</div> : children}
      </div>
      {action}
    </div>
  );
}
