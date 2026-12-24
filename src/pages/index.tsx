/**
 * MekStation - Home Dashboard
 * Central navigation hub with quick access to all sections and system stats.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { multiplayerPreviewLabel } from '@/lib/multiplayer/modeAvailability';

interface SystemStats {
  unitCount: number;
  equipmentCount: number;
  loading: boolean;
  error: string | null;
}

interface NavigationCard {
  href: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  accent: string;
}

const navigationCards: NavigationCard[] = [
  {
    href: '/onboarding',
    title: 'Onboarding',
    description: 'Learn the core flow and glossary before your first fight',
    accent: 'from-sky-600 to-indigo-700',
    icon: <AppIcon name="help" size="feature" />,
  },
  {
    href: '/compendium',
    title: 'Compendium',
    description: 'Browse canonical units, equipment, and construction rules',
    accent: 'from-amber-600 to-orange-700',
    icon: <AppIcon name="book" size="feature" />,
  },
  {
    href: '/gameplay',
    title: 'Gameplay',
    description: 'Start quick games, campaigns, encounters, and multiplayer',
    accent: 'from-rose-600 to-red-700',
    icon: <AppIcon name="gameplay" size="feature" />,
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
];

export default function HomePage(): React.ReactElement {
  const multiplayerLabel = multiplayerPreviewLabel();
  const [stats, setStats] = useState<SystemStats>({
    unitCount: 0,
    equipmentCount: 0,
    loading: true,
    error: null,
  });

  useEffect(() => {
    async function fetchStats() {
      try {
        const [unitsRes, equipmentRes] = await Promise.all([
          fetch('/api/catalog?countOnly=true'),
          fetch('/api/equipment/catalog?countOnly=true'),
        ]);

        const unitsData = (await unitsRes.json()) as { count?: number };
        const equipmentData = (await equipmentRes.json()) as { count?: number };

        setStats({
          unitCount: unitsData.count || 0,
          equipmentCount: equipmentData.count || 0,
          loading: false,
          error: null,
        });
      } catch {
        setStats((prev) => ({
          ...prev,
          loading: false,
          error: 'Failed to load stats',
        }));
      }
    }

    fetchStats();
  }, []);

  return (
    <div className="from-surface-deep via-surface-base to-surface-deep min-h-screen bg-gradient-to-br">
      {/* Hero Section */}
      <div className="relative overflow-hidden">
        {/* Background grid pattern - uses accent color */}
        <div className="absolute inset-0 opacity-5">
          <div
            className="h-full w-full"
            style={{
              backgroundImage:
                'linear-gradient(var(--accent-primary) 1px, transparent 1px), linear-gradient(90deg, var(--accent-primary) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
            }}
          />
        </div>

        <div className="relative px-6 py-16 sm:px-12 lg:px-20">
          <div className="mx-auto max-w-7xl">
            {/* Title Section */}
            <div className="mb-16 text-center">
              <h1 className="mb-4 text-5xl font-black tracking-tight sm:text-6xl">
                <span className="text-accent">MekStation</span>
              </h1>
              <p className="text-text-theme-secondary mx-auto max-w-2xl text-lg">
                Your comprehensive toolkit for browsing, building, and
                customizing BattleMech units. Built with TechManual-accurate
                construction rules.
              </p>
            </div>

            {/* Stats Cards */}
            <div className="mx-auto mb-16 grid max-w-lg grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="bg-surface-base/50 border-border-theme-subtle rounded-xl border p-6 text-center backdrop-blur">
                <div className="text-accent mb-1 text-3xl font-bold">
                  {stats.loading ? (
                    <span className="bg-surface-raised inline-block h-8 w-16 animate-pulse rounded" />
                  ) : (
                    stats.unitCount.toLocaleString()
                  )}
                </div>
                <div className="text-text-theme-secondary text-sm tracking-wide uppercase">
                  Canonical Units
                </div>
              </div>
              <div className="bg-surface-base/50 border-border-theme-subtle rounded-xl border p-6 text-center backdrop-blur">
                <div className="text-accent mb-1 text-3xl font-bold">
                  {stats.loading ? (
                    <span className="bg-surface-raised inline-block h-8 w-16 animate-pulse rounded" />
                  ) : (
                    stats.equipmentCount.toLocaleString()
                  )}
                </div>
                <div className="text-text-theme-secondary text-sm tracking-wide uppercase">
                  Equipment Items
                </div>
              </div>
            </div>

            {/* Navigation Cards */}
            <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {navigationCards.map((card) => (
                <Link prefetch={false} key={card.href} href={card.href}>
                  <div className="group bg-surface-base/40 border-border-theme-subtle/50 hover:border-border-theme hover:bg-surface-base/60 hover:shadow-accent/10 relative h-full cursor-pointer rounded-2xl border p-6 backdrop-blur transition-all duration-300 hover:shadow-xl">
                    {/* Gradient accent bar */}
                    <div
                      className={`absolute top-0 right-6 left-6 h-1 bg-gradient-to-r ${card.accent} rounded-b-full opacity-60 transition-opacity group-hover:opacity-100`}
                    />

                    <div className="flex items-start gap-4">
                      <div
                        className={`rounded-xl bg-gradient-to-br p-3 ${card.accent} text-white shadow-lg`}
                      >
                        {card.icon}
                      </div>
                      <div className="flex-1 pt-1">
                        <h3 className="text-text-theme-primary group-hover:text-accent text-lg font-semibold transition-colors">
                          {card.title}
                        </h3>
                        <p className="text-text-theme-secondary mt-1 text-sm leading-relaxed">
                          {card.description}
                          {card.href === '/gameplay' && multiplayerLabel
                            ? ` (${multiplayerLabel})`
                            : null}
                        </p>
                      </div>
                    </div>

                    {/* Arrow indicator */}
                    <div className="text-text-theme-muted group-hover:text-accent absolute right-4 bottom-4 transition-all group-hover:translate-x-1">
                      <AppIcon name="arrow-right" />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
