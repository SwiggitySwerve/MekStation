/**
 * What to do instead of a stored share link, which reaches nobody: the app's
 * own address answers only this computer, and redeeming a token copies nothing.
 * The design's page shares its file at home or writes it for any other way, and
 * Import Unit reads it.
 */
import Link from 'next/link';
import React from 'react';

export function DesignHandOverNote(): React.ReactElement {
  return (
    <p
      role="note"
      className="border-border-theme-subtle text-text-theme-secondary mb-6 rounded-lg border p-4 text-left text-sm"
    >
      These links work only on this computer. To hand a design over, open it
      from{' '}
      <Link prefetch={false} href="/units" className="text-cyan-400 underline">
        My Units
      </Link>
      . Choose Share With a Link for someone on your home network, or Download
      MTF or Download BLK to send the file yourself. They add it with Import
      Unit on their My Units page.
    </p>
  );
}
