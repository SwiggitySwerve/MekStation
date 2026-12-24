/**
 * What to do instead of a share link. A link cannot reach another person: the
 * server answers only its own computer, and redeeming a token copies nothing.
 * A design file does travel: the design's page writes it and Import Unit reads
 * it.
 */
import Link from 'next/link';
import React from 'react';

export function DesignHandOverNote(): React.ReactElement {
  return (
    <p
      role="note"
      className="border-border-theme-subtle text-text-theme-secondary mb-6 rounded-lg border p-4 text-left text-sm"
    >
      MekStation cannot send a design with a link. To hand one over, open it
      from{' '}
      <Link prefetch={false} href="/units" className="text-cyan-400 underline">
        My Units
      </Link>
      , choose Download MTF or Download BLK, and give the file to the other
      person. They add it with Import Unit on their My Units page.
    </p>
  );
}
