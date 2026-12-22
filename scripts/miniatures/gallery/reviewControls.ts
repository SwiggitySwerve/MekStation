/**
 * Standalone review.html behavior. All evidence stays local and is written
 * to text nodes. Changing crops does not request or decode another image.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { GALLERY_SHEET } from './reviewLayout';

const artist = GALLERY_SHEET.stages.find(({ key }) => key === 'original')!;

export const REVIEW_CONTROLS = String.raw`
(() => {
  const node = id => document.getElementById(id);
  const rows = JSON.parse(node('records').textContent);
  const query = node('query'), choice = node('choice'), category = node('category');
  const stage = node('stage'), level = node('level'), camera = node('camera');
  const zoom = node('zoom'), viewer = node('viewer'), evidence = node('evidence'), note = node('note');
  const prev = node('prev'), next = node('next'), flip = node('flip'), full = node('full');
  const pair = node('pair'), original = node('original'), canvas = node('artist-crop');
  const permalink = node('permalink');
  const targets = new Map();
  const focusPanel = node('focus-panel'), focused = node('focused');
  let targetId;
  let viewingSwap = false;
  const alignment = row => row.error === undefined && row.checks ? row.alignment || [] : [];
  const search = rows.map(row => [
    row.referenceId, row.chassis, row.modelId, row.stockId, ...row.variantIds,
    row.configuration, row.error, ...row.issues,
    ...row.stock.flatMap(entry => entry.problems.flatMap(p => [p.label, p.detail])),
    ...alignment(row).flatMap(m => [m.seat, m.style, m.instanceId, m.source, m.issue]),
    ...(row.customAlignment || []).flatMap(m => [m.seat, m.style, m.section]),
  ].join(' ').toLowerCase());
  let matches = [];
  let artist = false, whole = false, paired = false;
  let drawing;

  function add(parent, tag, text) {
    const child = document.createElement(tag);
    child.textContent = text;
    parent.append(child);
    return child;
  }
  function list(id, items) {
    const parent = node(id);
    parent.replaceChildren();
    for (const text of items) add(parent, 'li', text);
    parent.hidden = !items.length;
  }
  function describeStock(row, pictured) {
    node('info').textContent = [row.configuration, row.modelId, pictured ? 'Stock shown' : 'Stock ID', row.stockId].join(' · ');
    const panel = node('stock-findings');
    panel.replaceChildren();
    panel.hidden = !row.stock.length;
    if (panel.hidden) return;
    const current = row.stock.find(entry => entry.id === row.stockId);
    const others = row.stock.filter(entry => entry !== current);
    function describe(parent, entry, label) {
      add(parent, 'h3', label);
      for (const problem of entry.problems) {
        const line = add(parent, 'p', '');
        add(line, 'strong', problem.label + ' · ');
        line.append(problem.detail);
      }
    }
    if (current) {
      describe(panel, current, (pictured ? 'Pictured' : 'Selected') + ' stock · ' + current.id);
      if (current.problems.some(p => p.key === 'unsupported'))
        add(panel, 'p', 'The swap library has no matching model for these items. Parts on the artist print may remain in place.');
    }
    if (others.length) {
      const details = add(panel, 'details', '');
      const types = new Set(others.flatMap(entry => entry.problems.map(p => p.label)));
      add(details, 'summary', 'Other stock variants (' + others.length + ') · ' + [...types].join(', '));
      details.open = others.length <= 2;
      for (const entry of others) describe(details, entry, entry.id);
    }
  }
  function measurements(row) {
    const body = node('alignment');
    body.replaceChildren();
    targets.clear();
    // Pin a zoom to the same physical area, even when the replacement is
    // absent on the stock or damaged stage. Whole-unit view follows the stage.
    viewingSwap = !viewer.hidden && !!row.customAlignment?.length &&
      (targetId ? viewingSwap : stage.value === 'custom' || stage.value === 'damaged');
    const all = viewingSwap ? row.customAlignment : alignment(row);
    const mounts = all.filter(m => !m.level || m.level === level.value);
    const control = node('level-control');
    const location = viewer.hidden && all.length ? document.querySelector('.identity') : document.querySelector('.settings');
    if (control.parentElement !== location) location.append(control);
    node('alignment-title').textContent = (viewingSwap ? 'Custom' : 'Stock') +
      ' mount alignment · ' + level.selectedOptions[0].textContent;
    node('measurements').hidden = !mounts.length;
    // Surface the requested evidence first, keeping the seat order within each group.
    const priority = m => category.value === 'turned' && m.turned ? 2 : Number(!!m.issue);
    for (const mount of mounts.sort((a, b) => priority(b) - priority(a))) {
      const tr = body.insertRow();
      const label = add(tr, 'th', mount.style);
      label.scope = 'row';
      if (mount.instanceId) label.title = mount.instanceId;
      const id = mount.instanceId;
      let seat = mount.seat;
      if (!viewer.hidden && mount.level === level.value && mount.focus &&
          typeof id === 'string' && id.trim() && mounts.filter(m => m.instanceId === id).length === 1) {
        // The same socket can carry two or more copies of one weapon.
        // Number them by identity so flagged rows moving to the top never renumber the mounts.
        const copies = mounts.filter(m => m.style === mount.style && m.seat === mount.seat && m.instanceId)
          .map(m => m.instanceId).sort();
        if (copies.length > 1) seat += ' · ' + (copies.indexOf(id) + 1) + ' of ' + copies.length;
        const name = mount.style + ' · ' + seat;
        const button = add(label, 'button', 'Zoom');
        button.setAttribute('aria-label', 'Zoom to ' + name);
        button.setAttribute('aria-controls', 'original zoom');
        button.onclick = () => {
          targetId = targetId === id && !whole ? undefined : id;
          whole = false;
          if (!targetId) followStage();
          crop();
          if (targetId) viewer.scrollIntoView?.({ block: 'nearest' });
        };
        targets.set(id, { mount, button, name });
      }
      add(label, 'span', seat);
      if (viewingSwap)
        add(label, 'span', mount.section + (mount.lost ? ' · Lost with left torso' : ' · Survives left torso loss'));
      if (mount.source) add(label, 'span', mount.source);
      if (mount.bore) {
        const angle = value => Number.isFinite(value) ? value.toFixed(1) + '°' : '—';
        add(label, 'span', 'Plate angles in columns · Bore yaw ' + angle(mount.bore.yaw) +
          ' · pitch ' + angle(mount.bore.pitch));
      }
      if (mount.turned) add(label, 'span', 'Turned').className = 'turn';
      if (mount.issue) {
        tr.classList.add('flagged');
        add(label, 'strong', mount.issue);
      }
      for (const key of ['yaw','pitch','roll','width','height','depth']) {
        const value = mount[key];
        const angle = key === 'yaw' || key === 'pitch' || key === 'roll';
        const cell = add(tr, 'td', Number.isFinite(value) ?
          value.toFixed(angle ? 1 : 2) + (angle ? '°' : '') : '—');
        cell.dataset.label = key;
      }
    }
  }

  // This is a projected location, even when another part covers the mount.
  // Leave armor around the weapon and keep both crops inside their camera cell.
  function region(box) {
    if (!box) return;
    const { x, y, width, height } = box;
    const w = canvas.width, h = canvas.height;
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
        x >= w || y >= h || x + width <= 0 || y + height <= 0) return;
    const fraction = Math.min(1, Math.max(0.3, 2 * width / w, 2 * height / h));
    const sw = w * fraction, sh = h * fraction;
    return {
      left: Math.max(0, Math.min(w - sw, x + (width - sw) / 2)),
      top: Math.max(0, Math.min(h - sh, y + (height - sh) / 2)),
      width: sw, height: sh,
    };
  }
  function updateFocus(sheet) {
    let selected;
    let available = false;
    for (const [id, { mount, button, name }] of targets) {
      const area = sheet && region(mount.focus[camera.value]);
      button.hidden = !area;
      available ||= !!area;
      if (id === targetId && area) selected = { area, name };
      button.setAttribute('aria-pressed', String(!!area && id === targetId && !whole));
    }
    if (!selected) targetId = undefined;
    node('zoom-help').hidden = !available;
    focusPanel.hidden = !selected || whole;
    focused.textContent = focusPanel.hidden ? '' : (viewingSwap ? 'Custom' : 'Stock') + ' mount · ' + selected.name;
    return !whole && selected ? selected.area :
      { left: 0, top: 0, width: canvas.width, height: canvas.height };
  }
  function compare(enabled) {
    pair.setAttribute('aria-pressed', String(enabled));
    original.hidden = node('artist-title').hidden = !enabled;
    original.removeAttribute('href');
    if (enabled) original.href = zoom.getAttribute('href');
  }
  function crop() {
    const sheet = zoom.firstElementChild;
    const area = updateFocus(sheet);
    if (!sheet) return;
    const row = matches[choice.selectedIndex];
    const fit = stage.selectedOptions[0], view = camera.selectedOptions[0];
    const x = artist ? ${artist.x} : Number(fit.dataset.x);
    const title = artist ? '${artist.title}' : fit.textContent;
    const y = Number(view.dataset.y);
    const identity = row.chassis + ' · ' + row.stockId + ' · ' + level.value + ' · ';
    const action = (focused.textContent ? ' · ' + focused.textContent : '') + '. Open the full-size sheet.';
    compare(paired && !whole);
    if (paired && !whole) {
      const caption = '${artist.title} · ' + view.textContent;
      node('artist-title').textContent = '${artist.title}';
      canvas.setAttribute('aria-label', identity + caption + action);
      // Never show the previous chassis while the new sheet is loading.
      canvas.hidden = !sheet.complete || !sheet.naturalWidth;
      if (!canvas.hidden) drawing.drawImage(sheet, ${artist.x} + area.left, y + area.top,
        area.width, area.height, 0, 0, canvas.width, canvas.height);
    }
    zoom.classList.toggle('full', whole);
    sheet.style.width = whole ? '' : 100 * ${GALLERY_SHEET.width} / area.width + '%';
    sheet.style.left = -100 * (x + area.left) / area.width + '%';
    sheet.style.top = -100 * (y + area.top) / area.height + '%';
    flip.setAttribute('aria-pressed', String(!whole && artist));
    full.setAttribute('aria-pressed', String(whole));
    const description = whole ? 'Full sheet · both cameras' : title + ' · ' + view.textContent;
    node('shown').textContent = paired && !whole ? title : description;
    sheet.alt = identity + description + action;
  }
  function setLink(row) {
    const hash = row ? '#' + encodeURIComponent(row.referenceId) : '';
    permalink.hidden = !row || row.error !== undefined;
    if (permalink.hidden) permalink.removeAttribute('href');
    else permalink.setAttribute('href', hash);
    if (location.hash === hash) return;
    try {
      history.replaceState(history.state, '', hash || location.href.split('#')[0]);
    } catch (error) {
      // Some browsers forbid updating file URLs. The explicit link still works.
      if (error.name !== 'SecurityError') throw error;
    }
  }
  function show(index) {
    const row = matches[index];
    setLink(row);
    choice.selectedIndex = index;
    choice.disabled = !row;
    prev.disabled = !row || index === 0;
    next.disabled = !row || index === matches.length - 1;
    node('count').textContent = row ? 'Candidate ' + (index + 1) + ' of ' + matches.length : 'No matches';
    document.querySelector('main').hidden = !row;
    const failed = !row || row.error !== undefined;
    evidence.hidden = failed;
    evidence.removeAttribute('href');
    viewer.hidden = failed || !row.views;
    zoom.removeAttribute('href');
    if (viewer.hidden) {
      compare(false);
      zoom.replaceChildren();
      updateFocus(null);
    }
    if (!row) return;
    node('name').textContent = row.chassis;
    describeStock(row, !viewer.hidden);
    node('badge').textContent = row.status.badge;
    node('badge').classList.toggle('clear', row.status.filters.includes('geometry'));
    list('flags', row.status.reasons);
    const measured = !failed && row.checks;
    node('fit').textContent = measured ? row.clear + ' of ' + row.variants + ' stock fits clear' : '';
    node('seats').textContent = measured ? row.seats + ' studio seats' : '';
    node('removed').textContent = measured ? row.removed + ' studio removals · ' + row.checks.paired + ' of ' + row.checks.requested + ' paired' : '';
    measurements(row);
    const id = encodeURIComponent(row.referenceId);
    if (!failed) evidence.href = 'candidates/' + id + '.json';
    note.hidden = !viewer.hidden;
    note.textContent = failed ? row.error : 'No comparison sheets were requested for this model.';
    if (!viewer.hidden) {
      const url = 'sheets/' + id + '.' + level.value + '.png';
      zoom.href = url;
      if (zoom.firstElementChild?.getAttribute('src') !== url) {
        const sheet = document.createElement('img');
        sheet.onload = () => { if (sheet.isConnected && paired) crop(); };
        sheet.onerror = () => {
          if (!sheet.isConnected) return;
          describeStock(row, false);
          compare(false);
          zoom.replaceChildren();
          updateFocus(null);
          zoom.removeAttribute('href');
          node('shown').textContent = '';
          note.hidden = false;
          zoom.hidden = true;
          pair.disabled = flip.disabled = full.disabled = true;
          note.textContent = 'Could not open ' + url;
        };
        pair.disabled = drawing === null;
        zoom.hidden = flip.disabled = full.disabled = false;
        zoom.replaceChildren(sheet);
        sheet.src = url;
      }
      crop();
    }
    node('summary').textContent = 'Issues across both levels (' + row.issues.length + ')';
    list('issues', row.issues);
  }
  function filter(referenceId) {
    const term = query.value.trim().toLowerCase();
    matches = rows.filter((row, i) =>
      (category.value === 'all' || row.status.filters.includes(category.value)) && search[i].includes(term));
    choice.replaceChildren(...matches.map(row => new Option(row.chassis + ' · ' + row.referenceId)));
    browse(Math.max(0, matches.findIndex(row => row.referenceId === referenceId)));
  }
  function browse(index) {
    artist = false;
    targetId = undefined;
    if (category.value === 'turned' && matches[index]) {
      const turns = alignment(matches[index]).filter(m => m.turned);
      if (!turns.some(m => !m.level || m.level === level.value)) level.value = turns[0].level;
    }
    show(index);
  }
  query.oninput = () => filter();
  category.onchange = () => {
    if (category.value === 'turned') stage.value = 'stock';
    filter();
  };
  window.onhashchange = () => {
    const id = location.hash.slice(1);
    const index = matches.findIndex(row => row.referenceId === id);
    if (index >= 0) browse(index);
    else if (rows.some(row => row.referenceId === id)) {
      query.value = '';
      category.value = 'all';
      filter(id);
    }
  };
  choice.onchange = () => browse(choice.selectedIndex);
  level.onchange = () => show(choice.selectedIndex);
  function followStage() {
    const row = matches[choice.selectedIndex];
    if (!targetId && row?.customAlignment?.length) measurements(row);
  }
  node('reset-focus').onclick = () => { targetId = undefined; followStage(); crop(); };
  stage.onchange = () => { artist = whole = false; followStage(); crop(); };
  camera.onchange = () => { whole = false; crop(); };
  flip.onclick = () => { artist = whole || !artist; paired = whole = false; crop(); };
  pair.onclick = () => {
    drawing ??= canvas.getContext('2d');
    if (!drawing) {
      pair.disabled = true;
      pair.title = 'This browser cannot draw a second view. Use Compare artist & fit.';
      return;
    }
    drawing.globalCompositeOperation = 'copy';
    paired = whole || !paired;
    artist = whole = false;
    crop();
  };
  full.onclick = () => { whole = !whole; crop(); };
  prev.onclick = () => browse(choice.selectedIndex - 1);
  next.onclick = () => browse(choice.selectedIndex + 1);
  document.onkeydown = event => {
    const toggle = event.key.toLowerCase() === 'a' && !event.repeat;
    if (!node('shortcuts').checked || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.target.closest?.('input, textarea, select, [contenteditable]') ||
        (event.target.closest?.('[tabindex="0"]') && !(toggle && event.target.closest?.('#alignment button')))) return;
    if (event.key === 'ArrowRight' && !next.disabled) next.click();
    else if (event.key === 'ArrowLeft' && !prev.disabled) prev.click();
    else if (toggle && !viewer.hidden && !flip.disabled) flip.click();
    else return;
    event.preventDefault();
  };
  filter(location.hash.slice(1));
})();
`;
