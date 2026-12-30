import { withdrawalMenuOffset } from '../useWithdrawalMenuDock';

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
