/* Split your Bills – interfaccia. Dati salvati sul dispositivo (localStorage + IndexedDB per le foto). */
(function () {
  'use strict';
  const L = window.NotaSpeseLogic;
  const I = window.SYBi18n;
  const STORAGE_KEY = 'nota-spese-v1'; // chiave storica: non cambiarla, contiene i dati già salvati
  const LANG_KEY = 'syb-lang';
  const COLORS = ['#ff6b6b', '#2ec4b6', '#ffd23f', '#4d96ff', '#ff8fd0', '#8ce36b', '#ff9f1c', '#b28dff', '#5ce1e6', '#f9a8a8'];
  const CAT_COLORS = ['#ff9f1c', '#8ce36b', '#b28dff', '#4d96ff', '#ff6b6b', '#ffd23f', '#5ce1e6', '#ff8fd0', '#2ec4b6', '#f9a8a8', '#ffb4e6', '#c7d36f'];

  const $ = (sel) => document.querySelector(sel);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Lingua ----------
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  let lang, t, locale, moneyFmt, decSep;
  function setLangVars(code) {
    lang = code;
    t = I.make(code);
    locale = I.LANGS.find((l) => l.code === code).locale;
    moneyFmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
    decSep = (1.5).toLocaleString(locale).replace(/\d/g, '')[0] || '.';
  }
  setLangVars(I.detect(lsGet(LANG_KEY), navigator.languages || [navigator.language]));
  const money = (c) => moneyFmt.format(c / 100);
  const centsToInput = (c) => (c / 100).toFixed(2).replace('.', decSep);
  const numToInput = (v) => String(v).replace('.', decSep);
  const zeroPh = () => `0${decSep}00`;
  const DEFAULT_CAT_IDS = new Set(L.DEFAULT_CATEGORIES.map((c) => c.id));
  const catName = (c) => (DEFAULT_CAT_IDS.has(c.id) ? t('cat.' + c.id) : c.name);
  const splitLabel = (m) => t('split.' + m);
  /** Traduce un errore { code, params } della logica di calcolo. */
  function errText(err) {
    const p = { ...(err.params || {}) };
    if (err.code === 'percentSum') p.sum = Number(p.sum).toLocaleString(locale, { maximumFractionDigits: 2 });
    else {
      if ('sum' in p) p.sum = money(p.sum);
      if ('total' in p) p.total = money(p.total);
    }
    return t('err.' + err.code, p);
  }

  // ---------- Stato ----------
  function newGroup(name) {
    return {
      id: uid(),
      name: name || t('grp.default'),
      people: [],
      categories: L.DEFAULT_CATEGORIES.map((c) => ({ ...c })),
      expenses: [],
      settlements: [],
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.groups) && s.groups.length) return s;
      }
    } catch (e) { /* dati corrotti: si riparte */ }
    const g = newGroup(t('grp.default'));
    return { version: 1, activeGroupId: g.id, groups: [g] };
  }

  let state = load();
  const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { toast(t('storage.fail')); } };
  const group = () => state.groups.find((g) => g.id === state.activeGroupId) || state.groups[0];
  const person = (id) => group().people.find((p) => p.id === id);
  const personName = (id) => (person(id) ? person(id).name : t('removed'));
  const category = (id) => group().categories.find((c) => c.id === id) || { id, name: t('cat.altro'), icon: '📦' };
  const catColor = (id) => {
    const i = group().categories.findIndex((c) => c.id === id);
    return CAT_COLORS[(i < 0 ? 0 : i) % CAT_COLORS.length];
  };

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ---------- Foto ricevute (IndexedDB: troppo grandi per localStorage) ----------
  const MAX_PHOTOS = 5;
  const Photos = (() => {
    const mem = new Map(); // ripiego se IndexedDB non è disponibile
    let dbp = null;
    function db() {
      if (!dbp) dbp = new Promise((res) => {
        try {
          const r = indexedDB.open('nota-spese-foto', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('photos');
          r.onsuccess = () => res(r.result);
          r.onerror = () => res(null);
        } catch (e) { res(null); }
      });
      return dbp;
    }
    async function tx(mode, fn) {
      const d = await db();
      if (!d) {
        const o = fn(null);
        return o && typeof o === 'object' && 'result' in o ? o.result : undefined;
      }
      return new Promise((res, rej) => {
        const t = d.transaction('photos', mode);
        const out = fn(t.objectStore('photos'));
        t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
        t.onerror = () => rej(t.error);
      });
    }
    return {
      persistent: async () => !!(await db()),
      put: (id, data) => tx('readwrite', (st) => (st ? st.put(data, id) : mem.set(id, data))),
      get: (id) => tx('readonly', (st) => (st ? st.get(id) : { result: mem.get(id) })),
      del: (id) => tx('readwrite', (st) => (st ? st.delete(id) : mem.delete(id))),
      keys: () => tx('readonly', (st) => (st ? st.getAllKeys() : { result: [...mem.keys()] })),
    };
  })();
  const thumbCache = new Map();
  async function photoUrl(id) {
    if (!thumbCache.has(id)) thumbCache.set(id, await Photos.get(id));
    return thumbCache.get(id);
  }

  /** Riduce la foto (max 1600px, JPEG) per occupare poco spazio. */
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('immagine')); };
      img.src = url;
    });
  }

  const usedPhotoIds = () => new Set(state.groups.flatMap((g) => g.expenses.flatMap((e) => e.receipts || [])));

  /** Elimina le foto non più collegate ad alcuna spesa. */
  async function cleanupPhotos() {
    try {
      const keys = (await Photos.keys()) || [];
      const used = usedPhotoIds();
      // non toccare le foto di una spesa in corso di modifica
      if (draft && $('#expenseDialog').open) draft.receipts.forEach((id) => used.add(id));
      for (const k of keys) if (!used.has(k)) { await Photos.del(k); thumbCache.delete(k); }
    } catch (e) { /* non bloccante */ }
  }

  function avatar(p) {
    const initials = (p ? p.name : '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    const i = p ? group().people.indexOf(p) : -1;
    const bg = i >= 0 ? COLORS[i % COLORS.length] : '#ccc';
    return `<span class="avatar" style="background:${bg}">${esc(initials)}</span>`;
  }

  // ---------- Finestre di conferma / testo (sostituiscono confirm e prompt) ----------
  function ask({ title, message = '', input = null, area = null, ok = t('ok'), danger = false }) {
    return new Promise((resolve) => {
      const dlg = $('#askDialog');
      $('#askTitle').textContent = title;
      $('#askMsg').textContent = message;
      $('#askMsg').hidden = !message;
      const inp = $('#askInput'), ta = $('#askArea');
      inp.hidden = input === null; inp.value = input ?? '';
      ta.hidden = area === null; ta.value = area ?? '';
      $('#askOk').textContent = ok;
      $('#askOk').classList.toggle('danger', danger);
      let result = null;
      const done = (v) => { result = v; dlg.close(); };
      $('#askForm').onsubmit = (e) => {
        e.preventDefault();
        done(input !== null ? inp.value : area !== null ? ta.value : true);
      };
      $('#askCancel').onclick = () => done(null);
      dlg.onclose = () => resolve(result);
      dlg.showModal();
      if (input !== null) setTimeout(() => { inp.focus(); inp.select(); }, 50);
      else if (area !== null) setTimeout(() => ta.focus(), 50);
    });
  }
  const confirmAsk = (title, message, ok = t('delete')) => ask({ title, message, ok, danger: true }).then((v) => v === true);

  async function copyBackup(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('bk.copied'));
    } catch (e) {
      await ask({ title: t('bk.copyTitle'), message: t('bk.copyMsg'), area: text, ok: t('close') });
    }
  }

  // ---------- Render ----------
  function render() {
    renderGroups();
    renderExpenses();
    renderBalances();
    renderPeople();
    renderStats();
  }

  function renderGroups() {
    $('#groupSelect').innerHTML = state.groups
      .map((g) => `<option value="${g.id}" ${g.id === group().id ? 'selected' : ''}>${esc(g.name)}</option>`)
      .join('');
  }

  function renderExpenses() {
    const g = group();
    const { balances } = L.computeBalances(g.people, g.expenses, g.settlements);
    const total = g.expenses.reduce((a, e) => a + e.amount, 0);
    const open = Object.values(balances).filter((v) => v > 0).reduce((a, v) => a + v, 0);
    $('#summaryCards').innerHTML = `
      <div class="card"><div class="k">${t('sum.total')}</div><div class="v">${money(total)}</div></div>
      <div class="card"><div class="k">${t('sum.count')}</div><div class="v">${g.expenses.length}</div></div>
      <div class="card"><div class="k">${t('sum.open')}</div><div class="v">${money(open)}</div></div>`;

    const catSel = $('#filterCategory');
    const curCat = catSel.value;
    catSel.innerHTML = `<option value="">${t('filter.allCats')}</option>` +
      g.categories.map((c) => `<option value="${c.id}">${c.icon} ${esc(catName(c))}</option>`).join('');
    catSel.value = g.categories.some((c) => c.id === curCat) ? curCat : '';

    const perSel = $('#filterPerson');
    const curPer = perSel.value;
    perSel.innerHTML = `<option value="">${t('filter.allPeople')}</option>` +
      g.people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    perSel.value = g.people.some((p) => p.id === curPer) ? curPer : '';

    const q = $('#searchInput').value.trim().toLowerCase();
    const list = g.expenses
      .filter((e) => !catSel.value || e.category === catSel.value)
      .filter((e) => !perSel.value || e.paidBy[perSel.value] || Number(e.split.values[perSel.value]) > 0)
      .filter((e) => !q || e.description.toLowerCase().includes(q) || (e.notes || '').toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

    const ul = $('#expenseList');
    if (!g.people.length) {
      setEmpty(ul, t('empty.noPeople'));
      return;
    }
    if (!list.length) {
      setEmpty(ul, g.expenses.length ? t('empty.noMatch') : t('empty.noExpenses'));
      return;
    }
    clearEmpty(ul);
    let lastDate = '';
    let html = '';
    for (const e of list) {
      if (e.date !== lastDate) {
        lastDate = e.date;
        html += `<li class="date-sep">${formatDate(e.date)}</li>`;
      }
      const c = category(e.category);
      const payers = Object.keys(e.paidBy).filter((id) => e.paidBy[id] > 0);
      const payerTxt = payers.length === 1 ? personName(payers[0]) : t('list.nPeople', { n: payers.length });
      const nPart = Object.keys(e.split.values).filter((id) => Number(e.split.values[id]) > 0).length;
      let mine = '';
      if (perSel.value) {
        const { owed } = L.computeOwed(e);
        const net = (e.paidBy[perSel.value] || 0) - (owed[perSel.value] || 0);
        mine = `<div class="sub ${net >= 0 ? 'pos' : 'neg'}">${t(net >= 0 ? 'list.lends' : 'list.owes', { amount: money(Math.abs(net)) })}</div>`;
      }
      html += `<li class="clickable" data-id="${e.id}" style="--c:${catColor(e.category)}">
        <span class="ico">${c.icon}</span>
        <div class="grow"><div class="title">${esc(e.description)}</div>
          <div class="sub">${e.receipts && e.receipts.length ? `<span class="clip" title="${esc(t('list.receipts'))}">📎 ${e.receipts.length}</span>` : ''}${esc(catName(c))} · ${esc(t('list.paidBy', { name: payerTxt }))} · ${t('list.parts', { n: nPart })} · ${splitLabel(e.split.mode)}</div></div>
        <div class="amt">${money(e.amount)}${mine}</div></li>`;
    }
    ul.innerHTML = html;
  }

  function setEmpty(ul, msg) {
    ul.innerHTML = '';
    let d = ul.nextElementSibling;
    if (!d || !d.classList.contains('empty')) {
      d = document.createElement('div');
      d.className = 'empty';
      ul.after(d);
    }
    d.innerHTML = msg;
  }
  function clearEmpty(ul) {
    const d = ul.nextElementSibling;
    if (d && d.classList.contains('empty')) d.remove();
  }

  function formatDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function renderBalances() {
    const g = group();
    const { balances } = L.computeBalances(g.people, g.expenses, g.settlements);
    const bl = $('#balanceList');
    if (!g.people.length) setEmpty(bl, t('bal.noPeople'));
    else {
      clearEmpty(bl);
      bl.innerHTML = g.people
        .map((p) => {
          const b = balances[p.id] || 0;
          const cls = b > 0 ? 'pos' : b < 0 ? 'neg' : '';
          const txt = t(b > 0 ? 'bal.getsBack' : b < 0 ? 'bal.owes' : 'bal.even');
          return `<li>${avatar(p)}<div class="grow"><div class="title">${esc(p.name)}</div><div class="sub">${txt}</div></div>
            <div class="amt ${cls}">${b > 0 ? '+' : ''}${money(b)}</div></li>`;
        })
        .join('');
    }

    const simplify = $('#simplifyToggle').checked;
    $('#simplifyHint').textContent = simplify
      ? t('bal.hintSimple')
      : t('bal.hintDirect');
    const transfers = simplify ? L.simplifyDebts(balances) : L.pairwiseDebts(g.expenses, g.settlements);
    transfers.sort((a, b) => b.amount - a.amount);
    const tl = $('#transferList');
    if (!transfers.length) setEmpty(tl, g.expenses.length ? t('bal.allSettled') : t('bal.noDebts'));
    else {
      clearEmpty(tl);
      tl.innerHTML = transfers
        .map((tr, i) => `<li>${avatar(person(tr.from))}<div class="grow"><div class="title">${esc(personName(tr.from))} → ${esc(personName(tr.to))}</div>
            <div class="sub">${t('bal.owes')}</div></div><div class="amt">${money(tr.amount)}</div>
            <button class="btn small" data-settle="${i}">${t('bal.settle')}</button></li>`)
        .join('');
      tl.querySelectorAll('[data-settle]').forEach((b) =>
        b.addEventListener('click', () => openSettle(transfers[Number(b.dataset.settle)])));
    }

    const sl = $('#settlementList');
    const sets = [...g.settlements].sort((a, b) => b.date.localeCompare(a.date));
    if (!sets.length) setEmpty(sl, t('bal.noSettlements'));
    else {
      clearEmpty(sl);
      sl.innerHTML = sets
        .map((s) => `<li style="--c:var(--lime)"><span class="ico">💸</span><div class="grow"><div class="title">${esc(personName(s.from))} → ${esc(personName(s.to))}</div>
          <div class="sub">${formatDate(s.date)}</div></div><div class="amt">${money(s.amount)}</div>
          <button class="icon-btn" data-del-settle="${s.id}" title="${esc(t('bal.delSettle'))}" aria-label="${esc(t('bal.delSettle'))}">🗑️</button></li>`)
        .join('');
      sl.querySelectorAll('[data-del-settle]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (!(await confirmAsk(t('bal.delSettleTitle'), t('bal.delSettleMsg')))) return;
          g.settlements = g.settlements.filter((s) => s.id !== b.dataset.delSettle);
          save(); render();
        }));
    }
  }

  function isPersonUsed(id) {
    const g = group();
    return g.expenses.some((e) => e.paidBy[id] || Number(e.split.values[id]) > 0) ||
      g.settlements.some((s) => s.from === id || s.to === id);
  }

  function renderPeople() {
    const g = group();
    $('#peopleCount').textContent = `(${g.people.length}/${L.MAX_PEOPLE})`;
    const full = g.people.length >= L.MAX_PEOPLE;
    $('#personName').disabled = full;
    $('#addPersonForm button').disabled = full;
    $('#personName').placeholder = full ? t('people.full') : t('people.namePh');
    const ul = $('#peopleList');
    ul.innerHTML = g.people
      .map((p) => `<li>${avatar(p)}<div class="grow"><div class="title">${esc(p.name)}</div></div>
        <button class="icon-btn" data-rename="${p.id}" title="${esc(t('people.rename'))}" aria-label="${esc(t('people.rename'))}">✏️</button>
        <button class="icon-btn" data-remove="${p.id}" title="${esc(t('people.remove'))}" aria-label="${esc(t('people.remove'))}">🗑️</button></li>`)
      .join('');
    ul.querySelectorAll('[data-rename]').forEach((b) =>
      b.addEventListener('click', async () => {
        const p = person(b.dataset.rename);
        const n = await ask({ title: t('people.renameTitle'), input: p.name, ok: t('save') });
        if (!n || !n.trim()) return;
        if (g.people.some((x) => x !== p && x.name.toLowerCase() === n.trim().toLowerCase())) return toast(t('people.dup'));
        p.name = n.trim().slice(0, 30);
        save(); render();
      }));
    ul.querySelectorAll('[data-remove]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.remove;
        if (isPersonUsed(id)) return toast(t('people.inUse'));
        g.people = g.people.filter((p) => p.id !== id);
        save(); render();
      }));

    const cl = $('#categoryList');
    cl.innerHTML = g.categories
      .map((c) => `<li style="--c:${catColor(c.id)}">${c.icon} ${esc(catName(c))} <button data-del-cat="${c.id}" title="${esc(t('cats.remove'))}" aria-label="${esc(t('cats.remove'))}">✕</button></li>`)
      .join('');
    cl.querySelectorAll('[data-del-cat]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.delCat;
        if (g.expenses.some((e) => e.category === id)) return toast(t('cats.inUse'));
        if (g.categories.length <= 1) return toast(t('cats.needOne'));
        g.categories = g.categories.filter((c) => c.id !== id);
        save(); render();
      }));
  }

  function renderStats() {
    const g = group();
    const totals = L.totalsByCategory(g.expenses);
    const grand = Object.values(totals).reduce((a, b) => a + b, 0);
    const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    $('#categoryStats').innerHTML = rows.length
      ? rows.map(([id, v]) => {
          const c = category(id);
          const pct = grand ? (v / grand) * 100 : 0;
          return `<div class="bar-row"><span class="label">${c.icon} ${esc(catName(c))}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%;--c:${catColor(id)}"></div></div>
            <span class="val">${money(v)} <small class="sub">${pct.toFixed(0)}%</small></span></div>`;
        }).join('')
      : `<div class="sub">${t('stats.none')}</div>`;

    const { balances, paid, owed } = L.computeBalances(g.people, g.expenses, g.settlements);
    const sent = {}, recv = {};
    g.settlements.forEach((s) => {
      sent[s.from] = (sent[s.from] || 0) + s.amount;
      recv[s.to] = (recv[s.to] || 0) + s.amount;
    });
    $('#personStats').innerHTML = `<thead><tr>${['person', 'paid', 'share', 'sent', 'recv', 'balance'].map((k) => `<th>${t('stats.' + k)}</th>`).join('')}</tr></thead>
      <tbody>${g.people.map((p) => {
        const b = balances[p.id] || 0;
        return `<tr><td>${esc(p.name)}</td><td>${money(paid[p.id] || 0)}</td><td>${money(owed[p.id] || 0)}</td>
          <td>${money(sent[p.id] || 0)}</td><td>${money(recv[p.id] || 0)}</td>
          <td class="${b > 0 ? 'pos' : b < 0 ? 'neg' : ''}"><b>${money(b)}</b></td></tr>`;
      }).join('')}</tbody>`;
  }

  // ---------- Dialog spesa ----------
  let draft = null;

  function openExpense(exp) {
    const g = group();
    if (!g.people.length) {
      toast(t('people.needOne'));
      switchTab('persone');
      return;
    }
    const editing = !!exp;
    const payers = exp ? Object.keys(exp.paidBy).filter((id) => exp.paidBy[id] > 0) : [];
    draft = {
      id: exp ? exp.id : null,
      receipts: exp && exp.receipts ? [...exp.receipts] : [],
      saved: false,
      category: exp ? exp.category : g.categories[0].id,
      payerMode: payers.length > 1 ? 'multi' : 'single',
      payer: payers[0] || g.people[0].id,
      multi: {},
      splitMode: exp ? exp.split.mode : 'equal',
      included: {},
      inputs: { exact: {}, percent: {}, shares: {} },
    };
    g.people.forEach((p) => {
      draft.multi[p.id] = exp && exp.paidBy[p.id] ? centsToInput(exp.paidBy[p.id]) : '';
      draft.included[p.id] = exp ? Number(exp.split.values[p.id]) > 0 : true;
      draft.inputs.shares[p.id] = '1';
    });
    if (exp && exp.split.mode !== 'equal') {
      Object.entries(exp.split.values).forEach(([id, v]) => {
        if (exp.split.mode === 'exact') draft.inputs.exact[id] = centsToInput(v);
        else draft.inputs[exp.split.mode][id] = numToInput(v);
      });
    }

    $('#expenseDialogTitle').textContent = editing ? t('ex.edit') : t('ex.new');
    $('#exDesc').value = exp ? exp.description : '';
    $('#exAmount').value = exp ? centsToInput(exp.amount) : '';
    $('#exDate').value = exp ? exp.date : today();
    $('#exNotes').value = exp ? exp.notes || '' : '';
    renderReceipts();
    $('#deleteExpenseBtn').hidden = !editing;
    $('#exError').textContent = '';

    $('#exCategory').innerHTML = g.categories
      .map((c) => `<button type="button" data-cat="${c.id}" style="--c:${catColor(c.id)}"><span>${c.icon}</span><span>${esc(catName(c))}</span></button>`)
      .join('');
    $('#exPayer').innerHTML = g.people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    $('#exPayer').value = draft.payer;
    $('#splitModeSeg').innerHTML = Object.keys(L.SPLIT_MODES)
      .map((k) => `<button type="button" data-mode="${k}">${esc(splitLabel(k))}</button>`)
      .join('');

    renderDraft();
    $('#expenseDialog').showModal();
    if (!editing) setTimeout(() => $('#exDesc').focus(), 50);
  }

  function amountCents() {
    const v = L.parseAmount($('#exAmount').value);
    return Number.isFinite(v) ? v : 0;
  }

  function numInput(s) {
    const n = parseFloat(String(s || '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  /** Costruisce l'oggetto spesa dal draft corrente. */
  function buildExpense() {
    const g = group();
    const amount = L.parseAmount($('#exAmount').value);
    const paidBy = {};
    if (draft.payerMode === 'single') paidBy[draft.payer] = amount;
    else g.people.forEach((p) => {
      const c = L.parseAmount(draft.multi[p.id]);
      if (c > 0) paidBy[p.id] = c;
    });
    const values = {};
    g.people.forEach((p) => {
      if (!draft.included[p.id]) return;
      if (draft.splitMode === 'equal') values[p.id] = 1;
      else if (draft.splitMode === 'exact') {
        const c = L.parseAmount(draft.inputs.exact[p.id]);
        values[p.id] = Number.isFinite(c) ? c : 0;
      } else values[p.id] = numInput(draft.inputs[draft.splitMode][p.id]);
    });
    return {
      id: draft.id || uid(),
      description: $('#exDesc').value.trim(),
      amount,
      date: $('#exDate').value || today(),
      category: draft.category,
      paidBy,
      split: { mode: draft.splitMode, values },
      notes: $('#exNotes').value.trim(),
      receipts: [...draft.receipts],
    };
  }

  function renderDraft() {
    const g = group();
    document.querySelectorAll('#exCategory button').forEach((b) => b.classList.toggle('active', b.dataset.cat === draft.category));
    document.querySelectorAll('#payerModeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === draft.payerMode));
    document.querySelectorAll('#splitModeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === draft.splitMode));

    const total = amountCents();

    // Pagatori multipli
    const multi = draft.payerMode === 'multi';
    $('#exPayer').hidden = multi;
    $('#multiPayers').hidden = !multi;
    if (multi && !$('#multiPayers').children.length) {
      $('#multiPayers').innerHTML = g.people
        .map((p) => `<div class="split-row multi-row"><span class="name">${esc(p.name)}</span>
          <input class="val" data-multi="${p.id}" inputmode="decimal" placeholder="${zeroPh()}" value="${esc(draft.multi[p.id])}" /></div>`)
        .join('');
      $('#multiPayers').querySelectorAll('[data-multi]').forEach((inp) =>
        inp.addEventListener('input', () => { draft.multi[inp.dataset.multi] = inp.value; updateCalcs(); }));
    }

    // Righe divisione
    const mode = draft.splitMode;
    const ph = { exact: zeroPh(), percent: '%', shares: t('ex.sharesPh') }[mode];
    $('#splitRows').innerHTML = g.people
      .map((p) => `<label class="split-row ${draft.included[p.id] ? '' : 'off'}" style="margin:0;color:var(--text)">
        <input type="checkbox" data-inc="${p.id}" ${draft.included[p.id] ? 'checked' : ''} />
        <span class="name">${esc(p.name)}</span>
        ${mode === 'equal' ? '<span></span>' : `<input class="val" data-val="${p.id}" inputmode="decimal" placeholder="${ph}" value="${esc(draft.inputs[mode][p.id] || '')}" ${draft.included[p.id] ? '' : 'disabled'} />`}
        <span class="share" data-share="${p.id}"></span></label>`)
      .join('');
    $('#splitRows').querySelectorAll('[data-inc]').forEach((cb) =>
      cb.addEventListener('change', () => { draft.included[cb.dataset.inc] = cb.checked; renderDraft(); }));
    $('#splitRows').querySelectorAll('[data-val]').forEach((inp) =>
      inp.addEventListener('input', () => { draft.inputs[mode][inp.dataset.val] = inp.value; updateCalcs(); }));
    updateCalcs(total);
  }

  const diffText = (d) => (d ? ' · ' + t(d > 0 ? 'calc.missing' : 'calc.excess', { amount: money(Math.abs(d)) }) : ' ✓');

  function updateCalcs() {
    const g = group();
    const total = amountCents();
    const exp = buildExpense();
    exp.amount = total;

    // Pagatori
    const pc = $('#payerCalc');
    if (draft.payerMode === 'multi') {
      const sum = Object.values(exp.paidBy).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
      const diff = total - sum;
      pc.textContent = t('calc.entered', { sum: money(sum), total: money(total) }) + diffText(diff);
      pc.classList.toggle('bad', diff !== 0);
    } else { pc.textContent = ''; pc.classList.remove('bad'); }

    // Divisione
    const sc = $('#splitCalc');
    const { owed, error } = total > 0 ? L.computeOwed(exp) : { owed: {}, error: null };
    g.people.forEach((p) => {
      const el = document.querySelector(`[data-share="${p.id}"]`);
      if (el) el.textContent = draft.included[p.id] && owed[p.id] != null ? money(owed[p.id]) : '';
    });
    const mode = draft.splitMode;
    const incl = g.people.filter((p) => draft.included[p.id]);
    if (mode === 'exact') {
      const s = incl.reduce((a, p) => a + (exp.split.values[p.id] || 0), 0);
      const d = total - s;
      sc.textContent = t('calc.assigned', { sum: money(s), total: money(total) }) + diffText(d);
      sc.classList.toggle('bad', d !== 0);
    } else if (mode === 'percent') {
      const s = incl.reduce((a, p) => a + (exp.split.values[p.id] || 0), 0);
      sc.textContent = t('calc.percent', { sum: s.toLocaleString(locale, { maximumFractionDigits: 2 }) }) + (Math.abs(s - 100) <= 0.01 ? ' ✓' : '');
      sc.classList.toggle('bad', Math.abs(s - 100) > 0.01);
    } else if (mode === 'shares') {
      const s = incl.reduce((a, p) => a + (exp.split.values[p.id] || 0), 0);
      sc.textContent = t('calc.shares', { sum: s.toLocaleString(locale) });
      sc.classList.toggle('bad', s <= 0);
    } else {
      sc.textContent = incl.length ? t('calc.each', { amount: money(Math.floor(total / incl.length)), n: incl.length }) : t('calc.nobody');
      sc.classList.toggle('bad', !incl.length);
    }
    if (error && !incl.length) sc.classList.add('bad');
  }

  function saveExpense(ev) {
    ev.preventDefault();
    const g = group();
    const exp = buildExpense();
    const err = L.validateExpense(exp);
    if (err) { $('#exError').textContent = errText(err); return; }
    const idx = g.expenses.findIndex((e) => e.id === exp.id);
    if (idx >= 0) {
      exp.createdAt = g.expenses[idx].createdAt;
      g.expenses[idx] = exp;
    } else {
      exp.createdAt = Date.now();
      g.expenses.push(exp);
    }
    draft.saved = true;
    save();
    $('#expenseDialog').close();
    render();
    toast(idx >= 0 ? t('ex.updated') : t('ex.added'));
  }

  // ---------- Dialog rimborso ----------
  function openSettle(tr) {
    const g = group();
    if (g.people.length < 2) return toast(t('st.needTwo'));
    const opts = g.people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    $('#stFrom').innerHTML = opts;
    $('#stTo').innerHTML = opts;
    $('#stFrom').value = tr ? tr.from : g.people[0].id;
    $('#stTo').value = tr ? tr.to : g.people[1].id;
    $('#stAmount').value = tr ? centsToInput(tr.amount) : '';
    $('#stDate').value = today();
    $('#stError').textContent = '';
    $('#settleDialog').showModal();
  }

  function saveSettle(ev) {
    ev.preventDefault();
    const from = $('#stFrom').value, to = $('#stTo').value;
    const amount = L.parseAmount($('#stAmount').value);
    if (from === to) return ($('#stError').textContent = t('st.same'));
    if (!(amount > 0)) return ($('#stError').textContent = t('st.bad'));
    group().settlements.push({ id: uid(), from, to, amount, date: $('#stDate').value || today() });
    save();
    $('#settleDialog').close();
    render();
    toast(t('st.done'));
  }

  // ---------- Import / export ----------
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group'; }

  function exportCsv() {
    const g = group();
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const head = [t('csv.date'), t('csv.desc'), t('csv.cat'), t('csv.amount'), t('csv.paidBy'), t('csv.split'),
      ...g.people.map((p) => t('csv.share', { name: p.name })), t('csv.notes')];
    const rows = [...g.expenses].sort((a, b) => a.date.localeCompare(b.date)).map((e) => {
      const { owed } = L.computeOwed(e);
      const payers = Object.entries(e.paidBy).map(([id, c]) => `${personName(id)} ${centsToInput(c)}`).join('; ');
      return [e.date, e.description, catName(category(e.category)), centsToInput(e.amount), payers, splitLabel(e.split.mode),
        ...g.people.map((p) => centsToInput(owed[p.id] || 0)), e.notes || ''].map(q).join(';');
    });
    return [head.map(q).join(';'), ...rows].join('\n');
  }

  function importJson(file) {
    const r = new FileReader();
    r.onload = () => importText(r.result);
    r.readAsText(file);
  }

  async function importText(text) {
      try {
        const data = JSON.parse(text);
        if (data && Array.isArray(data.groups)) {
          if (!(await confirmAsk(t('bk.restoreTitle'), t('bk.restoreMsg'), t('bk.replace')))) return;
          const photos = data.photos || {};
          delete data.photos;
          for (const [id, d] of Object.entries(photos))
            if (typeof d === 'string' && d.startsWith('data:image/')) { await Photos.put(id, d); thumbCache.set(id, d); }
          state = data;
          if (!state.groups.some((g) => g.id === state.activeGroupId)) state.activeGroupId = state.groups[0].id;
        } else if (data && Array.isArray(data.people) && Array.isArray(data.expenses)) {
          data.id = uid();
          data.categories = data.categories || L.DEFAULT_CATEGORIES.map((c) => ({ ...c }));
          data.settlements = data.settlements || [];
          state.groups.push(data);
          state.activeGroupId = data.id;
        } else throw new Error('formato');
        save(); render(); cleanupPhotos(); toast(t('bk.imported'));
      } catch (e) { toast(t('bk.invalid')); }
  }

  // ---------- Navigazione ----------
  function switchTab(name) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    $('#addExpenseBtn').hidden = name === 'persone';
  }

  // ---------- Eventi ----------
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  ['#searchInput', '#filterCategory', '#filterPerson'].forEach((s) => $(s).addEventListener('input', renderExpenses));
  $('#simplifyToggle').addEventListener('change', renderBalances);

  $('#addExpenseBtn').addEventListener('click', () => {
    if (document.querySelector('#tab-saldi.active')) openSettle();
    else openExpense(null);
  });
  $('#expenseList').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) openExpense(group().expenses.find((x) => x.id === li.dataset.id));
  });

  $('#exCategory').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (b) { draft.category = b.dataset.cat; renderDraft(); }
  });
  $('#payerModeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    draft.payerMode = b.dataset.mode;
    if (draft.payerMode === 'multi' && !Object.values(draft.multi).some((v) => v)) {
      draft.multi[draft.payer] = $('#exAmount').value;
      $('#multiPayers').innerHTML = '';
    }
    renderDraft();
  });
  $('#exPayer').addEventListener('change', (e) => { draft.payer = e.target.value; });
  $('#splitModeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    draft.splitMode = b.dataset.mode;
    // Precompila valori sensati passando a percentuali/esatti
    const incl = group().people.filter((p) => draft.included[p.id]);
    const m = draft.splitMode;
    if ((m === 'percent' || m === 'exact') && incl.length && !incl.some((p) => draft.inputs[m][p.id])) {
      const total = m === 'percent' ? 10000 : amountCents();
      const w = {};
      incl.forEach((p) => (w[p.id] = 1));
      const parts = L.distribute(total, w);
      incl.forEach((p) => (draft.inputs[m][p.id] = centsToInput(parts[p.id] || 0)));
    }
    renderDraft();
  });
  $('#selectAll').addEventListener('click', () => { group().people.forEach((p) => (draft.included[p.id] = true)); renderDraft(); });
  $('#selectNone').addEventListener('click', () => { group().people.forEach((p) => (draft.included[p.id] = false)); renderDraft(); });
  $('#exAmount').addEventListener('input', () => updateCalcs());
  $('#expenseForm').addEventListener('submit', saveExpense);
  $('#deleteExpenseBtn').addEventListener('click', async () => {
    if (!(await confirmAsk(t('ex.delTitle'), t('ex.delMsg')))) return;
    const g = group();
    g.expenses = g.expenses.filter((e) => e.id !== draft.id);
    draft.receipts = [];
    save();
    $('#expenseDialog').close();
    render();
    toast(t('ex.deleted'));
  });
  $('#expenseDialog').addEventListener('close', () => {
    $('#multiPayers').innerHTML = '';
    cleanupPhotos(); // rimuove le foto aggiunte a una spesa annullata o tolte da una spesa
  });

  // ---------- Ricevute nel dialog ----------
  async function renderReceipts() {
    const box = $('#exReceipts');
    const ids = [...draft.receipts];
    box.innerHTML = ids.map((id, i) => `<div class="thumb" role="button" tabindex="0" data-view="${i}" aria-label="${esc(t('photo.open', { n: i + 1 }))}">
        <img data-photo="${esc(id)}" alt="" /><button type="button" class="del" data-rm="${esc(id)}" aria-label="${esc(t('photo.remove'))}">✕</button></div>`).join('');
    const full = ids.length >= MAX_PHOTOS;
    $('#exPhotoBtn').hidden = full;
    $('#exPhotoHint').textContent = full ? t('ex.photoFull', { n: MAX_PHOTOS }) : t('ex.photoHint');
    for (const img of box.querySelectorAll('img[data-photo]')) {
      const url = await photoUrl(img.dataset.photo);
      if (url) img.src = url;
    }
  }

  $('#exPhotoInput').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const btn = $('#exPhotoBtn');
    btn.classList.add('busy');
    let added = 0;
    for (const f of files) {
      if (draft.receipts.length >= MAX_PHOTOS) { toast(t('photo.max', { n: MAX_PHOTOS })); break; }
      try {
        const data = await compressImage(f);
        const id = 'ph_' + uid();
        await Photos.put(id, data);
        thumbCache.set(id, data);
        draft.receipts.push(id);
        added++;
      } catch (err) { toast(t('photo.bad')); }
    }
    btn.classList.remove('busy');
    if (added && !(await Photos.persistent())) toast(t('photo.volatile'));
    renderReceipts();
  });

  $('#exReceipts').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      draft.receipts = draft.receipts.filter((id) => id !== rm.dataset.rm);
      renderReceipts();
      return;
    }
    const t = e.target.closest('[data-view]');
    if (t) openPhotos(draft.receipts, Number(t.dataset.view));
  });
  $('#exReceipts').addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-view]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPhotos(draft.receipts, Number(t.dataset.view)); }
  });

  // ---------- Visualizzatore ----------
  let viewer = { ids: [], i: 0 };
  async function showPhoto() {
    const { ids, i } = viewer;
    $('#photoImg').src = (await photoUrl(ids[i])) || '';
    $('#photoCount').textContent = `${i + 1} / ${ids.length}`;
    $('#photoPrev').disabled = i === 0;
    $('#photoNext').disabled = i === ids.length - 1;
    $('#photoPrev').hidden = $('#photoNext').hidden = ids.length < 2;
  }
  function openPhotos(ids, i) {
    viewer = { ids: [...ids], i };
    $('#photoTitle').textContent = $('#exDesc').value.trim() || t('photo.title');
    showPhoto();
    $('#photoDialog').showModal();
  }
  $('#photoClose').addEventListener('click', () => $('#photoDialog').close());
  $('#photoPrev').addEventListener('click', () => { if (viewer.i > 0) { viewer.i--; showPhoto(); } });
  $('#photoNext').addEventListener('click', () => { if (viewer.i < viewer.ids.length - 1) { viewer.i++; showPhoto(); } });
  $('#photoDialog').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') $('#photoPrev').click();
    if (e.key === 'ArrowRight') $('#photoNext').click();
  });

  $('#settleForm').addEventListener('submit', saveSettle);

  $('#addPersonForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const g = group();
    const name = $('#personName').value.trim();
    if (!name) return;
    if (g.people.length >= L.MAX_PEOPLE) return toast(t('people.max', { n: L.MAX_PEOPLE }));
    if (g.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) return toast(t('people.dup'));
    const used = new Set(g.people.map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[g.people.length % COLORS.length];
    g.people.push({ id: uid(), name: name.slice(0, 30), color });
    $('#personName').value = '';
    save(); render();
    $('#personName').focus();
  });

  $('#addCategoryForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const g = group();
    const name = $('#categoryName').value.trim();
    if (!name) return;
    if (g.categories.some((c) => catName(c).toLowerCase() === name.toLowerCase())) return toast(t('cats.dup'));
    g.categories.push({ id: uid(), name: name.slice(0, 30), icon: $('#categoryIcon').value.trim() || '🏷️' });
    $('#categoryName').value = '';
    $('#categoryIcon').value = '';
    save(); render();
  });

  $('#exportJson').addEventListener('click', async () => {
    const photos = {};
    for (const id of usedPhotoIds()) {
      const d = await photoUrl(id);
      if (d) photos[id] = d;
    }
    download(`split-your-bills-backup-${today()}.json`, JSON.stringify({ ...state, photos }), 'application/json');
  });
  $('#importJson').addEventListener('change', (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
  $('#exportCsv').addEventListener('click', () => download(`split-your-bills-${slug(group().name)}.csv`, '\ufeff' + exportCsv(), 'text/csv'));
  $('#copyJson').addEventListener('click', () => copyBackup(JSON.stringify(state)));
  $('#pasteJson').addEventListener('click', async () => {
    const txt = await ask({ title: t('bk.pasteTitle'), message: t('bk.pasteMsg'), area: '', ok: t('bk.import') });
    if (txt && txt.trim()) importText(txt.trim());
  });

  $('#groupSelect').addEventListener('change', (e) => { state.activeGroupId = e.target.value; save(); render(); });
  $('#groupMenuBtn').addEventListener('click', () => { $('#groupName').value = group().name; $('#groupDialog').showModal(); });
  $('#renameGroup').addEventListener('click', () => {
    const n = $('#groupName').value.trim();
    if (!n) return;
    group().name = n.slice(0, 40);
    save(); render(); $('#groupDialog').close(); toast(t('grp.renamed'));
  });
  $('#newGroup').addEventListener('click', async () => {
    $('#groupDialog').close();
    const n = await ask({ title: t('grp.newTitle'), message: t('grp.newMsg'), input: t('grp.newDefault'), ok: t('grp.create') });
    if (!n || !n.trim()) return;
    const g = newGroup(n.trim().slice(0, 40));
    state.groups.push(g);
    state.activeGroupId = g.id;
    save(); render(); $('#groupDialog').close(); switchTab('persone');
  });
  $('#deleteGroup').addEventListener('click', async () => {
    $('#groupDialog').close();
    if (!(await confirmAsk(t('grp.delTitle', { name: group().name }), t('grp.delMsg')))) return;
    state.groups = state.groups.filter((g) => g.id !== state.activeGroupId);
    if (!state.groups.length) state.groups.push(newGroup(t('grp.default')));
    state.activeGroupId = state.groups[0].id;
    save(); render(); $('#groupDialog').close();
    cleanupPhotos();
  });

  // ---------- Scelta della lingua ----------
  function applyStatic() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    document.querySelectorAll('[data-i18n-title]').forEach((el) => (el.title = t(el.dataset.i18nTitle)));
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => (el.alt = t(el.dataset.i18nAlt)));
    $('#exAmount').placeholder = zeroPh();
    $('#langFlag').textContent = I.LANGS.find((l) => l.code === lang).flag;
  }
  function renderLangList() {
    $('#langList').innerHTML = I.LANGS.map((l) => `<button type="button" data-lang="${l.code}" class="${l.code === lang ? 'active' : ''}" lang="${l.code}">
      <span>${l.flag}</span><span>${esc(l.name)}</span></button>`).join('');
  }
  $('#langBtn').addEventListener('click', () => { renderLangList(); $('#langDialog').showModal(); });
  $('#langList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    setLangVars(b.dataset.lang);
    try { localStorage.setItem(LANG_KEY, lang); } catch (err) { /* resta solo per questa visita */ }
    applyStatic();
    render();
    renderInstall();
    $('#langDialog').close();
  });

  // ---------- App installabile (PWA) ----------
  const DISMISS_KEY = 'syb-install-dismissed';
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let installEvent = null; // evento beforeinstallprompt (Chrome, Edge, Samsung Internet su Android)
  function renderInstall() {
    const card = $('#installCard');
    const canPrompt = !!installEvent;
    const ios = isIos() && !canPrompt;
    let framed = true;
    try { framed = window.self !== window.top; } catch (e) { /* riquadro di un altro sito */ }
    // dentro un riquadro (es. la pagina di claude.ai) l'installazione salverebbe il sito ospite, non l'app
    const show = !framed && !isStandalone() && !lsGet(DISMISS_KEY) && (canPrompt || ios) && /^https?:$/.test(location.protocol);
    card.hidden = !show;
    if (!show) return;
    $('#installText').textContent = t(ios ? 'pwa.textIos' : 'pwa.textAndroid');
    $('#installBtn').hidden = !canPrompt;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    renderInstall();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    renderInstall();
    toast(t('pwa.installed'));
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch (e) { /* nessuna scelta */ }
    installEvent = null;
    renderInstall();
  });
  $('#installDismiss').addEventListener('click', () => {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch (e) { /* solo per questa visita */ }
    $('#installCard').hidden = true;
  });
  // Il service worker funziona solo su un sito vero (https o localhost), non da file né dentro claude.ai
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* ambiente che non lo consente */ });
    });
  }

  applyStatic();
  render();
  renderInstall();
  cleanupPhotos();
  if (!group().people.length) switchTab('persone');
})();
