/* FlexiMed patient app */
(function () {
  const FM = window.FM, t = FM.t, esc = FM.esc, LS = FM.LS, sb = FM.sb;
  const $ = s => document.querySelector(s);
  const app = $('#app');

  /* ── State ─────────────────────────────────────────────────────────────── */
  const S = {
    region: LS.get('region', null),
    profile: LS.get('profile', null),          // {name, age, sex, country, demo}
    caseId: LS.get('caseId', null),
    caseRow: LS.get('caseRow', null),
    messages: [], consults: [], events: [],
    compare: [],
    lowData: LS.get('lowData', false),
    ref: null, user: null, channel: null
  };
  const qs = new URLSearchParams(location.search);
  if (qs.get('ref')) LS.set('ref', qs.get('ref').slice(0, 40));
  if (qs.get('region') && FM.packs[qs.get('region')]) { S.region = qs.get('region'); LS.set('region', S.region); }
  S.ref = LS.get('ref', null);
  if (qs.get('demo') != null && !S.profile) {
    if (!S.region) { S.region = 'global'; LS.set('region', 'global'); }
    LS.set('lang', qs.get('lang') && window.FM_LANGS[qs.get('lang')] ? qs.get('lang') : (S.region === 'global' ? 'en' : FM.pack(S.region).defaultLang));
    S.autoDemo = true;
  }
  FM.lang = LS.get('lang', null) || (S.region ? FM.pack(S.region).defaultLang : 'en');
  const pack = () => FM.pack(S.region || 'global');

  const DEMO = {
    gcc: { name: 'Ahmed Al-Rashidi', age: 52, sex: 'male', country: 'UAE' },
    kenya: { name: 'Grace Wanjiru', age: 58, sex: 'female', country: 'Kenya' },
    nigeria: { name: 'Chinedu Okafor', age: 61, sex: 'male', country: 'Nigeria' },
    indonesia: { name: 'Siti Rahmawati', age: 47, sex: 'female', country: 'Indonesia' },
    global: { name: 'Alex Morgan', age: 45, sex: 'male', country: '' }
  };
  if (S.autoDemo) {
    S.profile = Object.assign({ demo: true }, DEMO[S.region] || DEMO.global);
    LS.set('profile', S.profile);
    if (!location.hash || location.hash === '#/welcome') history.replaceState(null, '', location.pathname + location.search + '#/home');
  }

  function setLang(l) {
    FM.lang = l; LS.set('lang', l);
    document.documentElement.lang = l;
    document.documentElement.dir = window.FM_RTL.includes(l) ? 'rtl' : 'ltr';
  }
  setLang(FM.lang);
  function applyBrand() {
    const b = pack().brand || {};
    document.documentElement.style.setProperty('--brand', b.color || '#0B7A6E');
  }

  /* ── Helpers ───────────────────────────────────────────────────────────── */
  let toastT;
  function toast(msg) {
    let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.style.display = 'block';
    clearTimeout(toastT); toastT = setTimeout(() => el.style.display = 'none', 2800);
  }
  function sheet(html, onMount) {
    const sc = document.createElement('div'); sc.className = 'scrim';
    sc.innerHTML = '<div class="sheet">' + html + '</div>';
    sc.addEventListener('click', e => { if (e.target === sc) sc.remove(); });
    document.body.appendChild(sc);
    if (onMount) onMount(sc);
    return sc;
  }
  const go = h => { location.hash = h; };
  function procOptions(sel) {
    return window.FM_PROCEDURES.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${p.icon} ${esc(FM.proc(p.id))}</option>`).join('');
  }

  /* ── Backend: anonymous visitor session, outbox for offline use ─────────── */
  async function ensureUser() {
    if (!sb) throw new Error('nobackend');
    const { data: { session } } = await sb.auth.getSession();
    if (session && session.user) { S.user = session.user; return session.user; }
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) throw error;
    S.user = data.user; return data.user;
  }
  const outbox = { get: () => LS.get('outbox', []), set: v => LS.set('outbox', v) };
  async function flushOutbox() {
    const box = outbox.get(); if (!box.length || !FM.online || !sb) return;
    const rest = [];
    for (const item of box) {
      try {
        if (item.type === 'case') { const row = await insertCase(item.payload); onCaseCreated(row); }
        else if (item.type === 'msg') await sb.from('messages').insert(item.payload);
        else if (item.type === 'event') await sb.from('case_events').insert(item.payload);
      } catch (e) { rest.push(item); }
    }
    outbox.set(rest);
    if (box.length !== rest.length) { toast(t('sent')); render(); }
  }
  async function insertCase(payload) {
    await ensureUser();
    const { data, error } = await sb.from('cases').insert(payload).select().single();
    if (error) throw error;
    return data;
  }
  function onCaseCreated(row) {
    S.caseId = row.id; S.caseRow = row; LS.set('caseId', row.id); LS.set('caseRow', row);
    subscribe();
  }
  async function loadCase() {
    if (!sb || !S.caseId || !FM.online) return;
    try {
      await ensureUser();
      const [{ data: c }, { data: m }, { data: ev }, { data: mine }] = await Promise.all([
        sb.from('cases').select('*').eq('id', S.caseId).maybeSingle(),
        sb.from('messages').select('*').eq('case_id', S.caseId).order('created_at'),
        sb.from('case_events').select('*').eq('case_id', S.caseId).order('created_at'),
        sb.from('cases').select('id,ref,status,request,created_at').order('created_at', { ascending: false }).limit(10)
      ]);
      S.myCases = mine || [];
      if (c) { S.caseRow = c; LS.set('caseRow', c); }
      else { S.caseId = null; S.caseRow = null; LS.del('caseId'); LS.del('caseRow'); }
      S.messages = m || []; S.events = ev || [];
    } catch (e) { console.warn(e); }
  }
  async function loadConsults() {
    if (!sb || !FM.online) { S.consults = LS.get('consults', []); return; }
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { S.consults = []; return; }
      const { data } = await sb.from('consults').select('*').order('scheduled_at');
      S.consults = data || []; LS.set('consults', S.consults);
    } catch (e) {}
  }
  function subscribe() {
    if (!sb || !S.caseId || S.lowData) return;
    if (S.channel) sb.removeChannel(S.channel);
    S.channel = sb.channel('case-' + S.caseId)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cases', filter: 'id=eq.' + S.caseId }, p => {
        const before = S.caseRow && S.caseRow.status;
        S.caseRow = p.new; LS.set('caseRow', p.new);
        if (before !== p.new.status) toast('🔔 ' + t('st_' + p.new.status));
        if (['case', 'home'].includes(route().name)) render();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'case_id=eq.' + S.caseId }, p => {
        if (!S.messages.find(m => m.id === p.new.id)) S.messages.push(p.new);
        if (p.new.sender !== 'patient' && route().name !== 'case') toast('💬 ' + p.new.body.slice(0, 60));
        drawChat();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'case_events', filter: 'case_id=eq.' + S.caseId }, p => {
        S.events.push(p.new); if (route().name === 'case') render();
      })
      .subscribe();
  }
  async function addEvent(kind, detail) {
    if (!S.caseId) { toast(t('need_case')); return false; }
    const payload = { case_id: S.caseId, kind, detail: detail || {} };
    try {
      if (!FM.online) throw new Error('offline');
      await ensureUser();
      const { error } = await sb.from('case_events').insert(payload); if (error) throw error;
    } catch (e) { outbox.set(outbox.get().concat([{ type: 'event', payload }])); }
    return true;
  }

  /* ── Router ────────────────────────────────────────────────────────────── */
  function route() {
    const h = (location.hash || '#/home').slice(2).split('/');
    return { name: h[0] || 'home', a: h[1] ? decodeURIComponent(h[1]) : null, b: h[2] ? decodeURIComponent(h[2]) : null };
  }
  const TABS = [['home', '🏠', 'nav_home'], ['find', '🔎', 'nav_find'], ['case', '📋', 'nav_case'], ['card', '🪪', 'nav_card'], ['more', '☰', 'nav_more']];
  function frame(inner, active) {
    const pk = pack(), b = pk.brand || {};
    const partner = b.partner ? `<div class="partner-tag">${esc(b.partner)}</div>` : (S.ref ? `<div class="partner-tag">${t('partner_via')} ${esc(S.ref)}</div>` : '');
    return `<div class="demo-bar">${t('demo')}</div>
    <header class="top"><div class="brand">
      <div class="grow"><div class="logo-mark">${b.name && b.name !== 'FlexiMed' ? esc(b.name) : 'Flexi<b>Med</b>'}</div>${partner}</div>
      ${FM.online ? '' : `<span class="net">${t('offline')}</span>`}
      <button class="chip-region" data-act="region">${pk.flag} ${esc(S.region === 'global' ? t('global_label') : pk.label)} · ${pk.currency} · ${FM.lang.toUpperCase()}</button>
    </div></header>
    <main class="fade">${inner}</main>
    <nav class="tabbar">${TABS.map(([r, ic, k]) => `<a class="tab ${active === r ? 'on' : ''}" href="#/${r}"><span class="ic">${ic}</span>${t(k)}</a>`).join('')}</nav>`;
  }

  async function render() {
    const r = route();
    applyBrand();
    if (!S.region || !S.profile) { if (r.name !== 'welcome' && r.name !== 'cardview') return go('/welcome'); }
    const V = VIEWS[r.name] || VIEWS.home;
    const html = await V(r);
    app.innerHTML = html;
    app.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', ACT[el.dataset.act] || (() => {})));
    if (V.mount) V.mount(r);
    window.scrollTo(0, 0);
  }

  /* ── Views ─────────────────────────────────────────────────────────────── */
  const VIEWS = {};

  VIEWS.welcome = () => {
    const sel = S.region || 'global';
    const pk = FM.pack(sel);
    return `<div class="welcome fade">
      <div class="logo-mark" style="font-size:28px">Flexi<b>Med</b></div>
      <div class="tiny" style="color:rgba(255,255,255,.55);margin-top:3px">${t('tagline')}</div>
      <h1>${t('welcome_title')}</h1><p>${t('welcome_sub')}</p>
      <button class="btn full" data-start="demo" style="margin-top:20px">${t('try_demo')} →</button>
      <div class="tiny" style="color:rgba(255,255,255,.55);text-align:center;margin-top:6px">${t('skip_note')}</div>
      <div class="lbl" style="color:rgba(255,255,255,.6);margin-top:20px">${t('choose_region')} · <span style="text-transform:none">${t('optional')}</span></div>
      <div class="regions">${['global', 'gcc', 'kenya', 'nigeria', 'indonesia'].map(id => { const p = FM.pack(id); return `<button class="reg ${id === sel ? 'on' : ''}" data-reg="${id}" ${id === 'global' ? 'style="grid-column:1/-1"' : ''}><span class="f">${p.flag}</span><b>${esc(id === 'global' ? t('global_label') : p.label)}</b><span>${id === 'global' ? 'English · USD' : p.languages.map(l => window.FM_LANGS[l]).join(' · ') + ' · ' + p.currency}</span></button>`; }).join('')}
      </div>
      <div class="lbl" style="color:rgba(255,255,255,.6)">${t('choose_language')}</div>
      <div class="langs" style="margin-top:8px">${(sel === 'global' ? Object.keys(window.FM_LANGS) : pk.languages.concat(pk.languages.includes('en') ? [] : ['en'])).map(l => `<button class="lang ${l === FM.lang ? 'on' : ''}" data-lang="${l}">${window.FM_LANGS[l]}</button>`).join('')}</div>
      <div style="margin-top:auto" class="col">
        <div class="row" style="gap:8px"><input class="input grow" id="w-name" placeholder="${t('your_name')}" style="background:rgba(255,255,255,.95)"><button class="btn line" data-start="own">${t('continue')}</button></div>
        <div class="tiny" style="color:rgba(255,255,255,.45);text-align:center;margin-top:6px">${t('demo')}</div>
      </div></div>`;
  };
  VIEWS.welcome.mount = () => {
    app.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => { S.region = b.dataset.reg; LS.set('region', S.region); setLang(FM.pack(S.region).defaultLang); render(); });
    app.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { if (!S.region) { S.region = 'global'; LS.set('region', 'global'); } setLang(b.dataset.lang); render(); });
    app.querySelectorAll('[data-start]').forEach(b => b.onclick = () => {
      if (!S.region) { S.region = 'global'; LS.set('region', 'global'); }
      const own = b.dataset.start === 'own', nm = ($('#w-name').value || '').trim();
      if (own && !nm) { $('#w-name').focus(); return; }
      const base = DEMO[S.region] || DEMO.global;
      S.profile = own ? { name: nm, age: '', sex: '', country: pack().homeCountry, demo: false } : Object.assign({ demo: true }, base);
      LS.set('profile', S.profile); go('/home');
    });
  };

  VIEWS.home = () => {
    const pk = pack(), D = window.FM_DATA;
    const hs = D.hospitals.filter(h => (pk.destinations || []).includes(h.k));
    const nd = hs.reduce((a, h) => a + h.nd, 0);
    const c = S.caseRow;
    const caseCard = c ? `<a class="card row" href="#/case" style="margin-top:12px;color:inherit">
        <div class="av">📋</div><div class="grow"><div class="small muted">${t('case_ref')} ${esc(c.ref)}</div>
        <div style="font-weight:700">${esc(FM.proc(c.request.proc))}</div><div class="small" style="color:var(--saff)">${t('st_' + c.status)}</div></div><span class="flip">›</span></a>` : '';
    const first = (S.profile.name || '').split(' ')[0];
    return frame(`<section class="hero">
        <div class="eyebrow">${t('hello')}${first ? ', ' + esc(first) : ''}</div>
        <h1>${t('home_q')}</h1>
        <div class="search" style="margin-bottom:8px"><span>⭐</span><select id="pop" class="grow" style="border:none;outline:none;background:transparent;font-size:14px;min-width:0"><option value="">${t('popular')}</option>${popular().map(x => `<option value="${x.id}">${FM.P[x.id].icon} ${esc(FM.proc(x.id))} · ${x.n} ${t('specialists')}</option>`).join('')}</select></div>
        <div class="tiny" style="color:rgba(255,255,255,.55);margin:0 0 6px 4px;position:relative">${t('or_search')}</div>
        <form class="search" id="srch"><span>🔎</span><input id="q" autocomplete="off" placeholder="${t('search_ph')}" list="plist"><datalist id="plist">${window.FM_PROCEDURES.map(p => `<option value="${esc(FM.proc(p.id))}">`).join('')}</datalist></form>
        <div class="stats"><div class="stat"><b>${hs.length}</b><span>${t('partners_n')}</span></div><div class="stat"><b>${nd.toLocaleString()}</b><span>${t('doctors_n')}</span></div><div class="stat"><b>${pk.destinations.length}</b><span>${t('countries_n')}</span></div></div>
      </section>${caseCard}
      <div class="sec-h">${t('t_find')}</div>
      <div class="hscroll">${window.FM_PROCEDURES.slice(0, 10).map(p => `<a class="chip" href="#/find/${p.id}">${p.icon} ${esc(FM.proc(p.id))}</a>`).join('')}</div>
      <div class="tiles" style="margin-top:14px">
        <a class="tile" href="#/find"><span class="ic">🏥</span>${t('t_find')}</a>
        <a class="tile" href="#/consult"><span class="ic">📹</span>${t('t_consult')}</a>
        <a class="tile" href="#/case"><span class="ic">📋</span>${t('t_case')}</a>
        <a class="tile" href="#/finance"><span class="ic">💳</span>${t('t_finance')}</a>
        <a class="tile" href="#/travel"><span class="ic">✈️</span>${t('t_travel')}</a>
        <a class="tile" href="#/wellness"><span class="ic">🌿</span>${t('t_wellness')}</a>
      </div>
      <div class="sec-h">${t('how_title')}</div>
      <div class="steps">${[1, 2, 3, 4, 5, 6].map(i => `<div class="step ${i === 4 ? 'panel' : ''}"><div class="n">${i}</div>${t('s' + i)}</div>`).join('')}</div>`, 'home');
  };
  VIEWS.home.mount = () => {
    const f = $('#srch'), q = $('#q');
    const pick = () => {
      const v = (q.value || '').toLowerCase().trim(); if (!v) return go('/find');
      const hit = window.FM_PROCEDURES.find(p => FM.proc(p.id).toLowerCase() === v)
        || window.FM_PROCEDURES.find(p => FM.proc(p.id).toLowerCase().includes(v) || window.FM_I18N.en['p_' + p.id].toLowerCase().includes(v) || p.g.includes(v));
      go('/find/' + (hit ? hit.id : ''));
    };
    f.onsubmit = e => { e.preventDefault(); pick(); };
    q.addEventListener('change', pick);
    $('#pop').onchange = e => { if (e.target.value) go('/find/' + e.target.value); };
  };
  /* Treatments ranked by how many matching specialists the partner network has for this region */
  const popCache = {};
  function popular() {
    const key = S.region || 'global';
    if (!popCache[key]) popCache[key] = window.FM_PROCEDURES.map(p => ({ id: p.id, n: FM.match(p.id, pack()).reduce((a, x) => a + (x.n || 0), 0) }))
      .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
    return popCache[key];
  }

  VIEWS.find = (r) => {
    const pk = pack();
    const procId = r.a && FM.P[r.a] ? r.a : null;
    if (!procId) {
      const groups = {};
      window.FM_PROCEDURES.forEach(p => (groups[p.g] = groups[p.g] || []).push(p));
      return frame(`<h1 class="page-h">${t('find_title')}</h1><p class="page-sub">${t('pick_procedure')}</p>
        <div class="sec-h">⭐ ${t('popular')}</div><div class="chips">${popular().slice(0, 8).map(x => `<a class="chip teal" href="#/find/${x.id}">${FM.P[x.id].icon} ${esc(FM.proc(x.id))} · ${x.n}</a>`).join('')}</div>
        ${Object.keys(groups).map(g => `<div class="sec-h">${esc(FM.group(g))}</div><div class="col">${groups[g].map(p => `<a class="card row" href="#/find/${p.id}" style="color:inherit;margin:0"><span style="font-size:22px">${p.icon}</span><div class="grow"><b>${esc(FM.proc(p.id))}</b><div class="small muted">${Object.keys(p.price).filter(k => pk.destinations.includes(k)).map(k => FM.flag(k)).join(' ')} · ${p.stay} ${t('stay')}</div></div><span class="flip muted">›</span></a>`).join('')}</div>`).join('')}`, 'find');
    }
    const p = FM.P[procId];
    const dest = r.b || 'all';
    const all = FM.match(procId, pk);
    const dests = [...new Set(all.map(x => x.k))];
    const shown = dest === 'all' ? all : all.filter(x => x.k === dest);
    const by = {}; shown.forEach(x => (by[x.k] = by[x.k] || []).push(x));
    const lim = dest === 'all' ? 3 : 25;
    return frame(`<a class="small" href="#/find"><span class="flip">‹</span> ${t('back')}</a>
      <h1 class="page-h">${p.icon} ${esc(FM.proc(procId))}</h1>
      <div class="hscroll" style="margin:8px 0 6px"><a class="chip ${dest === 'all' ? 'on' : ''}" href="#/find/${procId}">${t('all')}</a>${dests.map(k => `<a class="chip ${dest === k ? 'on' : ''}" href="#/find/${procId}/${k}">${FM.flag(k)} ${esc(FM.country(k))}</a>`).join('')}</div>
      <div class="note small" style="margin:6px 0 4px">${t('indicative')}</div>
      ${Object.keys(by).length ? Object.keys(by).map(k => `<div class="dest-h"><span class="flag">${FM.flag(k)}</span>${esc(FM.country(k))}<span class="right price">${FM.range(p.price[k], pk)}</span></div>
        ${by[k].slice(0, lim).map(x => resCard(x, procId)).join('')}
        ${by[k].length > lim ? `<a class="btn line sm full" href="#/find/${procId}/${k}">${t('show_more')} (${by[k].length - lim})</a>` : ''}`).join('')
        : `<div class="card center muted">${t('no_results')}</div>`}
      <div id="cmpbar"></div>`, 'find');
  };
  function resCard(x, procId) {
    const sel = S.compare.includes(x.h.id);
    return `<div class="res ${sel ? 'sel' : ''}"><div class="res-h">
      <div class="av">${FM.initials(x.h.n)}</div>
      <div class="grow"><b>${esc(x.h.n)}</b><div class="small muted">${esc(x.h.c)}${x.h.s ? ', ' + esc(x.h.s) : ''} · ${x.h.nd} ${t('doctors_n')}</div></div>
      <div class="score">${x.score}<small>${t('match')}</small></div></div>
      <div class="why">${x.why.map(w => `<span class="chip ${w.c}">${esc(w.t)}</span>`).join('')}</div>
      <div class="row"><a class="btn sm grow" href="#/hospital/${x.h.id}/${procId}">${t('view')}</a>
      <button class="btn line sm" data-cmp="${x.h.id}">${sel ? '✓ ' : ''}${t('compare')}</button></div></div>`;
  }
  VIEWS.find.mount = (r) => {
    app.querySelectorAll('[data-cmp]').forEach(b => b.onclick = () => {
      const id = b.dataset.cmp, i = S.compare.indexOf(id);
      if (i >= 0) S.compare.splice(i, 1); else { if (S.compare.length >= 3) S.compare.shift(); S.compare.push(id); }
      render();
    });
    const bar = $('#cmpbar');
    if (bar && S.compare.length >= 2) bar.innerHTML = `<div style="position:sticky;bottom:78px;margin-top:10px"><button class="btn navy full" data-go="compare">⚖️ ${t('compare_sel')} (${S.compare.length})</button></div>`;
    const g = app.querySelector('[data-go=compare]'); if (g) g.onclick = () => go('/compare/' + r.a);
  };

  VIEWS.compare = (r) => {
    const pk = pack(), p = FM.P[r.a];
    const rows = FM.match(r.a, pk).filter(x => S.compare.includes(x.h.id));
    if (!p || rows.length < 2) { setTimeout(() => go('/find/' + (r.a || '')), 0); return ''; }
    const line = (label, f) => `<tr><td class="small muted" style="padding:8px 6px">${label}</td>${rows.map(x => `<td style="padding:8px 6px;font-size:13px">${f(x)}</td>`).join('')}</tr>`;
    return frame(`<a class="small" href="#/find/${r.a}"><span class="flip">‹</span> ${t('back')}</a>
      <h1 class="page-h">⚖️ ${esc(FM.proc(r.a))}</h1>
      <div class="card" style="overflow-x:auto;padding:6px"><table style="width:100%;border-collapse:collapse">
      <tr><td></td>${rows.map(x => `<td style="padding:8px 6px"><b style="font-size:13px">${esc(x.h.n)}</b><div class="tiny muted">${FM.flag(x.k)} ${esc(x.h.c)}</div></td>`).join('')}</tr>
      ${line(t('match'), x => `<span class="score" style="display:inline-block">${x.score}</span>`)}
      ${line(t('quote'), x => `<span class="price" style="font-size:13px">${FM.range(x.price, pk)}</span>`)}
      ${line(t('specialists'), x => x.n || '–')}
      ${line(t('avg_exp'), x => x.h.ae || '–')}
      ${line('✈️', x => (pk.flightHours[x.k] != null ? pk.flightHours[x.k] + ' h' : '–'))}
      ${line('', x => `<a class="btn xs" href="#/request/${x.h.id}/${r.a}">${t('request_plan')}</a>`)}
      </table></div><div class="note small" style="margin-top:10px">${t('indicative')}</div>`, 'find');
  };

  /* Doctors for the chosen treatment first, then other specialists, then radiology & pathology */
  function hospDocs(h, g) {
    const all = FM.docsBy[h.id] || [];
    const main = g ? all.filter(d => d.g.includes(g)) : [];
    const rest = all.filter(d => !main.includes(d));
    const isDiag = d => d.g.includes('diagnostics') && d.g.every(x => x === 'diagnostics' || x === 'general');
    return { main, other: rest.filter(d => !isDiag(d)), diag: rest.filter(isDiag) };
  }
  VIEWS.hospital = (r) => {
    const h = FM.H[r.a]; if (!h) { setTimeout(() => go('/find'), 0); return ''; }
    const pk = pack(), procId = r.b && FM.P[r.b] ? r.b : null, g = procId ? FM.P[procId].g : null;
    const { main, other, diag } = hospDocs(h, g);
    const all = FM.docsBy[h.id] || [];
    const fee = all.length ? Math.min(...all.map(d => d.f || 25)) : 25;
    const otherSpecs = [...new Set(other.map(d => d.sp).filter(Boolean))].slice(0, 6);
    return frame(`<a class="small" href="${procId ? '#/find/' + procId : '#/find'}"><span class="flip">‹</span> ${t('back')}</a>
      <div class="row" style="margin:8px 0 4px"><div class="av" style="width:52px;height:52px;font-size:17px">${FM.initials(h.n)}</div>
      <div class="grow"><h1 class="page-h" style="font-size:22px;margin:0">${esc(h.n)}</h1><div class="small muted">${FM.flag(h.k)} ${esc(h.c)}${h.s ? ', ' + esc(h.s) : ''}, ${esc(FM.country(h.k))}</div></div></div>
      ${procId ? `<div class="chip teal" style="margin:8px 0 2px">${FM.P[procId].icon} ${esc(FM.proc(procId))}</div>` : ''}
      <div class="chips" style="margin:10px 0">${h.g.filter(x => x !== 'general').slice(0, 8).map(x => `<span class="chip ${x === g ? 'teal' : ''}">${esc(FM.group(x))}</span>`).join('')}</div>
      <div class="grid2" style="margin-bottom:12px"><a class="btn" href="#/request/${h.id}/${procId || ''}">${t('request_plan')}</a><a class="btn line" href="#/consult/${h.id}">📹 ${t('book_consult')}</a></div>
      ${h.p ? `<div class="card"><div class="card-t" style="margin-bottom:6px">${t('about')}</div><div class="small" style="color:var(--text2)">${esc(h.p)}</div></div>` : ''}
      ${g ? `<div class="sec-h">${esc(FM.tf('spec_for', { g: FM.group(g) }))} · ${main.length}</div>
        <div id="docs-main">${main.length ? docList(main, 0, 10, pk, h, 'main') : `<div class="note small">${t('no_spec')}</div>`}</div>
        ${other.length ? `<div class="sec-h" style="color:var(--text3)">${t('other_specs')} · ${other.length}</div>
        <div class="small muted" style="margin:-4px 0 8px">${esc(otherSpecs.join(' · '))}${other.length > otherSpecs.length ? ' …' : ''}</div>
        <div id="docs-other"><button class="btn line sm full" data-more-other="0">${t('show_other')} (${other.length})</button></div>` : ''}`
      : `<div class="sec-h">${t('doctors')} · ${other.length}</div><div id="docs-other">${docList(other, 0, 10, pk, h, 'other')}</div>`}
      ${diag.length ? `<div class="sec-h" style="color:var(--text3)">🔬 ${esc(FM.group('diagnostics'))} · ${diag.length}</div>
        <div id="docs-diag"><button class="btn line sm full" data-more-diag="0">${t('show_more')} (${diag.length})</button></div>` : ''}
      <div class="note small center" style="margin-top:10px">${t('consult_from')} ${FM.money(fee, pk)}</div>`, 'find');
  };
  function docList(docs, from, n, pk, h, key) {
    return docs.slice(from, from + n).map(d => `<div class="res" style="padding:11px"><div class="res-h">
      <div class="av" style="width:38px;height:38px;font-size:12.5px">${FM.initials(d.n)}</div>
      <div class="grow"><b style="font-size:14px">${esc(d.n)}</b><div class="small muted">${esc(d.sp || t('spec_unlisted'))}${d.q ? ' · ' + esc(d.q) : ''}</div>
      <div class="tiny" style="margin-top:3px">${d.e ? `<span class="chip gold">${d.e} ${t('exp_years')}</span> ` : ''}<span class="chip">📹 ${FM.money(d.f || 25, pk)}</span></div></div>
      <a class="btn xs line" href="#/consult/${h.id}/${d.id}">${t('book')}</a></div></div>`).join('')
      + (docs.length > from + n ? `<button class="btn line sm full" data-more-${key}="${from + n}">${t('show_more')} (${docs.length - from - n})</button>` : '');
  }
  VIEWS.hospital.mount = (r) => {
    const h = FM.H[r.a]; if (!h) return;
    const g = r.b && FM.P[r.b] ? FM.P[r.b].g : null;
    const lists = hospDocs(h, g);
    const wire = () => ['main', 'other', 'diag'].forEach(key => app.querySelectorAll('[data-more-' + key + ']').forEach(b => b.onclick = () => {
      const from = +b.getAttribute('data-more-' + key);
      b.insertAdjacentHTML('beforebegin', docList(lists[key], from, from === 0 ? 10 : 12, pack(), h, key)); b.remove(); wire();
    }));
    wire();
  };

  VIEWS.request = (r) => {
    const pk = pack(), h = FM.H[r.a] || null, procId = (r.b && FM.P[r.b]) ? r.b : (h ? (window.FM_PROCEDURES.find(p => h.g.includes(p.g)) || {}).id : 'knee');
    const pr = S.profile || {};
    return frame(`<a class="small" href="javascript:history.back()"><span class="flip">‹</span> ${t('back')}</a>
      <h1 class="page-h">${t('req_title')}</h1><p class="page-sub">${t('req_sub')}</p>
      <form id="rq" class="card">
        <div class="field"><label>${t('pick_procedure')}</label><select class="input" name="proc">${procOptions(procId)}</select></div>
        <div class="field"><label>${t('hospital_choice')}</label><select class="input" name="hosp">${hospOptions(procId, h ? h.id : '')}</select></div>
        <div class="field"><label>${t('f_name')}</label><input class="input" name="name" required value="${esc(pr.name || '')}"></div>
        <div class="grid2"><div class="field"><label>${t('f_age')}</label><input class="input" name="age" inputmode="numeric" value="${esc(pr.age || '')}"></div>
          <div class="field"><label>${t('f_sex')}</label><select class="input" name="sex"><option value=""></option><option value="male" ${pr.sex === 'male' ? 'selected' : ''}>${t('male')}</option><option value="female" ${pr.sex === 'female' ? 'selected' : ''}>${t('female')}</option></select></div></div>
        <div class="field"><label>${t('f_country')}</label><input class="input" name="country" value="${esc(pr.country || pk.homeCountry || '')}"></div>
        <div class="field"><label>${t('f_phone')}</label><input class="input" name="phone" inputmode="tel"></div>
        <div class="field"><label>${t('f_when')}</label><div class="seg" id="when">${['asap', 'm1', 'm3'].map((k, i) => `<button type="button" data-v="${k}" class="${i === 1 ? 'on' : ''}">${t(k)}</button>`).join('')}</div></div>
        <label class="check"><input type="checkbox" name="companion" checked> ${t('f_companion')}</label>
        <div class="field"><label>${t('f_notes')}</label><textarea class="input" name="notes"></textarea></div>
        <div class="field"><label>${t('f_upload')}</label><input class="input" type="file" name="files" multiple accept=".pdf,.jpg,.jpeg,.png"><div class="tiny muted">${t('upload_note')}</div></div>
        <label class="check"><input type="checkbox" name="consent" required> ${t('f_consent')}</label>
        <button class="btn full" id="rq-go">${t('submit')}</button>
      </form>`, 'find');
  };
  function hospOptions(procId, selId) {
    const list = FM.match(procId, pack());
    return list.slice(0, 40).map(x => `<option value="${x.h.id}" ${x.h.id === selId ? 'selected' : ''}>${FM.flag(x.k)} ${esc(x.h.n)} (${esc(x.h.c)})</option>`).join('')
      || (selId && FM.H[selId] ? `<option value="${selId}" selected>${esc(FM.H[selId].n)}</option>` : '');
  }
  VIEWS.request.mount = () => {
    const f = $('#rq');
    f.proc.onchange = () => { f.hosp.innerHTML = hospOptions(f.proc.value, f.hosp.value); };
    let when = 'm1';
    app.querySelectorAll('#when button').forEach(b => b.onclick = () => { when = b.dataset.v; app.querySelectorAll('#when button').forEach(x => x.classList.toggle('on', x === b)); });
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = $('#rq-go'); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${t('sending')}`;
      const h = FM.H[f.hosp.value];
      const patient = { name: f.name.value.trim(), age: f.age.value.trim(), sex: f.sex.value, country: f.country.value.trim(), phone: f.phone.value.trim(), companion: f.companion.checked };
      S.profile = Object.assign({}, S.profile, { name: patient.name, age: patient.age, sex: patient.sex, country: patient.country }); LS.set('profile', S.profile);
      const request = { proc: f.proc.value, hospital_id: h ? h.id : null, hospital: h ? h.n : null, dest: h ? h.k : null, when, notes: f.notes.value.trim(), files: [] };
      const payload = { region: S.region, lang: FM.lang, currency: pack().currency, partner_code: S.ref, patient, request };
      try {
        if (!FM.online || !sb) throw new Error('offline');
        const user = await ensureUser();
        const files = [...(f.files.files || [])].slice(0, 5);
        for (const file of files) {
          const path = user.id + '/' + Date.now() + '-' + file.name.replace(/[^\w.\-]/g, '_').slice(0, 60);
          const { error } = await sb.storage.from('reports').upload(path, file, { upsert: false });
          if (!error) request.files.push({ path, name: file.name, size: file.size });
        }
        const row = await insertCase(payload);
        onCaseCreated(row);
        await sb.from('messages').insert({ case_id: row.id, sender: 'patient', author: patient.name, body: '👋 ' + FM.proc(request.proc) + (h ? ' · ' + h.n : '') });
        toast(t('sent')); go('/case');
      } catch (err) {
        console.warn(err);
        if (String(err.message || err).match(/anonymous|signups/i)) { toast('Anonymous sign-ins are switched off in Supabase.'); btn.disabled = false; btn.textContent = t('submit'); return; }
        outbox.set(outbox.get().concat([{ type: 'case', payload }]));
        S.caseRow = Object.assign({ id: null, ref: 'pending', status: 'submitted', created_at: new Date().toISOString() }, payload); LS.set('caseRow', S.caseRow);
        toast(t('saved_offline')); go('/case');
      }
    };
  };

  VIEWS.case = async () => {
    await loadCase();
    const c = S.caseRow, pk = pack();
    if (!c) return frame(`<h1 class="page-h">${t('case_title')}</h1><div class="card center"><p class="muted" style="margin:10px 0 14px">${t('no_case')}</p><a class="btn" href="#/find">${t('t_find')}</a></div>`, 'case');
    const idx = FM.STATUSES.indexOf(c.status);
    const plan = c.plan, rv = c.review;
    const planHtml = plan && idx >= 2 ? `<div class="plan" style="margin-top:14px">
        <div class="plan-top"><div class="tiny" style="opacity:.6;text-transform:uppercase;letter-spacing:.1em">${t('plan_title')}</div>
        <div style="font-weight:700;font-size:17px;margin-top:3px">${esc(plan.hospital || '')}</div><div class="small" style="opacity:.75">${esc(plan.doctor || '')}</div>
        <div class="row" style="margin-top:10px"><div class="grow"><div class="tiny" style="opacity:.6">${t('quote')}</div><div class="mono" style="font-size:22px">${FM.money(plan.quote_usd || 0, pk)}</div></div>
        ${pk.currency !== 'USD' ? `<div class="small" style="opacity:.6">≈ USD ${Number(plan.quote_usd || 0).toLocaleString()}</div>` : ''}</div></div>
        <div class="plan-body">${plan.summary ? `<div class="small" style="white-space:pre-wrap;color:var(--text2)">${esc(plan.summary)}</div>` : ''}
        ${plan.includes && plan.includes.length ? `<div class="lbl" style="margin:10px 0 5px">${t('includes')}</div><div class="chips">${plan.includes.map(i => `<span class="chip teal">✓ ${esc(i)}</span>`).join('')}</div>` : ''}
        ${plan.valid_until ? `<div class="tiny muted" style="margin-top:8px">${t('valid_until')} ${esc(plan.valid_until)}</div>` : ''}
        ${rv && rv.decision === 'approved' ? `<div class="review"><div class="seal">✓</div><div><div class="small"><b>${t('reviewed_by')} ${esc(rv.reviewer || '')}</b>, ${t('panel')}</div>
          <div class="tiny muted">${rv.reviewed_at ? new Date(rv.reviewed_at).toLocaleString() : ''}</div>${rv.patient_note ? `<div class="small" style="margin-top:4px">${esc(rv.patient_note)}</div>` : ''}</div></div>` : ''}
        ${c.status === 'plan_ready' ? `<div class="grid2" style="margin-top:12px"><button class="btn" data-act="accept">${t('accept_plan')}</button><a class="btn line" href="#/finance">💳 ${t('t_finance')}</a></div>` : ''}
        </div></div>` : '';
    const evs = (S.events || []).slice(-4).reverse().map(e => `<div class="small row" style="padding:5px 0;border-bottom:1px dashed var(--border)"><span>${evIcon(e.kind)}</span><span class="grow">${esc(evLabel(e))}</span><span class="tiny muted">${FM.timeAgo(e.created_at)}</span></div>`).join('');
    const others = (S.myCases || []).filter(x => x.id !== c.id);
    return frame(`<div class="row"><h1 class="page-h grow">${t('case_title')}</h1><span class="chip mono">${esc(c.ref)}</span></div>
      ${others.length ? `<div class="hscroll" style="margin:4px 0 10px"><span class="chip on">${esc(FM.proc(c.request.proc))}</span>${others.map(x => `<button class="chip" data-case="${x.id}">${esc(FM.proc(x.request.proc))} · ${t('st_' + x.status)}</button>`).join('')}</div>` : ''}
      <div class="card row"><span style="font-size:26px">${(FM.P[c.request.proc] || {}).icon || '🏥'}</span><div class="grow"><b>${esc(FM.proc(c.request.proc))}</b><div class="small muted">${c.request.hospital ? FM.flag(c.request.dest) + ' ' + esc(c.request.hospital) : ''}</div></div></div>
      <div class="card" style="margin-top:10px"><div class="tl">${FM.STATUSES.slice(0, 7).map((s, i) => `<div class="tl-i ${i < idx ? 'done' : i === idx ? 'now' : ''}"><div class="tl-d">${i < idx ? '✓' : i + 1}</div><div><div class="tl-t">${t('st_' + s)}</div>${i === 1 ? `<div class="tl-s">${t('s4')}</div>` : ''}</div></div>`).join('')}</div>
      <div class="note small">🩺 ${t('review_note')}</div></div>
      ${planHtml}
      ${evs ? `<div class="card" style="margin-top:10px">${evs}</div>` : ''}
      <div class="card" style="margin-top:10px"><div class="card-h"><div class="av" style="width:34px;height:34px">💬</div><div class="card-t grow">${t('chat_title')}</div><a class="btn xs line" href="#/consult">📹</a></div>
        <div class="chat" id="chat"></div>
        <form class="composer" id="cmp"><input class="input" id="cmsg" maxlength="2000" placeholder="${t('chat_ph')}" autocomplete="off"><button class="btn sm">${t('send')}</button></form></div>
      <div class="grid2" style="margin-top:10px"><a class="btn line sm" href="#/travel">✈️ ${t('t_travel')}</a><a class="btn line sm" href="#/card">🪪 ${t('t_card')}</a></div>`, 'case');
  };
  const evIcon = k => ({ visa_letter: '📄', preauth: '🛡️', loan_precheck: '💳', deposit_test: '💳', concierge: '🧳', consult_booked: '📹', plan_accepted: '✅', note: '📝' }[k] || '•');
  function evLabel(e) {
    const d = e.detail || {};
    return ({ visa_letter: t('visa_letter'), preauth: t('preauth'), loan_precheck: t('precheck'), deposit_test: t('pay_deposit') + (d.method ? ' · ' + d.method : ''), concierge: t('concierge'), plan_accepted: t('accept_plan'), consult_booked: t('booked') }[e.kind]) || d.text || e.kind;
  }
  function drawChat() {
    const box = $('#chat'); if (!box) return;
    const msgs = [{ sender: 'coordinator', body: t('chat_hello'), created_at: (S.caseRow && S.caseRow.created_at) || new Date().toISOString(), author: '' }].concat(S.messages);
    box.innerHTML = msgs.map(m => `<div class="msg ${m.sender === 'patient' ? 'me' : m.sender === 'system' ? 'sys' : 'them'}">${esc(m.body)}<div class="meta">${m.sender === 'coordinator' && m.author ? esc(m.author) + ' · ' : ''}${FM.timeAgo(m.created_at)}</div></div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  VIEWS.case.mount = () => {
    drawChat();
    app.querySelectorAll('[data-case]').forEach(b => b.onclick = async () => {
      S.caseId = b.dataset.case; LS.set('caseId', S.caseId); S.messages = []; S.events = []; subscribe(); render();
    });
    const f = $('#cmp'); if (!f) return;
    f.onsubmit = async e => {
      e.preventDefault();
      const v = $('#cmsg').value.trim(); if (!v || !S.caseId) { if (!S.caseId) toast(t('saved_offline')); return; }
      $('#cmsg').value = '';
      const payload = { case_id: S.caseId, sender: 'patient', author: S.profile.name, body: v };
      const temp = Object.assign({ id: 'tmp' + Date.now(), created_at: new Date().toISOString() }, payload);
      S.messages.push(temp); drawChat();
      try {
        if (!FM.online) throw new Error('offline');
        const { data, error } = await sb.from('messages').insert(payload).select().single(); if (error) throw error;
        const i = S.messages.indexOf(temp); if (i >= 0) S.messages[i] = data;
      } catch (err) { outbox.set(outbox.get().concat([{ type: 'msg', payload }])); }
    };
  };

  /* A room opens 15 minutes before the booked time and stays open for 2 hours.
     Anyone can still join early in the demo. */
  function consultState(c) {
    const ms = new Date(c.scheduled_at).getTime() - Date.now();
    return ms <= 15 * 60000 && ms > -120 * 60000 ? 'live' : ms > 0 ? 'later' : 'past';
  }
  function consultCard(c) {
    const st = consultState(c), url = 'https://meet.jit.si/' + encodeURIComponent(c.room);
    const who = c.doctor_name ? esc(c.doctor_name) + (c.hospital_name ? '<div class="tiny muted">' + esc(c.hospital_name) + '</div>' : '') : esc(FM.group(c.specialty) || c.specialty);
    return `<div class="card"><div class="row"><div class="av">${st === 'live' ? '🟢' : '📹'}</div><div class="grow"><b>${who}</b>
      <div class="small muted">${new Date(c.scheduled_at).toLocaleString(FM.lang, { dateStyle: 'medium', timeStyle: 'short' })}${c.interpreter ? ' · ' + t('interpreter') : ''}</div></div></div>
      <div class="row" style="margin-top:9px"><span class="chip ${st === 'live' ? 'green' : ''}">${st === 'live' ? t('room_open') : st === 'later' ? t('room_opens') : t('room_past')}</span>
      <a class="btn sm ${st === 'live' ? '' : 'line'} right" target="_blank" rel="noopener" href="${url}">${st === 'live' ? t('join_call') : t('join_early')}</a></div></div>`;
  }
  VIEWS.consult = async (r) => {
    await loadConsults();
    const pk = pack(), h = r.a ? FM.H[r.a] : null, d = r.b ? FM.D[r.b] : null;
    const groups = ['cardiac', 'ortho', 'onco', 'neuro', 'fertility', 'transplant', 'eye', 'dental', 'cosmetic', 'kidney', 'gastro', 'women', 'child', 'general'];
    const g0 = d && d.g[0] ? d.g[0] : (S.caseRow ? (FM.P[S.caseRow.request.proc] || {}).g : 'cardiac');
    const dt = new Date(Date.now() + 86400000); dt.setHours(10, 0, 0, 0);
    const local = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const langs = [...new Set(pk.languages.concat(['en']))];
    const mine = S.consults.filter(c => c.status !== 'cancelled').sort((x, y) => new Date(y.scheduled_at) - new Date(x.scheduled_at));
    return frame(`<h1 class="page-h">📹 ${t('consult_title')}</h1><p class="page-sub">${t('consult_sub')}</p>
      ${mine.length ? `<div class="sec-h">${t('consults_mine')}</div>${mine.slice(0, 3).map(consultCard).join('')}` : ''}
      ${d ? `<div class="card row" style="margin-top:10px"><div class="av">${FM.initials(d.n)}</div><div class="grow"><b>${esc(d.n)}</b><div class="small muted">${esc(d.sp)} · ${esc(h ? h.n : '')}</div></div><span class="chip">${FM.money(d.f || 25, pk)}</span></div>`
        : h ? `<div class="card row" style="margin-top:10px"><div class="av">${FM.initials(h.n)}</div><div class="grow"><b>${esc(h.n)}</b><div class="small muted">${FM.flag(h.k)} ${esc(h.c)}</div></div></div>` : ''}
      <form id="cf" class="card" style="margin-top:10px">
        <div class="field"><label>${t('f_specialty')}</label><select class="input" name="spec">${groups.map(g => `<option value="${g}" ${g === g0 ? 'selected' : ''}>${esc(FM.group(g))}</option>`).join('')}</select></div>
        <div class="field"><label>${t('when_l')}</label><div class="seg" id="cwhen"><button type="button" data-v="now" class="on">${t('talk_now')}</button><button type="button" data-v="later">${t('schedule')}</button></div></div>
        <div class="field hide" id="cdt"><label>${t('f_datetime')} · <span style="text-transform:none">${t('your_time')}</span></label><input class="input" type="datetime-local" name="when" value="${local}"></div>
        <div class="field"><label>${t('f_lang')}</label><select class="input" name="lang">${langs.map(l => `<option value="${l}" ${l === FM.lang ? 'selected' : ''}>${window.FM_LANGS[l]}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" name="interp" ${FM.lang !== 'en' ? 'checked' : ''}> ${t('interpreter')}</label>
        <button class="btn full" id="cf-go">${t('book')}</button>
        <div class="tiny muted" style="margin-top:8px">${t('room_note')}</div></form>`, 'case');
  };
  VIEWS.consult.mount = (r) => {
    const f = $('#cf'); if (!f) return;
    const h = r.a ? FM.H[r.a] : null, d = r.b ? FM.D[r.b] : null;
    let mode = 'now';
    app.querySelectorAll('#cwhen button').forEach(b => b.onclick = () => {
      mode = b.dataset.v; app.querySelectorAll('#cwhen button').forEach(x => x.classList.toggle('on', x === b));
      $('#cdt').classList.toggle('hide', mode === 'now');
    });
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = $('#cf-go'); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>`;
      const when = mode === 'now' ? new Date() : new Date(f.when.value);
      const row = { patient_name: S.profile.name, specialty: f.spec.value, language: f.lang.value, interpreter: f.interp.checked, scheduled_at: when.toISOString(), region: S.region, case_id: S.caseId || null };
      const extra = { doctor_name: d ? d.n : null, doctor_id: d ? String(d.id) : null, hospital_name: h ? h.n : (S.caseRow && S.caseRow.request.hospital) || null };
      try {
        await ensureUser();
        let res = await sb.from('consults').insert(Object.assign({}, row, extra)).select().single();
        if (res.error && /column/i.test(res.error.message)) res = await sb.from('consults').insert(row).select().single(); // older database without doctor columns
        if (res.error) throw res.error;
        const data = Object.assign({}, extra, res.data);
        if (S.caseId) await addEvent('consult_booked', { when: row.scheduled_at, specialty: row.specialty, doctor: extra.doctor_name });
        toast('✅ ' + t('booked'));
        const url = 'https://meet.jit.si/' + encodeURIComponent(data.room);
        sheet(`<div class="center"><div style="font-size:40px">📹</div><h3 class="page-h">${t('booked')}</h3>
          <p class="small">${data.doctor_name ? esc(data.doctor_name) : esc(FM.group(row.specialty))}</p>
          <p class="muted small">${mode === 'now' ? t('coord_joining') : new Date(data.scheduled_at).toLocaleString(FM.lang, { dateStyle: 'medium', timeStyle: 'short' })}</p>
          <a class="btn full" style="margin-top:14px" target="_blank" rel="noopener" href="${url}">${mode === 'now' ? t('join_call') : t('join_early')}</a></div>`);
        render();
      } catch (err) { console.warn(err); toast(t('saved_offline')); btn.disabled = false; btn.textContent = t('book'); }
    };
  };

  VIEWS.finance = () => {
    const pk = pack(), c = S.caseRow;
    const base = c && c.plan && c.plan.quote_usd ? c.plan.quote_usd : (c ? avg(FM.P[c.request.proc], c.request.dest) : 6000);
    return frame(`<h1 class="page-h">💳 ${t('fin_title')}</h1><p class="page-sub">${t('fin_sub')}</p>
      <div class="card"><div class="field"><label>${t('amount')} (${pk.currency})</label><input class="input mono" id="amt" inputmode="numeric" value="${Math.round(base * (pk.rate || 1))}"></div>
      <div class="grid2"><div class="field"><label>${t('months')}</label><select class="input" id="mon">${[6, 12, 18, 24, 36, 48].map(m => `<option ${m === 12 ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div class="field"><label>${t('rate_l')}</label><select class="input" id="rt">${[0, 8, 12, 15, 18].map(x => `<option value="${x}" ${x === 12 ? 'selected' : ''}>${x}%</option>`).join('')}</select></div></div>
      <div class="hero" style="padding:14px;border-radius:12px"><div class="grid2" style="position:relative;z-index:1"><div><div class="tiny" style="opacity:.6">${t('monthly')}</div><div class="mono" id="emi" style="font-size:20px"></div></div><div><div class="tiny" style="opacity:.6">${t('total_l')}</div><div class="mono" id="tot" style="font-size:20px"></div></div></div></div></div>
      <div class="sec-h">${t('pay_methods')}</div><div class="chips">${pk.payments.map(p => `<span class="chip teal">${esc(p)}</span>`).join('')}</div>
      <div class="col" style="margin-top:14px">
        <button class="btn line full" data-act="precheck">🔍 ${t('precheck')}</button>
        <button class="btn line full" data-act="preauth">🛡️ ${t('preauth')}</button>
        <button class="btn full" data-act="deposit">💳 ${t('pay_deposit')}</button>
      </div><div class="note warn small" style="margin-top:10px">🧪 ${t('test_mode')}</div>`, 'case');
  };
  function avg(p, k) { if (!p) return 6000; const r = p.price[k] || Object.values(p.price)[0]; return (r[0] + r[1]) / 2; }
  VIEWS.finance.mount = () => {
    const calc = () => {
      const P = parseFloat(($('#amt').value || '0').replace(/[^\d.]/g, '')) || 0, n = +$('#mon').value, r = +$('#rt').value / 1200;
      const emi = r ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n;
      const pk = Object.assign({}, pack(), { rate: 1 });
      $('#emi').textContent = FM.money(emi, pk); $('#tot').textContent = FM.money(emi * n, pk);
    };
    ['amt', 'mon', 'rt'].forEach(id => $('#' + id).addEventListener('input', calc)); calc();
  };

  VIEWS.travel = () => {
    const c = S.caseRow, tr = (c && c.travel) || LS.get('travel', {});
    const docs = ['doc_passport', 'doc_reports', 'doc_letter', 'doc_insurance', 'doc_photos', 'doc_funds'];
    const chk = LS.get('checklist', {});
    return frame(`<h1 class="page-h">✈️ ${t('travel_title')}</h1>
      ${c ? `<div class="card row"><span style="font-size:22px">${FM.flag(c.request.dest)}</span><div class="grow"><b>${esc(c.request.hospital || '')}</b><div class="small muted">${esc(FM.country(c.request.dest))} · ${(FM.P[c.request.proc] || {}).stay || ''} ${t('stay')}</div></div></div>` : `<div class="note small">${t('need_case')}</div>`}
      <button class="btn full" style="margin-top:12px" data-act="visa">📄 ${t('visa_letter')}</button>
      <div class="sec-h">${t('checklist')}</div><div class="card">${docs.map(k => `<label class="check"><input type="checkbox" data-doc="${k}" ${chk[k] ? 'checked' : ''}> ${t(k)}</label>`).join('')}</div>
      <div class="sec-h">${t('concierge')}</div><div class="card" id="cc">${['c_pickup', 'c_hotel', 'c_interp', 'c_comp'].map(k => `<label class="check"><input type="checkbox" data-cc="${k}" ${tr[k] ? 'checked' : ''}> ${t(k)}</label>`).join('')}
      <button class="btn line full sm" data-act="saveTravel">${t('save')}</button></div>`, 'case');
  };
  VIEWS.travel.mount = () => {
    app.querySelectorAll('[data-doc]').forEach(b => b.onchange = () => { const c = LS.get('checklist', {}); c[b.dataset.doc] = b.checked; LS.set('checklist', c); });
  };

  VIEWS.card = () => {
    const c = S.caseRow, pr = S.profile || {}, cd = Object.assign({ blood: '', allergies: '', meds: '' }, LS.get('card', {}), (c && c.card) || {});
    const p = c && c.plan;
    const fu = (c && c.plan && c.plan.followup) || t('fu_default');
    return frame(`<h1 class="page-h">🪪 ${t('card_title')}</h1><p class="page-sub">${t('card_sub')}</p>
      <div class="hcard"><div class="row" style="align-items:flex-start;position:relative;z-index:1"><div class="grow">
        <div class="logo-mark" style="font-size:16px">Flexi<b>Med</b> <span style="font-family:var(--sans);font-size:10px;opacity:.6">HEALTH CARD</span></div>
        <div class="id" style="margin-top:14px">${esc(c ? c.ref : 'FM-DEMO')}</div><div class="nm">${esc(pr.name || '')}</div>
        <div class="small" style="opacity:.7">${esc(pr.country || '')}${pr.age ? ' · ' + esc(pr.age) : ''}</div>
        <div class="chips" style="margin-top:10px">${cd.blood ? `<span class="chip" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.2)">🩸 ${esc(cd.blood)}</span>` : ''}${p ? `<span class="chip teal" style="background:rgba(18,160,144,.25);color:#7fe3d6">✓ ${esc(p.hospital || '')}</span>` : ''}</div>
      </div><div class="qr" id="qr"></div></div></div>
      <div class="card" style="margin-top:12px"><dl class="kv">
        <dt>${t('treatment')}</dt><dd>${c ? esc(FM.proc(c.request.proc)) : '–'}</dd>
        <dt>${t('hospital')}</dt><dd>${p ? esc(p.hospital) + (p.doctor ? '<div class="small muted" style="font-weight:400">' + esc(p.doctor) + '</div>' : '') : (c && c.request.hospital ? esc(c.request.hospital) : '–')}</dd>
        <dt>${t('blood')}</dt><dd>${esc(cd.blood || '–')}</dd><dt>${t('allergies')}</dt><dd>${esc(cd.allergies || t('none'))}</dd><dt>${t('meds')}</dt><dd>${esc(cd.meds || t('none'))}</dd>
        <dt>${t('followup')}</dt><dd style="font-weight:400" class="small">${esc(fu)}</dd></dl>
      <div class="grid2" style="margin-top:12px"><button class="btn line sm" data-act="editCard">✏️ ${t('edit')}</button><button class="btn sm" data-act="shareCard">↗ ${t('share_doc')}</button></div></div>`, 'card');
  };
  function cardPayload() {
    const c = S.caseRow, pr = S.profile || {}, cd = Object.assign({}, LS.get('card', {}), (c && c.card) || {});
    return { r: c ? c.ref : 'FM-DEMO', n: pr.name, c: pr.country, a: pr.age, t: c ? FM.proc(c.request.proc) : '', h: c && c.plan ? c.plan.hospital : (c ? c.request.hospital : ''), d: c && c.plan ? c.plan.doctor : '', b: cd.blood, al: cd.allergies, m: cd.meds, f: (c && c.plan && c.plan.followup) || t('fu_default'), l: FM.lang };
  }
  const b64 = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
  function cardLink() { return location.origin + location.pathname + '#/cardview/' + b64(cardPayload()); }
  VIEWS.card.mount = () => {
    const el = $('#qr'); if (!el) return;
    try { const q = qrcode(0, 'M'); q.addData(cardLink()); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 3, margin: 0 }); }
    catch (e) { el.innerHTML = '<span class="tiny muted">QR</span>'; }
  };
  VIEWS.cardview = (r) => {
    let d = {}; try { d = unb64(r.a || ''); } catch (e) {}
    if (d.l) setLang(d.l);
    return `<div class="demo-bar">${t('demo')}</div><main class="fade"><div class="hcard"><div class="logo-mark" style="font-size:16px;position:relative">Flexi<b>Med</b> <span style="font-family:var(--sans);font-size:10px;opacity:.6">HEALTH CARD</span></div>
      <div class="id" style="margin-top:14px;position:relative">${esc(d.r || '')}</div><div class="nm" style="position:relative">${esc(d.n || '')}</div><div class="small" style="opacity:.7;position:relative">${esc(d.c || '')}${d.a ? ' · ' + esc(d.a) : ''}</div></div>
      <div class="card" style="margin-top:12px"><dl class="kv"><dt>${t('treatment')}</dt><dd>${esc(d.t || '–')}</dd><dt>${t('hospital')}</dt><dd>${esc(d.h || '–')}${d.d ? '<div class="small muted" style="font-weight:400">' + esc(d.d) + '</div>' : ''}</dd>
      <dt>${t('blood')}</dt><dd>${esc(d.b || '–')}</dd><dt>${t('allergies')}</dt><dd>${esc(d.al || t('none'))}</dd><dt>${t('meds')}</dt><dd>${esc(d.m || t('none'))}</dd><dt>${t('followup')}</dt><dd class="small" style="font-weight:400">${esc(d.f || '')}</dd></dl></div></main>`;
  };

  VIEWS.wellness = () => {
    const pk = pack();
    const list = window.FM_DATA.hospitals.filter(h => h.g.includes('wellness') && (h.sp.some(s => /ayur|panch|wellness|massage|rejuv/i.test(s)) || /ayur|wellness/i.test(h.n)));
    return frame(`<h1 class="page-h">🌿 ${t('wellness_title')}</h1><p class="page-sub">${t('wellness_sub')}</p>
      <div class="note small" style="margin-bottom:10px">${t('p_ayurveda')} · ${FM.range(FM.P.ayurveda.price.India, pk)} · ${t('indicative')}</div>
      ${list.map(h => `<div class="res"><div class="res-h"><div class="av" style="background:var(--greenL);color:var(--green)">🌿</div><div class="grow"><b>${esc(h.n)}</b><div class="small muted">${FM.flag(h.k)} ${esc(h.c)}${h.s ? ', ' + esc(h.s) : ''}</div></div></div>
        ${h.p ? `<div class="small" style="color:var(--text2);margin:8px 0">${esc(h.p.slice(0, 220))}${h.p.length > 220 ? '…' : ''}</div>` : ''}
        <div class="chips" style="margin-bottom:9px">${h.sp.slice(0, 5).map(s => `<span class="chip green">${esc(s)}</span>`).join('')}</div>
        <a class="btn sm full" href="#/request/${h.id}/ayurveda">${t('request_plan')}</a></div>`).join('')}`, 'home');
  };

  VIEWS.more = () => {
    const pk = pack();
    return frame(`<h1 class="page-h">${t('more_title')}</h1>
      <div class="card"><div class="lbl" style="margin-bottom:8px">${t('region')}</div><div class="chips">${['gcc', 'kenya', 'nigeria', 'indonesia', 'global'].map(id => { const p = FM.pack(id); return `<button class="chip ${id === S.region ? 'on' : ''}" data-reg="${id}">${p.flag} ${esc(p.label)}</button>`; }).join('')}</div>
      <div class="lbl" style="margin:14px 0 8px">${t('language')}</div><div class="chips">${Object.keys(window.FM_LANGS).map(l => `<button class="chip ${l === FM.lang ? 'on' : ''}" data-lang="${l}">${window.FM_LANGS[l]}</button>`).join('')}</div>
      <label class="check" style="margin:14px 0 0"><input type="checkbox" id="lowd" ${S.lowData ? 'checked' : ''}> ${t('low_data')}</label></div>
      <div class="card"><div class="card-t">🏛️ ${t('state_t')}</div><p class="small" style="color:var(--text2);margin-top:4px">${t('state_text')}</p></div>
      <div class="card"><div class="card-t">ℹ️ ${t('about_demo')}</div><p class="small" style="color:var(--text2);margin-top:4px">${t('about_text')}</p>
      <div class="tiny muted" style="margin-top:8px">v${window.FM_CONFIG.appVersion} · ${esc(window.FM_DATA.source)}</div></div>
      <button class="btn line full" data-act="reset" style="margin-top:6px">↺ ${t('reset')}</button>`, 'more');
  };
  VIEWS.more.mount = () => {
    app.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => { S.region = b.dataset.reg; LS.set('region', S.region); const pk = FM.pack(S.region); if (!pk.languages.includes(FM.lang)) setLang(pk.defaultLang); render(); });
    app.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { setLang(b.dataset.lang); render(); });
    $('#lowd').onchange = e => { S.lowData = e.target.checked; LS.set('lowData', S.lowData); };
  };

  /* ── Actions ───────────────────────────────────────────────────────────── */
  const ACT = {
    region() {
      const draw = sc => {
        const pk = pack();
        sc.querySelector('.sheet').innerHTML = `<h3 class="page-h" style="font-size:22px">${t('switch_title')}</h3>
          <div class="lbl" style="margin:12px 0 8px">${t('region')} · ${t('currency')}</div>
          <div class="col">${['global', 'gcc', 'kenya', 'nigeria', 'indonesia'].map(id => { const p = FM.pack(id); return `<button class="btn ${id === S.region ? '' : 'line'} full" data-r="${id}" style="justify-content:flex-start">${p.flag} ${esc(id === 'global' ? t('global_label') : p.label)} <span class="right" style="opacity:.7;font-weight:500">${p.currency}</span></button>`; }).join('')}</div>
          <div class="lbl" style="margin:14px 0 8px">${t('language')}</div>
          <div class="chips">${(S.region === 'global' ? Object.keys(window.FM_LANGS) : [...new Set(pk.languages.concat(['en']))]).map(l => `<button class="chip ${l === FM.lang ? 'on' : ''}" data-l="${l}">${window.FM_LANGS[l]}</button>`).join('')}</div>
          <button class="btn full" style="margin-top:16px" data-done>${t('continue')}</button>`;
        sc.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { S.region = b.dataset.r; LS.set('region', S.region); const p = FM.pack(S.region); if (S.region !== 'global' && !p.languages.includes(FM.lang) && FM.lang !== 'en') setLang(p.defaultLang); render(); draw(sc); });
        sc.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { setLang(b.dataset.l); render(); draw(sc); });
        sc.querySelector('[data-done]').onclick = () => sc.remove();
      };
      draw(sheet(''));
    },
    async accept() {
      try {
        await ensureUser();
        const { data, error } = await sb.from('cases').update({ status: 'accepted' }).eq('id', S.caseId).select().single();
        if (error) throw error; S.caseRow = data; LS.set('caseRow', data);
        await addEvent('plan_accepted', {});
        await sb.from('messages').insert({ case_id: S.caseId, sender: 'patient', author: S.profile.name, body: '✅ ' + t('accept_plan') });
        toast(t('accepted_msg')); render();
      } catch (e) { toast(t('offline')); }
    },
    async precheck() { if (await addEvent('loan_precheck', { currency: pack().currency })) sheet(`<div class="center"><div style="font-size:36px">💳</div><p style="margin:10px 0">${t('precheck_done')}</p><button class="btn full" onclick="this.closest('.scrim').remove()">OK</button></div>`); },
    async preauth() { if (await addEvent('preauth', {})) toast('🛡️ ' + t('requested')); },
    deposit() {
      if (!S.caseId) return toast(t('need_case'));
      const pk = pack();
      sheet(`<h3 class="page-h">💳 ${t('pay_deposit')}</h3><div class="note warn small" style="margin:8px 0 12px">🧪 ${t('test_mode')}</div>
        <div class="mono center" style="font-size:24px;margin:6px 0 12px">${FM.money(500, pk)}</div>
        <div class="col">${pk.payments.map(p => `<button class="btn line full" data-pm="${esc(p)}">${esc(p)}</button>`).join('')}</div>`, sc => {
        sc.querySelectorAll('[data-pm]').forEach(b => b.onclick = async () => {
          b.innerHTML = '<span class="spin"></span>';
          await addEvent('deposit_test', { method: b.dataset.pm, amount_usd: 500 });
          sc.querySelector('.sheet').innerHTML = `<div class="center"><div style="font-size:44px">✅</div><h3 class="page-h">${FM.money(500, pk)}</h3><p class="small muted">${esc(b.dataset.pm)} · ${t('test_mode')}</p><button class="btn full" style="margin-top:12px" onclick="this.closest('.scrim').remove()">OK</button></div>`;
        });
      });
    },
    async visa() { if (await addEvent('visa_letter', { dest: S.caseRow && S.caseRow.request.dest })) toast('📄 ' + t('requested')); },
    async saveTravel() {
      const tr = {}; app.querySelectorAll('[data-cc]').forEach(b => tr[b.dataset.cc] = b.checked); LS.set('travel', tr);
      if (S.caseId && FM.online) { try { await sb.from('cases').update({ travel: tr }).eq('id', S.caseId); await addEvent('concierge', tr); } catch (e) {} }
      toast('✓ ' + t('saved'));
    },
    editCard() {
      const cd = Object.assign({ blood: '', allergies: '', meds: '' }, LS.get('card', {}));
      sheet(`<h3 class="page-h">🪪 ${t('edit')}</h3><div class="field"><label>${t('blood')}</label><select class="input" id="cb">${['', 'A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'].map(b => `<option ${b === cd.blood ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
        <div class="field"><label>${t('allergies')}</label><input class="input" id="ca" value="${esc(cd.allergies)}"></div><div class="field"><label>${t('meds')}</label><input class="input" id="cm" value="${esc(cd.meds)}"></div>
        <button class="btn full" id="csave">${t('save')}</button>`, sc => {
        sc.querySelector('#csave').onclick = async () => {
          const v = { blood: sc.querySelector('#cb').value, allergies: sc.querySelector('#ca').value.trim(), meds: sc.querySelector('#cm').value.trim() };
          LS.set('card', v);
          if (S.caseRow) S.caseRow.card = v;
          if (S.caseId && FM.online) { try { await sb.from('cases').update({ card: v }).eq('id', S.caseId); } catch (e) {} }
          sc.remove(); render();
        };
      });
    },
    async shareCard() {
      const url = cardLink();
      try { if (navigator.share) { await navigator.share({ title: t('card_title'), url }); return; } } catch (e) { return; }
      try { await navigator.clipboard.writeText(url); toast(t('link_copied')); } catch (e) { prompt('', url); }
    },
    reset() {
      if (!confirm(t('reset') + '?')) return;
      Object.keys(localStorage).filter(k => k.startsWith('fm_')).forEach(k => localStorage.removeItem(k));
      if (sb) sb.auth.signOut().catch(() => {});
      location.href = location.pathname;
    }
  };

  /* ── Boot ──────────────────────────────────────────────────────────────── */
  window.addEventListener('hashchange', render);
  document.addEventListener('fm:online', () => { toast(t('online')); flushOutbox(); render(); });
  document.addEventListener('fm:offline', () => { toast(t('offline')); render(); });
  render();
  FM.loadPacks().then(() => { if (S.region) render(); });
  if (S.caseId) { loadCase().then(subscribe); }
  flushOutbox();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
