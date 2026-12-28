import { getGameplayNavItems } from '@/components/common/gameplayNavItems';
import { GameplayFlowShell } from '@/components/gameplay/GameplayFlowShell';
import { AreaTile, PageLayout, PressCard } from '@/components/ui';

export function shouldShowGameplayFlowShell(): boolean {
  return (
    process.env.NODE_ENV === 'development' ||
    process.env.NEXT_PUBLIC_E2E_MODE === 'true'
  );
}

export default function GameplayHubPage(): React.ReactElement {
  const gameplayItems = getGameplayNavItems();
  const showFlowShell = shouldShowGameplayFlowShell();

  return (
    <PageLayout
      title="Gameplay"
      subtitle="Start battles, manage forces, and continue campaign operations."
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {gameplayItems.map((item) => (
          <PressCard key={item.href} href={item.href} className="block h-full">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <AreaTile area={item.area} />
              <h2 className="text-text-theme-primary text-card">
                {item.label}
              </h2>
              {item.badge}
            </div>
            <p className="text-text-theme-secondary text-sm leading-relaxed">
              {item.description}
            </p>
          </PressCard>
        ))}
      </div>

      {showFlowShell && (
        <div className="mt-8">
          <GameplayFlowShell />
        </div>
      )}
    </PageLayout>
  );
}
