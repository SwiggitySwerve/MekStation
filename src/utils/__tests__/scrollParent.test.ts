import { scrollArrivalToTop, scrollParentOf } from '@/utils/scrollParent';

describe('scrollParentOf', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns the nearest ancestor with auto or scroll vertical overflow', () => {
    const outer = document.createElement('div');
    outer.style.overflowY = 'scroll';
    const inner = document.createElement('div');
    inner.style.overflowY = 'auto';
    const hidden = document.createElement('div');
    hidden.style.overflowY = 'hidden';
    const target = document.createElement('div');
    outer.append(inner);
    inner.append(hidden);
    hidden.append(target);
    document.body.append(outer);

    expect(scrollParentOf(target)).toBe(inner);
    expect(scrollParentOf(hidden)).toBe(inner);
    expect(scrollParentOf(inner)).toBe(outer);
  });

  it('returns null when no ancestor scrolls', () => {
    const target = document.createElement('div');
    document.body.append(target);

    expect(scrollParentOf(target)).toBeNull();
  });
});

describe('scrollArrivalToTop', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns the nearest scrolling ancestor to its top and leaves outer scrollers alone', () => {
    const outer = document.createElement('div');
    outer.style.overflowY = 'auto';
    outer.scrollTop = 300;
    const inner = document.createElement('main');
    inner.style.overflowY = 'auto';
    inner.scrollTop = 700;
    const target = document.createElement('section');
    outer.append(inner);
    inner.append(target);
    document.body.append(outer);

    scrollArrivalToTop(target);

    expect(inner.scrollTop).toBe(0);
    expect(outer.scrollTop).toBe(300);
  });
});
