/**
 * Shown instead of a battle whose record is damaged. Its host reads which
 * entry is the first damaged one and can keep what came before it as a replay.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { Button, Notice } from '@/components/ui';

interface IDamage {
  /** The first damaged entry, in words. */
  readonly damage: string | null;
  /** How many entries come before it. */
  readonly intact: number;
}

export function DamagedMatch({
  matchId,
  wireToken,
}: {
  readonly matchId: string;
  readonly wireToken: string;
}): React.ReactElement {
  const [found, setFound] = useState<IDamage | null>(null);
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(
    (method: 'GET' | 'POST') =>
      fetch(`/api/multiplayer/matches/${encodeURIComponent(matchId)}/damage`, {
        method,
        cache: 'no-store',
        headers: { Authorization: `Bearer ${wireToken}` },
      }),
    [matchId, wireToken],
  );

  useEffect(() => {
    let current = true;
    // Only the host is answered; anyone else reads the plain sentence.
    void ask('GET')
      .then(async (res) => (res.ok ? ((await res.json()) as IDamage) : null))
      .catch(() => null)
      .then((damage) => {
        if (current) setFound(damage);
      });
    return () => {
      current = false;
    };
  }, [ask]);

  const save = async () => {
    setSaving('busy');
    setError(null);
    try {
      const res = await ask('POST');
      if (res.ok) return setSaving('saved');
      setError(((await res.json()) as { error?: string }).error ?? null);
    } catch {
      setError('The server did not answer.');
    }
    setSaving('idle');
  };

  return (
    <div className="mx-auto max-w-2xl min-w-0 space-y-4 px-4 py-8">
      <Notice title="This Battle Cannot Go On" asPageHeading>
        <p>
          Its record on the host&apos;s computer is damaged.
          {found?.damage && ` ${found.damage}`}
        </p>
      </Notice>
      {found && found.intact > 0 && (
        <p className="text-text-theme-secondary text-sm">
          {found.intact === 1
            ? 'The entry before the damage is fine. You can keep it as a replay.'
            : `The ${found.intact} entries before the damage are fine. You can keep them as a replay.`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {found && found.intact > 0 && saving !== 'saved' && (
          <Button
            variant="primary"
            isLoading={saving === 'busy'}
            onClick={() => void save()}
          >
            Save the Undamaged Part
          </Button>
        )}
        {saving === 'saved' && (
          <Notice tone="success">
            Saved.{' '}
            <Link
              prefetch={false}
              href="/replay-library"
              className="text-cyan-400 underline"
            >
              Open the Replay Library
            </Link>
          </Notice>
        )}
        <Link
          prefetch={false}
          href="/multiplayer"
          className="text-cyan-400 underline"
        >
          Back to Multiplayer
        </Link>
      </div>
      <Notice>{error}</Notice>
    </div>
  );
}
