(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];

  // Los enlaces antiguos a la portada con filtros llevan ahora al archivo.
  const params = new URLSearchParams(location.search);
  const isHome = document.body.classList.contains('home');
  if (isHome && ['tema', 'evidencia', 'q', 'guardados', 'buscar'].some(key => params.has(key))) {
    location.replace('archivo/index.html' + location.search);
    return;
  }

  let frame = 0;
  const paintScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    const progress = $('#reading-progress');
    if (progress) progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    $('#site-header')?.classList.toggle('is-scrolled', scrollY > 80);
    frame = 0;
  };
  const requestScroll = () => { if (!frame) frame = requestAnimationFrame(paintScroll); };
  addEventListener('scroll', requestScroll, { passive: true });
  addEventListener('resize', requestScroll);
  paintScroll();

  let toastTimer;
  const toast = text => {
    const box = $('#toast');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 2800);
  };
  const copy = async (text, done) => {
    try { await navigator.clipboard.writeText(text); toast(done); return true; } catch (_) { return false; }
  };

  // Menú del móvil: funciona sin JavaScript; aquí solo se cierra al salir o al elegir.
  const menu = $('.nav-menu');
  if (menu) {
    document.addEventListener('click', event => {
      if (menu.open && (!menu.contains(event.target) || event.target.closest('.nav-sheet a'))) menu.open = false;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) { menu.open = false; $('summary', menu).focus(); }
    });
  }

  // Noticias guardadas, solo en este navegador.
  let saved = new Set();
  try {
    const stored = JSON.parse(localStorage.getItem('mnm-lecturas') || '[]');
    if (Array.isArray(stored)) saved = new Set(stored.filter(id => typeof id === 'string'));
  } catch (_) {}
  let refresh = () => {};
  const syncSaved = () => {
    $$('.save-button,[data-save-article]').forEach(button => {
      const on = saved.has(button.dataset.id), label = $('[data-save-label]', button);
      button.setAttribute('aria-pressed', String(on));
      if (label) label.textContent = on ? 'Guardada' : 'Guardar';
      else button.setAttribute('aria-label', on ? 'Quitar de guardadas' : 'Guardar noticia');
    });
    $$('[data-saved-count]').forEach(count => { count.textContent = saved.size; count.hidden = !saved.size; });
  };
  document.addEventListener('click', event => {
    const button = event.target.closest('.save-button,[data-save-article]');
    if (!button) return;
    const id = button.dataset.id, was = saved.has(id);
    if (was) saved.delete(id); else saved.add(id);
    let kept = true;
    try { localStorage.setItem('mnm-lecturas', JSON.stringify([...saved])); } catch (_) { kept = false; }
    syncSaved();
    refresh();
    toast(was ? 'Quitada de guardadas' : kept ? 'Guardada en este navegador' : 'Guardada hasta que cierres la página');
  });
  syncSaved();

  $('[data-copy]')?.addEventListener('click', async () => {
    if (!await copy($('link[rel=canonical]')?.href || location.href, 'Enlace copiado')) toast('No he podido copiarlo. Cópialo desde la barra del navegador');
  });
  $$('[data-copy-feed]').forEach(button => button.addEventListener('click', async () => {
    const field = $('input', button.parentElement);
    if (!await copy(field.value, 'Dirección copiada. Pégala en tu app de RSS')) { field.focus(); field.select(); toast('Está seleccionada: cópiala con tu teclado'); }
  }));

  // Glosario: la explicación se abre debajo del párrafo, sin salir de la noticia.
  $$('.term').forEach((term, index) => {
    const id = `palabra-${index}`;
    term.setAttribute('role', 'button');
    term.setAttribute('aria-expanded', 'false');
    const toggle = () => {
      const open = document.getElementById(id);
      if (open) { open.remove(); term.setAttribute('aria-expanded', 'false'); term.removeAttribute('aria-controls'); return; }
      const note = document.createElement('div');
      note.className = 'term-note';
      note.id = id;
      note.setAttribute('role', 'note');
      const name = document.createElement('strong');
      name.textContent = `${term.dataset.term}. `;
      const more = document.createElement('a');
      more.href = term.href;
      more.textContent = 'Ver el glosario';
      note.append(name, `${term.dataset.definition} `, more);
      let after = term.closest('p');
      while (after.nextElementSibling?.classList.contains('term-note')) after = after.nextElementSibling;
      after.after(note);
      term.setAttribute('aria-expanded', 'true');
      term.setAttribute('aria-controls', id);
    };
    term.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      toggle();
    });
    term.addEventListener('keydown', event => { if (event.key === ' ') { event.preventDefault(); toggle(); } });
  });

  // Archivo: buscador y filtros.
  const grid = $('#news-grid');
  if (!grid) return;
  const PAGE = 24;
  const cards = $$('[data-article]', grid), themes = $$('[data-theme]');
  const search = $('#search'), evidence = $('#evidence'), topic = $('#topic'), order = $('#order');
  const savedToggle = $('#saved-toggle'), chip = $('#hallmark-chip'), clear = $('#clear-filters');
  const has = (select, value) => [...select.options].some(option => option.value === value);
  const norm = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const NAMES = JSON.parse($('#hallmark-names').textContent);
  // Valores que usaban los enlaces de la versión anterior.
  const OLD = { clinical: '4', observational: '3', preclinical: 'preclinico', computational: 'otros', review: 'otros' };
  const level = OLD[params.get('evidencia')] || params.get('evidencia');
  let theme = themes.some(b => b.dataset.theme === params.get('para')) ? params.get('para') : 'todos';
  let hallmark = Object.hasOwn(NAMES, params.get('clave') || '') ? params.get('clave') : '';
  let onlySaved = params.get('guardados') === '1', limit = PAGE;
  if (has(evidence, level)) evidence.value = level;
  if (has(topic, params.get('tema'))) topic.value = params.get('tema');
  search.value = params.get('q') || '';

  const updateUrl = () => {
    const next = new URLSearchParams();
    if (theme !== 'todos') next.set('para', theme);
    if (hallmark) next.set('clave', hallmark);
    if (topic.value !== 'all') next.set('tema', topic.value);
    if (search.value.trim()) next.set('q', search.value.trim());
    if (evidence.value !== 'all') next.set('evidencia', evidence.value);
    if (onlySaved) next.set('guardados', '1');
    try { history.replaceState(null, '', location.pathname + (next.size ? `?${next}` : '')); } catch (_) {}
  };
  const inLevel = card => evidence.value === 'all' || card.dataset.level === evidence.value || (evidence.value === 'preclinico' && ['1', '2'].includes(card.dataset.level));
  const SORT = {
    newest: (a, b) => b.dataset.added.localeCompare(a.dataset.added),
    study: (a, b) => b.dataset.sort.localeCompare(a.dataset.sort),
    oldest: (a, b) => a.dataset.sort.localeCompare(b.dataset.sort),
    title: (a, b) => a.dataset.title.localeCompare(b.dataset.title, 'es'),
  };
  refresh = () => {
    const words = norm(search.value).split(/\s+/).filter(Boolean);
    const matches = cards.filter(card => (theme === 'todos' || card.dataset.themes.split(' ').includes(theme))
      && (!hallmark || card.dataset.hallmarks.split(' ').includes(hallmark))
      && (topic.value === 'all' || card.dataset.topic === topic.value)
      && inLevel(card) && (!onlySaved || saved.has(card.dataset.article))
      && words.every(word => norm(card.dataset.search).includes(word))).sort(SORT[order.value]);
    cards.forEach(card => { card.hidden = true; });
    matches.forEach((card, i) => { card.hidden = i >= limit; grid.append(card); });
    themes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.theme === theme)));
    savedToggle.setAttribute('aria-pressed', String(onlySaved));
    chip.hidden = !hallmark;
    chip.textContent = hallmark ? `Clave: ${NAMES[hallmark]} ×` : '';
    chip.setAttribute('aria-label', hallmark ? `Quitar la clave ${NAMES[hallmark]}` : '');
    const filtered = theme !== 'todos' || hallmark || topic.value !== 'all' || evidence.value !== 'all' || onlySaved || words.length;
    // Sin filtros no se anuncia ningún total: es una newsletter, no un inventario.
    $('#results-count').textContent = onlySaved && !saved.size ? 'Todavía no has guardado ninguna noticia'
      : filtered ? `${matches.length} ${matches.length === 1 ? 'noticia' : 'noticias'}` : 'Todas las noticias';
    $('#load-more').hidden = matches.length <= limit;
    $('#empty').hidden = matches.length > 0;
    clear.hidden = !filtered;
    updateUrl();
    requestScroll();
  };
  const change = action => () => { action?.(); limit = PAGE; refresh(); };
  themes.forEach(button => button.addEventListener('click', change(() => { theme = button.dataset.theme; })));
  search.addEventListener('input', change());
  [evidence, topic, order].forEach(select => select.addEventListener('change', change()));
  savedToggle.addEventListener('click', change(() => { onlySaved = !onlySaved; }));
  chip.addEventListener('click', change(() => { hallmark = ''; }));
  clear.addEventListener('click', change(() => { theme = 'todos'; hallmark = ''; topic.value = 'all'; evidence.value = 'all'; onlySaved = false; search.value = ''; }));
  $('#load-more').addEventListener('click', () => { const first = $$('[data-article]:not([hidden])', grid).length; limit += PAGE; refresh(); $$('[data-article]', grid)[first]?.querySelector('.card-title a').focus(); });
  refresh();
  if (params.has('buscar')) search.focus();
})();

// The camera travels along a conceptual helix. Scrolling remains native.
(() => {
  'use strict';
  const journey = document.querySelector('.dna-journey');
  const canvas = document.querySelector('#dna-canvas');
  if (!journey || !canvas) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const panels = [...journey.querySelectorAll('[data-dna-panel]')];
  let width = 0, height = 0, frame = 0;
  const clamp = n => Math.max(0, Math.min(1, n));
  function draw(progress) {
    ctx.fillStyle = '#071a25';
    ctx.fillRect(0, 0, width, height);
    const mobile = width < 700;
    const cameraY = progress * height * 3.6;
    const radius = Math.min(width * (mobile ? .32 : .145), height * .34);
    const pitch = height * .83;
    const tilt = -.26 + progress * .18;
    const centerX = width * (mobile ? .69 : .745) + Math.sin(progress * Math.PI) * width * .025;
    const centerY = height * (mobile ? .58 : .52);
    const zoom = 1 + Math.sin(progress * Math.PI) * .38;
    const project = (x, y, z) => {
      const scale = 1500 / (1500 - z) * zoom;
      return { x: centerX + (x * Math.cos(tilt) - y * Math.sin(tilt)) * scale,
        y: centerY + (x * Math.sin(tilt) + y * Math.cos(tilt)) * scale, z, scale };
    };
    // A deterministic particle field, with no loop when the page is idle.
    for (let i = 0; i < 64; i++) {
      const x = ((i * 137.51) % 997) / 997 * width;
      const y = ((i * 91.7 + progress * height * (i % 3 + 1) * .18) % height + height) % height;
      ctx.fillStyle = `rgba(175,216,198,${.06 + (i % 5) * .025})`;
      ctx.beginPath(); ctx.arc(x, y, i % 7 === 0 ? 1.6 : .7, 0, Math.PI * 2); ctx.fill();
    }
    const shapes = [];
    const step = mobile ? 9 : 7;
    const first = Math.floor((cameraY - height * 1.5) / step);
    const last = Math.ceil((cameraY + height * 1.5) / step);
    const point = (row, strand) => {
      const worldY = row * step;
      const theta = worldY / pitch * Math.PI * 2 + progress * Math.PI * 1.8 + strand * Math.PI;
      const wobble = Math.sin(worldY / 330) * radius * .1;
      return project(Math.cos(theta) * radius + wobble, worldY - cameraY, Math.sin(theta) * radius);
    };
    for (let row = first; row <= last; row++) {
      for (let strand = 0; strand < 2; strand++) {
        const p = point(row, strand), next = point(row + 1, strand);
        shapes.push({ type: 'strand', a: p, b: next, z: (p.z + next.z) / 2, strand });
        shapes.push({ type: 'bead', a: p, z: p.z, strand });
      }
      if (row % 5 === 0) {
        const a = point(row, 0), b = point(row, 1);
        shapes.push({ type: 'pair', a, b, z: (a.z + b.z) / 2, row });
      }
    }
    shapes.sort((a, b) => a.z - b.z);
    for (const shape of shapes) {
      const a = shape.a;
      if (a.y < -height * .5 || a.y > height * 1.5) continue;
      const depth = clamp((shape.z / radius + 1) / 2);
      const color = shape.strand ? '103,188,180' : '216,243,106';
      if (shape.type === 'strand') {
        ctx.strokeStyle = `rgba(${color},${.12 + depth * .55})`;
        ctx.lineWidth = (1.6 + depth * 2) * a.scale;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(shape.b.x, shape.b.y); ctx.stroke();
      } else if (shape.type === 'bead') {
        const r = (2.2 + depth * 2.8) * a.scale;
        const glow = ctx.createRadialGradient(a.x - r * .3, a.y - r * .3, 0, a.x, a.y, r);
        glow.addColorStop(0, `rgba(${depth > .55 ? '244,255,210' : color},${.45 + depth * .5})`);
        glow.addColorStop(.6, `rgba(${color},${.18 + depth * .65})`);
        glow.addColorStop(1, `rgba(${color},.03)`);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill();
      } else {
        const b = shape.b;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        ctx.lineWidth = 1.1 * a.scale;
        ctx.strokeStyle = 'rgba(216,243,106,.35)';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mid.x - 2, mid.y); ctx.stroke();
        ctx.strokeStyle = 'rgba(103,188,180,.35)';
        ctx.beginPath(); ctx.moveTo(mid.x + 2, mid.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        for (let j = 1; j < 9; j++) {
          const x = a.x + (b.x - a.x) * j / 9;
          const y = a.y + (b.y - a.y) * j / 9;
          ctx.fillStyle = j < 5 ? 'rgba(216,243,106,.32)' : 'rgba(103,188,180,.32)';
          ctx.beginPath(); ctx.arc(x, y, 1.5 * a.scale, 0, Math.PI * 2); ctx.fill();
        }
        if (!mobile && shape.row % 20 === 0 && Math.abs(a.x - b.x) > 120) {
          ctx.font = '10px "Work Sans", sans-serif';
          ctx.fillStyle = 'rgba(216,243,106,.55)';
          ctx.fillText(shape.row % 40 === 0 ? 'A — T' : 'C — G', mid.x - 13, mid.y - 9);
        }
      }
    }
  }
  function paint() {
    frame = 0;
    if (motion.matches) return;
    const bounds = journey.getBoundingClientRect();
    if (bounds.bottom < 0 || bounds.top > window.innerHeight) return;
    const compact = window.matchMedia('(max-width: 760px), (max-height: 500px) and (max-width: 1000px)').matches;
    const travel = compact ? height * .6 : bounds.height - height;
    const progress = clamp(-bounds.top / Math.max(1, travel));
    journey.style.setProperty('--dna-progress', progress);
    journey.dataset.dnaProgress = progress.toFixed(3);
    draw(progress * .32);
  }
  function requestPaint() { if (!frame) frame = requestAnimationFrame(paint); }
  function resize() {
    if (motion.matches) return;
    const stage = journey.querySelector('.dna-stage');
    width = stage.clientWidth; height = stage.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    requestPaint();
  }
  function setMotionMode() {
    journey.classList.toggle('dna-ready', !motion.matches);
    if (motion.matches) {
      panels.forEach(panel => { panel.style.removeProperty('opacity'); panel.style.removeProperty('transform'); panel.inert = false; panel.removeAttribute('aria-hidden'); });
    } else resize();
  }
  window.addEventListener('scroll', requestPaint, { passive: true });
  window.addEventListener('resize', resize);
  motion.addEventListener('change', setMotionMode);
  setMotionMode();
})();
