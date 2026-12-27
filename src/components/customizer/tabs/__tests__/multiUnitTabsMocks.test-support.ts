/**
 * Module mocks shared by the MultiUnitTabs suites. Import this before the
 * component so that it loads against them.
 */
const router = { push: jest.fn(), query: {} };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({ isValid: true }),
}));
jest.mock('@/components/customizer/dialogs/SaveUnitDialog', () => ({
  SaveUnitDialog: () => null,
}));
jest.mock('@/components/customizer/dialogs/UnitLoadDialog', () => ({
  UnitLoadDialog: () => null,
}));
jest.mock('../NewTabModal', () => ({ NewTabModal: () => null }));
jest.mock('../SavedHistoryDialog', () => ({ SavedHistoryDialog: () => null }));

export {};
