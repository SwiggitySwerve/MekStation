import './damage.02.fragment';
import './damage.03.fragment';
import './damage.05.fragment';
import './damage.06.fragment';
import './damage.07.fragment';
import './damage.08.fragment';
import './damage.11.fragment';
import './damage.12.fragment';

// Mock roll2d6 for deterministic tests
jest.mock('../hitLocation', () => {
  const actual =
    jest.requireActual<typeof import('../hitLocation')>('../hitLocation');
  return {
    ...actual,
    roll2d6: jest.fn(),
  };
});
