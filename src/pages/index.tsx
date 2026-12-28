/**
 * MekStation - Home Dashboard
 * Central navigation hub with quick access to all sections.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { DesktopMiniatures } from '@/components/settings/DesktopMiniatures';
import { useElectron } from '@/components/settings/useElectron';
import { PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { multiplayerPreviewLabel } from '@/lib/multiplayer/modeAvailability';

interface ICatalogCounts {
  readonly units: number;
  readonly equipment: number;
}

interface NavigationCard {
  href: string;
  title: string;
  description: React.ReactNode;
  icon: React.ReactNode;
  accent: string;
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
      accent: 'from-rose-600 to-red-700',
      icon: <AppIcon name="gameplay" size="feature" />,
    },
    {
      href: '/compendium',
      title: 'Compendium',
      description: compendiumDescription(counts),
      accent: 'from-amber-600 to-orange-700',
      icon: <AppIcon name="book" size="feature" />,
    },
    {
      href: '/units',
      title: 'My Units',
      description: 'Your custom unit creations and variants',
      accent: 'from-emerald-600 to-teal-700',
      icon: <AppIcon name="mech" size="feature" />,
    },
    {
      href: '/customizer',
      title: 'Unit Builder',
      description: 'Build and modify your own custom BattleMech variants',
      accent: 'from-cyan-600 to-blue-700',
      icon: <AppIcon name="customizer" size="feature" />,
    },
    {
      href: '/compare',
      title: 'Compare',
      description: 'Compare multiple units side-by-side',
      accent: 'from-violet-600 to-purple-700',
      icon: <AppIcon name="compare" size="feature" />,
    },
    {
      href: '/onboarding',
      title: 'Onboarding',
      description: 'Learn the core flow and glossary before your first fight',
      accent: 'from-sky-600 to-indigo-700',
      icon: <AppIcon name="help" size="feature" />,
    },
  ];

  return (
    <PageLayout
      title="MekStation"
      subtitle="Build BattleMechs by TechManual rules, then play them."
      maxWidth="narrow"
    >
      <DesktopMiniatures api={api} summary />
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <li key={card.href}>
            <Link
              prefetch={false}
              href={card.href}
              className="group bg-surface-base/40 border-border-theme-subtle hover:border-accent focus-visible:ring-accent flex h-full items-start gap-4 rounded-xl border p-5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <span
                className={`rounded-xl bg-gradient-to-br p-3 ${card.accent} text-white`}
              >
                {card.icon}
              </span>
              <span className="flex-1">
                <h2 className="text-text-theme-primary group-hover:text-accent text-lg font-semibold transition-colors">
                  {card.title}
                </h2>
                <p className="text-text-theme-secondary mt-1 text-sm">
                  {card.description}
                </p>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </PageLayout>
  );
}
