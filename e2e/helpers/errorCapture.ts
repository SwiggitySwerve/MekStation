import type { ConsoleMessage, Page } from '@playwright/test';

export interface IErrorCapture {
  consoleErrors: string[];
  pageErrors: string[];
  attach(page: Page): void;
  critical(): string[];
}

/**
 * Collects a page's console errors and uncaught errors; `critical` returns
 * those the caller's filter keeps, console errors first.
 */
export function newErrorCapture(
  isCritical: (line: string) => boolean,
): IErrorCapture {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  return {
    consoleErrors,
    pageErrors,
    attach(page: Page): void {
      page.on('console', (msg: ConsoleMessage) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err: Error) => {
        pageErrors.push(err.message);
      });
    },
    critical(): string[] {
      return [...consoleErrors, ...pageErrors].filter(isCritical);
    },
  };
}
