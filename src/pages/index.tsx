/**
 * MekStation - Home Dashboard
 * Central navigation hub with quick access to all sections and system stats.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { SvgIcon } from '@/components/ui/SvgIcon';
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
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 18.75a6.75 6.75 0 100-13.5 6.75 6.75 0 000 13.5zM12 8.25v4.5l3 1.5M4.5 19.5h15"
        />
      </SvgIcon>
    ),
  },
  {
    href: '/compendium',
    title: 'Compendium',
    description: 'Browse canonical units, equipment, and construction rules',
    accent: 'from-amber-600 to-orange-700',
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25"
        />
      </SvgIcon>
    ),
  },
  {
    href: '/gameplay',
    title: 'Gameplay',
    description: 'Start quick games, campaigns, encounters, and multiplayer',
    accent: 'from-rose-600 to-red-700',
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M6 7.5h12m-10.5 3h9m-7.5 3h6m-10.5 6l1.5-4.5A9 9 0 1119.5 7.5"
        />
      </SvgIcon>
    ),
  },
  {
    href: '/units',
    title: 'My Units',
    description: 'Your custom unit creations and variants',
    accent: 'from-emerald-600 to-teal-700',
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 3.75H6.912a2.25 2.25 0 00-2.15 1.588L2.35 13.177a2.25 2.25 0 00-.1.661V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 00-2.15-1.588H15M2.25 13.5h3.86a2.25 2.25 0 012.012 1.244l.256.512a2.25 2.25 0 002.013 1.244h3.218a2.25 2.25 0 002.013-1.244l.256-.512a2.25 2.25 0 012.013-1.244h3.859"
        />
      </SvgIcon>
    ),
  },
  {
    href: '/customizer',
    title: 'Unit Builder',
    description: 'Build and modify your own custom BattleMech variants',
    accent: 'from-cyan-600 to-blue-700',
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </SvgIcon>
    ),
  },
  {
    href: '/compare',
    title: 'Compare',
    description: 'Compare multiple units side-by-side',
    accent: 'from-violet-600 to-purple-700',
    icon: (
      <SvgIcon
        size="feature"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-8 w-8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"
        />
      </SvgIcon>
    ),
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
                <Link key={card.href} href={card.href}>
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
                      <SvgIcon
                        size="control"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        className="h-5 w-5"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3"
                        />
                      </SvgIcon>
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
