import type { ReactElement } from 'react';

import { useRouter } from 'next/router';

import { Button } from '@/components/ui/Button';
import { REPLAY_FIDELITY_RELOAD_REASON } from '@/types/gameplay/ReplayFidelityVersion';

/** Shared terminal presentation for lobby and spectator reader refusals. */
export function ReplayReloadRequired(): ReactElement {
  const router = useRouter();
  return (
    <div
      className="text-text-theme-primary mx-auto max-w-2xl min-w-0 space-y-4 px-4 py-8"
      role="alert"
    >
      <p>{REPLAY_FIDELITY_RELOAD_REASON}</p>
      <Button onClick={() => router.reload()}>Reload</Button>
    </div>
  );
}
