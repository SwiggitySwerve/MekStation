import type { ReactElement } from 'react';

import { useRouter } from 'next/router';

import { Button, Notice } from '@/components/ui';
import { REPLAY_FIDELITY_RELOAD_REASON } from '@/types/gameplay/ReplayFidelityVersion';

/** Shared terminal presentation for lobby and spectator reader refusals. */
export function ReplayReloadRequired(): ReactElement {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-2xl min-w-0 px-4 py-8">
      <Notice action={<Button onClick={() => router.reload()}>Reload</Button>}>
        {REPLAY_FIDELITY_RELOAD_REASON}
      </Notice>
    </div>
  );
}
