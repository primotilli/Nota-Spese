/*
 * Split your Bills – logica di calcolo (pura, senza DOM).
 * Tutti gli importi sono gestiti in CENTESIMI (interi) per evitare errori di arrotondamento.
 */
(function (root) {
  'use strict';

  const MAX_PEOPLE = 10;

  const DEFAULT_CATEGORIES = [
    { id: 'cibo', name: 'Ristorante / Bar', icon: '🍽️' },
    { id: 'spesa', name: 'Spesa alimentare', icon: '🛒' },
    { id: 'alloggio', name: 'Alloggio', icon: '🏨' },
    { id: 'trasporti', name: 'Trasporti', icon: '🚆' },
    { id: 'carburante', name: 'Carburante / Pedaggi', icon: '⛽' },
    { id: 'affitto', name: 'Affitto', icon: '🏠' },
    { id: 'bollette', name: 'Bollette / Utenze', icon: '💡' },
    { id: 'divertimento', name: 'Svago / Eventi', icon: '🎉' },
    { id: 'shopping', name: 'Shopping', icon: '🛍️' },
    { id: 'salute', name: 'Salute', icon: '💊' },
    { id: 'regali', name: 'Regali', icon: '🎁' },
    { id: 'altro', name: 'Altro', icon: '📦' },
  ];

  const SPLIT_MODES = {
    equal: 'In parti uguali',
    exact: 'Importi esatti',
    percent: 'Percentuali',
    shares: 'Quote (pesi)',
  };

  /** Converte una stringa tipo "12,50" o "12.5" in centesimi. Ritorna NaN se non valida. */
  function parseAmount(str) {
    if (typeof str === 'number') return Math.round(str * 100);
    if (str == null) return NaN;
    let s = String(str).trim().replace(/\s|€/g, '');
    if (!s) return NaN;
    // "1.234,56" -> "1234.56" ; "1,5" -> "1.5"
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return NaN;
    return Math.round(parseFloat(s) * 100);
  }

  function formatMoney(cents, currency) {
    const sign = cents < 0 ? '-' : '';
    const abs = Math.abs(cents);
    const intPart = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const dec = String(abs % 100).padStart(2, '0');
    return `${sign}${intPart},${dec} ${currency || '€'}`.trim();
  }

  /**
   * Distribuisce `total` centesimi proporzionalmente ai pesi, con il metodo dei resti maggiori:
   * la somma del risultato è sempre esattamente `total`.
   */
  function distribute(total, weights) {
    const ids = Object.keys(weights).filter((id) => weights[id] > 0);
    const sumW = ids.reduce((a, id) => a + weights[id], 0);
    const out = {};
    if (!ids.length || sumW <= 0) return out;
    let assigned = 0;
    const rema = [];
    ids.forEach((id, idx) => {
      const exact = (total * weights[id]) / sumW;
      const base = Math.floor(exact);
      out[id] = base;
      assigned += base;
      rema.push({ id, r: exact - base, idx });
    });
    let left = total - assigned;
    rema.sort((a, b) => b.r - a.r || a.idx - b.idx);
    for (let i = 0; left > 0; i = (i + 1) % rema.length, left--) out[rema[i].id] += 1;
    return out;
  }

  /**
   * Calcola quanto deve ciascun partecipante per una spesa.
   * expense.split = { mode, values: { personId: number } }
   *  - equal:   values[id] = 1 se partecipa
   *  - exact:   values[id] = centesimi
   *  - percent: values[id] = percentuale (es. 33.33)
   *  - shares:  values[id] = peso (es. 2)
   * Ritorna { owed: {id: cents}, error: codice|null, params } (il testo lo traduce l'interfaccia)
   */
  function computeOwed(expense) {
    const total = expense.amount;
    const { mode, values } = expense.split;
    const v = values || {};
    const active = Object.keys(v).filter((id) => Number(v[id]) > 0);
    if (!active.length) return { owed: {}, error: 'noParticipants' };

    if (mode === 'equal') {
      const w = {};
      active.forEach((id) => (w[id] = 1));
      return { owed: distribute(total, w), error: null };
    }
    if (mode === 'shares') {
      const w = {};
      active.forEach((id) => (w[id] = Number(v[id])));
      return { owed: distribute(total, w), error: null };
    }
    if (mode === 'percent') {
      const sum = active.reduce((a, id) => a + Number(v[id]), 0);
      if (Math.abs(sum - 100) > 0.01)
        return { owed: {}, error: 'percentSum', params: { sum } };
      const w = {};
      active.forEach((id) => (w[id] = Number(v[id])));
      return { owed: distribute(total, w), error: null };
    }
    if (mode === 'exact') {
      const sum = active.reduce((a, id) => a + Math.round(Number(v[id])), 0);
      if (sum !== total)
        return { owed: {}, error: 'exactSum', params: { sum, total } };
      const owed = {};
      active.forEach((id) => (owed[id] = Math.round(Number(v[id]))));
      return { owed, error: null };
    }
    return { owed: {}, error: 'unknownMode' };
  }

  /**
   * Verifica che i pagatori coprano esattamente il totale. paidBy = { personId: cents }
   * Gli errori sono { code, params } e vengono tradotti dall'interfaccia.
   */
  function validatePaidBy(expense) {
    const ids = Object.keys(expense.paidBy || {}).filter((id) => expense.paidBy[id] > 0);
    if (!ids.length) return { code: 'noPayer' };
    const sum = ids.reduce((a, id) => a + expense.paidBy[id], 0);
    if (sum !== expense.amount) return { code: 'paidSum', params: { sum, total: expense.amount } };
    return null;
  }

  function validateExpense(expense) {
    if (!expense.description || !expense.description.trim()) return { code: 'noDescription' };
    if (!Number.isFinite(expense.amount) || expense.amount <= 0) return { code: 'badAmount' };
    const p = validatePaidBy(expense);
    if (p) return p;
    const r = computeOwed(expense);
    return r.error ? { code: r.error, params: r.params } : null;
  }

  /**
   * Saldo netto di ogni persona: positivo = deve ricevere, negativo = deve dare.
   * settlements: [{ from, to, amount }] – "from" ha dato soldi a "to".
   */
  function computeBalances(people, expenses, settlements) {
    const bal = {};
    const paid = {};
    const owedTot = {};
    people.forEach((p) => {
      bal[p.id] = 0;
      paid[p.id] = 0;
      owedTot[p.id] = 0;
    });
    const touch = (id) => {
      if (!(id in bal)) {
        bal[id] = 0;
        paid[id] = 0;
        owedTot[id] = 0;
      }
    };
    (expenses || []).forEach((e) => {
      const { owed, error } = computeOwed(e);
      if (error) return;
      Object.entries(e.paidBy).forEach(([id, c]) => {
        touch(id);
        bal[id] += c;
        paid[id] += c;
      });
      Object.entries(owed).forEach(([id, c]) => {
        touch(id);
        bal[id] -= c;
        owedTot[id] += c;
      });
    });
    (settlements || []).forEach((s) => {
      touch(s.from);
      touch(s.to);
      bal[s.from] += s.amount;
      bal[s.to] -= s.amount;
    });
    return { balances: bal, paid, owed: owedTot };
  }

  /**
   * Semplifica i debiti: ritorna la lista minima (greedy) di trasferimenti
   * [{ from, to, amount }] che azzera tutti i saldi. Al massimo n-1 trasferimenti.
   */
  function simplifyDebts(balances) {
    const creditors = [];
    const debtors = [];
    Object.entries(balances).forEach(([id, c]) => {
      if (c > 0) creditors.push({ id, amt: c });
      else if (c < 0) debtors.push({ id, amt: -c });
    });
    const transfers = [];
    // Prima abbina coppie con importo identico (riduce il numero di trasferimenti)
    for (let i = debtors.length - 1; i >= 0; i--) {
      const j = creditors.findIndex((c) => c.amt === debtors[i].amt);
      if (j >= 0) {
        transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: debtors[i].amt });
        creditors.splice(j, 1);
        debtors.splice(i, 1);
      }
    }
    while (creditors.length && debtors.length) {
      creditors.sort((a, b) => b.amt - a.amt);
      debtors.sort((a, b) => b.amt - a.amt);
      const c = creditors[0];
      const d = debtors[0];
      const x = Math.min(c.amt, d.amt);
      transfers.push({ from: d.id, to: c.id, amount: x });
      c.amt -= x;
      d.amt -= x;
      if (c.amt === 0) creditors.shift();
      if (d.amt === 0) debtors.shift();
    }
    return transfers;
  }

  /** Debiti "diretti" a coppie, senza semplificazione tra gruppi (chi deve a chi per ogni spesa). */
  function pairwiseDebts(expenses, settlements) {
    const m = {}; // m[a][b] = quanto a deve a b
    const add = (a, b, c) => {
      if (a === b || !c) return;
      m[a] = m[a] || {};
      m[a][b] = (m[a][b] || 0) + c;
    };
    (expenses || []).forEach((e) => {
      const { owed, error } = computeOwed(e);
      if (error) return;
      // ogni debitore deve a ciascun pagatore in proporzione a quanto quel pagatore ha anticipato
      Object.entries(owed).forEach(([debtor, c]) => {
        const shares = distribute(c, e.paidBy);
        Object.entries(shares).forEach(([payer, part]) => add(debtor, payer, part));
      });
    });
    (settlements || []).forEach((s) => add(s.to, s.from, s.amount));
    const out = [];
    const ids = new Set([...Object.keys(m), ...Object.values(m).flatMap((o) => Object.keys(o))]);
    const list = [...ids];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const net = ((m[a] && m[a][b]) || 0) - ((m[b] && m[b][a]) || 0);
        if (net > 0) out.push({ from: a, to: b, amount: net });
        else if (net < 0) out.push({ from: b, to: a, amount: -net });
      }
    return out;
  }

  function totalsByCategory(expenses) {
    const t = {};
    (expenses || []).forEach((e) => (t[e.category] = (t[e.category] || 0) + e.amount));
    return t;
  }

  const api = {
    MAX_PEOPLE,
    DEFAULT_CATEGORIES,
    SPLIT_MODES,
    parseAmount,
    formatMoney,
    distribute,
    computeOwed,
    validatePaidBy,
    validateExpense,
    computeBalances,
    simplifyDebts,
    pairwiseDebts,
    totalsByCategory,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NotaSpeseLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
