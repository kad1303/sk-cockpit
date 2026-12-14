'use strict';

/* ============================================================
   Live-Reiter: Umsatz nach Bereichen, Trainer, Halle, Fitness-Training.
   Daten kommen vom Google-Baustein (google/Code.gs), aufgerufen mit dem Login-Token.
   Die Grundzahlen (Umsatz, Kosten, Ergebnis) bleiben im Reiter „Finanzen“ aus der BWA.
   ============================================================ */

const Live = (() => {
  const URL_ = (window.SK_CONFIG || {}).live || '';
  let data = null, loadedAt = 0, loading = null;
  const ui = { umsatz: {}, trainer: {}, rendite: {}, ziele: {}, abr: {}, hu: {} };
  const $ = id => document.getElementById(id);
  const svgNS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => {
    const n = document.createElementNS(svgNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const txt = (attrs, s, parent) => { const t = el('text', attrs, parent); t.textContent = s; return t; };
  const pct0 = v => de0.format(v) + ' %';
  const h1 = v => de1.format(v).replace(/,0$/, '') + ' h';
  const PALETTE = ['var(--c-pers)', 'var(--in)', 'var(--c-ware)', 'var(--c-werb)', 'var(--c-raum)', 'var(--out)', 'var(--accent)', 'var(--c-sonst)'];

  function configured() { return !!URL_; }

  // Lädt nur die Teile, die der Reiter braucht; bereits geladene Teile bleiben 10 Minuten gültig
  const NEEDS = { umsatz: ['umsatz'], trainer: ['trainer'], halle: ['halle', 'hallenumsatz'], rendite: ['rendite'], ziele: ['ziele'], abrechnung: ['abrechnung'], buchhaltung: ['lexoffice'], hallenumsatz: ['hallenumsatz'] };
  const got = {};
  async function load(tab, refresh) {
    if (!configured()) throw new Error('Die Live-Daten sind noch nicht verbunden.');
    const fresh = p => got[p] && Date.now() - got[p] < 10 * 60000;
    const parts = NEEDS[tab].filter(p => refresh || !fresh(p));
    if (!parts.length) return data;
    if (loading) await loading.catch(() => {});
    // Die Trainingsabrechnung rechnet beim Aktualisieren alle Stundenlisten neu - das dauert bis zu einigen Minuten
    const slow = refresh && parts.some(p => p === 'abrechnung');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), slow ? 330000 : 45000);
    loading = (async () => {
      let res;
      try {
        res = await fetch(URL_, { method: 'POST', signal: ctl.signal, body: JSON.stringify({ token: await Auth.token(), refresh: !!refresh, parts }) });
      } catch (e) {
        throw new Error(e.name === 'AbortError' ? 'Google antwortet gerade sehr langsam. Bitte gleich noch einmal versuchen.' : 'Keine Verbindung zu Google.');
      } finally { clearTimeout(timer); }
      const d = await res.json();
      if (d.error === 'unauthorized') throw new Error('Kein Zugriff auf die Live-Daten.');
      data = Object.assign(data || {}, d);
      parts.forEach(p => { got[p] = Date.now(); });
      loadedAt = Date.now();
      return data;
    })();
    try { return await loading; } finally { loading = null; }
  }

  function stamp() {
    if (!data) return '';
    const t = new Date(data.updated);
    return 'Stand ' + t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  }

  function head(title, explain, controls) {
    return `<header class="live-head"><div><h2>${title}</h2><p class="explain">${explain}</p></div>
      <div class="controls">${controls || ''}<span class="sub" id="live-stamp">${stamp()}</span>
      <button class="btn ghost" type="button" id="live-refresh">Aktualisieren</button></div></header>`;
  }

  // ---------- Rahmen: Laden, Fehler ----------
  async function render(tab, company, host) {
    if (!configured()) {
      host.innerHTML = `<section class="panel empty"><h2>Live-Daten noch nicht verbunden</h2><p class="sub">Der Google-Baustein ist noch nicht eingerichtet.</p></section>`;
      return;
    }
    if (!data || NEEDS[tab].some(p => !data[p])) host.innerHTML = '<section class="panel empty"><p class="sub">Lade Live-Daten aus Google Drive …</p></section>';
    try {
      await load(tab, false);
    } catch (e) {
      host.innerHTML = `<section class="panel empty"><h2>Live-Daten nicht erreichbar</h2><p class="sub">${esc(e.message || e)}</p><button class="btn" type="button" id="live-retry">Erneut versuchen</button></section>`;
      $('live-retry').addEventListener('click', () => render(tab, company, host));
      return;
    }
    draw(tab, company, host);
  }

  function draw(tab, company, host) {
    const part = NEEDS[tab] ? NEEDS[tab][0] : tab;
    if (data[part] && data[part].error) {
      host.innerHTML = `<section class="panel empty"><h2>Fehler beim Lesen</h2><p class="sub">${esc(data[part].error)}</p></section>`;
      return;
    }
    if (tab === 'umsatz') drawUmsatz(company, host);
    if (tab === 'trainer') drawTrainer(company, host, 'Trainerauslastung');
    if (tab === 'halle') drawHalleTab(host);
    if (tab === 'rendite') drawRendite(host);
    if (tab === 'ziele') drawZiele(host, company);
    if (tab === 'abrechnung') drawAbrechnung(host, company);
    if (tab === 'buchhaltung') drawBuchhaltung(company, host);
    const rb = $('live-refresh');
    if (rb) rb.addEventListener('click', async () => {
      rb.disabled = true; rb.textContent = tab === 'abrechnung' ? 'Rechnet neu … (1–3 Min.)' : 'Lädt …';
      try { await load(tab, true); draw(tab, company, host); } catch (e) { toast(e.message || 'Fehler'); rb.disabled = false; rb.textContent = 'Aktualisieren'; }
    });
  }

  // ---------- Umsatz nach Bereichen ----------
  function drawUmsatz(company, host) {
    const U = data.umsatz[company] || {};
    const years = Object.keys(U).map(Number).filter(y => U[y]).sort((a, b) => b - a);
    if (!years.length) { host.innerHTML = '<section class="panel empty"><p class="sub">Keine Einnahmen in der Finanzübersicht gefunden.</p></section>'; return; }
    const st = ui.umsatz[company] = ui.umsatz[company] || {};
    const year = years.includes(st.year) ? st.year : years[0];
    const cur = data.umsatz.currentMonth, thisYear = new Date().getFullYear();
    const lastM = year === thisYear ? cur : 11;
    const groups = U[year].filter(g => g.values.slice(0, lastM + 1).some(v => v));
    const monthsWithData = [...Array(lastM + 1).keys()].filter(m => groups.some(g => g.values[m]));
    const period = st.period === undefined || (st.period !== 'cum' && !monthsWithData.includes(st.period)) ? 'cum' : st.period;
    const range = period === 'cum' ? monthsWithData : [period];
    const sumR = (vals, r) => r.reduce((s, m) => s + (vals[m] || 0), 0);
    const prev = U[year - 1] || null;
    const rows = groups.map(g => {
      const v = sumR(g.values, range);
      const pg = prev && prev.find(x => x.name === g.name);
      return { name: g.name, v, py: pg ? sumR(pg.values, range) : null, values: g.values };
    }).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
    const total = rows.reduce((s, r) => s + r.v, 0);
    const pyTotal = prev ? prev.reduce((s, g) => s + sumR(g.values, range), 0) : null;
    const big = rows.filter(r => r.v / total >= 0.015), small = rows.filter(r => r.v / total < 0.015);
    if (small.length) big.push({ name: 'Weitere', v: small.reduce((s, r) => s + r.v, 0), py: null, title: small.map(r => r.name).join(', ') });
    const label = period === 'cum' ? `${MS[range[0]]}–${MS[range[range.length - 1]]} ${year}` + (year === thisYear && range.includes(cur) ? ' (bis heute)' : '') : `${ML[period]} ${year}` + (year === thisYear && period === cur ? ' (läuft noch)' : '');
    const opts = `<option value="cum">${MS[monthsWithData[0]]}–${MS[monthsWithData[monthsWithData.length - 1]]} ${year}</option>` +
      monthsWithData.slice().reverse().map(m => `<option value="${m}">${ML[m]} ${year}${year === thisYear && m === cur ? ' (läuft)' : ''}</option>`).join('');
    const ysel = years.length > 1 ? `<select id="u-year" aria-label="Jahr">${years.map(y => `<option value="${y}">${y}</option>`).join('')}</select>` : '';
    host.innerHTML = head('Umsatz nach Bereichen',
      'Woher das Geld kommt, aus der Finanzübersicht (Zahlungseingänge, live). Die Gesamtzahlen im Reiter „Finanzen“ kommen aus der BWA, deshalb kann die Summe hier etwas abweichen.',
      `${ysel}<select id="u-period" aria-label="Zeitraum">${opts}</select>`) +
      `<section class="panel"><div class="panel-head"><h2>${esc(label)}</h2><span class="sub">zusammen ${eur(total)}${pyTotal ? ` · Vorjahr ${eur(pyTotal)}` : ''}</span></div>
        <ul class="mix">${big.map((r, i) => {
          const share = r.v / total * 100;
          const d = r.py ? (r.v / r.py - 1) * 100 : null;
          return `<li title="${esc(r.title || '')}"><span class="mix-name"><i class="sw" style="--k:${PALETTE[i % PALETTE.length]}"></i>${esc(r.name)}</span>
            <span class="mix-bar"><span style="width:${share / (big[0].v / total * 100) * 100}%; background:${PALETTE[i % PALETTE.length]}"></span></span>
            <span class="mix-pct num">${de1.format(share)} %</span><span class="mix-eur num">${eur(r.v)}</span>
            <span class="mix-py num ${d === null ? '' : d >= 0 ? 'up' : 'down'}">${d === null ? '' : (d >= 0 ? '▲ +' : '▼ −') + de0.format(Math.abs(d)) + ' %'}</span></li>`;
        }).join('')}</ul>
        <p class="hint">▲▼ = Veränderung zum gleichen Zeitraum im Vorjahr.</p></section>`;
    if ($('u-year')) { $('u-year').value = String(year); $('u-year').addEventListener('change', e => { st.year = +e.target.value; st.period = 'cum'; drawUmsatz(company, host); bindRefresh(host, 'umsatz', company); }); }
    $('u-period').value = String(period);
    $('u-period').addEventListener('change', e => { st.period = e.target.value === 'cum' ? 'cum' : +e.target.value; drawUmsatz(company, host); bindRefresh(host, 'umsatz', company); });
  }

  // ---------- Trainerauslastung ----------
  // Gesetzliche Feiertage Hessen (Mo–Fr zählen dann nicht als Arbeitstag)
  const HOLI = {};
  function holidays(y) {
    if (HOLI[y]) return HOLI[y];
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const em = Math.floor((h + l - 7 * m + 114) / 31) - 1, ed = ((h + l - 7 * m + 114) % 31) + 1;
    const easter = (off) => { const x = new Date(y, em, ed + off); return x.getMonth() + '-' + x.getDate(); };
    const set = new Set(['0-1', '4-1', '9-3', '11-25', '11-26', easter(-2), easter(1), easter(39), easter(50), easter(60)]);
    return (HOLI[y] = set);
  }
  // Arbeitstage Mo–Fr ohne Feiertage vom 1. bis einschließlich Tag `upto` des Monats
  function workdays(y, m, upto) {
    const last = Math.min(upto, new Date(y, m + 1, 0).getDate()), H = holidays(y);
    let n = 0;
    for (let d = 1; d <= last; d++) { const wd = new Date(y, m, d).getDay(); if (wd > 0 && wd < 6 && !H.has(m + '-' + d)) n++; }
    return n;
  }
  function trainerBlock(rows, months, st, idPrefix) {
    const now = new Date(), curIdx = months.length - 1;
    const sel = st.month === undefined ? curIdx - 1 : st.month;
    const mm = months[sel], isCur = sel === curIdx;
    const dim = new Date(mm.y, mm.m + 1, 0).getDate();
    const frac = isCur ? Math.min(1, now.getDate() / dim) : 1;
    const opts = months.map((x, i) => i).reverse().map(i => `<option value="${i}">${ML[months[i].m]} ${months[i].y}${i === curIdx ? ' (bis heute)' : ''}</option>`).join('');
    // Soll steht als Stunden pro Woche in der Einstellungs-Tabelle → je Arbeitstag (Mo–Fr, ohne Feiertage Hessen) ein Fünftel davon.
    // Laufender Monat: Arbeitstage bis einschließlich heute. Werte über 60 sind ältere Monatswerte (anteilig nach Kalendertagen).
    const wdAt = i => { const x = months[i]; return workdays(x.y, x.m, i === curIdx ? now.getDate() : 31); };
    const wdSel = wdAt(sel), wdFull = workdays(mm.y, mm.m, 31);
    const monthSoll = s => s ? (s > 60 ? s * frac : s / 5 * wdSel) : null;
    // Urlaub laut Jahreskalender: je Urlaubstag (Mo–Fr) sinkt das Soll um ein Fünftel des Wochen-Solls (30 h → 6 h)
    const vacH = (r, i) => r.urlaub && r.urlaub[i] && r.soll && r.soll <= 60 ? r.urlaub[i] * r.soll / 5 : 0;
    const list = rows.map(r => ({ name: r.name, ist: r.ist[sel], soll: r.soll ? Math.max(0, monthSoll(r.soll) - vacH(r, sel)) : null, week: r.soll && r.soll <= 60 ? r.soll : null, vac: r.urlaub ? r.urlaub[sel] || 0 : 0 })).filter(r => r.ist !== null);
    const weeks = [...new Set(list.map(r => r.week).filter(Boolean))];
    const sollTxt = weeks.length === 1 ? `Soll = ${h1(weeks[0])} pro Woche = ${h1(weeks[0] / 5)} je Arbeitstag (Mo–Fr, ohne Feiertage). Der ${ML[mm.m]} hat ${wdFull} Arbeitstage, also ${h1(weeks[0] / 5 * wdFull)}${isCur ? `; bis heute ${wdSel} Arbeitstage = ${h1(weeks[0] / 5 * wdSel)}` : ''}` : 'Soll je Trainer laut Einstellungs-Tabelle';
    const withSoll = list.filter(r => r.soll);
    const tIst = withSoll.reduce((s, r) => s + r.ist, 0), tSoll = withSoll.reduce((s, r) => s + r.soll, 0);
    // Jahresschnitt: alle Monate des laufenden Jahres bis heute (aktueller Monat anteilig)
    const yr = now.getFullYear();
    const yIdx = months.map((x, i) => i).filter(i => months[i].y === yr);
    const sollAt = (s, i) => {
      if (!s) return 0;
      const d = new Date(months[i].y, months[i].m + 1, 0).getDate();
      const f = i === curIdx ? Math.min(1, now.getDate() / d) : 1;
      return s > 60 ? s * f : s / 5 * wdAt(i);
    };
    const yearList = rows.filter(r => r.soll).map(r => {
      const ist = yIdx.reduce((s, i) => s + (r.ist[i] || 0), 0);
      return { name: r.name, week: r.soll <= 60 ? r.soll : null, ist, soll: yIdx.reduce((s, i) => s + (r.ist[i] === null ? 0 : Math.max(0, sollAt(r.soll, i) - vacH(r, i))), 0), vac: yIdx.reduce((s, i) => s + (r.urlaub ? r.urlaub[i] || 0 : 0), 0) };
    }).filter(r => r.soll > 0);
    const yIst = yearList.reduce((s, r) => s + r.ist, 0), ySoll = yearList.reduce((s, r) => s + r.soll, 0);
    const barList = (items) => {
      const mx = Math.max(1, ...items.map(r => Math.max(r.ist, r.soll || 0))) * 1.08;
      return items.map(r => {
        const p = r.soll ? r.ist / r.soll * 100 : null;
        const cls = p === null ? '' : p >= 95 ? 'good' : p >= 80 ? 'warn' : 'crit';
        return `<li><span class="tr-name">${esc(r.name)}${r.vac ? `<small class="vac">${r.vac} ${r.vac === 1 ? 'Urlaubstag' : 'Urlaubstage'}</small>` : ''}</span>
          <span class="tr-bar"><span class="tr-ist ${cls}" style="width:${r.ist / mx * 100}%"></span>${r.soll ? `<span class="tr-soll" style="left:${r.soll / mx * 100}%" title="Soll ${h1(r.soll)}"></span>` : ''}</span>
          <span class="num tr-val">${h1(Math.round(r.ist))}${r.soll ? ` <small>/ ${h1(Math.round(r.soll))}</small>` : ''}</span>
          <span class="num tr-pct ${cls}">${p === null ? '–' : pct0(p)}</span></li>`;
      }).join('');
    };
    const yearHtml = yearList.length ? `<section class="panel"><div class="panel-head"><h2>Jahresschnitt ${yr}</h2>
        <span class="sub">${MS[months[yIdx[0]].m]}–heute · Team: ${h1(Math.round(yIst))} von ${h1(Math.round(ySoll))} · <b>${pct0(yIst / ySoll * 100)}</b></span></div>
        <ul class="trainers">${barList(yearList)}</ul>
        <p class="hint">Alle Stunden seit Januar gegenüber dem Soll seit Januar (laufender Monat bis heute). Soll je Arbeitstag Mo–Fr ohne Feiertage in Hessen. Urlaub laut Jahreskalender ist abgezogen: 6 h je Urlaubstag (Mo–Fr).</p></section>` : '';
    const maxV = Math.max(1, ...list.map(r => Math.max(r.ist, r.soll || 0))) * 1.08;
    const bars = list.map(r => {
      const p = r.soll ? r.ist / r.soll * 100 : null;
      const cls = p === null ? '' : p >= 95 ? 'good' : p >= 80 ? 'warn' : 'crit';
      return `<li><span class="tr-name">${esc(r.name)}${r.vac ? `<small class="vac">${r.vac} ${r.vac === 1 ? 'Urlaubstag' : 'Urlaubstage'}</small>` : ''}</span>
        <span class="tr-bar"><span class="tr-ist ${cls}" style="width:${r.ist / maxV * 100}%"></span>${r.soll ? `<span class="tr-soll" style="left:${r.soll / maxV * 100}%" title="Soll ${h1(r.soll)}"></span>` : ''}</span>
        <span class="num tr-val">${h1(r.ist)}${r.soll ? ` <small>/ ${h1(r.soll)}</small>` : ''}</span>
        <span class="num tr-pct ${cls}">${p === null ? '–' : pct0(p)}</span></li>`;
    }).join('');
    return {
      controls: `<select id="${idPrefix}-month" aria-label="Monat">${opts}</select>`,
      html: `<section class="panel"><div class="panel-head"><h2>${ML[mm.m]} ${mm.y}${isCur ? ' (bis heute)' : ''}</h2>
          ${tSoll ? `<span class="sub">Team: ${h1(tIst)} von ${h1(tSoll)} · <b>${pct0(tIst / tSoll * 100)}</b></span>` : ''}</div>
          <ul class="trainers">${bars || '<li class="sub">Keine Stundenliste für diesen Monat gefunden.</li>'}</ul>
          <p class="hint"><b>${sollTxt}.</b> Balken = gearbeitete Stunden laut Stundenliste, Strich = Soll. Grün ab 95 %, gelb ab 80 %.</p></section>` + yearHtml,
      bind: redraw => { const s = $(idPrefix + '-month'); s.value = String(sel); s.addEventListener('change', e => { st.month = +e.target.value; redraw(); }); },
    };
  }

  function drawTrainer(company, host) {
    const T = data.trainer;
    const rows = T.rows.filter(r => r.co === company);
    const st = ui.trainer[company] = ui.trainer[company] || {};
    const b = trainerBlock(rows, T.months, st, 'tr');
    host.innerHTML = head('Trainerauslastung', 'Gearbeitete Stunden aus „SK – Stundenlisten“ gegenüber dem Soll von 30 Stunden pro Woche, also 6 Stunden je Arbeitstag (Mo–Fr, ohne Feiertage in Hessen). Das Soll lässt sich je Trainer in der Einstellungs-Tabelle in Google Drive ändern.', b.controls) + b.html;
    b.bind(() => { drawTrainer(company, host); bindRefresh(host, 'trainer', company); });
  }

  // ---------- Rentabilität je Bereich ----------
  function drawRendite(host) {
    const R = data.rendite;
    const st = ui.rendite;
    const cur = R.currentMonth;
    const done = [...Array(cur).keys()]; // abgeschlossene Monate
    const period = st.period === undefined ? (cur > 0 ? 'cum' : 'cumNow') : st.period;
    const range = period === 'cum' ? done : period === 'cumNow' ? [...done, cur] : [period];
    const S = a => range.reduce((s, m) => s + (a[m] || 0), 0);
    const rows = R.areas.map(a => ({ name: a.name, rev: S(a.rev), cost: S(a.cost), hours: S(a.hours) })).filter(r => r.rev || r.cost);
    rows.forEach(r => { r.db = r.rev - r.cost; r.marge = r.rev ? r.db / r.rev * 100 : null; });
    rows.sort((a, b) => b.rev - a.rev);
    const sumRev = rows.reduce((s, r) => s + r.rev, 0), sumDb = rows.reduce((s, r) => s + r.db, 0);
    const gf = S(R.gf), gem = S(R.gem), ust = S(R.ust || []), erg = sumDb - gf - gem - ust;
    const hTot = rows.reduce((s, r) => s + r.hours, 0);
    const maxAbs = Math.max(1, ...rows.map(r => Math.abs(r.marge || 0)));
    const label = period === 'cum' ? `${MS[0]}–${MS[cur - 1]} ${R.year}` : period === 'cumNow' ? `${MS[0]}–${MS[cur]} ${R.year} (bis heute)` : `${ML[period]} ${R.year}`;
    const opts = (cur > 0 ? `<option value="cum">${MS[0]}–${MS[cur - 1]} ${R.year} (abgeschlossene Monate)</option>` : '') +
      `<option value="cumNow">${MS[0]}–${MS[cur]} ${R.year} (inkl. laufender Monat)</option>` +
      done.slice().reverse().map(m => `<option value="${m}">${ML[m]} ${R.year}</option>`).join('');
    const line = (n, v, cls) => `<tr class="${cls || ''}"><td>${n}</td><td></td><td></td><td class="r num ${v < 0 ? 'down' : ''}">${eurS(v)}</td><td></td><td></td></tr>`;
    host.innerHTML = head('Rentabilität je Bereich',
      'Umsatz und Kosten je Bereich aus der Finanzübersicht (Zahlungen; Umsätze inkl. Umsatzsteuer, die USt wird am Ende abgezogen). Alle Trainergehälter, auch die von Kevin und Philipp, werden nach den Stunden laut Stundenlisten verteilt (VS = Akademie, (VS) halb/halb, Club, sonst Privat; BZ zählt nicht). Gemeinkosten werden erst am Ende abgezogen.',
      `<select id="r-period" aria-label="Zeitraum">${opts}</select>`) +
      `<section class="panel"><div class="panel-head"><h2>${esc(label)}</h2><span class="sub">Deckungsbeitrag aller Bereiche: <b>${eurS(sumDb)}</b></span></div>
        <div class="tbl-wrap"><table class="rendite">
          <thead><tr><th>Bereich</th><th class="r">Umsatz</th><th class="r">Kosten</th><th class="r">Deckungsbeitrag</th><th>Marge</th><th class="r">Trainerstd.</th></tr></thead>
          <tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="r num">${eur(r.rev)}</td><td class="r num">${eur(r.cost)}</td>
            <td class="r num ${r.db < 0 ? 'down' : ''}"><b>${eurS(r.db)}</b></td>
            <td class="marge">${r.marge === null ? '–' : `<span class="mbar"><span class="${r.marge < 0 ? 'neg' : ''}" style="width:${Math.min(100, Math.abs(r.marge) / maxAbs * 100)}%"></span></span><span class="num ${r.marge < 0 ? 'down' : ''}">${de0.format(r.marge)} %</span>`}</td>
            <td class="r num sub">${r.hours ? de0.format(r.hours) + ' h' + (hTot ? ` · ${de0.format(r.hours / hTot * 100)} %` : '') : ''}</td></tr>`).join('')}</tbody>
          <tfoot>
            <tr class="sum"><td>Summe Bereiche</td><td class="r num">${eur(sumRev)}</td><td></td><td class="r num"><b>${eurS(sumDb)}</b></td><td>${sumRev ? de0.format(sumDb / sumRev * 100) + ' %' : ''}</td><td></td></tr>
            ${gf ? line('− Geschäftsführung', -gf) : ''}
            ${line('− Gemeinkosten (Büro, Steuerberater, Versicherungen, Auto …)', -gem)}
            ${ust ? line('− Umsatzsteuer (an das Finanzamt gezahlt)', -ust) : ''}
            ${line('= Ergebnis laut Finanzübersicht', erg, 'sum key')}
          </tfoot></table></div>
        <p class="hint">Marge = Deckungsbeitrag ÷ Umsatz. Das Ergebnis hier ist eine Zahlungssicht und weicht von der BWA ab (z. B. Abgrenzungen, Umsatzsteuer, Zahlungszeitpunkte). Zuordnung der Kosten änderbar im Blatt „Kosten-Zuordnung“ der Einstellungs-Tabelle.</p></section>`;
    const sel = $('r-period');
    sel.value = String(period);
    sel.addEventListener('change', e => { const v = e.target.value; st.period = v === 'cum' || v === 'cumNow' ? v : +v; drawRendite(host); bindRefresh(host, 'rendite'); });
  }

  // ---------- Halle ----------
  function drawHalle(host) {
    const H = data.halle;
    const cap = H.courts * (H.close - H.open);
    const byDate = {}; H.days.forEach(d => { byDate[d.d] = d; });
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const monday = d => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    const week = start => {
      let min = 0, t = 0, n = 0;
      for (let i = 0; i < 7; i++) { const d = new Date(start); d.setDate(d.getDate() + i); const r = byDate[iso(d)]; if (r) { min += r.min; t += r.t || 0; n++; } }
      return { start, min, t, n, p: n ? min / (n * cap) * 100 : null };
    };
    const thisMon = monday(today);
    const weeks = [];
    for (let i = -15; i <= 2; i++) { const s = new Date(thisMon); s.setDate(s.getDate() + i * 7); weeks.push(Object.assign(week(s), { future: i > 0, current: i === 0 })); }
    const W0 = weeks[15], Wm1 = weeks[14], Wp1 = weeks[16];
    const last4 = weeks.slice(11, 15), l4min = last4.reduce((s, w) => s + w.min, 0), l4n = last4.reduce((s, w) => s + w.n, 0), l4t = last4.reduce((s, w) => s + w.t, 0);
    const ph = w => w.n ? `<b>${de1.format(w.min / 60).replace(/,0$/, '')} von ${de0.format(w.n * cap / 60)} Platzstunden</b>` : 'noch keine Daten';
    const trainTxt = w =>w.min ? ` · davon ${de0.format(w.t / w.min * 100)} % eigenes Training` : '';
    const fmtW = w => `${w.start.getDate()}.${w.start.getMonth() + 1}.`;
    // Vorjahr: dieselbe Kalenderwoche (52 Wochen zurück, gleiche Wochentage)
    const pyWeek = w => { const s = new Date(w.start); s.setDate(s.getDate() - 364); return week(s); };
    const pyTxt = (p, py) => py === null || p === null ? '' : `<div class="delta"><span class="${p >= py ? 'up' : 'down'}">${p >= py ? '▲' : '▼'} ${sgn(p - py, x => de0.format(x))} Pkt.</span><span class="cmp">ggü. Vorjahr (${pct0(py)})</span></div>`;
    const l4py = (() => { const ws = last4.map(pyWeek), m = ws.reduce((s, w) => s + w.min, 0), n = ws.reduce((s, w) => s + w.n, 0); return n ? m / (n * cap) * 100 : null; })();
    const tile = (l, p, sub, k, py) => `<article class="tile"><div class="label"><i class="sw" style="--k:${k}"></i>${l}</div><div class="value num">${p === null ? '–' : pct0(p)}</div>${pyTxt(p, py === undefined ? null : py)}<div class="what">${sub}</div></article>`;
    const oh = Math.floor(H.open / 60);
    const since = H.since ? new Date(H.since + 'T12:00:00') : null;
    const missing = !since || since > weeks[0].start;
    host.innerHTML = head('Hallenauslastung', `Alle Belegungen aus eBuSy (Einzel- und Abobuchungen, auch von Externen, plus eigenes Training) auf ${H.courts} Plätzen, gezählt ${String(oh).padStart(2, '0')}–${Math.ceil(H.close / 60)} Uhr. 100 % = jede Stunde auf jedem Platz belegt. Eigenes Training laut Wochenplan (nur Platz 1–3, ohne Trebur/Walldorf).`) +
      `<section class="tiles">${tile('Diese Woche', W0.p, `${ph(W0)} · ab ${fmtW(W0)}, inkl. schon gebuchter Tage${trainTxt(W0)}`, 'var(--accent)', pyWeek(W0).p)}
        ${tile('Letzte Woche', Wm1.p, `${ph(Wm1)} · ab ${fmtW(Wm1)}${trainTxt(Wm1)}`, 'var(--c-sonst)', pyWeek(Wm1).p)}
        ${tile('Nächste Woche', Wp1.p, `${ph(Wp1)} · schon gebucht`, 'var(--in)')}
        ${tile('Letzte 4 Wochen', l4n ? l4min / (l4n * cap) * 100 : null, `${de0.format(l4min / 60)} von ${de0.format(l4n * cap / 60)} Platzstunden${l4min ? ' · davon ' + de0.format(l4t / l4min * 100) + ' % Training' : ''}`, 'var(--c-pers)', l4py)}</section>
      <section class="panel"><div><h2>Auslastung je Woche</h2><p class="explain">Helle Säulen sind kommende Wochen: so viel ist schon gebucht.${missing ? ` eBuSy zeigt vergangene Tage nicht an. Die Belegung wird deshalb seit ${since ? since.toLocaleDateString('de-DE') : 'heute'} stündlich gespeichert, die Historie wächst ab dann.` : ''}</p></div><div class="chart" id="h-weeks"></div></section>`;
    bars($('h-weeks'), weeks.map(w => ({ label: fmtW(w), v: w.p || 0, top: w.p === null ? '' : de0.format(w.p), future: w.future, hl: w.current })), v => v + ' %', 100);
  }

  // Einfache Säulengrafik
  function bars(host, items, fmt, fixedMax) {
    if (!host) return;
    const W = Math.max(host.clientWidth, 300), Hh = 220, m = { t: 18, r: 6, b: 24, l: 44 };
    const iw = W - m.l - m.r, ih = Hh - m.t - m.b;
    const top = fixedMax || Math.max(1, ...items.map(i => i.v));
    const step = top / 4, slot = iw / items.length, bw = Math.min(30, slot * 0.66);
    const svg = el('svg', { viewBox: `0 0 ${W} ${Hh}`, height: Hh, role: 'img' }, host);
    for (let k = 0; k <= 4; k++) {
      const y = m.t + ih - k / 4 * ih;
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, stroke: k ? 'var(--grid)' : 'var(--axis)' }, svg);
      txt({ x: m.l - 6, y: y + 4, 'text-anchor': 'end' }, fmt(Math.round(step * k)), svg);
    }
    items.forEach((it, i) => {
      const x = m.l + i * slot + (slot - bw) / 2, h = it.v / top * ih;
      if (it.hl) el('rect', { x: m.l + i * slot, y: m.t, width: slot, height: ih + 20, fill: 'var(--hl)', rx: 4 }, svg);
      el('rect', { x, y: m.t + ih - h, width: bw, height: Math.max(h, 0), rx: 3, fill: 'var(--accent)', opacity: it.future ? 0.35 : 1 }, svg);
      if (it.top) txt({ x: x + bw / 2, y: m.t + ih - h - 4, 'text-anchor': 'middle', style: 'font-size:10px; fill: var(--ink-2)' }, it.top, svg);
      if (items.length <= 14 || i % 2 === 0) txt({ x: x + bw / 2, y: Hh - 6, 'text-anchor': 'middle' }, it.label, svg);
    });
  }

  // ---------- Ziele (Privattraining gegen Monatsziel, je Firma) ----------
  // Abgeschlossene Monate vor Oktober 2026: Werte aus der Finanzübersicht (quelle 'finanz'), danach aus der Cockpit-Abrechnung
  function drawZiele(host, company) {
    const Z = data.ziele, fit = company === 'fitness', st = fit ? (ui.zieleF = ui.zieleF || {}) : ui.ziele, k = fit ? 'fitness' : 'tennis';
    const now = new Date(), last = Z.months.length - 1;
    const sel = st.month === undefined ? last : st.month;
    const mo = Z.months[sel], isCur = sel === last;
    const dim = new Date(mo.y, mo.m + 1, 0).getDate();
    const day = isCur ? now.getDate() : dim;
    const goal = Z.ziele[k] || 0, val = mo[k];
    const m2 = v => de2.format(v) + ' €';
    const opts = Z.months.map((x, i) => i).reverse().map(i => `<option value="${i}">${ML[Z.months[i].m]} ${Z.months[i].y}${i === last ? ' (bis heute)' : ''}</option>`).join('');
    const bar = (v, g) => { const p = g ? v / g * 100 : 0; const cls = p >= 100 ? 'good' : p >= 80 ? 'warn' : 'crit'; return `<span class="tr-bar"><span class="tr-ist ${cls}" style="width:${Math.min(100, p)}%"></span></span>`; };
    const tile = (label, v, g, extra) => `<article class="tile"><div class="label">${label}</div><div class="value num">${eur(v)}</div>
      ${g ? `<div class="what">Ziel ${eur(g)} · <b>${pct0(v / g * 100)}</b>${g > v ? ` · es fehlen ${eur(g - v)}` : ' · Ziel erreicht'}</div>${bar(v, g)}` : ''}${extra || ''}</article>`;
    const prog = v => isCur && day < dim ? `<div class="what">Hochgerechnet auf den Monat: <b>${eur(v / day * dim)}</b></div>` : '';
    const rest = isCur && day < dim && goal > val ? `<p class="sub">Bis zum Ziel fehlen noch ${m2(goal - val)} – das sind ${m2((goal - val) / (dim - day))} pro restlichem Kalendertag (${dim - day} Tage).</p>` : '';
    const kunden = mo.kunden ? `<div class="what">${mo.kunden[k]} Kunden${fit && mo.pt ? ` · davon PT ${eur(mo.pt)}` : ''}</div>` : '';
    const tiles = fit ? tile('Fitness', val, goal, prog(val) + kunden)
      : tile('Tennis', val, goal, prog(val) + kunden) + tile('Pro Coach', mo.pro, 0, `<div class="what">${val ? pct0(mo.pro / val * 100) + ' vom Tennis-Umsatz' : ''}</div>`) + tile('Asi Coach', mo.asi, 0, `<div class="what">${val ? pct0(mo.asi / val * 100) + ' vom Tennis-Umsatz' : ''}</div>`);
    const hist = Z.months.map(x => `<li><span class="tr-name">${MS[x.m]} ${String(x.y).slice(2)}</span>${bar(x[k], goal)}<span class="num tr-val">${eur(x[k])}</span><span class="num tr-pct">${goal ? pct0(x[k] / goal * 100) : '–'}</span></li>`).join('');
    host.innerHTML = head(fit ? 'Ziele Fitness' : 'Ziele Tennis', (fit ? 'Einnahmen aus dem Fitness-Privattraining bei Alex (inkl. PT, ohne Remote)' : 'Einnahmen aus dem Tennis-Privattraining (Pro + Asi Coach, ohne Club und Vertragsspieler)') + ' verglichen mit dem Monatsziel. Bis September 2026 die abgerechneten Werte aus der Finanzübersicht, ab Oktober aus der Cockpit-Abrechnung (Stundenlisten). Die Ziele stehen im Blatt „Ziele“ der Einstellungs-Tabelle.', `<select id="z-month" aria-label="Monat">${opts}</select>`) +
      `<section class="tiles${fit ? ' tiles-1' : ' tiles-3'}">${tiles}</section>
      <section class="panel"><div class="panel-head"><h2>${ML[mo.m]} ${mo.y}${isCur ? ' (bis heute)' : ''}</h2></div>${rest || '<p class="sub">' + (val >= goal ? 'Das Monatsziel ist erreicht.' : 'Monat abgeschlossen.') + '</p>'}</section>
      ${fit ? '' : `<section class="panel"><div class="panel-head"><h2>Tennis nach Bereich</h2><span class="sub">Privattraining ohne Club und Vertragsspieler</span></div>
        <div class="tbl-wrap"><table class="shop"><thead><tr><th>Bereich</th>${Z.months.map(x => `<th class="r">${MS[x.m]} ${String(x.y).slice(2)}</th>`).join('')}</tr></thead><tbody>
        ${[['Pro Coach', 'pro'], ['Asi Coach', 'asi']].map(([lab, kk]) => `<tr><td><b>${lab}</b></td>${Z.months.map(x => `<td class="r num">${eur(x[kk])}${x.tennis ? `<div class="sub">${pct0(x[kk] / x.tennis * 100)}</div>` : ''}</td>`).join('')}</tr>`).join('')}
        <tr class="sum"><td>Tennis gesamt</td>${Z.months.map(x => `<td class="r num"><b>${eur(x.tennis)}</b></td>`).join('')}</tr></tbody></table></div></section>`}
      <section class="panel"><div class="panel-head"><h2>Letzte Monate</h2><span class="sub">Monatsziel ${eur(goal)}</span></div><ul class="trainers">${hist}</ul></section>`;
    const s = $('z-month'); s.value = String(sel);
    s.addEventListener('change', e => { st.month = +e.target.value; drawZiele(host, company); bindRefresh(host, 'ziele', company); });
  }

  // ---------- Trainingsabrechnung (aus den Stundenlisten) ----------
  const PROD_ORDER = ['Pro Coach 60', 'Pro Coach 90', 'Pro Coach 120', 'Asi Coach 60', 'Asi Coach 90', 'Asi Coach 120', '2er Pro Coach 60', '2er Pro Coach 90', '2er Pro Coach 120',
    '2er Asi Coach 60', '2er Asi Coach 90', '3er Pro Coach 60', '3er Pro Coach 90', '3er Pro Coach 120', '3er Asi Coach 60', 'Fitness', 'Fitness PT', 'Club 45', 'Club 60', 'Club 90'];
  function drawAbrechnung(host, company) {
    const A = data.abrechnung, fitMode = company === 'fitness', st = fitMode ? (ui.abrF = ui.abrF || {}) : ui.abr;
    const last = A.months.length - 1;
    const sel = st.month === undefined ? Math.max(0, last - 1) : st.month;
    const mo = A.months[sel], view = fitMode ? 'fitness' : (['asi', 'turnier'].includes(st.view) ? st.view : 'pro'), q = (st.q || '').toLowerCase();
    const m2 = v => de2.format(v) + ' €';
    const unit = v => v ? de2.format(v).replace(/,00$/, '').replace(/(,\d)0$/, '$1') : '';
    const split = n => { const w = n.trim().split(/\s+/); return w.length > 1 ? [w.slice(-1)[0], w.slice(0, -1).join(' ')] : [n, '']; };
    // Club laeuft ueber Serienrechnungen in Lexoffice: eigene Tabelle; Pro/Asi zeigen nur Privattraining (ohne Club)
    const isClubP = p => /^club/i.test(p);
    const nur = (r, club) => { const u = {}; Object.keys(r.units).forEach(p => { if (r.units[p] && isClubP(p) === club) u[p] = r.units[p]; }); return u; };
    const privOf = r => { const u = nur(r, false); return Object.assign({}, r, { units: u, summe: Math.round((r.summe - (r.club || 0)) * 100) / 100,
      ptab: r.tab === 'fitness' ? 'fitness' : r.tab === 'pro' || Object.keys(u).some(p => /Pro Coach/.test(p)) ? 'pro' : 'asi' }); };
    const clubOf = r => Object.assign({}, r, { units: nur(r, true), summe: r.club || 0, halle: 0, vertrag: 0, pauschale: 0, turnier: 0, zusatz: 0, rabatt: 0, sonder: 0, sonderPos: [], pruefen: [] });
    const isVS = r => r.vertrag > 0 || r.pauschale > 0;
    const sortRows = (a, b) => isVS(b) - isVS(a) || split(a.name)[0].localeCompare(split(b.name)[0], 'de') || a.name.localeCompare(b.name, 'de');
    const all = (fitMode ? mo.rows.filter(r => r.tab === 'fitness') : mo.rows.filter(r => r.tab !== 'fitness').map(privOf).filter(r => r.ptab === view && (r.summe > 0 || isVS(r)))).sort(sortRows);
    const clubAll = fitMode || view !== 'asi' ? [] : mo.rows.filter(r => r.tab !== 'fitness' && r.club > 0).map(clubOf).sort(sortRows);
    const clubRows = clubAll.filter(r => !q || r.name.toLowerCase().includes(q));
    const rows = all.filter(r => !q || r.name.toLowerCase().includes(q));
    const used = PROD_ORDER.filter(p => all.some(r => r.units[p])).concat([...new Set(all.flatMap(r => Object.keys(r.units)))].filter(p => PROD_ORDER.indexOf(p) < 0));
    // Monat = Privattraining (rueckwirkend); Club/Akademie bzw. Remote laufen fuer den Folgemonat
    const optLabel = x => { const n = ML[(x.m + 1) % 12]; return fitMode ? `Training ${ML[x.m]} ${x.y} · Remote ${n}` : `Privat ${ML[x.m]} ${x.y} · Club & Akademie ${n}`; };
    const opts = A.months.map((x, i) => i).reverse().map(i => `<option value="${i}">${optLabel(A.months[i])}${i === last ? ' (bis heute)' : ''}</option>`).join('');
    const views = fitMode ? [['fitness', 'Fitness']] : [['pro', 'Pro Coach'], ['asi', 'Asi Coach & Club'], ['turnier', 'Turnierbetreuung']];
    const short = p => p === 'Fitness' ? '2-4 60' : p === 'Fitness PT' ? 'PT 60' : p.replace('Pro Coach', 'Pro').replace('Asi Coach', 'Asi');
    // Feste Spalten je Firma
    const nMon = ML[(mo.m + 1) % 12]; // Club und Akademie werden im Voraus fuer den Folgemonat berechnet
    const extra = fitMode ? [['remote', 'Remote', 'Remote'], ['sonder', 'Anzahlung Tennis&shy;reise', 'Anzahlung Tennisreise'], ['rabatt', 'Rabatt', 'Rabatt']] : [['halle', 'Hallen&shy;kosten', 'Hallenkosten'], ['pauschale', 'Vertrags&shy;kosten', 'Vertragskosten'], ['vertrag', `Monats&shy;beitrag ${nMon.slice(0, 3)}.`, `Monatsbeitrag ${nMon}`], ['turnier', 'Turnier', 'Turnierbetreuung'], ['zusatz', 'Zusatz', 'Zusatzkosten'], ['sonder', 'Anzahlung Tennis&shy;reise', 'Anzahlung Tennisreise'], ['rabatt', 'Rabatt', 'Rabatt']];
    const vsS = fitMode ? [] : (mo.vsStunden || []);
    const vsHtml = vsS.length ? `<section class="panel"><div class="panel-head"><h2>Vertragsspieler – gespielte Stunden ${ML[mo.m]}</h2><span class="sub">nur zur Kontrolle, wird nicht berechnet</span></div>
      <div class="tbl-wrap"><table class="shop"><thead><tr><th>Spieler</th><th class="r">Tennis h</th><th class="r">Fitness h</th><th class="r">Termine</th><th class="r">Vertrag</th></tr></thead>
      <tbody>${vsS.slice().sort((a, b) => (b.tennis + b.fitness) - (a.tennis + a.fitness)).map(v => `<tr><td>${esc(v.name)}</td><td class="r num">${unit(v.tennis)}</td><td class="r num">${unit(v.fitness)}</td><td class="r num">${v.termine}</td><td class="r num">${v.vertrag ? m2(v.vertrag) : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">Alle Termine, in denen der Spieler steht – auch (VS)-Termine mit Privatkunden. Zusätzliche Stunden werden nur auf Hinweis berechnet.</p></section>` : '';
    const span = used.length + 4 + extra.length;
    const hinw = mo.hinweise.filter(h => /^Fitness:/.test(h) === fitMode);
    const ab = (mo.abgleich || []).filter(x => !!x.fit === fitMode && (!q || x.name.toLowerCase().includes(q)));
    const abRow = x => `<tr><td>${x.d.split('-').reverse().slice(0, 2).join('.')}.</td><td>${esc(x.name)}</td><td class="sub">${esc(x.tr || '')}${x.zeit ? ' · ' + esc(x.zeit) : ''}</td></tr>`;
    const abS = ab.filter(x => x.art === 'stundenliste'), abW = ab.filter(x => x.art === 'wochenplan');
    const abHtml = mo.abgleich ? `<section class="panel"><div class="panel-head"><h2>Abgleich mit dem Wochenplan</h2><span class="sub">${ab.length ? ab.length + ' Abweichungen' : 'alles stimmt'}</span></div>
      ${abS.length ? `<h3>Nur in der Stundenliste – im Wochenplan an dem Tag nicht gefunden (wird berechnet)</h3><div class="tbl-wrap"><table class="shop"><tbody>${abS.map(abRow).join('')}</tbody></table></div>` : ''}
      ${abW.length ? `<h3>Nur im Wochenplan – in der Stundenliste an dem Tag nicht eingetragen (wird nicht berechnet)</h3><div class="tbl-wrap"><table class="shop"><tbody>${abW.map(abRow).join('')}</tbody></table></div>` : ''}
      <p class="hint">Verglichen werden Kunde und Tag (nicht die Uhrzeit), nur vergangene Tage. Vertragsspieler, Club-Gruppen und Abos sind ausgenommen.</p></section>` : '';
    const firstPriv = rows.findIndex(r => !isVS(r));
    const ym = mo.y + '-' + String(mo.m + 1).padStart(2, '0');
    const ck = s => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\./g, ' ').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
    A.lex = A.lex || {};
    const lexKey = (fitMode ? 'F ' : '') + ym;
    const lexId = r => A.lex[lexKey + '|' + ck(r.name)];
    const isCur = sel === last;
    // Abweichungen zum Wochenplan direkt beim Kunden: ⚠ in der Zeile, betroffene Tage in den Terminen
    const abAll = (mo.abgleich || []).filter(x => !!x.fit === fitMode);
    const abOf = r => abAll.filter(x => (x.k || ck(x.name)) === ck(r.name));
    const abTag = x => x.d.split('-').reverse().slice(0, 2).join('.') + '.';
    const abText = x => x.art === 'wochenplan' ? `${abTag(x)} im Wochenplan, nicht in der Stundenliste (nicht berechnet)` : `${abTag(x)} in der Stundenliste (${x.tr || ''}), nicht im Wochenplan`;
    const abMark = r => { const a = abOf(r); return a.length ? ` <span class="ab-warn" title="${esc(a.map(abText).join('\n'))}">⚠</span>` : ''; };
    // Status aus Lexoffice: Entwurf grau, Rechnung raus (abgeschlossen) gruener Haken
    const lexSt = r => (A.lexStatus || {})[lexId(r)] || 'draft';
    const lexChip = r => {
      const st = lexSt(r);
      if (st === 'draft') return '<span class="chip-draft">Entwurf</span>';
      if (st === 'voided') return '<span class="chip-draft">storniert</span>';
      return '<span class="chip-ok" title="Rechnung raus">✓</span>';
    };
    const unklar = r => (r.pruefen || []).length > 0;
    const busy = A.lexBusy = A.lexBusy || {};
    const doppelt = r => (A.lexDoppelt || {})[lexKey + '|' + ck(r.name)];
    const lexCell = r => r.extern && !lexId(r) ? '<td class="r lex-col"><span class="chip-ok" title="laut Stundenliste bereits abgerechnet – kein Entwurf nötig">✓ abgerechnet</span></td>' : `<td class="r lex-col">${busy[r.name] ? '<span class="chip-draft">Lege an …</span>' : lexId(r) ? lexChip(r) + (doppelt(r) ? ` <span class="ab-warn" title="In Lexoffice gibt es ${doppelt(r)} Entwürfe für diesen Kunden und Monat – bitte einen löschen">⚠ ${doppelt(r)}×</span>` : '') : isCur ? '' : unklar(r) ? `<button class="btn ghost sm warn-btn" data-lex="${esc(r.name)}" data-check="1" title="${esc(r.pruefen.join('\n'))}">⚠ prüfen</button>` : `<button class="btn ghost sm" data-lex="${esc(r.name)}">→ Lexoffice</button>`}</td>`;
    // Beträge von Hand ändern: Zelle anklicken (gespeichert im Blatt „Abrechnung-Korrekturen“)
    const isKorr = (r, k) => (r.korr || []).includes(k);
    const editCell = (r, k, t) => k === 'sonder' ? `<td class="r num" title="${esc((r.sonderPos || []).map(s => s.text + ': ' + m2(s.betrag)).join('\n') || 'Blatt „Sonderposten“ in der Einstellungs-Tabelle')}">${r.sonder ? m2(r.sonder) : ''}</td>` : `<td class="r num edit-cell${isKorr(r, k) ? ' korr' : ''}" data-edit="${k}" data-n="${esc(r.name)}" data-t="${esc(t)}" title="${isKorr(r, k) ? `von Hand geändert – berechnet: ${m2((r.basis || {})[k] || 0)}. ` : ''}Anklicken zum Ändern">${r[k] ? (k === 'rabatt' ? '−' : '') + m2(r[k]) : ''}${isKorr(r, k) ? ' <span class="korr-mark">✎</span>' : ''}</td>`;
    const body = rows.map((r, i) => `${i === firstPriv && i > 0 ? `<tr class="abr-sep"><td colspan="${span}">Privatkunden</td></tr>` : i === 0 && isVS(r) ? `<tr class="abr-sep"><td colspan="${span}">Vertragsspieler</td></tr>` : ''}<tr class="abr-row" data-i="${i}"><td><b>${esc(split(r.name)[0])}</b>${abMark(r)}</td><td>${esc(split(r.name)[1])}</td>${used.map(p => `<td class="r num">${unit(r.units[p])}</td>`).join('')}
        ${extra.map(([k, , t]) => editCell(r, k, t)).join('')}<td class="r num"><b>${m2(r.summe)}</b></td>${lexCell(r)}</tr>
        <tr class="abr-det" data-d="${i}" hidden><td colspan="${span}">${r.details.map(d => `${esc(d[0])} ${esc(d[1])} · ${unit(d[2])} h · ${d[3] > 1 ? d[3] + ' Pers.' : 'Einzel'} · ${esc(d[4])}`).join('<br>') || 'nur Monatsbeitrag'}${(r.pruefen || []).map(x => `<br><span class="ab-warn">⚠ Bitte prüfen: ${esc(x)}</span>`).join('')}${abOf(r).map(x => `<br><span class="ab-warn">⚠ ${esc(abText(x))}</span>`).join('')}</td></tr>`).join('');
    const unitsSum = p => rows.reduce((s, r) => s + (r.units[p] || 0), 0);
    const clubUsed = ['Club 45', 'Club 60', 'Club 90'].filter(p => clubAll.some(r => r.units[p]));
    const clubSpan = clubUsed.length + 3;
    const clubSum = p => clubRows.reduce((s, r) => s + (r.units[p] || 0), 0);
    const clubHtml = clubAll.length ? `<section class="panel"><div class="panel-head"><h2>Club – ${nMon}</h2><span class="sub">${clubRows.length} Spieler · läuft über die Serienrechnungen in Lexoffice, hier nur zur Kontrolle</span></div>
        <div class="tbl-wrap"><table class="shop abr"><thead><tr><th>Name</th><th>Vorname</th>${clubUsed.map(p => `<th class="r">${esc(short(p))}</th>`).join('')}<th class="r">Summe</th></tr>
          <tr class="price"><th>Preis je Gruppe/Woche</th><th></th>${clubUsed.map(p => `<th class="r">${mo.prices[p] !== undefined ? m2(mo.prices[p]) : '?'}</th>`).join('')}<th></th></tr></thead>
        <tbody>${clubRows.map((r, i) => `<tr class="abr-row" data-i="c${i}"><td><b>${esc(split(r.name)[0])}</b></td><td>${esc(split(r.name)[1])}</td>${clubUsed.map(p => `<td class="r num">${unit(r.units[p])}</td>`).join('')}<td class="r num"><b>${m2(r.summe)}</b></td></tr>
          <tr class="abr-det" data-d="c${i}" hidden><td colspan="${clubSpan}">${r.details.filter(d => d[4] === 'Club').map(d => `${esc(d[0])} ${esc(d[1])} · ${unit(d[2])} h · ${d[3]} Pers.`).join('<br>') || 'laut Wochenplan'}</td></tr>`).join('') || `<tr><td colspan="${clubSpan}" class="sub">Keine Einträge.</td></tr>`}</tbody>
        <tfoot><tr class="sum"><td>Gruppen je Woche</td><td></td>${clubUsed.map(p => `<td class="r num">${unit(clubSum(p))}</td>`).join('')}<td></td></tr>
          <tr class="sum"><td>Club gesamt</td><td></td>${clubUsed.map(p => `<td class="r num">${m2(clubSum(p) * (mo.prices[p] || 0))}</td>`).join('')}<td class="r num"><b>${m2(clubRows.reduce((s, r) => s + r.summe, 0))}</b></td></tr></tfoot></table></div>
        <p class="hint">Monatsbeitrag je eingeplanter Gruppe pro Woche laut Wochenplan (Winterplan), im Voraus für ${nMon}. Wer zusätzlich Privattraining hat, steht unten noch einmal mit einer eigenen Rechnung.</p></section>` : '';
    // Turnierbetreuung: Betrag aus der Spalte „Bezahlung“ lesen („Elias, Pina 65,-€, Leon Vertrag“ = 2 × 65 €).
    // Steht dort „Rechnung“ ohne Betrag, bleibt das Turnier als offen markiert.
    const tbBetrag = t => {
      const txt = String(t.bezahlung || '').replace(/\s+/g, ' '), teile = [];
      const re = /(\d+(?:,\d{1,2})?)\s*,?-?\s*€/g, STOP = /^(rechnung|re|je|an|rest|und|alle|außer)$/i;
      const namen = seg => seg.split(/[,.&]|\bund\b/).filter(p => !/vertrag|kostenfrei|rest/i.test(p))
        .flatMap(p => p.replace(/[:=()\-]/g, ' ').trim().split(' ').filter(w => /^[A-ZÄÖÜ]/.test(w) && !STOP.test(w)).slice(0, 1));
      let m, vor = 0;
      while ((m = re.exec(txt))) {
        let n = namen(txt.slice(vor, m.index));
        if (!n.length) { const nach = txt.slice(re.lastIndex).split(/\d/)[0]; if (/^\s*an\b/i.test(nach)) n = namen(nach.replace(/^\s*an\b/i, '')); }
        teile.push({ namen: n.length ? n : ['?'], betrag: +m[1].replace(',', '.') });
        vor = re.lastIndex;
      }
      const sum = teile.reduce((s, x) => s + x.betrag * x.namen.length, 0);
      return { sum, teile, offen: !teile.length && /rechnung/i.test(txt) };
    };
    const tbAll = fitMode ? [] : (mo.turniere || []).map(t => Object.assign({}, t, tbBetrag(t)));
    const tbSum = tbAll.reduce((s, t) => s + t.sum, 0), tbOffen = tbAll.filter(t => t.offen).length;
    // Monatsübersicht für die Finanzübersicht: Summen über alle Kunden (ohne Suchfilter)
    const tRows = mo.rows.filter(r => fitMode ? r.tab === 'fitness' : r.tab !== 'fitness');
    const sumOf = f => Math.round(tRows.reduce((s, r) => s + f(r), 0) * 100) / 100;
    const prodSum = test => sumOf(r => Object.keys(r.units).filter(test).reduce((s, p) => s + r.units[p] * (mo.prices[p] || 0), 0));
    const ov = fitMode
      ? [['Training', sumOf(r => r.training), `${ML[mo.m]} · rückwirkend`], ['Remote', sumOf(r => r.remote || 0), `${ML[mo.m]} · Athletik Remote`], ['Gesamt', sumOf(r => r.summe), `${tRows.filter(r => r.summe > 0).length} Kunden`]]
      : [['Pro Coach', prodSum(p => /Pro Coach/.test(p)), `Privattraining ${ML[mo.m]}`], ['Asi Coach', prodSum(p => !/Pro Coach/.test(p) && !isClubP(p)), `Privattraining ${ML[mo.m]}`],
        ['Hallenkosten', sumOf(r => r.halle || 0), `${ML[mo.m]} · Kunden ohne Abo`], ['Zusatz', sumOf(r => r.zusatz || 0), `${ML[mo.m]} · z. B. Gastgebühr`],
        ['Monatsbeitrag Akademie', sumOf(r => r.vertrag || 0), `${nMon} · Vertragsspieler`], ['Vertragskosten', sumOf(r => r.pauschale || 0), `Jahrespauschalen · Vertragsbeginn ${nMon}`],
        ['Club', sumOf(r => r.club || 0), `Monatsbeitrag ${nMon} · Serienrechnung`],
        ['Turnierbetreuung', sumOf(r => r.turnier || 0), `${ML[mo.m]} · laut Turnierliste ${m2(Math.round(tbSum * 100) / 100)}${tbOffen ? ` · ${tbOffen}× ohne Betrag` : ''}`]];
    if (!fitMode && sumOf(r => r.sonder || 0)) ov.push(['Anzahlung Tennisreise', sumOf(r => r.sonder || 0), 'Reise 26.03.–03.04.2027 (Blatt Sonderposten)']);
    if (!fitMode && sumOf(r => r.rabatt || 0)) ov.push(['Rabatt', -sumOf(r => r.rabatt || 0), `${ML[mo.m]} · von Hand`]);
    if (!fitMode) ov.push(['Gesamt', Math.round(ov.reduce((s, x) => s + x[1], 0) * 100) / 100, `${ML[mo.m]} / ${nMon}`]);
    const ovHtml = `<section class="panel"><div class="panel-head"><h2>Monatsübersicht</h2><span class="sub">für die Finanzübersicht · alle Kunden</span></div>
      <section class="tiles">${ov.map(([l, v, s]) => `<article class="tile"><div class="label">${l}</div><div class="value num">${m2(v)}</div><div class="what">${s}</div></article>`).join('')}</section></section>`;
    const sw = `<section class="panel"><div class="seg-switch" role="group">${views.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === view}">${l}</button>`).join('')}</div></section>`;
    const kopf = head(fitMode ? 'Trainingsabrechnung Fitness' : 'Trainingsabrechnung', 'Automatisch aus den Stundenlisten erzeugt, im Aufbau wie die bisherige Trainingsabrechnung. Zeile anklicken zeigt die einzelnen Termine. Preise im Blatt „Preise“, abweichende Schreibweisen von Namen im Blatt „Kunden-Alias“ der Einstellungs-Tabelle.', `<select id="a-month" aria-label="Monat">${opts}</select>`) + ovHtml;
    if (view === 'turnier') {
      const tb = tbAll.filter(t => !q || [t.turnier, t.spieler, t.bezahlung].join(' ').toLowerCase().includes(q));
      const betragTxt = t => t.offen ? '<span class="ab-warn" title="Laut Bezahlung wird eine Rechnung gestellt, aber kein Betrag eingetragen">⚠ Betrag fehlt</span>'
        : t.teile.length ? t.teile.map(x => `${esc(x.namen.join(', '))} ${x.namen.length > 1 ? 'je ' : ''}${m2(x.betrag)}`).join('<br>') : '<span class="sub">Vertrag / kostenfrei</span>';
      host.innerHTML = kopf + sw + `<section class="panel"><div class="panel-head"><h2>Turnierbetreuung ${ML[mo.m]} ${mo.y}</h2><span class="sub">aus der Tabelle „Turnierbetreuungen“, Monat nach Turnierbeginn</span>
        <div class="actions"><input id="a-q" class="search" placeholder="Turnier oder Spieler suchen" value="${esc(st.q || '')}"></div></div>
        <div class="tbl-wrap"><table class="shop"><thead><tr><th>Turnier</th><th>Datum</th><th>Spieler</th><th>Trainer</th><th>Vergütung Trainer</th><th>Bezahlung</th><th>Erkannt</th><th class="r">Betrag</th></tr></thead>
        <tbody>${tb.map(t => `<tr><td><b>${esc(t.turnier)}</b></td><td>${esc(t.von)}${t.bis && t.bis !== t.von ? ' – ' + esc(t.bis) : ''}</td><td>${esc(t.spieler)}</td><td>${esc(t.trainer)}</td><td>${esc(t.verguetung)}</td><td class="sub">${esc(t.bezahlung)}</td><td>${betragTxt(t)}</td><td class="r num"><b>${t.sum ? m2(t.sum) : ''}</b></td></tr>`).join('') || '<tr><td colspan="8" class="sub">Keine Turniere in diesem Monat.</td></tr>'}</tbody>
        <tfoot><tr class="sum"><td>Summe</td><td colspan="6"></td><td class="r num"><b>${m2(tb.reduce((s, t) => s + t.sum, 0))}</b></td></tr></tfoot></table></div>
        <p class="hint">Der Betrag wird aus der Spalte „Bezahlung“ gelesen (z. B. „Elias, Pina 65,-€, Leon Vertrag“ = 2 × 65 €). Bitte in der Spalte „Erkannt“ gegenprüfen. Turniere mit „Rechnung“, aber ohne Betrag sind mit ⚠ markiert und zählen nicht zur Summe. Damit ein Betrag auf die Rechnung und in die Monatsübersicht kommt, im Reiter Pro Coach bzw. Asi Coach beim Spieler in der Spalte „Turnier“ eintragen (Zelle anklicken).</p></section>`;
      $('a-month').value = String(sel);
      $('a-month').addEventListener('change', e => { st.month = +e.target.value; drawAbrechnung(host, company); bindRefresh(host, 'abrechnung', company); });
      host.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { st.view = b.dataset.v; drawAbrechnung(host, company); bindRefresh(host, 'abrechnung', company); }));
      $('a-q').addEventListener('input', e => { st.q = e.target.value; const p = e.target.selectionStart; drawAbrechnung(host, company); bindRefresh(host, 'abrechnung', company); const i = $('a-q'); i.focus(); i.setSelectionRange(p, p); });
      return;
    }
    host.innerHTML = kopf +
      (clubHtml ?`<section class="panel"><div class="seg-switch" role="group">${views.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === view}">${l}</button>`).join('')}</div></section>` + clubHtml : '') +
      `<section class="panel"><div class="panel-head">${clubHtml ? `<h2>Asi Coach – Privattraining ${ML[mo.m]}</h2>` : ''}<div class="seg-switch" role="group" ${fitMode || clubHtml ? 'hidden' : ''}>${views.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === view}">${l}</button>`).join('')}</div>
        <div class="actions"><input id="a-q" class="search" placeholder="Kunde suchen" value="${esc(st.q || '')}"><button class="btn ghost" type="button" id="a-csv">CSV</button>${!isCur && all.some(r => !lexId(r) && !r.extern && r.summe > 0) ? `<button class="btn" type="button" id="a-lexall">Alle als Lexoffice-Entwurf (${all.filter(r => !lexId(r) && !r.extern && r.summe > 0).length})</button>` : ''}</div></div>
        <div class="tbl-wrap"><table class="shop abr"><thead><tr><th>Name</th><th>Vorname</th>${used.map(p => `<th class="r">${esc(short(p))}</th>`).join('')}${extra.map(([, t]) => `<th class="r">${t}</th>`).join('')}<th class="r">Summe</th><th class="r lex-col">Lexoffice</th></tr>
          <tr class="price"><th>Preis je Einheit</th><th></th>${used.map(p => `<th class="r">${mo.prices[p] !== undefined ? m2(mo.prices[p]) : '?'}</th>`).join('')}${'<th></th>'.repeat(extra.length + 2)}</tr></thead>
        <tbody>${body || `<tr><td colspan="${span}" class="sub">Keine Einträge.</td></tr>`}</tbody>
        <tfoot><tr class="sum"><td>Summe Einheiten</td><td></td>${used.map(p => `<td class="r num">${unit(unitsSum(p))}</td>`).join('')}${'<td></td>'.repeat(extra.length + 2)}</tr>
          <tr class="sum"><td>Wert pro Produkt</td><td></td>${used.map(p => `<td class="r num">${m2(unitsSum(p) * (mo.prices[p] || 0))}</td>`).join('')}${extra.map(([k]) => `<td class="r num">${k === 'rabatt' && rows.some(r => r.rabatt) ? '−' : ''}${m2(rows.reduce((s, r) => s + (r[k] || 0), 0))}</td>`).join('')}<td class="r num"><b>${m2(rows.reduce((s, r) => s + r.summe, 0))}</b></td><td></td></tr></tfoot></table></div></section>
      ${abHtml}
      ${vsHtml}
      ${hinw.length ? `<section class="panel"><h2>Bitte prüfen</h2><ul class="hint-list">${hinw.map(h => `<li>${esc(h)}</li>`).join('')}</ul></section>` : ''}
      <p class="hint">${fitMode ? 'Fitness: jede Stunde 30 € je Person (2-4 60), Paavo allein 90 € (PT 60). Vornamen aus Alex’ Liste werden über die Fitness-Kundenliste zu vollen Namen ergänzt. Remote-Coaching aus dem Blatt „Fitness-Remote“. Vertragsspieler laufen über die Akademie und werden hier nicht berechnet.' : `Privattraining rückwirkend für ${ML[mo.m]}, Club und Akademie im Voraus für ${nMon}. ` + 'Hallenkosten: Stundenpreis laut eBuSy zur Trainingszeit × Dauer ÷ Anzahl Spieler, nur für Kunden ohne Hallenabo (Blatt „Hallenkosten-Kunden“). Vertrags- und Turnierkosten sowie individuelle Absprachen fehlen. Gastgebühr (Notiz „Gastgebühr“) wird mit 15 € je Termin als Zusatz berechnet. Club: fester Monatsbeitrag je eingeplanter Gruppe pro Woche (z. B. 2× pro Woche = doppelter Beitrag).'}</p>`;
    const redraw = () => { drawAbrechnung(host, company); bindRefresh(host, 'abrechnung', company); };
    $('a-month').value = String(sel);
    $('a-month').addEventListener('change', e => { st.month = +e.target.value; redraw(); });
    host.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { st.view = b.dataset.v; redraw(); }));
    $('a-q').addEventListener('input', e => { st.q = e.target.value; const p = e.target.selectionStart; redraw(); const i = $('a-q'); i.focus(); i.setSelectionRange(p, p); });
    host.querySelectorAll('[data-edit]').forEach(td => td.addEventListener('click', async e => {
      e.stopPropagation();
      const k = td.dataset.edit, r = mo.rows.find(x => x.name === td.dataset.n && (x.tab === 'fitness') === fitMode);
      if (!r || td.dataset.busy) return;
      const basis = isKorr(r, k) ? (r.basis || {})[k] || 0 : r[k] || 0;
      const ein = window.prompt(`${td.dataset.t} für ${r.name} (${ML[mo.m]} ${mo.y})\n\n${k === 'rabatt' ? 'Rabatt in € eingeben (wird von der Rechnung abgezogen). ' : 'Betrag in € eingeben. '}Leer lassen = berechneter Wert (${m2(basis)}).`, r[k] ? String(r[k]).replace('.', ',') : '');
      if (ein === null) return;
      const t = ein.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
      if (t !== '' && !(+t >= 0)) return toast('Bitte einen Betrag eingeben, z. B. 65 oder 1.950,00');
      td.dataset.busy = '1'; td.textContent = '…';
      try {
        const res = await fetch((window.SK_CONFIG || {}).live, { method: 'POST', body: JSON.stringify({ token: await Auth.token(), action: 'abrKorrektur', co: fitMode ? 'fitness' : 'tennis', ym, name: r.name, feld: k, wert: t === '' ? '' : +t }) });
        const d = await res.json();
        if (!d.ok) throw new Error(d.error === 'forbidden' ? 'Nur für den Admin-Zugang.' : d.error || 'Keine Antwort');
        if (d.row) mo.rows[mo.rows.indexOf(r)] = d.row;
        toast(lexId(r) ? 'Gespeichert – der Lexoffice-Entwurf besteht schon, bitte dort auch anpassen' : 'Gespeichert');
      } catch (err) { toast(err.message || String(err)); }
      redraw();
    }));
    host.querySelectorAll('.abr-row').forEach(tr => tr.addEventListener('click', () => { const d = host.querySelector(`[data-d="${tr.dataset.i}"]`); d.hidden = !d.hidden; }));
    // Entwürfe in Lexoffice anlegen (je Aufruf max. 12 Kunden, damit Google nicht abbricht)
    const lexSend = async (names, btn, bestaetigt) => {
      if (!names.length) return;
      const label = btn.textContent; btn.disabled = true;
      names.forEach(n => { busy[n] = true; });
      let ok = 0, noContact = 0; const errs = [], alte = [];
      try {
        for (let i = 0; i < names.length; i += 12) {
          btn.textContent = `Lege an … ${Math.min(i + 12, names.length)}/${names.length}`;
          const res = await fetch((window.SK_CONFIG || {}).live, { method: 'POST', body: JSON.stringify({ token: await Auth.token(), action: 'lexTrainDraft', co: fitMode ? 'fitness' : 'tennis', ym, names: names.slice(i, i + 12), bestaetigt: bestaetigt || [] }) });
          const d = await res.json();
          if (!d.ok) throw new Error(d.error === 'forbidden' ? 'Nur für den Admin-Zugang.' : d.error || 'Keine Antwort');
          d.results.forEach(x => { if (x.id) { A.lex[lexKey + '|' + ck(x.name)] = x.id; if (!x.skipped) ok++; if (x.contact === false) noContact++; if (x.ersetzt && !alte.some(a => a.endsWith(x.ersetzt))) alte.push(x.name + ': ' + x.ersetzt); } else errs.push(x.name + ': ' + x.error); });
        }
        toast(`${ok} Entwürfe in Lexoffice angelegt${noContact ? ` · ${noContact} ohne passenden Lexoffice-Kontakt (Adresse im Entwurf ergänzen)` : ''}`);
        if (errs.length) alertBox(errs);
        if (alte.length) alertBox(alte, 'Training an bestehenden Entwurf angehängt – bitte alten Entwurf löschen');
      } catch (e) { toast(e.message || String(e)); }
      names.forEach(n => { delete busy[n]; });
      btn.disabled = false; btn.textContent = label; redraw();
    };
    const alertBox = (errs, titel) => { const p = document.createElement('section'); p.className = 'panel'; p.innerHTML = `<h2>${esc(titel || 'Nicht angelegt')}</h2><ul class="hint-list">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`; host.appendChild(p); };
    host.querySelectorAll('[data-lex]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      if (!b.dataset.check) return lexSend([b.dataset.lex], b);
      // Unklare Punkte zuerst bestaetigen lassen
      const r = all.find(x => x.name === b.dataset.lex);
      if (window.confirm(`${r.name}: bitte erst prüfen\n\n• ${r.pruefen.join('\n• ')}\n\nIst die Stundenliste so richtig? Erst dann wird der Lexoffice-Entwurf angelegt.`)) lexSend([r.name], b, [r.name]);
    }));
    const la = $('a-lexall');
    if (la) la.addEventListener('click', () => {
      // Kunden mit offenen Punkten bleiben aussen vor und muessen einzeln bestaetigt werden
      const names = all.filter(r => !lexId(r) && !r.extern && r.summe > 0 && !unklar(r)).map(r => r.name), skip = all.filter(r => !lexId(r) && !r.extern && r.summe > 0 && unklar(r)).length;
      if (la.dataset.armed) lexSend(names, la);
      else { la.dataset.armed = '1'; la.textContent = `Wirklich ${names.length} Entwürfe für ${ML[mo.m]} anlegen?${skip ? ` (${skip} mit ⚠ einzeln prüfen)` : ''}`; la.classList.add('warn-btn'); }
    });
    $('a-csv').addEventListener('click', () => {
      const csvNum = v => v ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
      const lines = [['Name', 'Vorname'].concat(used.map(short), extra.map(x => x[2]), ['Rechnungssumme']).join(';'),
        ['Preis', ''].concat(used.map(p => csvNum(mo.prices[p] || 0)), extra.map(() => ''), ['']).join(';')]
        .concat(rows.map(r => split(r.name).map(x => x.replace(/;/g, ',')).concat(used.map(p => csvNum(r.units[p] || 0)), extra.map(([k]) => csvNum(r[k] || 0)), [csvNum(r.summe)]).join(';')));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      a.download = `Trainingsabrechnung_${views.find(v => v[0] === view)[1].replace(/\W+/g, '-')}_${ML[mo.m]}_${mo.y}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
    });
  }

  // ---------- Reiter Halle: Umschaltung Auslastung / Umsatz ----------
  function drawHalleTab(host) {
    const U = data.hallenumsatz, canU = U && !U.error && U.months; // Mitarbeiter bekommen keinen Umsatz
    const view = canU && ui.hu.view === 'umsatz' ? 'umsatz' : 'auslastung';
    if (view === 'umsatz') drawHallenUmsatz(host); else drawHalle(host);
    if (!canU) return;
    host.insertAdjacentHTML('afterbegin', `<div class="seg-switch shop-nav" role="group" aria-label="Ansicht">${[['auslastung', 'Auslastung'], ['umsatz', 'Umsatz']].map(([k, t]) => `<button type="button" data-hv="${k}" aria-pressed="${k === view}">${t}</button>`).join('')}</div>`);
    host.querySelectorAll('[data-hv]').forEach(b => b.addEventListener('click', () => { ui.hu.view = b.dataset.hv; drawHalleTab(host); bindRefresh(host, 'halle'); }));
  }

  // ---------- Hallen-Umsatz (Training ohne Abo + externe Einzelbuchungen) ----------
  function drawHallenUmsatz(host) {
    const H = data.hallenumsatz, st = ui.hu;
    const last = H.months.length - 1, sel = st.month === undefined ? last : st.month, mo = H.months[sel];
    const m2 = v => de2.format(v) + ' €';
    const platz = c => ({ '3009': 'Platz 1', '3010': 'Platz 2', '3011': 'Platz 3' })[c] || 'Platz ' + c;
    const opts = H.months.map((x, i) => i).reverse().map(i => `<option value="${i}">${ML[H.months[i].m]} ${H.months[i].y}${i === last ? ' (bis heute)' : ''}</option>`).join('');
    const std = mo.einzel.reduce((s, x) => s + x.std, 0);
    const tile = (l, v, sub) => `<article class="tile"><div class="label">${l}</div><div class="value num">${eur(v)}</div><div class="what">${sub}</div></article>`;
    // Wochenansicht
    const wv = st.per === 'woche' && H.weeks;
    const perSwitch = H.weeks ? `<div class="seg-switch" role="group" aria-label="Zeitraum">${[['monat', 'Monate'], ['woche', 'Wochen']].map(([k, t]) => `<button type="button" data-per="${k}" aria-pressed="${(st.per || 'monat') === k}">${t}</button>`).join('')}</div>` : '';
    if (wv) {
      const kw = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 3); const y0 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y0) / 864e5 - 3 + ((y0.getDay() + 6) % 7)) / 7); };
      const fmt = iso => iso.split('-').reverse().slice(0, 2).join('.') + '.';
      const plus6 = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 6); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`; };
      const todayIso = new Date().toISOString().slice(0, 10);
      const weeks = H.weeks.slice().reverse();
      const maxV = Math.max(1, ...weeks.map(w => w.training + w.einzel));
      host.innerHTML = head('Hallen-Umsatz', 'Je Woche (Montag bis Sonntag): Hallenkosten aus dem Training von Kunden ohne Abo und externe Einzelbuchungen aus eBuSy (ohne Turnierfuxx). Schon gebuchte Termine der laufenden und kommenden Wochen sind enthalten.', perSwitch) +
        `<section class="panel"><div class="tbl-wrap"><table class="shop"><thead><tr><th>Woche</th><th class="r">Training ohne Abo</th><th class="r">Einzelbuchungen</th><th class="r">Gesamt</th><th></th></tr></thead><tbody>
        ${weeks.map(w => { const fut = w.von > todayIso; const tot = w.training + w.einzel;
          return `<tr class="${fut ? 'muted' : ''}"><td><b>KW ${kw(w.von)}</b><div class="sub">${fmt(w.von)}–${plus6(w.von)}${fut ? ' · geplant' : ''}</div></td><td class="r num">${m2(w.training)}<div class="sub">${w.nTraining} Termine</div></td><td class="r num">${m2(w.einzel)}<div class="sub">${w.nEinzel} Buchungen</div></td><td class="r num"><b>${m2(tot)}</b></td><td style="width:30%; min-width:80px"><span class="tr-bar" style="display:block"><span class="tr-ist" style="width:${tot / maxV * 100}%"></span></span></td></tr>`; }).join('') || '<tr><td colspan="5" class="sub">Noch keine Daten.</td></tr>'}
        </tbody></table></div><p class="hint">Hallenkosten aus dem Training fallen nur in der Hallensaison (01.10.–15.04.) an.</p></section>`;
      host.querySelectorAll('[data-per]').forEach(b => b.addEventListener('click', () => { st.per = b.dataset.per; drawHalleTab(host); bindRefresh(host, 'halle'); }));
      return;
    }    host.innerHTML = head('Hallen-Umsatz', 'Was über die Halle reinkommt: Hallenkosten aus dem Training von Kunden ohne Hallenabo (wie in der Trainingsabrechnung) und externe Einzelbuchungen aus eBuSy (gelbe Buchungen, bewertet mit den eBuSy-Stundenpreisen). Turnierfuxx-Blöcke zählen nicht. Hallenabos sind nicht enthalten.', perSwitch + `<select id="hu-month" aria-label="Monat">${opts}</select>`) +
      `<section class="tiles tiles-3">${tile('Gesamt', mo.sumTraining + mo.sumEinzel, `${ML[mo.m]} ${mo.y}`)}${tile('Training ohne Abo', mo.sumTraining, `${mo.training.length} Kunden`)}${tile('Externe Einzelbuchungen', mo.sumEinzel, `${mo.einzel.length} Buchungen · ${h1(std)}${mo.fuxx ? ` · ${mo.fuxx}× Turnierfuxx nicht gezählt` : ''}`)}</section>
      <section class="panel"><div class="panel-head"><h2>Verlauf</h2></div><div class="tbl-wrap"><table class="shop"><thead><tr><th>Monat</th><th class="r">Training ohne Abo</th><th class="r">Einzelbuchungen</th><th class="r">Gesamt</th></tr></thead><tbody>
        ${H.months.map(x => `<tr><td>${ML[x.m]} ${x.y}</td><td class="r num">${m2(x.sumTraining)}</td><td class="r num">${m2(x.sumEinzel)}</td><td class="r num"><b>${m2(x.sumTraining + x.sumEinzel)}</b></td></tr>`).join('')}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h2>Training ohne Abo</h2><span class="sub">${m2(mo.sumTraining)}</span></div>
        <div class="tbl-wrap"><table class="shop"><tbody>${mo.training.map(x => `<tr><td>${esc(x.name)}</td><td class="r num">${m2(x.betrag)}</td></tr>`).join('') || '<tr><td class="sub">Keine Hallenkosten in diesem Monat (außerhalb der Hallensaison 01.10.–15.04. oder keine Kunden ohne Abo).</td></tr>'}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h2>Externe Einzelbuchungen</h2><span class="sub">${m2(mo.sumEinzel)}</span></div>
        <div class="tbl-wrap"><table class="shop"><thead><tr><th>Datum</th><th>Platz</th><th>Zeit</th><th class="r">Std.</th><th class="r">Betrag</th></tr></thead><tbody>
        ${mo.einzel.map(x => `<tr><td>${x.d.split('-').reverse().join('.')}</td><td>${platz(x.platz)}</td><td>${x.von}–${x.bis}</td><td class="r num">${de1.format(x.std).replace(/,0$/, '')}</td><td class="r num">${m2(x.betrag)}</td></tr>`).join('') || '<tr><td colspan="5" class="sub">Keine Einzelbuchungen.</td></tr>'}
        </tbody></table></div><p class="hint">Preise aus dem Blatt „Hallenpreise“ (eBuSy-Stundenpreise). Zukünftige Buchungen im laufenden Monat sind schon enthalten; Stornos verschwinden beim nächsten Abgleich.</p></section>`;
    host.querySelectorAll('[data-per]').forEach(b => b.addEventListener('click', () => { st.per = b.dataset.per; drawHalleTab(host); bindRefresh(host, 'halle'); }));
    const s = $('hu-month'); s.value = String(sel);
    s.addEventListener('change', e => { st.month = +e.target.value; drawHalleTab(host); bindRefresh(host, 'halle'); });
  }

  // ---------- Buchhaltung (Lexoffice, nur lesend) ----------
  function drawBuchhaltung(company, host) {
    const L = (data.lexoffice || {})[company] || {};
    const title = head('Buchhaltung', 'Live aus Lexoffice: offene Rechnungen und Einnahmen/Ausgaben je Monat (Belegdatum, Bruttobeträge). Die BWA im Reiter „Finanzen“ bleibt die verbindliche Zahl.');
    if (!L.connected) { host.innerHTML = title + `<section class="panel empty"><h2>Lexoffice noch nicht verbunden</h2><p class="sub">Der Schlüssel für diese Firma fehlt. Er wird vom Admin im Google-Baustein unter Projekteinstellungen → Skripteigenschaften als <code>LEXOFFICE_KEY_${company.toUpperCase()}</code> eingetragen.</p></section>`; return; }
    if (L.error) { host.innerHTML = title + `<section class="panel empty"><h2>Lexoffice antwortet nicht</h2><p class="sub">${esc(L.error)}</p></section>`; return; }
    const m2 = v => de2.format(v) + ' €';
    const now = new Date(), cm = L.year === now.getFullYear() ? now.getMonth() : 11;
    const sumTo = a => a.slice(0, cm + 1).reduce((s, v) => s + v, 0);
    const today = now.toISOString().slice(0, 10);
    const tile = (l, v, sub, cls) => `<article class="tile"><div class="label">${l}</div><div class="value num ${cls || ''}">${eur(v)}</div><div class="what">${sub}</div></article>`;
    const list = (t, x) => `<section class="panel"><div class="panel-head"><h2>${t}</h2><span class="sub">${x.anzahl} offen · ${m2(x.summe)}${x.ueberfaellig ? ` · davon überfällig <b class="down">${m2(x.ueberfaellig)}</b>` : ''}</span></div>
      <div class="tbl-wrap"><table class="shop"><thead><tr><th>Nr.</th><th>Kontakt</th><th>Datum</th><th>Fällig</th><th class="r">Offen</th></tr></thead><tbody>
      ${x.liste.map(v => `<tr class="${v.faellig && v.faellig < today ? 'late' : ''}"><td>${esc(v.nr)}</td><td>${esc(v.kontakt)}</td><td>${v.datum.split('-').reverse().join('.')}</td><td class="${v.faellig && v.faellig < today ? 'down' : ''}">${v.faellig ? v.faellig.split('-').reverse().join('.') : ''}</td><td class="r num">${m2(v.offen)}</td></tr>`).join('') || '<tr><td colspan="5" class="sub">Nichts offen.</td></tr>'}
      </tbody></table></div>${x.anzahl > x.liste.length ? `<p class="hint">Es werden die ${x.liste.length} ältesten angezeigt.</p>` : ''}</section>`;
    const months = L.einnahmen.map((e, i) => i).filter(i => i <= cm);
    host.innerHTML = title + `<section class="tiles">${tile('Offene Forderungen', L.forderungen.summe, `${L.forderungen.anzahl} Rechnungen${L.forderungen.ueberfaellig ? ' · ' + eur(L.forderungen.ueberfaellig) + ' überfällig' : ''}`, L.forderungen.ueberfaellig ? 'neg' : '')}
        ${tile('Offene Lieferantenrechnungen', L.verbindlichkeiten.summe, `${L.verbindlichkeiten.anzahl} Belege${L.verbindlichkeiten.ueberfaellig ? ' · ' + eur(L.verbindlichkeiten.ueberfaellig) + ' überfällig' : ''}`)}
        ${tile('Einnahmen ' + L.year, sumTo(L.einnahmen), 'Ausgangsrechnungen bis heute')}
        ${tile('Ausgaben ' + L.year, sumTo(L.ausgaben), 'Eingangsrechnungen bis heute')}</section>
      ${L.entwuerfe ? `<p class="sub">${L.entwuerfe} Rechnungsentwürfe warten in Lexoffice auf den Abschluss.</p>` : ''}
      <section class="panel"><div class="panel-head"><h2>Je Monat laut Lexoffice</h2></div><div class="tbl-wrap"><table class="shop"><thead><tr><th>Monat</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Differenz</th></tr></thead><tbody>
        ${months.map(i => `<tr><td>${ML[i]}</td><td class="r num">${m2(L.einnahmen[i])}</td><td class="r num">${m2(L.ausgaben[i])}</td><td class="r num ${L.einnahmen[i] - L.ausgaben[i] < 0 ? 'down' : 'up'}">${m2(L.einnahmen[i] - L.ausgaben[i])}</td></tr>`).join('')}
      </tbody></table></div><p class="hint">Nur Belege, die in Lexoffice erfasst sind; Gehälter, Bankgebühren o. Ä. ohne Beleg fehlen. Deshalb weicht das von der BWA ab.</p></section>
      ${list('Offene Ausgangsrechnungen', L.forderungen)}${list('Offene Lieferantenrechnungen', L.verbindlichkeiten)}`;
  }

  function bindRefresh(host, tab, company) {
    const rb = $('live-refresh');
    if (rb) rb.addEventListener('click', async () => {
      rb.disabled = true; rb.textContent = tab === 'abrechnung' ? 'Rechnet neu … (1–3 Min.)' : 'Lädt …';
      try { await load(tab, true); draw(tab, company, host); } catch (e) { toast(e.message || 'Fehler'); }
    });
  }

  function reset() { data = null; loadedAt = 0; Object.keys(got).forEach(k => delete got[k]); }

  // Einzelnen Datenteil holen (z. B. für den Finanzen-Reiter)
  async function part(name) { await load(name, false); return data && data[name]; }

  return { render, configured, reset, part };
})();
