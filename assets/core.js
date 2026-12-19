/* FlexiMed shared logic: backend client, language, money, region packs and hospital matching. */
(function () {
  const C = window.FM_CONFIG, D = window.FM_DATA;
  const FM = window.FM = {};
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('fm_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('fm_' + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem('fm_' + k); } catch (e) {} }
  };
  FM.LS = LS;

  /* Backend */
  FM.sb = null;
  try {
    if (window.supabase && C.supabaseUrl) {
      FM.sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: document.body && document.body.classList.contains('admin') ? 'fm_admin_auth' : 'fm_auth' }
      });
    }
  } catch (e) { console.warn('Backend unavailable', e); }

  /* Text */
  FM.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  FM.lang = 'en';
  FM.t = (k) => (window.FM_I18N[FM.lang] && window.FM_I18N[FM.lang][k]) || window.FM_I18N.en[k] || k;
  FM.tf = (k, v) => FM.t(k).replace(/\{(\w+)\}/g, (m, x) => v[x] != null ? v[x] : '');
  FM.proc = id => FM.t('p_' + id);
  FM.group = g => FM.t('g_' + g);
  FM.country = k => FM.t('c_' + k);
  FM.flag = k => ({ India: '🇮🇳', Turkey: '🇹🇷', UAE: '🇦🇪', Georgia: '🇬🇪', Kenya: '🇰🇪', Nigeria: '🇳🇬', Indonesia: '🇮🇩' }[k] || '🌍');
  FM.initials = n => String(n || '').replace(/^(Dr\.?|Prof\.?)\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  /* Region packs: built-in defaults, overridden by edits saved from the admin console */
  FM.packs = JSON.parse(JSON.stringify(window.FM_REGIONS));
  const cached = LS.get('packs', null);
  if (cached) Object.keys(cached).forEach(id => { FM.packs[id] = Object.assign({}, FM.packs[id] || {}, cached[id]); });
  FM.loadPacks = async function () {
    if (!FM.sb) return;
    try {
      const { data, error } = await FM.sb.from('region_packs').select('id,config');
      if (error || !data) return;
      const store = {};
      data.forEach(r => { FM.packs[r.id] = Object.assign({}, window.FM_REGIONS[r.id] || {}, r.config); store[r.id] = r.config; });
      LS.set('packs', store);
    } catch (e) {}
  };
  FM.pack = id => FM.packs[id] || FM.packs.global;

  /* Money: data is in USD; shown in the region's currency at its indicative rate */
  FM.money = function (usd, pack, opts) {
    pack = pack || FM.packs.global;
    const v = usd * (pack.rate || 1);
    const cur = pack.currency || 'USD';
    const big = v >= 100000;
    try {
      return new Intl.NumberFormat(FM.lang === 'ar' ? 'ar-AE' : FM.lang === 'id' ? 'id-ID' : FM.lang === 'fr' ? 'fr-FR' : 'en-US',
        { style: 'currency', currency: cur, maximumFractionDigits: 0, notation: (opts && opts.compact) || big ? 'compact' : 'standard' }).format(v);
    } catch (e) { return cur + ' ' + Math.round(v).toLocaleString(); }
  };
  FM.range = (r, pack) => FM.money(r[0], pack, { compact: true }) + ' – ' + FM.money(r[1], pack, { compact: true });

  /* Data indexes */
  FM.H = {}; D.hospitals.forEach(h => FM.H[h.id] = h);
  FM.docsBy = {}; D.doctors.forEach(d => (FM.docsBy[d.h] = FM.docsBy[d.h] || []).push(d));
  Object.values(FM.docsBy).forEach(a => a.sort((x, y) => (y.e || 0) - (x.e || 0)));
  FM.D = {}; D.doctors.forEach(d => FM.D[d.id] = d);
  FM.P = {}; window.FM_PROCEDURES.forEach(p => FM.P[p.id] = p);
  FM.countries = [...new Set(D.hospitals.map(h => h.k))];

  /* Facility type from the partner's name: outpatient clinics and medical centres are not offered for inpatient surgery */
  FM.INPATIENT = ['cabg', 'angio', 'valve', 'knee', 'hip', 'spine', 'breastca', 'brain', 'kidneytx', 'livertx', 'sleeve'];
  FM.ftype = h => /ayurved|wellness|panchakarma|bodhi|tigris|mekosha/i.test(h.n) ? 'wellness'
    : /outpatient|medical cent(er|re)|clinic|dental|smile|surgecenter|family medical/i.test(h.n) && !/hospital/i.test(h.n) ? 'clinic' : 'hospital';

  /* Explainable match score for a procedure, from the patient's region */
  FM.match = function (procId, pack) {
    const p = FM.P[procId]; if (!p) return [];
    const dests = (pack.destinations || FM.countries).filter(k => p.price[k]);
    const mids = dests.map(k => (p.price[k][0] + p.price[k][1]) / 2);
    const lo = Math.min(...mids), hi = Math.max(...mids);
    const out = [];
    dests.forEach(k => {
      const mid = (p.price[k][0] + p.price[k][1]) / 2;
      const fh = (pack.flightHours && pack.flightHours[k] != null) ? pack.flightHours[k] : 6;
      D.hospitals.filter(h => h.k === k && h.g.includes(p.g)).forEach(h => {
        const n = (h.gd && h.gd[p.g]) || 0;
        const ft = FM.ftype(h);
        if (p.g === 'wellness') { if (ft !== 'wellness') return; }
        else if (n === 0) return;                                    // no specialist for this treatment listed
        if (FM.INPATIENT.includes(p.id) && ft !== 'hospital') return; // surgery needs a hospital, not an outpatient clinic
        const depth = Math.min(1, n / 12) * 34;
        const exp = h.ae ? Math.max(0, Math.min(1, (h.ae - 5) / 18)) * 20 : 9;
        const fly = 18 * (1 - Math.min(fh, 12) / 12);
        const cost = 16 * (hi === lo ? 1 : 1 - (mid - lo) / (hi - lo));
        const breadth = h.nd > 60 ? 10 : h.nd > 15 ? 7 : 4;
        const score = Math.round(Math.max(52, Math.min(97, 18 + depth + exp + fly + cost + breadth)));
        const why = [];
        if (n) why.push({ c: 'teal', t: FM.tf('why_spec', { n, g: FM.lang === 'en' || FM.lang === 'id' || FM.lang === 'fr' ? FM.group(p.g).toLowerCase() : FM.group(p.g) }) });
        if (h.ae) why.push({ c: 'gold', t: FM.tf('why_exp', { n: h.ae }) });
        if (pack.home && fh) why.push({ c: '', t: FM.tf('why_fly', { h: fh, c: pack.home }) });
        why.push({ c: 'green', t: FM.t('visa') });
        out.push({ h, k, score, why, price: p.price[k], n });
      });
    });
    return out.sort((a, b) => b.score - a.score || b.n - a.n);
  };

  /* Network state */
  FM.online = navigator.onLine;
  window.addEventListener('online', () => { FM.online = true; document.dispatchEvent(new Event('fm:online')); });
  window.addEventListener('offline', () => { FM.online = false; document.dispatchEvent(new Event('fm:offline')); });

  FM.timeAgo = function (iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return new Date(iso).toLocaleDateString();
  };
  FM.STATUSES = ['submitted', 'under_review', 'plan_ready', 'accepted', 'travel', 'treatment', 'follow_up', 'closed'];
})();
