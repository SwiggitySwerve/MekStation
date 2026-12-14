import type { ReactElement } from 'react';

/** @spec openspec/specs/campaign-combat-loop/spec.md */
import { useRouter } from 'next/router';

import { PageLayout } from '@/components/ui';
import { soloOperationsPath } from '@/lib/campaign/soloRoutes';
import { SoloOperationsScreen } from '@/pages-modules/gameplay/campaigns/solo/SoloOperationsScreen';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import { developmentBattleEnabled } from '@/types/gameplay/ReplayFidelityVersion';

export default function SoloOperationsPage(): ReactElement | null {
  const router = useRouter();
  if (!router.isReady) return null;
  const id = soloRequestIdSchema.safeParse(router.query.id);
  const match = soloRequestIdSchema.optional().safeParse(router.query.matchId);
  if (!developmentBattleEnabled() || !id.success || !match.success)
    return (
      <PageLayout
        title="Campaign operations unavailable"
        backLink="/gameplay/campaigns"
        backLabel="Campaigns"
      >
        <p role="alert">Select a local solo campaign in a development build.</p>
      </PageLayout>
    );
  return (
    <SoloOperationsScreen
      key={id.data}
      campaignId={id.data}
      matchId={match.data}
      onOpen={(matchId) => {
        void router.push(soloOperationsPath(id.data, matchId), undefined, {
          shallow: true,
        });
      }}
    />
  );
}
