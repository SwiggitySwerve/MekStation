/**
 * State and submit for the solo campaign path. The submit
 * sends one enrollment to the server and writes no browser campaign, pilot
 * or roster store.
 */
import type { NextRouter } from 'next/router';

import { useCallback, useRef, useState } from 'react';

import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { soloOperationsPath } from '@/lib/campaign/soloRoutes';
import { saveRecoveryFile } from '@/pages-modules/gameplay/campaigns/solo/recoveryFile';
import { createSoloWorkspace } from '@/pages-modules/gameplay/campaigns/solo/soloClient';

import {
  DEFAULT_SOLO_BATTLE_RULES,
  type SoloEnrollmentDerivation,
} from './CreateCampaignPage.soloEnrollment';

export interface ISoloCampaignDraft {
  readonly enabled: boolean;
  readonly setEnabled: (enabled: boolean) => void;
  readonly battleRules: HouseRulesDraft;
  readonly setBattleRules: (rules: HouseRulesDraft) => void;
}

export function useSoloCampaignDraft(): ISoloCampaignDraft {
  const [enabled, setEnabled] = useState(false);
  const [battleRules, setBattleRules] = useState<HouseRulesDraft>(
    DEFAULT_SOLO_BATTLE_RULES,
  );
  return {
    enabled,
    setEnabled,
    battleRules,
    setBattleRules,
  };
}

interface UseSoloCampaignSubmitOptions {
  readonly router: Pick<NextRouter, 'push'>;
  readonly showToast: (toast: {
    message: string;
    variant: 'success' | 'error';
  }) => void;
}

export interface ISoloCampaignSubmit {
  readonly isSubmitting: boolean;
  readonly submitError: string | null;
  readonly submit: (derivation: SoloEnrollmentDerivation) => Promise<void>;
}

export function useSoloCampaignSubmit({
  router,
  showToast,
}: UseSoloCampaignSubmitOptions): ISoloCampaignSubmit {
  // One id per creation attempt: a retry after a lost response reuses it,
  // so the server can recognise a campaign it already created.
  const campaignIdRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submit = useCallback(
    async (derivation: SoloEnrollmentDerivation) => {
      // Refusals are already listed on the review step.
      if (inFlightRef.current || !derivation.ok) return;
      inFlightRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);
      campaignIdRef.current ??= crypto.randomUUID();
      const campaignId = campaignIdRef.current;
      try {
        await createSoloWorkspace(campaignId, derivation.enrollment);
        const name = derivation.enrollment.name.trim();
        // The campaign exists by now, so a missing file does not undo it.
        const saved = await saveRecoveryFile(campaignId, name).then(
          () => true,
          () => false,
        );
        showToast({
          message:
            `Campaign "${name}" created successfully! ` +
            (saved
              ? 'Keep its recovery file: it opens the campaign again if this browser loses its data.'
              : 'Its recovery file was not saved. Save it under Recovery File on the campaign page.'),
          variant: 'success',
        });
        await router.push(soloOperationsPath(campaignId));
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Failed to create campaign';
        setSubmitError(message);
        showToast({ message, variant: 'error' });
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [router, showToast],
  );

  return { isSubmitting, submitError, submit };
}
