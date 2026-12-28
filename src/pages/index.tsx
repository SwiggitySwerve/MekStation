/**
 * MekStation - Home Dashboard
 * Central navigation hub with quick access to all sections.
 */
import { useEffect, useState } from 'react';

import { DesktopMiniatures } from '@/components/settings/DesktopMiniatures';
import { useElectron } from '@/components/settings/useElectron';
import { type Area, AreaTile, PageLayout, PressCard } from '@/components/ui';
import { multiplayerPreviewLabel } from '@/lib/multiplayer/modeAvailability';

interface ICatalogCounts {
  readonly units: number;
  readonly equipment: number;
}

interface NavigationCard {
  href: string;
  title: string;
  description: React.ReactNode;
  area: Area;
}

async function fetchCount(url: string): Promise<number> {
  const data = (await (await fetch(url)).json()) as { count?: number };
  return data.count ?? 0;
}

/** The catalog sizes; null until both have answered with a number. */
function useCatalogCounts(): ICatalogCounts | null {
  const [counts, setCounts] = useState<ICatalogCounts | null>(null);
  useEffect(() => {
    Promise.all([
      fetchCount('/api/catalog?family=all&countOnly=true'),
      fetchCount('/api/equipment/catalog?countOnly=true'),
    ]).then(
      ([units, equipment]) => {
        if (units && equipment) setCounts({ units, equipment });
      },
      // The card reads the same without its numbers.
      () => undefined,
    );
  }, []);
  return counts;
}

function compendiumDescription(counts: ICatalogCounts | null): React.ReactNode {
  if (!counts)
    return 'Browse canonical units, equipment and construction rules';
  const figure = 'text-text-theme-primary font-semibold tabular-nums';
  return (
    <>
      Browse <span className={figure}>{counts.units.toLocaleString()}</span>{' '}
      canonical units,{' '}
      <span className={figure}>{counts.equipment.toLocaleString()}</span>{' '}
      equipment items and construction rules
    </>
  );
}

export default function HomePage(): React.ReactElement {
  const multiplayerLabel = multiplayerPreviewLabel();
  const counts = useCatalogCounts();
  const api = useElectron();

  const cards: NavigationCard[] = [
    {
      href: '/gameplay',
      title: 'Gameplay',
      description: `Start quick games, campaigns, encounters, and multiplayer${multiplayerLabel ? ` (${multiplayerLabel})` : ''}`,
      area: 'gameplay',
    },
    {
      href: '/compendium',
      title: 'Compendium',
      description: compendiumDescription(counts),
      area: 'compendium',
    },
    {
      href: '/units',
      title: 'My Units',
      description: 'Your custom unit creations and variants',
      area: 'units',
    },
    {
      href: '/customizer',
      title: 'Unit Builder',
      description: 'Build and modify your own custom BattleMech variants',
      area: 'customizer',
    },
    {
      href: '/compare',
      title: 'Compare',
      description: 'Compare multiple units side-by-side',
      area: 'compare',
    },
    {
      href: '/onboarding',
      title: 'Onboarding',
      description: 'Learn the core flow and glossary before your first fight',
      area: 'onboarding',
    },
  ];

  return (
    <PageLayout
      title="MekStation"
      subtitle="Build BattleMechs by TechManual rules, then play them."
    >
      <DesktopMiniatures api={api} summary />
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <li key={card.href}>
            <PressCard
              href={card.href}
              className="flex h-full items-start gap-4"
            >
              <AreaTile area={card.area} size="feature" />
              <span className="flex-1">
                <h2 className="text-text-theme-primary group-hover:text-accent text-card transition-colors">
                  {card.title}
                </h2>
                <p className="text-text-theme-secondary mt-1 text-sm">
                  {card.description}
                </p>
              </span>
            </PressCard>
          </li>
        ))}
      </ul>
    </PageLayout>
  );
}
