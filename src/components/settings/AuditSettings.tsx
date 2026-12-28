import Link from 'next/link';
import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

const LINKS: readonly {
  href: string;
  icon: AppIconName;
  title: string;
  text: string;
}[] = [
  {
    href: '/audit/timeline',
    icon: 'clock',
    title: 'Event Timeline',
    text: 'Browse all events',
  },
  {
    href: '/gameplay/games',
    icon: 'play',
    title: 'Replay Player',
    text: 'Pick a game to replay',
  },
];

export function AuditSettings(): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {LINKS.map(({ href, icon, title, text }) => (
        <Link
          prefetch={false}
          key={href}
          href={href}
          className="bg-surface-raised/50 border-edge-press hover:bg-surface-raised hover:border-border-theme-strong group rounded-box flex items-center gap-3 border p-4 transition-all"
        >
          <div className="bg-accent/20 text-accent group-hover:bg-accent group-hover:text-on-accent rounded-control flex h-10 w-10 items-center justify-center transition-colors">
            <AppIcon name={icon} />
          </div>
          <div>
            <div className="text-text-theme-primary group-hover:text-accent text-sm font-normal transition-colors">
              {title}
            </div>
            <div className="text-text-theme-secondary text-xs">{text}</div>
          </div>
        </Link>
      ))}
    </div>
  );
}
