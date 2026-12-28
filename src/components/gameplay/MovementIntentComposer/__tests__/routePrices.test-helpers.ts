/** What each speed offered for the draft says it costs. */
export function routePrices(): Record<string, string | null | undefined> {
  return Object.fromEntries(
    Array.from(
      document.querySelectorAll<HTMLElement>('[data-budget-mode]'),
      (option) => [
        option.dataset.budgetMode,
        option.querySelector('[data-route-price]')?.textContent,
      ],
    ),
  );
}
