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
