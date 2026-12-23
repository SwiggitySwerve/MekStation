import type { Page } from '@playwright/test';

export interface ICaptureRequest {
  wave: string;
  invocationId: string;
  commandSequenceIndex: number;
  artifactPath: string;
  artifactDirectory: string;
}
export interface ICapturePolicy {
  readonly fixtureIds: readonly string[];
  readonly fixtureAliases: readonly string[];
  readonly fixtureAllowlistDigest: string;
  readonly barrierPolicyDigest: string;
}
export interface ICaptureSnapshot {
  fixtureIds: string[];
  fixtureAliases: string[];
  nonFixtureSentinels: string[];
  domState: unknown;
  appState: unknown;
  counters: Record<string, number>;
  barrierTripped: boolean;
}
export interface ICaptureInstrumentation {
  seedFixtures(policy: ICapturePolicy): Promise<void>;
  arm(barrierPolicy: unknown): Promise<void>;
  snapshot(): Promise<ICaptureSnapshot>;
}
export interface ICaptureTransaction {
  readonly contract: Readonly<Omit<ICaptureRequest, 'artifactDirectory'>>;
  prepare(): Promise<ICaptureSnapshot>;
  capture(writePng: (file: string) => Promise<unknown>): Promise<string>;
  /** Resolves to the attestation it appended. */
  publish(): Promise<Record<string, string>>;
}
export class Camp01CaptureInvalidError extends Error {
  constructor(message: string, options?: ErrorOptions);
}
export function capturePolicyFor(wave: string): ICapturePolicy;
export function captureEnvironment(
  environment: Readonly<Record<string, string | undefined>> | undefined,
): { CAMP01_CAPTURE_CONTRACT?: string };
export function captureRequestFromEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  artifactPath: string,
): ICaptureRequest | null;
export function openCaptureTransaction(
  input: ICaptureRequest,
  dependencies?: { instrumentation?: ICaptureInstrumentation },
): ICaptureTransaction;
export function createBrowserCaptureInstrumentation(
  page: Page,
): ICaptureInstrumentation;
