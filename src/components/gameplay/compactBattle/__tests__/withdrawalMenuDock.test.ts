import { renderHook } from '@testing-library/react';

import {
  useWithdrawalMenuDock,
  withdrawalMenuOffset,
} from '../useWithdrawalMenuDock';

jest.mock('../BattleSurface', () => ({
  useBattleSurface: () => ({ panel: 'menu' }),
}));

afterEach(() => {
  jest.restoreAllMocks();
});

const board = new DOMRect(0, 0, 568, 220);
const menu = new DOMRect(312, 0, 248, 144);

it('keeps the round bar anchor on open ground', () => {
  const cost = new DOMRect(280, 50, 24, 14);
  expect(withdrawalMenuOffset(menu, board, [], [cost])).toEqual({
    dx: 0,
    dy: 0,
  });
});

it('clears a split cost even when no friendly unit is under the menu', () => {
  const cost = new DOMRect(300, 50, 24, 14);
  expect(withdrawalMenuOffset(menu, board, [], [cost])).toEqual({
    dx: -264,
    dy: 0,
  });
});

it('uses the nearest clear side of a friendly unit', () => {
  const unit = new DOMRect(500, 40, 44, 44);
  expect(withdrawalMenuOffset(menu, board, [unit], [])).toEqual({
    dx: -64,
    dy: 0,
  });
});

it('moves the glass off an opponent when there is clear ground beside it', () => {
  const opponent = new DOMRect(500, 40, 44, 44);
  expect(withdrawalMenuOffset(menu, board, [], [], [opponent])).toEqual({
    dx: -64,
    dy: 0,
  });
});

it('stays by the round bar when an opponent leaves no room to slide sideways', () => {
  const phone = new DOMRect(0, 0, 390, 844);
  const question = new DOMRect(77, 48, 236, 144);
  const opponent = new DOMRect(173, 100, 44, 44);
  const ally = new DOMRect(173, 480, 44, 44);
  const cost = new DOMRect(183, 590, 24, 14);
  expect(
    withdrawalMenuOffset(question, phone, [ally], [cost], [opponent]),
  ).toEqual({ dx: 0, dy: 0 });
});

it('can still move below a friendly unit on a narrow phone', () => {
  const phone = new DOMRect(0, 0, 390, 844);
  const question = new DOMRect(77, 48, 236, 144);
  const ally = new DOMRect(173, 100, 44, 44);
  expect(withdrawalMenuOffset(question, phone, [ally], [], [ally])).toEqual({
    dx: 0,
    dy: 120,
  });
});

it('keeps the friendly unit clear when the only gap covers an opponent', () => {
  const ally = new DOMRect(500, 40, 44, 44);
  const opponent = new DOMRect(240, 40, 44, 44);
  expect(withdrawalMenuOffset(menu, board, [ally], [], [opponent])).toEqual({
    dx: -64,
    dy: 0,
  });
});

it('leaves a whole cost under the menu if there is no open ground', () => {
  const cost = new DOMRect(395, 50, 24, 14);
  expect(withdrawalMenuOffset(menu, menu, [], [cost])).toEqual({
    dx: 0,
    dy: 0,
  });
});

it('stays anchored when every alternative would leave the board', () => {
  const unit = new DOMRect(360, 40, 44, 44);
  expect(withdrawalMenuOffset(menu, menu, [unit], [])).toBeUndefined();
});

function mountMenu(obstacle: 'name' | 'token', rect: DOMRect) {
  const root = document.createElement('div');
  root.dataset.battleRoot = '';
  root.getBoundingClientRect = () => board;
  const mark = document.createElement('div');
  if (obstacle === 'name') mark.dataset.testid = 'tabletop-label';
  else mark.dataset.tokenMapPosition = '0,0';
  mark.getBoundingClientRect = () => rect;
  const panel = document.createElement('div');
  panel.dataset.battlePanel = 'menu';
  panel.style.cssText =
    '--edge: 0px; --tool-step: 0px; --three-tool-rows: 140px';
  const wrapper = document.createElement('div');
  panel.append(wrapper);
  root.append(mark, panel);
  panel.getBoundingClientRect = () => {
    const width = wrapper.hasAttribute('data-withdraw-options') ? 180 : 236;
    return new DOMRect(
      (board.width - width) / 2 + (parseFloat(panel.style.left) || 0),
      0,
      width,
      96,
    );
  };
  const resize = jest
    .spyOn(globalThis, 'ResizeObserver')
    .mockImplementation(() => ({
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    }));
  renderHook(() => useWithdrawalMenuDock({ current: wrapper }, 'actor'));
  const setQuestion = (open: boolean) => {
    wrapper.toggleAttribute('data-withdraw-options', open);
    resize.mock.calls[0][0]([], resize.mock.results[0].value);
  };
  return { panel, setQuestion };
}

it('only dodges tabletop names while the question replaces the menu', () => {
  const { panel, setQuestion } = mountMenu(
    'name',
    new DOMRect(340, 16, 60, 24),
  );
  expect(panel.style.left).toBe('');
  setQuestion(true);
  expect(panel.style.left).toBe('-38px');
  setQuestion(false);
  expect(panel.style.left).toBe('');
});

it('keeps the opening offset when the narrower question could fit at the anchor', () => {
  const { panel, setQuestion } = mountMenu(
    'token',
    new DOMRect(380, 16, 44, 44),
  );
  expect(panel.style.left).toBe('-26px');
  setQuestion(true);
  expect(panel.style.left).toBe('-26px');
});

it('reserves the third row even when the full menu only needs two', () => {
  const { panel } = mountMenu('token', new DOMRect(380, 110, 44, 44));
  expect(panel.style.left).toBe('-26px');
});

it('uses the narrower question at the anchor if a cost blocks the previous offset', () => {
  const question = new DOMRect(194, 0, 180, 96);
  const cost = new DOMRect(162, 20, 24, 14);
  expect(
    withdrawalMenuOffset(question, board, [], [cost], [], { dx: -26, dy: 0 }),
  ).toEqual({ dx: 0, dy: 0 });
});
