/** What the GM and guest rebuild-gate suites both build and assert. */
import type {
  CampaignLifecycleRefusalCode,
  ICampaignCommandRefusal,
} from '@/lib/campaign/lifecycle/campaignLifecycleState';

/** A refusal as received, with no server-named action unless one is given. */
export function refusal(
  code: CampaignLifecycleRefusalCode,
  recoveryAction: string | null = null,
): ICampaignCommandRefusal {
  return { code, recoveryAction };
}

/**
 * Asserts the anti-dead-button contract on one control: disabled, and
 * pointing at an element that EXISTS and actually says something. A
 * `data-` attribute is not a reason - nothing reads it to a human.
 */
export function expectDisabledWithReason(control: HTMLElement): void {
  expect(control).toBeDisabled();
  const describedBy = control.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  const reason = document.getElementById(describedBy as string);
  expect(reason).not.toBeNull();
  expect((reason as HTMLElement).textContent?.trim() ?? '').not.toBe('');
}
