/* FlexiMed admin console: case pipeline, plan builder, doctors' panel review, chat,
   region packs (white-label), partners, state tourism and analytics. */
(function () {
  const FM = window.FM, esc = FM.esc, sb = FM.sb, C = window.FM_CONFIG;
  FM.lang = 'en';
  const $ = s => document.querySelector(s);
  const root = $('#admin');
  const S = { user: null, me: null, cases: [], consults: [], tab: 'cases', caseId: null, msgs: [], events: [], flash: new Set() };

  let toastT;
  function toast(m) { let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); } el.style.bottom = '20px'; el.textContent = m; el.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => el.style.display = 'none', 3000); }
  const STAT_LABEL = { submitted: 'New request', under_review: 'Preparing plan', plan_ready: 'Plan sent', accepted: 'Accepted', travel: 'Travel', treatment: 'Treatment', follow_up: 'Follow-up', closed: 'Closed' };
  const regionOf = id => FM.pack(id || 'global');
  const estValue = c => (c.plan && c.plan.quote_usd) || (() => { const p = FM.P[c.request.proc]; if (!p) return 0; const r = p.price[c.request.dest] || Object.values(p.price)[0]; return (r[0] + r[1]) / 2; })();
  const usd = v => '$' + Math.round(v).toLocaleString();

  /* ── Auth ──────────────────────────────────────────────────────────────── */
  async function boot() {
    if (!sb) { root.innerHTML = '<div class="login">Backend library did not load. Check the internet connection.</div>'; return; }
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user.is_anonymous) return loginView();
    S.user = session.user;
    const { data: me } = await sb.from('admins').select('*').eq('user_id', S.user.id).maybeSingle();
    if (!me) return notAdminView();
    S.me = me;
    await Promise.all([loadCases(), loadConsults(), FM.loadPacks()]);
    live(); draw();
  }
  function loginView(msg) {
    root.innerHTML = `<form class="login" id="lf"><div class="logo-mark" style="color:var(--navy)">Flexi<b>Med</b></div><div class="muted small" style="margin:2px 0 18px">Admin console · coordinators and panel doctors</div>
      ${msg ? `<div class="note warn small" style="margin-bottom:12px">${esc(msg)}</div>` : ''}
      <div class="field"><label>Email</label><input class="input" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label>Password</label><input class="input" name="pw" type="password" autocomplete="current-password" required></div>
      <button class="btn full">Sign in</button>
      <div class="tiny muted" style="margin-top:12px">Accounts are created in Supabase → Authentication → Users, then added to the admins table.</div></form>`;
    $('#lf').onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
      if (error) return loginView(error.message);
      boot();
    };
  }
  function notAdminView() {
    root.innerHTML = `<div class="login"><div class="logo-mark" style="color:var(--navy)">Flexi<b>Med</b></div>
      <p style="margin:14px 0">Signed in as <b>${esc(S.user.email)}</b>, but this account is not in the admins list yet.</p>
      <div class="note small">Run this once in Supabase → SQL Editor:<pre class="mono tiny" style="white-space:pre-wrap;margin-top:6px">insert into public.admins (user_id, name, role)
select id, 'Your name', 'owner' from auth.users where email = '${esc(S.user.email)}';</pre></div>
      <button class="btn line full" style="margin-top:14px" id="so">Sign out</button></div>`;
    $('#so').onclick = async () => { await sb.auth.signOut(); boot(); };
  }

  /* ── Data ──────────────────────────────────────────────────────────────── */
  async function loadCases() { const { data } = await sb.from('cases').select('*').order('created_at', { ascending: false }).limit(500); S.cases = data || []; }
  async function loadConsults() { const { data } = await sb.from('consults').select('*').order('scheduled_at', { ascending: true }).limit(300); S.consults = data || []; }
  async function loadThread(id) {
    const [{ data: m }, { data: ev }] = await Promise.all([
      sb.from('messages').select('*').eq('case_id', id).order('created_at'),
      sb.from('case_events').select('*').eq('case_id', id).order('created_at')]);
    S.msgs = m || []; S.events = ev || [];
  }
  function live() {
    sb.channel('admin-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cases' }, p => {
        if (p.eventType === 'INSERT') { S.cases.unshift(p.new); S.flash.add(p.new.id); toast('🔔 New request: ' + (p.new.patient.name || '') + ' · ' + FM.proc(p.new.request.proc)); beep(); }
        else if (p.eventType === 'UPDATE') { const i = S.cases.findIndex(c => c.id === p.new.id); if (i >= 0) S.cases[i] = p.new; else S.cases.unshift(p.new); }
        else if (p.eventType === 'DELETE') S.cases = S.cases.filter(c => c.id !== p.old.id);
        if (S.tab === 'cases' || S.tab === 'analytics' || S.tab === 'partners') draw();
        else if (S.tab === 'case' && p.new && p.new.id === S.caseId) draw(true);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, p => {
        if (p.new.case_id === S.caseId) { if (!S.msgs.find(m => m.id === p.new.id)) S.msgs.push(p.new); drawChat(); }
        else if (p.new.sender === 'patient') { const c = S.cases.find(x => x.id === p.new.case_id); toast('💬 ' + (c ? c.patient.name : 'Patient') + ': ' + p.new.body.slice(0, 60)); }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'case_events' }, p => {
        if (p.new.case_id === S.caseId) { S.events.push(p.new); if (S.tab === 'case') draw(true); }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'consults' }, p => {
        if (p.eventType === 'INSERT') {
          const c = p.new, soon = new Date(c.scheduled_at).getTime() - Date.now() < 15 * 60000;
          toast('📹 ' + (soon ? 'Video call now: ' : 'Video call booked: ') + (c.patient_name || 'Patient') + (c.doctor_name ? ' with ' + c.doctor_name : ''));
          beep(); if (soon) setTimeout(beep, 300);
        }
        loadConsults().then(() => { if (S.tab === 'consults') draw(); });
      })
      .subscribe();
  }
  function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .06; o.start(); o.stop(a.currentTime + .15); } catch (e) {} }

  /* ── Shell ─────────────────────────────────────────────────────────────── */
  const TABS = [['cases', 'Cases'], ['consults', 'Tele-consults'], ['packs', 'Region packs'], ['partners', 'Partners'], ['state', 'State tourism'], ['analytics', 'Analytics'], ['settings', 'Settings']];
  function draw(keepScroll) {
    const y = window.scrollY;
    const body = (VIEW[S.tab] || VIEW.cases)();
    root.innerHTML = `<div class="a-top"><div class="logo-mark">Flexi<b>Med</b> <span style="font-family:var(--sans);font-size:11px;opacity:.55">ADMIN</span></div>
      <nav class="a-nav">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k || (S.tab === 'case' && k === 'cases') ? 'on' : ''}">${l}${k === 'cases' ? ` <span class="chip" style="padding:0 6px;background:var(--saff);color:#fff;border:none">${S.cases.filter(c => c.status === 'submitted').length}</span>` : ''}</button>`).join('')}</nav>
      <div class="right small" style="opacity:.75;white-space:nowrap">${esc(S.me.name)} · <a href="#" id="so" style="color:#7fe3d6">Sign out</a></div></div>
      <div class="a-main fade">${body}</div>`;
    root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; draw(); });
    $('#so').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); location.reload(); };
    (MOUNT[S.tab] || (() => {}))();
    if (keepScroll) window.scrollTo(0, y);
  }
  const VIEW = {}, MOUNT = {};

  /* ── Pipeline ──────────────────────────────────────────────────────────── */
  VIEW.cases = () => `<div class="row" style="margin-bottom:12px"><h2 class="serif" style="font-size:26px">Case pipeline</h2><span class="muted small">Live · new requests appear here instantly</span>
      <a class="btn sm line right" href="index.html" target="_blank">Open patient app ↗</a></div>
    <div class="board">${FM.STATUSES.map(st => { const list = S.cases.filter(c => c.status === st); return `<div class="lane"><div class="lane-h"><span>${STAT_LABEL[st]}</span><span>${list.length}</span></div>
      ${list.map(c => { const pk = regionOf(c.region); const rv = c.review; return `<div class="kcard ${S.flash.has(c.id) ? 'new' : ''}" data-case="${c.id}">
        <div class="row"><b class="grow">${esc(c.patient.name || 'Patient')}</b><span>${pk.flag}</span></div>
        <div class="muted">${esc(FM.proc(c.request.proc))}</div>
        <div class="tiny muted" style="margin-top:3px">${c.request.hospital ? FM.flag(c.request.dest) + ' ' + esc(c.request.hospital) : ''}</div>
        <div class="row tiny" style="margin-top:6px"><span class="mono">${esc(c.ref)}</span>${c.partner_code ? `<span class="chip saff" style="padding:0 6px">${esc(c.partner_code)}</span>` : ''}
        ${rv && rv.decision === 'approved' ? '<span class="chip gold" style="padding:0 6px">✓ panel</span>' : rv && rv.decision ? '<span class="chip rose" style="padding:0 6px">query</span>' : ''}<span class="right muted">${FM.timeAgo(c.created_at)}</span></div></div>`; }).join('')}</div>`; }).join('')}</div>`;
  MOUNT.cases = () => root.querySelectorAll('[data-case]').forEach(el => el.onclick = () => openCase(el.dataset.case));
  async function openCase(id) { S.caseId = id; S.flash.delete(id); await loadThread(id); S.tab = 'case'; draw(); }

  /* ── Case detail: plan builder, guideline check, doctors' panel review ─── */
  const INCLUDES = ['Surgeon and hospital fees', 'Pre-operative tests', 'Hospital stay', 'Medicines during stay', 'Airport pickup', 'Interpreter', 'Companion accommodation', 'Follow-up video consults'];
  VIEW.case = () => {
    const c = S.cases.find(x => x.id === S.caseId); if (!c) { S.tab = 'cases'; return VIEW.cases(); }
    const p = FM.P[c.request.proc] || {}, pk = regionOf(c.region), plan = c.plan || {}, rv = c.review || {};
    const opts = FM.match(c.request.proc, FM.packs.global);
    const hid = plan.hospital_id || c.request.hospital_id || (opts[0] && opts[0].h.id);
    const h = FM.H[hid];
    const docs = (FM.docsBy[hid] || []).filter(d => !p.g || d.g.includes(p.g)).concat((FM.docsBy[hid] || []).filter(d => p.g && !d.g.includes(p.g)));
    const range = p.price ? (p.price[h ? h.k : c.request.dest] || Object.values(p.price)[0]) : [0, 0];
    const q = plan.quote_usd || Math.round((range[0] + range[1]) / 2 / 100) * 100;
    const checks = checklist(c, q, range);
    const files = c.request.files || [];
    const evs = S.events.map(e => `<div class="small row" style="padding:5px 0;border-bottom:1px dashed var(--border)"><span class="grow">${esc(e.kind.replace(/_/g, ' '))}${e.detail && Object.keys(e.detail).length ? ' · <span class="muted">' + esc(JSON.stringify(e.detail).slice(0, 80)) + '</span>' : ''}</span><span class="tiny muted">${FM.timeAgo(e.created_at)}</span></div>`).join('');
    const canSend = rv.decision === 'approved' && plan.hospital;
    return `<div class="row" style="margin-bottom:12px"><button class="btn sm line" data-tab="cases">‹ Pipeline</button>
      <h2 class="serif" style="font-size:24px">${esc(c.patient.name || 'Patient')}</h2><span class="chip mono">${esc(c.ref)}</span><span class="chip ${c.status === 'submitted' ? 'saff' : 'teal'}">${STAT_LABEL[c.status]}</span>
      <span class="right small muted">${pk.flag} ${esc(pk.label)} · ${esc(c.lang || '')} · ${esc(c.currency || '')}${c.partner_code ? ' · partner ' + esc(c.partner_code) : ''}</span></div>
    <div class="a-grid"><div>
      <div class="a-card"><h3>📝 Request</h3><dl class="kv">
        <dt>Treatment</dt><dd>${p.icon || ''} ${esc(FM.proc(c.request.proc))}</dd>
        <dt>Preferred hospital</dt><dd>${c.request.hospital ? FM.flag(c.request.dest) + ' ' + esc(c.request.hospital) : '–'}</dd>
        <dt>Patient</dt><dd>${esc([c.patient.age, c.patient.sex, c.patient.country].filter(Boolean).join(' · ') || '–')}${c.patient.companion ? ' · with companion' : ''}</dd>
        <dt>Contact</dt><dd>${esc(c.patient.phone || '–')}</dd><dt>When</dt><dd>${esc({ asap: 'As soon as possible', m1: 'Within a month', m3: 'In 1–3 months' }[c.request.when] || '–')}</dd>
        <dt>Notes</dt><dd style="font-weight:400">${esc(c.request.notes || '–')}</dd>
        <dt>Reports</dt><dd>${files.length ? files.map((f, i) => `<a href="#" data-file="${i}">📎 ${esc(f.name)}</a>`).join('<br>') : '<span class="muted" style="font-weight:400">None uploaded</span>'}</dd></dl></div>

      <div class="a-card"><h3>🏥 Plan & quote <span class="tiny muted" style="font-weight:400">sent to the patient only after the doctors' panel signs off</span></h3>
        <div class="grid2"><div class="field"><label>Hospital</label><select class="input" id="p-h">${opts.slice(0, 80).map(x => `<option value="${x.h.id}" ${x.h.id === hid ? 'selected' : ''}>${FM.flag(x.k)} ${esc(x.h.n)} · ${esc(x.h.c)}</option>`).join('')}</select></div>
        <div class="field"><label>Treating doctor</label><select class="input" id="p-d">${docs.slice(0, 120).map(d => `<option value="${d.id}" ${String(d.id) === String(plan.doctor_id) ? 'selected' : ''}>${esc(d.n)} · ${esc(d.sp)}${d.e ? ' · ' + d.e + ' yrs' : ''}</option>`).join('')}</select></div></div>
        <div class="grid2"><div class="field"><label>Quote (USD) · indicative ${usd(range[0])}–${usd(range[1])}</label><input class="input mono" id="p-q" inputmode="numeric" value="${q}"></div>
        <div class="field"><label>Valid until</label><input class="input" type="date" id="p-v" value="${plan.valid_until || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)}"></div></div>
        <div class="small muted" style="margin:-6px 0 10px">Patient sees ${FM.money(q, pk)} (${pk.currency} at ${pk.rate}).</div>
        <div class="field"><label>Includes</label><div class="chips">${INCLUDES.map(i => `<label class="chip"><input type="checkbox" data-inc="${esc(i)}" ${(plan.includes || INCLUDES.slice(0, 5)).includes(i) ? 'checked' : ''}> ${esc(i)}</label>`).join('')}</div></div>
        <div class="field"><label>Plan summary for the patient</label><textarea class="input" id="p-s" rows="4">${esc(plan.summary || defaultSummary(c, h, p))}</textarea></div>
        <div class="field"><label>Follow-up plan (goes on the Health Card)</label><textarea class="input" id="p-f" rows="2">${esc(plan.followup || window.FM_I18N.en.fu_default)}</textarea></div>
        <button class="btn line" id="p-save">Save plan draft</button></div>

      <div class="a-card" style="border:2px solid var(--gold)"><h3>🩺 Treatment-plan review <span class="chip gold">doctors' panel</span></h3>
        <div class="note small" style="margin-bottom:10px">The system checks the plan against a guideline checklist and flags gaps. A doctor on the FlexiMed panel confirms each point and makes the decision. The checklist is illustrative, adapted from widely published clinical guidance.</div>
        ${checks.map((k, i) => `<div class="flag-i"><span>${k.auto === true ? '✅' : k.auto === false ? '⚠️' : '◻️'}</span><div class="grow">${esc(k.t)}${k.why ? `<div class="tiny muted">${esc(k.why)}</div>` : ''}</div>
          <label class="tiny row"><input type="checkbox" data-ck="${i}" ${(rv.checklist || {})[i] || k.auto === true ? 'checked' : ''}> confirmed</label></div>`).join('')}
        <div class="grid2" style="margin-top:12px"><div class="field"><label>Reviewing doctor</label><input class="input" id="r-n" value="${esc(rv.reviewer || (S.me.role === 'doctor' ? S.me.name : ''))}" placeholder="Dr. …"></div>
        <div class="field"><label>Decision</label><select class="input" id="r-d"><option value="">Choose…</option><option value="approved" ${rv.decision === 'approved' ? 'selected' : ''}>Approve plan</option><option value="query" ${rv.decision === 'query' ? 'selected' : ''}>Query the hospital</option><option value="alternative" ${rv.decision === 'alternative' ? 'selected' : ''}>Recommend an alternative</option></select></div></div>
        <div class="field"><label>Notes to the hospital (internal)</label><textarea class="input" id="r-i" rows="2">${esc(rv.notes || '')}</textarea></div>
        <div class="field"><label>Note shown to the patient (optional)</label><input class="input" id="r-p" value="${esc(rv.patient_note || '')}"></div>
        <div class="row"><button class="btn saff" id="r-save">Sign off review</button>${rv.reviewed_at ? `<span class="small muted">Signed by ${esc(rv.reviewer)} · ${new Date(rv.reviewed_at).toLocaleString()}</span>` : ''}</div></div>

      <div class="a-card"><h3>🚦 Status</h3><div class="row wrap">
        <button class="btn" id="send" ${canSend ? '' : 'disabled'} title="${canSend ? '' : 'Needs an approved panel review and a saved plan'}">Send plan to patient</button>
        ${['accepted', 'travel', 'treatment', 'follow_up', 'closed'].map(s => `<button class="btn line sm" data-st="${s}" ${c.status === s ? 'disabled' : ''}>${STAT_LABEL[s]}</button>`).join('')}</div>
        ${canSend ? '' : '<div class="tiny muted" style="margin-top:6px">The plan can only go to the patient after a doctor approves it.</div>'}</div>
    </div><div>
      <div class="a-card"><h3>💬 Patient chat <span class="tiny muted" style="font-weight:400">live</span></h3><div class="chat" id="chat" style="max-height:420px"></div>
        <form class="composer" id="cmp"><input class="input" id="cmsg" placeholder="Reply as ${esc(S.me.name)}" autocomplete="off"><button class="btn sm">Send</button></form>
        <div class="chips" style="margin-top:8px">${['Thank you, we have your request and are preparing your plan.', 'The hospital has shared a draft plan. Our doctors are reviewing it now.', 'Could you upload your latest reports?', 'Your plan is ready in the app.'].map(x => `<button class="chip" data-quick="${esc(x)}">${esc(x.slice(0, 34))}…</button>`).join('')}</div></div>
      <div class="a-card"><h3>📅 Activity</h3>${evs || '<div class="small muted">No activity yet.</div>'}</div>
      ${h ? `<div class="a-card"><h3>🏥 ${esc(h.n)}</h3><div class="small muted">${FM.flag(h.k)} ${esc(h.c)}${h.s ? ', ' + esc(h.s) : ''} · ${h.nd} doctors${h.ae ? ' · ' + h.ae + ' yrs avg' : ''}</div><div class="small" style="margin-top:6px;color:var(--text2)">${esc((h.p || '').slice(0, 300))}</div></div>` : ''}
      <div class="a-card"><button class="btn line sm" id="del" style="color:var(--rose)">Delete this demo case</button></div>
    </div></div>`;
  };
  function defaultSummary(c, h, p) {
    return `Proposed: ${FM.proc(c.request.proc)} at ${h ? h.n + ', ' + h.c : 'the partner hospital'}.\nTypical stay in ${h ? FM.country(h.k) : 'the destination'}: about ${p.stay || 10} days, including tests before treatment and recovery before flying home.\nYour coordinator will arrange the visa letter, airport pickup and accommodation.`;
  }
  function checklist(c, q, range) {
    const items = (window.FM_GUIDELINES[c.request.proc] || ['Indication for treatment documented', 'Fitness for travel and treatment assessed']).map(t => ({ t }));
    const files = (c.request.files || []).length;
    items.forEach(k => { if (/report|angiograph|x-ray|mri|ct |biopsy|echocardio|scan|test/i.test(k.t)) { k.auto = files ? null : false; k.why = files ? files + ' file(s) uploaded, check contents' : 'No reports uploaded yet'; } });
    const within = q >= range[0] * 0.85 && q <= range[1] * 1.15;
    items.push({ t: 'Quote is in line with the indicative range for this destination', auto: within, why: within ? null : `Quote ${usd(q)} vs indicative ${usd(range[0])}–${usd(range[1])}` });
    return items;
  }
  MOUNT.case = () => {
    const c = S.cases.find(x => x.id === S.caseId); if (!c) return;
    drawChat();
    root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; draw(); });
    $('#p-h').onchange = () => { c.plan = Object.assign({}, c.plan, { hospital_id: $('#p-h').value, doctor_id: null, quote_usd: null, summary: null }); draw(true); };
    $('#p-q').oninput = () => {};
    root.querySelectorAll('[data-file]').forEach(a => a.onclick = async e => {
      e.preventDefault(); const f = c.request.files[+a.dataset.file];
      const { data, error } = await sb.storage.from('reports').createSignedUrl(f.path, 300);
      if (error) return toast(error.message); window.open(data.signedUrl, '_blank');
    });
    const planFromForm = () => {
      const h = FM.H[$('#p-h').value], d = FM.D[$('#p-d').value];
      return { hospital_id: h.id, hospital: h.n, dest: h.k, doctor_id: d ? d.id : null, doctor: d ? d.n + ' · ' + d.sp : '', quote_usd: Math.round(parseFloat($('#p-q').value.replace(/[^\d.]/g, '')) || 0),
        valid_until: $('#p-v').value, includes: [...root.querySelectorAll('[data-inc]:checked')].map(x => x.dataset.inc), summary: $('#p-s').value.trim(), followup: $('#p-f').value.trim() };
    };
    $('#p-save').onclick = async () => {
      const plan = planFromForm();
      const upd = { plan }; if (c.status === 'submitted') upd.status = 'under_review';
      const { error } = await sb.from('cases').update(upd).eq('id', c.id); if (error) return toast(error.message);
      Object.assign(c, upd); toast('Plan draft saved'); draw(true);
    };
    $('#r-save').onclick = async () => {
      const decision = $('#r-d').value, reviewer = $('#r-n').value.trim();
      if (!decision || !reviewer) return toast('Add the reviewing doctor and a decision');
      const plan = planFromForm();
      const ck = {}; root.querySelectorAll('[data-ck]').forEach(x => ck[x.dataset.ck] = x.checked);
      const flags = checklist(c, plan.quote_usd, (FM.P[c.request.proc].price[plan.dest] || [0, 0])).filter((k, i) => !ck[i]).map(k => k.t);
      if (decision === 'approved' && flags.length && !confirm(flags.length + ' checklist point(s) are not confirmed. Approve anyway?')) return;
      const review = { reviewer, decision, notes: $('#r-i').value.trim(), patient_note: $('#r-p').value.trim(), checklist: ck, open_flags: flags, reviewed_at: new Date().toISOString(), reviewed_by: S.user.id };
      const upd = { plan, review }; if (c.status === 'submitted') upd.status = 'under_review';
      const { error } = await sb.from('cases').update(upd).eq('id', c.id); if (error) return toast(error.message);
      await sb.from('case_events').insert({ case_id: c.id, kind: 'panel_review', detail: { reviewer, decision }, by_admin: true });
      Object.assign(c, upd); toast('Review signed off: ' + decision); draw(true);
    };
    $('#send').onclick = async () => {
      const { error } = await sb.from('cases').update({ status: 'plan_ready' }).eq('id', c.id); if (error) return toast(error.message);
      await sb.from('messages').insert({ case_id: c.id, sender: 'system', author: 'FlexiMed', body: 'Your treatment plan and quote are ready, reviewed by ' + c.review.reviewer + ' of the FlexiMed doctors’ panel.' });
      c.status = 'plan_ready'; toast('Plan sent to the patient'); draw(true);
    };
    root.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('cases').update({ status: b.dataset.st }).eq('id', c.id); if (error) return toast(error.message);
      c.status = b.dataset.st; draw(true);
    });
    $('#cmp').onsubmit = async e => { e.preventDefault(); const v = $('#cmsg').value.trim(); if (!v) return; $('#cmsg').value = ''; send(v); };
    root.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => send(b.dataset.quick));
    $('#del').onclick = async () => { if (!confirm('Delete case ' + c.ref + ' and its messages? This cannot be undone.')) return; const { error } = await sb.from('cases').delete().eq('id', c.id); if (error) return toast(error.message); S.cases = S.cases.filter(x => x.id !== c.id); S.tab = 'cases'; draw(); };
  };
  async function send(body) {
    const { data, error } = await sb.from('messages').insert({ case_id: S.caseId, sender: 'coordinator', author: S.me.name, body }).select().single();
    if (error) return toast(error.message);
    if (!S.msgs.find(m => m.id === data.id)) S.msgs.push(data); drawChat();
  }
  function drawChat() {
    const box = $('#chat'); if (!box) return;
    box.innerHTML = S.msgs.map(m => `<div class="msg ${m.sender === 'coordinator' ? 'me' : m.sender === 'system' ? 'sys' : 'them'}">${esc(m.body)}<div class="meta">${esc(m.author || m.sender)} · ${FM.timeAgo(m.created_at)}</div></div>`).join('') || '<div class="small muted">No messages yet.</div>';
    box.scrollTop = box.scrollHeight;
  }

  /* ── Tele-consults ─────────────────────────────────────────────────────── */
  VIEW.consults = () => {
    const now = Date.now();
    const state = c => { const ms = new Date(c.scheduled_at).getTime() - now; return ms <= 15 * 60000 && ms > -120 * 60000 ? 'live' : ms > 0 ? 'later' : 'past'; };
    const rows = S.consults.slice().sort((a, b) => (state(a) === 'live' ? -1 : 0) - (state(b) === 'live' ? -1 : 0) || new Date(b.scheduled_at) - new Date(a.scheduled_at));
    return `<h2 class="serif" style="font-size:26px;margin-bottom:12px">Tele-consultations</h2>
    <div class="a-card"><table class="tbl"><tr><th>When</th><th>Patient</th><th>Doctor / specialty</th><th>Language</th><th>Region</th><th>Room</th></tr>
    ${rows.map(c => { const st = state(c); return `<tr style="${st === 'live' ? 'background:var(--greenL)' : ''}"><td>${new Date(c.scheduled_at).toLocaleString()}</td><td>${esc(c.patient_name || '')}</td>
      <td>${c.doctor_name ? '<b>' + esc(c.doctor_name) + '</b><div class="tiny muted">' + esc(c.hospital_name || '') + '</div>' : esc(FM.group(c.specialty))}</td>
      <td>${esc((window.FM_LANGS[c.language] || c.language || ''))}${c.interpreter ? ' · interpreter' : ''}</td><td>${regionOf(c.region).flag}</td>
      <td><span class="chip ${st === 'live' ? 'green' : ''}">${st === 'live' ? 'Open now' : st === 'later' ? 'Opens 15 min before' : 'Finished'}</span>
      <a class="btn xs ${st === 'live' ? '' : 'line'}" target="_blank" rel="noopener" href="https://meet.jit.si/${encodeURIComponent(c.room)}">Join</a></td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No consultations booked yet.</td></tr>'}</table>
    <div class="tiny muted" style="margin-top:10px">Rooms open 15 minutes before the booked time and stay open for 2 hours. “Talk now” requests appear here with a sound: join first, because Jitsi may ask the first person in to sign in.</div></div>`;
  };

  /* ── Region packs (white-label) ────────────────────────────────────────── */
  VIEW.packs = () => {
    const ids = ['gcc', 'kenya', 'nigeria', 'indonesia', 'global'];
    S.pk = S.pk || 'kenya';
    const p = FM.pack(S.pk), b = p.brand || {};
    const base = location.href.replace(/admin\.html.*$/, '');
    return `<h2 class="serif" style="font-size:26px;margin-bottom:4px">Region packs</h2><p class="muted small" style="margin-bottom:12px">White-label FlexiMed for a region or a partner in minutes. Changes reach the patient app as soon as it next loads.</p>
    <div class="chips" style="margin-bottom:12px">${ids.map(id => `<button class="chip ${id === S.pk ? 'on' : ''}" data-pk="${id}">${FM.pack(id).flag} ${esc(FM.pack(id).label)}</button>`).join('')}</div>
    <div class="a-grid"><div class="a-card"><h3>${p.flag} ${esc(p.label)}</h3>
      <div class="grid2"><div class="field"><label>Brand name shown in the app</label><input class="input" id="k-name" value="${esc(b.name || 'FlexiMed')}"></div>
      <div class="field"><label>Partner line (e.g. "with Savannah Health Travel")</label><input class="input" id="k-partner" value="${esc(b.partner || '')}"></div></div>
      <div class="grid2"><div class="field"><label>Brand colour</label><input class="input" type="color" id="k-color" value="${esc(b.color || '#0B7A6E')}" style="height:44px;padding:4px"></div>
      <div class="field"><label>Home city</label><input class="input" id="k-home" value="${esc(p.home || '')}"></div></div>
      <div class="grid2"><div class="field"><label>Currency</label><input class="input" id="k-cur" value="${esc(p.currency)}"></div>
      <div class="field"><label>Rate per USD (indicative)</label><input class="input mono" id="k-rate" value="${p.rate}"></div></div>
      <div class="field"><label>Languages (first = default)</label><div class="chips">${Object.keys(window.FM_LANGS).map(l => `<label class="chip"><input type="checkbox" data-kl="${l}" ${p.languages.includes(l) ? 'checked' : ''}> ${window.FM_LANGS[l]}</label>`).join('')}</div>
        <select class="input" id="k-def" style="margin-top:6px">${Object.keys(window.FM_LANGS).map(l => `<option value="${l}" ${l === p.defaultLang ? 'selected' : ''}>Default: ${window.FM_LANGS[l]}</option>`).join('')}</select></div>
      <div class="field"><label>Payment methods (comma separated)</label><input class="input" id="k-pay" value="${esc(p.payments.join(', '))}"></div>
      <div class="field"><label>Destinations offered</label><div class="chips">${FM.countries.map(k => `<label class="chip"><input type="checkbox" data-kd="${k}" ${p.destinations.includes(k) ? 'checked' : ''}> ${FM.flag(k)} ${k}</label>`).join('')}</div></div>
      <div class="row"><button class="btn" id="k-save">Save region pack</button><button class="btn line" id="k-reset">Restore default</button></div></div>
    <div><div class="a-card"><h3>Preview</h3>
      <div style="background:var(--navy);color:#fff;border-radius:14px;padding:14px"><div class="logo-mark" style="color:#fff">${b.name && b.name !== 'FlexiMed' ? esc(b.name) : 'Flexi<b>Med</b>'}</div><div class="tiny" style="opacity:.6">${esc(b.partner || '')}</div>
        <div class="row" style="margin-top:12px"><span class="chip-region">${p.flag} ${esc(p.label)} · ${esc(p.currency)}</span></div>
        <div class="small" style="margin-top:10px;opacity:.8">${p.languages.map(l => window.FM_LANGS[l]).join(' · ')} · ${esc(p.payments.join(' · '))}</div>
        <div style="margin-top:10px;background:${esc(b.color || '#0B7A6E')};border-radius:9px;padding:9px;text-align:center;font-weight:700">Request plan & quote</div></div>
      <div class="field" style="margin-top:12px"><label>Partner referral code</label><input class="input" id="k-ref" value="${esc(S.lastRef || '')}" placeholder="e.g. NAIROBI-AGENT-01"></div>
      <div class="small" style="word-break:break-all"><a id="k-link" target="_blank" href="${base}index.html?region=${S.pk}">${base}index.html?region=${S.pk}</a></div>
      <div class="qr" id="k-qr" style="margin-top:10px;width:150px;height:150px;border:1px solid var(--border)"></div>
      <div class="tiny muted" style="margin-top:6px">Scan to open the patient app in this region. Cases created through the link are credited to the partner code.</div></div></div></div>`;
  };
  MOUNT.packs = () => {
    root.querySelectorAll('[data-pk]').forEach(b => b.onclick = () => { S.pk = b.dataset.pk; draw(); });
    const link = () => {
      const base = location.href.replace(/admin\.html.*$/, ''), ref = $('#k-ref').value.trim();
      S.lastRef = ref;
      const u = base + 'index.html?region=' + S.pk + (ref ? '&ref=' + encodeURIComponent(ref) : '');
      $('#k-link').href = u; $('#k-link').textContent = u;
      try { const q = qrcode(0, 'M'); q.addData(u); q.make(); $('#k-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0 }); } catch (e) {}
    };
    $('#k-ref').oninput = link; link();
    $('#k-save').onclick = async () => {
      const langs = [...root.querySelectorAll('[data-kl]:checked')].map(x => x.dataset.kl);
      let def = $('#k-def').value; if (!langs.includes(def)) langs.unshift(def);
      const base = window.FM_REGIONS[S.pk] || {};
      const config = Object.assign({}, base, FM.pack(S.pk), {
        brand: { name: $('#k-name').value.trim() || 'FlexiMed', partner: $('#k-partner').value.trim(), color: $('#k-color').value, tagline: (FM.pack(S.pk).brand || {}).tagline || '' },
        home: $('#k-home').value.trim(), currency: $('#k-cur').value.trim().toUpperCase() || 'USD', rate: parseFloat($('#k-rate').value) || 1,
        languages: langs, defaultLang: def, payments: $('#k-pay').value.split(',').map(s => s.trim()).filter(Boolean),
        destinations: [...root.querySelectorAll('[data-kd]:checked')].map(x => x.dataset.kd)
      });
      const { error } = await sb.from('region_packs').upsert({ id: S.pk, config, updated_at: new Date().toISOString() });
      if (error) return toast(error.message);
      FM.packs[S.pk] = config; toast('Region pack saved. Reload the patient app to see it.'); draw();
    };
    $('#k-reset').onclick = async () => {
      if (!confirm('Restore the default settings for this region?')) return;
      await sb.from('region_packs').delete().eq('id', S.pk);
      FM.packs[S.pk] = JSON.parse(JSON.stringify(window.FM_REGIONS[S.pk])); toast('Default restored'); draw();
    };
  };

  /* ── Partners ──────────────────────────────────────────────────────────── */
  VIEW.partners = () => {
    const by = {};
    S.cases.forEach(c => { const k = c.partner_code || '(direct)'; const o = by[k] = by[k] || { n: 0, acc: 0, val: 0, regions: new Set() }; o.n++; o.regions.add(c.region); if (FM.STATUSES.indexOf(c.status) >= 3) { o.acc++; o.val += estValue(c); } });
    const rows = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
    return `<h2 class="serif" style="font-size:26px;margin-bottom:4px">Partners</h2><p class="muted small" style="margin-bottom:12px">Travel agents, insurers and patient associations bring patients through their referral link. Each accepted case earns them a share of the FlexiMed facilitation fee (${Math.round(C.partnerShare * 100)}% in this demo).</p>
    <div class="a-card"><table class="tbl"><tr><th>Partner code</th><th>Regions</th><th>Cases</th><th>Accepted</th><th>Treatment value</th><th>Facilitation (${Math.round(C.facilitationRate * 100)}%)</th><th>Partner share</th></tr>
    ${rows.map(([k, o]) => `<tr><td><b>${esc(k)}</b></td><td>${[...o.regions].map(r => regionOf(r).flag).join(' ')}</td><td>${o.n}</td><td>${o.acc}</td><td class="mono">${usd(o.val)}</td><td class="mono">${usd(o.val * C.facilitationRate)}</td><td class="mono">${k === '(direct)' ? '–' : usd(o.val * C.facilitationRate * C.partnerShare)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No cases yet.</td></tr>'}</table>
    <div class="tiny muted" style="margin-top:8px">Create a partner's link and QR code under Region packs.</div></div>`;
  };

  /* ── State tourism collaboration ───────────────────────────────────────── */
  VIEW.state = () => {
    const states = {}; window.FM_DATA.hospitals.filter(h => h.k === 'India' && h.s).forEach(h => (states[h.s] = states[h.s] || []).push(h));
    const keys = Object.keys(states).sort((a, b) => states[b].length - states[a].length);
    S.st = S.st && states[S.st] ? S.st : (states.Maharashtra ? 'Maharashtra' : keys[0]);
    const hs = states[S.st] || [], ids = new Set(hs.map(h => h.id));
    const cs = S.cases.filter(c => ids.has((c.plan && c.plan.hospital_id) || c.request.hospital_id));
    const nd = hs.reduce((a, h) => a + h.nd, 0);
    const byProc = {}; cs.forEach(c => byProc[c.request.proc] = (byProc[c.request.proc] || 0) + 1);
    const byReg = {}; cs.forEach(c => byReg[c.region] = (byReg[c.region] || 0) + 1);
    return `<h2 class="serif" style="font-size:26px;margin-bottom:4px">State tourism collaboration</h2>
    <p class="muted small" style="margin-bottom:12px">A model for state tourism boards: the state runs its own medical and wellness travel portal on FlexiMed, featuring its hospitals and recovery destinations, and sees live demand from source countries.${S.st === 'Maharashtra' ? ' <span class="chip saff">Maharashtra: in discussion</span>' : ''}</p>
    <div class="chips" style="margin-bottom:12px">${keys.map(k => `<button class="chip ${k === S.st ? 'on' : ''}" data-state="${esc(k)}">${esc(k)} · ${states[k].length}</button>`).join('')}</div>
    <div class="kpi"><div><b>${hs.length}</b><span>Partner hospitals in ${esc(S.st)}</span></div><div><b>${nd}</b><span>Doctors</span></div><div><b>${cs.length}</b><span>Patient requests to the state</span></div><div><b>${usd(cs.reduce((a, c) => a + estValue(c), 0))}</b><span>Treatment value in pipeline</span></div></div>
    <div class="a-grid"><div class="a-card"><h3>What the state gets</h3>
      ${[['🌐', 'State portal', 'A co-branded FlexiMed portal and app for the state, in the languages of its source markets.'], ['🏥', 'Curated hospitals', 'Accredited state hospitals, with doctors and treatment prices visible to patients abroad.'], ['🌿', 'Treat + recover packages', 'Treatment combined with recovery stays at state wellness and heritage destinations.'], ['📊', 'Live demand dashboard', 'Requests by country and treatment, for planning promotion and capacity.'], ['✈️', 'Airport patient desk', 'Arrival support for international patients, linked to their case.'], ['🪪', 'Health Card', 'Every patient goes home with a treatment summary carrying the state brand.']].map(([i, t, d]) => `<div class="flag-i"><span style="font-size:18px">${i}</span><div><b>${t}</b><div class="small muted">${d}</div></div></div>`).join('')}</div>
    <div><div class="a-card"><h3>Demand by source region</h3>${Object.keys(byReg).length ? Object.entries(byReg).map(([r, n]) => `<div class="row small" style="margin-bottom:6px"><span style="width:110px">${regionOf(r).flag} ${esc(regionOf(r).label)}</span><div class="bar grow"><i style="width:${100 * n / cs.length}%"></i></div><b>${n}</b></div>`).join('') : '<div class="small muted">No requests to this state yet.</div>'}</div>
    <div class="a-card"><h3>Top treatments</h3>${Object.entries(byProc).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<div class="row small" style="margin-bottom:5px"><span class="grow">${esc(FM.proc(p))}</span><b>${n}</b></div>`).join('') || '<div class="small muted">–</div>'}</div>
    <div class="a-card"><h3>Hospitals</h3>${hs.map(h => `<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--border)">${esc(h.n)} <span class="muted">· ${esc(h.c)} · ${h.nd} doctors</span></div>`).join('')}</div></div></div>`;
  };
  MOUNT.state = () => root.querySelectorAll('[data-state]').forEach(b => b.onclick = () => { S.st = b.dataset.state; draw(); });

  /* ── Analytics ─────────────────────────────────────────────────────────── */
  VIEW.analytics = () => {
    const n = S.cases.length, acc = S.cases.filter(c => FM.STATUSES.indexOf(c.status) >= 3);
    const val = S.cases.reduce((a, c) => a + estValue(c), 0);
    const count = f => { const o = {}; S.cases.forEach(c => { const k = f(c); o[k] = (o[k] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
    const bars = (rows, lab) => rows.map(([k, v]) => `<div class="row small" style="margin-bottom:6px"><span style="width:180px" class="grow">${lab(k)}</span><div class="bar" style="width:45%"><i style="width:${n ? 100 * v / n : 0}%"></i></div><b style="width:28px;text-align:end">${v}</b></div>`).join('') || '<div class="small muted">No data yet.</div>';
    const reviewed = S.cases.filter(c => c.review && c.review.decision).length;
    return `<h2 class="serif" style="font-size:26px;margin-bottom:12px">Analytics</h2>
    <div class="kpi"><div><b>${n}</b><span>Patient requests</span></div><div><b>${acc.length}</b><span>Plans accepted</span></div><div><b>${reviewed}</b><span>Plans reviewed by the panel</span></div><div><b>${S.consults.length}</b><span>Tele-consults booked</span></div><div><b>${usd(val)}</b><span>Treatment value in pipeline</span></div><div><b>${usd(val * C.facilitationRate)}</b><span>Facilitation revenue at ${Math.round(C.facilitationRate * 100)}%</span></div></div>
    <div class="a-grid"><div class="a-card"><h3>By source region</h3>${bars(count(c => c.region), k => regionOf(k).flag + ' ' + esc(regionOf(k).label))}</div>
    <div class="a-card"><h3>By destination</h3>${bars(count(c => (c.plan && c.plan.dest) || c.request.dest || '–'), k => FM.flag(k) + ' ' + esc(k))}</div>
    <div class="a-card"><h3>By treatment</h3>${bars(count(c => c.request.proc), k => esc(FM.proc(k)))}</div>
    <div class="a-card"><h3>Funnel</h3>${FM.STATUSES.map(s => { const v = S.cases.filter(c => FM.STATUSES.indexOf(c.status) >= FM.STATUSES.indexOf(s)).length; return `<div class="row small" style="margin-bottom:6px"><span style="width:140px">${STAT_LABEL[s]}</span><div class="bar grow"><i style="width:${n ? 100 * v / n : 0}%"></i></div><b style="width:28px;text-align:end">${v}</b></div>`; }).join('')}</div></div>`;
  };

  /* ── Settings ──────────────────────────────────────────────────────────── */
  VIEW.settings = () => `<h2 class="serif" style="font-size:26px;margin-bottom:12px">Settings</h2>
    <div class="a-card"><h3>Demo data</h3><p class="small muted" style="margin-bottom:10px">Clear every demo case, message and consultation, for example after the expo. Uploaded report files are removed as well.</p>
      <button class="btn line" id="clr" style="color:var(--rose)">Clear all demo data</button></div>
    <div class="a-card"><h3>Signed in</h3><div class="small">${esc(S.user.email)} · role ${esc(S.me.role)}</div></div>
    <div class="a-card"><h3>Partner data</h3><div class="small">${window.FM_DATA.hospitals.length} hospitals and ${window.FM_DATA.doctors.length.toLocaleString()} doctors from ${esc(window.FM_DATA.source)} (${esc(window.FM_DATA.extracted || '')}).</div></div>`;
  MOUNT.settings = () => {
    $('#clr').onclick = async () => {
      if (!confirm('Delete ALL demo cases, messages, consultations and uploaded reports? This cannot be undone.')) return;
      const files = S.cases.flatMap(c => (c.request.files || []).map(f => f.path));
      for (let i = 0; i < files.length; i += 100) await sb.storage.from('reports').remove(files.slice(i, i + 100));
      const { data, error } = await sb.rpc('clear_demo_data', { older_than_hours: 0 });
      if (error) return toast(error.message);
      await Promise.all([loadCases(), loadConsults()]); toast('Cleared ' + data + ' cases'); draw();
    };
  };

  boot();
})();
