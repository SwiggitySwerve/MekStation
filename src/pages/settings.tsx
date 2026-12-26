/**
 * Settings Page
 *
 * App configuration and preferences.
 *
 * Palette and accent changes save immediately. Other appearance settings
 * preview until saved; leaving the page discards those remaining drafts.
 */

import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';

import {
  AppearanceSettings,
  CustomizerSettings,
  P2PSyncSettings,
  UIBehaviorSettings,
  AccessibilitySettings,
  AuditSettings,
  ResetSettings,
  SECTIONS,
  isValidSectionId,
  type SectionId,
} from '@/components/settings';
import { PageLayout, TabPanel, Tabs } from '@/components/ui';
import { SectionPicker } from '@/components/ui/SectionPicker';
import { VaultIdentitySection } from '@/components/vault/VaultIdentitySection';
import { useAppearanceStore } from '@/stores/useAppearanceStore';
import { useCustomizerSettingsStore } from '@/stores/useCustomizerSettingsStore';

const PANELS: Record<SectionId, () => React.ReactElement> = {
  appearance: AppearanceSettings,
  customizer: CustomizerSettings,
  vault: VaultIdentitySection,
  'p2p-sync': P2PSyncSettings,
  'ui-behavior': UIBehaviorSettings,
  accessibility: AccessibilitySettings,
  audit: AuditSettings,
  reset: ResetSettings,
};

export default function SettingsPage(): React.ReactElement {
  const router = useRouter();
  const [active, setActive] = useState<SectionId>('appearance');

  useEffect(() => {
    const showHash = () => {
      const hash = window.location.hash.slice(1);
      setActive(isValidSectionId(hash) ? hash : 'appearance');
    };
    showHash();
    window.addEventListener('hashchange', showHash);
    return () => window.removeEventListener('hashchange', showHash);
  }, []);

  const position = SECTIONS.findIndex(({ id }) => id === active);
  const showSection = (id: SectionId) => {
    window.history.pushState(null, '', `#${id}`);
    setActive(id);
  };

  const revertAppearance = useAppearanceStore((s) => s.revertAppearance);
  const revertCustomizer = useCustomizerSettingsStore(
    (s) => s.revertCustomizer,
  );

  useEffect(() => {
    const handleRouteChange = () => {
      revertAppearance();
      revertCustomizer();
    };

    router.events.on('routeChangeStart', handleRouteChange);
    return () => {
      router.events.off('routeChangeStart', handleRouteChange);
    };
  }, [router.events, revertAppearance, revertCustomizer]);

  return (
    <>
      <Head>
        <title>Settings | MekStation</title>
      </Head>

      <PageLayout
        title="Settings"
        subtitle="Customize your MekStation experience"
        backLink="/"
        backLabel="Back to Dashboard"
        maxWidth="narrow"
      >
        <SectionPicker
          label={SECTIONS[position]?.label ?? 'Settings'}
          position={position + 1}
          total={SECTIONS.length}
          className="relative mb-3 sm:mb-6"
        >
          {(sections) => (
            <div {...sections.props} className={sections.className}>
              <Tabs
                idBase="settings"
                label="Settings Sections"
                tabs={SECTIONS}
                active={active}
                onChange={(id) => {
                  showSection(id);
                  if (sections.open) sections.close();
                }}
                className="flex-wrap max-sm:shrink-0 max-sm:[&>button]:basis-1/2"
              />
            </div>
          )}
        </SectionPicker>

        <TabPanel idBase="settings" active={active} className="pb-8">
          {SECTIONS.map(({ id }) => {
            const Panel = PANELS[id];
            return (
              <div
                key={id}
                id={`section-${id}`}
                hidden={active !== id}
                className="space-y-4"
              >
                {/* The other panels stay mounted, so unsaved input survives a
                    change of tab. Reset does not: leaving it withdraws its
                    question. */}
                {(id !== 'reset' || active === id) && <Panel />}
              </div>
            );
          })}
        </TabPanel>
      </PageLayout>
    </>
  );
}
