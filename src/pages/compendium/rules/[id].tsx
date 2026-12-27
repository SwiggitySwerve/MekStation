import { useRouter } from 'next/router';
/**
 * Rule Section Detail Page - Redirect
 * Redirects to the combined construction rules page with anchor.
 */
import React, { useEffect } from 'react';

import { RULE_SECTIONS } from '@/components/compendium/compendium.constants';

export default function RuleSectionRedirect(): React.ReactElement | null {
  const router = useRouter();
  const { id } = router.query;

  useEffect(() => {
    if (typeof id === 'string') {
      // Validate section ID and redirect to combined page with anchor
      if (RULE_SECTIONS.some((section) => section.id === id)) {
        router.replace(`/compendium/rules#${id}`);
      } else {
        // Invalid section - redirect to rules index
        router.replace('/compendium/rules');
      }
    }
  }, [id, router]);

  // Show nothing while redirecting
  return null;
}
