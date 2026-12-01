// ════════════════════════════════════════════════════════
// FILE: economia-bilancio.js — ASD Basket Campodarsego
// VERSIONE: v0.6 · 01/12/2026 14:15 · BK
// v0.6: colonna "anno precedente" facoltativa (spenta di default): i dati 2025 nell'app sono incompleti rispetto al
//   bilancio ufficiale 2025 (45.943,09 / 42.923,81).
// v0.5: la gestione scelta sul movimento ha sempre la precedenza sulle regole (es. polizza RCT spostata sulla Generale).
// v0.4: previsioni a schede leggibili da telefono (titolo con voce, gestione, importo; pulsante Togli).
// v0.3: "Proponi" usa la data di oggi anche con il consuntivo al 31/12 (movimenti di dicembre gia' registrati inclusi).
// v0.2: controllo "spese di carta senza scopo" (descrizioneUtente).
// BILANCIO AUTOMATICO PER GESTIONI (richiesta Alberto 01/12/2026). Si rigenera da solo dai movimenti:
//   1. Conto economico per gestione (Palestra / Attivita' sportiva / Generale ASD): consuntivo fino
//      alla data scelta + PREVISTO (previsioni registrate a parte, mai confuse con i movimenti) = totale,
//      con il totale dell'anno precedente come riferimento.
//   2. Movimenti esclusi dal risultato: giroconti, depositi cauzionali, rimborsi di anticipi.
//   3. Situazione finanziaria: BCC, Carta Tasca, Cassa ASD (inizio, entrate, uscite, fine) e
//      debiti verso chi ha anticipato spese (pagamenti esterni da rimborsare) -> disponibilita' netta.
//   4. Controlli: senza gestione, categorie non riconosciute, giroconti spaiati.
// Regole: economia-regole.js. Le spese pagate da una persona (anticipatoDa) entrano nel bilancio alla
// data della spesa anche se non ancora rimborsate; il rimborso non e' una nuova spesa.
// Stampa: caratteri grandi (corpo 13-14 px), A4 verticale.
// ════════════════════════════════════════════════════════

var EB = { anno: new Date().getFullYear(), al: '', conPrevisioni: true, mov: [], cfg: null, conti: [], prev: {}, caricato: false, ultimo: null };

// ── MOTORE (puro) ──
function ebCalcola(movimenti, cfg, conti, previsioni, opz) {
  cfg = cfg || { categorie: [], centriCosto: [] };
  var anno = opz.anno, al = opz.al || (anno + '-12-31');
  var catCfg = cfg.categorie || [], cenCfg = cfg.centriCosto || [];
  function descrCat(cod) { var c = catCfg.find(function (x) { return x.codice === cod; }); return c ? c.descrizione : cod; }
  function stdDi(m) { return erAffinaCategoria(m, erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), m.tipoMovimento)); }
  function centroDi(m, std) {
    var cc = m.centroCostoCodice;
    var att = cc ? (ER_CENTRI.some(function (c) { return c.codice === cc; }) ? cc : erMappaCentro(cc, (cenCfg.find(function (x) { return x.codice === cc; }) || {}).descrizione)) : null;
    if (att && !(std && std.centroFisso)) return att; // v0.5: la gestione scelta sul movimento vale sempre (le regole servono solo se manca)
    return erCentroProposto(m, std, att) || 'DA_ATTRIBUIRE';
  }
  function dataEco(m) { return m.dataDocumento || m.dataPagamento || ''; }
  // movimento che conta nel conto economico
  function contaEco(m) {
    if (!m || m.stato === 'ANNULLATO') return false;
    if (m.stato === 'PAGATO' || m.stato === 'PARZIALE') return true;
    return m.stato === 'DA_PAGARE' && !!m.anticipatoDa; // spesa pagata da una persona, da rimborsare
  }
  var blocchi = {};
  ER_CENTRI.concat([{ codice: 'DA_ATTRIBUIRE', descrizione: 'Da attribuire (manca la gestione)' }]).forEach(function (c) {
    blocchi[c.codice] = { codice: c.codice, descrizione: c.descrizione, ENTRATA: {}, USCITA: {} };
  });
  function riga(centro, tipo, chiave, descr) {
    var b = blocchi[centro]; if (!b) b = blocchi.DA_ATTRIBUIRE;
    if (!b[tipo][chiave]) b[tipo][chiave] = { chiave: chiave, descrizione: descr, consuntivo: 0, previsto: 0, annoPrec: 0, n: 0, note: [] };
    return b[tipo][chiave];
  }
  var esclusi = { GIROCONTO: { entrate: 0, uscite: 0, n: 0 }, PATRIMONIALE: { entrate: 0, uscite: 0, n: 0, voci: [] }, RIMBORSO: { entrate: 0, uscite: 0, n: 0 } };
  var controlli = { senzaGestione: [], nonRiconosciute: {}, annullati: 0, importoAnnullato: 0 };
  var anticipi = {}; // persona -> {anticipato, rimborsato, residuo}

  movimenti.forEach(function (m) {
    if (!m) return;
    var d = dataEco(m), a = parseInt(String(d).slice(0, 4), 10) || m.annoEsercizio;
    if (m.stato === 'ANNULLATO') { if (a === anno) { controlli.annullati++; controlli.importoAnnullato += Number(m.importoEur) || 0; } return; }
    // anticipi (tutti gli anni per il residuo)
    if (m.anticipatoDa && (m.stato === 'DA_PAGARE' || m.rimborso)) {
      var p = anticipi[m.anticipatoDa] = anticipi[m.anticipatoDa] || { persona: m.anticipatoDa, anticipatoAnno: 0, rimborsatoAnno: 0, residuo: 0 };
      if (a === anno && d <= al) p.anticipatoAnno += Number(m.importoEur) || 0;
      if (m.stato === 'DA_PAGARE' && d <= al) p.residuo += Number(m.importoEur) || 0;
      if (m.rimborso && String(m.rimborso.data || '').slice(0, 4) === String(anno) && m.rimborso.data <= al) p.rimborsatoAnno += Number(m.importoEur) || 0;
    }
    if (!contaEco(m)) return;
    var std = stdDi(m), nat = erNatura(m, std), imp = Number(m.importoEur) || 0;
    var chiave = std ? std.codice : (m.categoriaCodice || '?'), descr = std ? std.descrizione : descrCat(m.categoriaCodice) || 'Senza categoria';
    if (a === anno - 1 && nat === 'ECONOMICA') { riga(centroDi(m, std), m.tipoMovimento, chiave, descr).annoPrec += imp; return; }
    if (a !== anno || d > al) return;
    if (nat !== 'ECONOMICA') {
      var e = esclusi[nat] || esclusi.GIROCONTO; e.n++;
      if (m.tipoMovimento === 'ENTRATA') e.entrate += imp; else e.uscite += imp;
      if (nat === 'PATRIMONIALE') e.voci.push({ data: d, tipo: m.tipoMovimento, importo: imp, note: m.note || '' });
      return;
    }
    if (!std) controlli.nonRiconosciute[descr] = (controlli.nonRiconosciute[descr] || 0) + 1;
    var cen = centroDi(m, std);
    if (cen === 'DA_ATTRIBUIRE') controlli.senzaGestione.push({ numero: m.numeroMovimento, data: d, importo: imp, note: m.note || '' });
    var r = riga(cen, m.tipoMovimento, chiave, descr); r.consuntivo += imp; r.n++;
  });
  // previsioni
  (previsioni || []).forEach(function (p) {
    if (!opz.conPrevisioni) return;
    var std = erCategoriaStd(p.categoria);
    var r = riga(p.centro || 'DA_ATTRIBUIRE', p.tipo, p.categoria, std ? std.descrizione : p.categoria);
    r.previsto += Number(p.importo) || 0; if (p.nota) r.note.push(p.nota);
  });
  // totali
  var ris = { anno: anno, al: al, blocchi: [], esclusi: esclusi, controlli: controlli, totale: { consuntivo: 0, previsto: 0, totale: 0, annoPrec: 0 } };
  Object.keys(blocchi).forEach(function (k) {
    var b = blocchi[k], out = { codice: b.codice, descrizione: b.descrizione, ENTRATA: [], USCITA: [], tot: {} };
    ['ENTRATA', 'USCITA'].forEach(function (t) {
      out[t] = Object.keys(b[t]).map(function (c) { var r = b[t][c]; r.totale = r.consuntivo + r.previsto; return r; })
        .filter(function (r) { return r.consuntivo || r.previsto || (opz.conAnnoPrec && r.annoPrec); })
        .sort(function (x, y) { return (y.totale || y.annoPrec) - (x.totale || x.annoPrec); });
      out.tot[t] = out[t].reduce(function (s, r) { return { consuntivo: s.consuntivo + r.consuntivo, previsto: s.previsto + r.previsto, totale: s.totale + r.totale, annoPrec: s.annoPrec + r.annoPrec }; }, { consuntivo: 0, previsto: 0, totale: 0, annoPrec: 0 });
    });
    out.risultato = {}; ['consuntivo', 'previsto', 'totale', 'annoPrec'].forEach(function (f) { out.risultato[f] = out.tot.ENTRATA[f] - out.tot.USCITA[f]; ris.totale[f] += out.risultato[f]; });
    if (k !== 'DA_ATTRIBUIRE' || out.tot.ENTRATA.consuntivo || out.tot.USCITA.consuntivo || out.tot.ENTRATA.previsto || out.tot.USCITA.previsto) ris.blocchi.push(out);
  });
  // situazione finanziaria
  ris.conti = (conti || []).filter(function (c) { return c.attivo !== false && c.tipo !== 'ALTRO'; }).map(function (c) {
    var inizio = (c.saldoInizialeEsercizio && c.saldoInizialeEsercizio[anno] != null) ? Number(c.saldoInizialeEsercizio[anno]) : null, fonte = 'dichiarato';
    if (inizio === null) {
      fonte = 'calcolato dagli anni precedenti'; inizio = 0;
      movimenti.forEach(function (m) { if (m && m.contoFinanziarioId === c.id && (m.stato === 'PAGATO' || m.stato === 'PARZIALE') && String(m.dataPagamento || m.dataDocumento).slice(0, 4) < String(anno)) inizio += (m.tipoMovimento === 'ENTRATA' ? 1 : -1) * (Number(m.importoEur) || 0); });
    }
    var en = 0, us = 0;
    movimenti.forEach(function (m) {
      if (!m || m.contoFinanziarioId !== c.id || (m.stato !== 'PAGATO' && m.stato !== 'PARZIALE')) return;
      var dp = m.dataPagamento || m.dataDocumento || '';
      if (dp.slice(0, 4) !== String(anno) || dp > al) return;
      if (m.tipoMovimento === 'ENTRATA') en += Number(m.importoEur) || 0; else us += Number(m.importoEur) || 0;
    });
    return { id: c.id, nome: c.nome, tipo: c.tipo, inizio: inizio, fonte: fonte, entrate: en, uscite: us, fine: inizio + en - us };
  });
  controlli.daDescrivere = 0; controlli.importoDaDescrivere = 0;
  movimenti.forEach(function (m) {
    if (!m || m.stato === 'ANNULLATO' || String(m.annoEsercizio) !== String(anno) || m.tipoMovimento !== 'USCITA' || m.descrizioneUtente) return;
    if (!erRigaCarta(m) || /^(GEROTTO|DISTRIBUTORE|AGIP|ZENA|VEGA|SG CARBURANTI|IMPOSTA DI BOLLO|WWW\.CSI|FEDERAZIONE)/i.test(String(m.note || '').trim())) return;
    controlli.daDescrivere++; controlli.importoDaDescrivere += Number(m.importoEur) || 0;
  });
  var visti = {}; controlli.numeriDoppi = [];
  movimenti.forEach(function (m) { if (!m || !m.numeroMovimento || String(m.annoEsercizio) !== String(anno)) return; if (visti[m.numeroMovimento]) controlli.numeriDoppi.push(m.numeroMovimento); visti[m.numeroMovimento] = 1; });
  ris.disponibilita = ris.conti.reduce(function (s, c) { return s + c.fine; }, 0);
  ris.anticipi = Object.keys(anticipi).map(function (k) { return anticipi[k]; });
  ris.debiti = ris.anticipi.reduce(function (s, p) { return s + p.residuo; }, 0);
  ris.disponibilitaNetta = ris.disponibilita - ris.debiti;
  return ris;
}

// Proposta di previsioni per il resto dell'anno: stessi mesi dell'anno precedente (da correggere a mano)
function ebProponiPrevisioni(movimenti, cfg, anno, al) {
  var meseDa = parseInt(String(al).slice(5, 7), 10) + 1; if (String(al).slice(8, 10) < '25') meseDa--; // mese in corso incluso se siamo all'inizio
  if (meseDa > 12) return [];
  var catCfg = (cfg && cfg.categorie) || [];
  function descrCat(cod) { var c = catCfg.find(function (x) { return x.codice === cod; }); return c ? c.descrizione : cod; }
  var acc = {};
  movimenti.forEach(function (m) {
    if (!m || m.stato === 'ANNULLATO' || !(m.stato === 'PAGATO' || (m.stato === 'DA_PAGARE' && m.anticipatoDa))) return;
    var d = m.dataDocumento || ''; if (d.slice(0, 4) !== String(anno - 1) || parseInt(d.slice(5, 7), 10) < meseDa) return;
    var std = erAffinaCategoria(m, erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), m.tipoMovimento));
    if (!std || erNatura(m, std) !== 'ECONOMICA') return;
    var cen = erCentroProposto(m, std, m.centroCostoCodice && ER_CENTRI.some(function (c) { return c.codice === m.centroCostoCodice; }) ? m.centroCostoCodice : erMappaCentro(m.centroCostoCodice, '')) || 'GENERALE';
    var k = cen + '|' + m.tipoMovimento + '|' + std.codice;
    acc[k] = acc[k] || { centro: cen, tipo: m.tipoMovimento, categoria: std.codice, importo: 0, n: 0 };
    acc[k].importo += Number(m.importoEur) || 0; acc[k].n++;
  });
  return Object.keys(acc).map(function (k) { var x = acc[k]; return { id: 'PRV' + Math.random().toString(36).slice(2, 8), centro: x.centro, tipo: x.tipo, categoria: x.categoria, importo: Math.round(x.importo * 100) / 100, nota: 'Proposta: stessi mesi del ' + (anno - 1) + ' (' + x.n + ' movimenti). Correggi se serve.' }; });
}

// ════════════════════════════════════════════════════════
// INTERFACCIA (admin › Economia › Bilancio per gestione)
// Dipende da economia-sistemazione.js (esCaricaTutto, esEsc, esEuro, esLog).
// Previsioni salvate in basket052441/economiaPrevisioni {v: JSON {"2026":[{id,centro,tipo,categoria,importo,nota}]}}
// ════════════════════════════════════════════════════════
function ebOggi() { return new Date().toISOString().slice(0, 10); }

function ebUIInit() {
  var a = new Date().getFullYear(), opt = '';
  for (var y = a + 1; y >= a - 4; y--) opt += '<option value="' + y + '"' + (y === EB.anno ? ' selected' : '') + '>' + y + '</option>';
  document.getElementById('eb-anno').innerHTML = opt;
  var al = document.getElementById('eb-al'); if (!al.value) al.value = ebOggi();
  if (!EB.caricato) document.getElementById('eco-gestioni-out').innerHTML = '<p class="es-p">Premi <b>Calcola</b>.</p>';
}

function ebGenera() {
  EB.anno = parseInt(document.getElementById('eb-anno').value, 10);
  var al = document.getElementById('eb-al').value || ebOggi();
  if (al.slice(0, 4) !== String(EB.anno)) al = al.slice(0, 4) > String(EB.anno) ? EB.anno + '-12-31' : EB.anno + '-01-01';
  document.getElementById('eb-al').value = al; EB.al = al;
  EB.conPrevisioni = document.getElementById('eb-prev').checked;
  var ap = document.getElementById('eb-annoprec'); EB.conAnnoPrec = !!(ap && ap.checked);
  document.getElementById('eco-gestioni-out').innerHTML = '<p class="es-p">Calcolo…</p>';
  esCaricaTutto(function (cfg, conti, mov) {
    EB.cfg = cfg; EB.conti = conti; EB.mov = mov;
    window._db.collection('basket052441').doc('economiaPrevisioni').get().then(function (d) {
      EB.prevTutte = (d.exists && d.data().v) ? JSON.parse(d.data().v) : {};
      EB.prev = EB.prevTutte[EB.anno] || [];
      EB.caricato = true; ebRicalcola();
    }).catch(function (e) { esLog('errore lettura previsioni: ' + e.message, 'err'); EB.prevTutte = {}; EB.prev = []; EB.caricato = true; ebRicalcola(); });
  });
}

function ebRicalcola() {
  EB.ultimo = ebCalcola(EB.mov, EB.cfg, EB.conti, EB.prev, { anno: EB.anno, al: EB.al, conPrevisioni: EB.conPrevisioni, conAnnoPrec: EB.conAnnoPrec });
  document.getElementById('eco-gestioni-out').innerHTML = ebHtml(EB.ultimo, false) + ebHtmlPrevisioni();
}

function ebDataIt(d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : ''; }

function ebHtml(r, stampa) {
  var e = esEuro, P = EB.conPrevisioni, h = '<div class="eb">';
  h += '<h3>Bilancio ' + r.anno + ' per gestione — consuntivo al ' + ebDataIt(r.al) + (P ? ' + previsto fino al 31/12' : '') + '</h3>';
  var AP = EB.conAnnoPrec; // v0.6: colonna anno precedente solo se richiesta (i dati dell'anno prima nell'app possono essere incompleti)
  function th() { return '<tr><th>Voce</th><th>Consuntivo</th>' + (P ? '<th>Previsto</th><th>Totale ' + r.anno + '</th>' : '') + (AP ? '<th>' + (r.anno - 1) + ' (dati app)</th>' : '') + '</tr>'; }
  function riga(x, cls) { return '<tr class="' + (cls || '') + '"><td>' + esEsc(x.descrizione) + (x.n ? ' <span class="eb-n">(' + x.n + ')</span>' : '') + '</td><td class="v">' + e(x.consuntivo) + '</td>' + (P ? '<td class="v">' + (x.previsto ? e(x.previsto) : '') + '</td><td class="v"><b>' + e(x.totale) + '</b></td>' : '') + (AP ? '<td class="v eb-prec">' + e(x.annoPrec) + '</td>' : '') + '</tr>'; }
  r.blocchi.forEach(function (b) {
    h += '<div class="eb-b"><h4>' + esEsc(b.descrizione) + '</h4><table class="eb-t"><thead>' + th() + '</thead><tbody>';
    h += '<tr class="eb-sez"><td colspan="5">Entrate</td></tr>'; b.ENTRATA.forEach(function (x) { h += riga(x); });
    h += riga({ descrizione: 'Totale entrate', consuntivo: b.tot.ENTRATA.consuntivo, previsto: b.tot.ENTRATA.previsto, totale: b.tot.ENTRATA.totale, annoPrec: b.tot.ENTRATA.annoPrec }, 'eb-tot');
    h += '<tr class="eb-sez"><td colspan="5">Uscite</td></tr>'; b.USCITA.forEach(function (x) { h += riga(x); });
    h += riga({ descrizione: 'Totale uscite', consuntivo: b.tot.USCITA.consuntivo, previsto: b.tot.USCITA.previsto, totale: b.tot.USCITA.totale, annoPrec: b.tot.USCITA.annoPrec }, 'eb-tot');
    h += riga({ descrizione: 'Risultato ' + b.descrizione, consuntivo: b.risultato.consuntivo, previsto: b.risultato.previsto, totale: b.risultato.totale, annoPrec: b.risultato.annoPrec }, 'eb-ris' + (b.risultato.totale < 0 ? ' neg' : ''));
    h += '</tbody></table></div>';
  });
  h += '<div class="eb-b"><h4>Risultato complessivo ASD</h4><table class="eb-t"><thead>' + th() + '</thead><tbody>';
  r.blocchi.forEach(function (b) { h += riga({ descrizione: b.descrizione, consuntivo: b.risultato.consuntivo, previsto: b.risultato.previsto, totale: b.risultato.totale, annoPrec: b.risultato.annoPrec }); });
  h += riga({ descrizione: 'RISULTATO ASD', consuntivo: r.totale.consuntivo, previsto: r.totale.previsto, totale: r.totale.totale, annoPrec: r.totale.annoPrec }, 'eb-ris' + (r.totale.totale < 0 ? ' neg' : ''));
  h += '</tbody></table></div>';
  // esclusi
  var X = r.esclusi;
  h += '<div class="eb-b"><h4>Movimenti esclusi dal risultato</h4><table class="eb-t"><tbody>';
  h += '<tr><td>Giroconti (ricariche Tasca, spostamenti tra conti) — ' + X.GIROCONTO.n + ' mov.</td><td class="v">usciti ' + e(X.GIROCONTO.uscite) + ' · entrati ' + e(X.GIROCONTO.entrate) + '</td></tr>';
  h += '<tr><td>Depositi cauzionali — ' + X.PATRIMONIALE.n + ' mov.</td><td class="v">versati ' + e(X.PATRIMONIALE.uscite) + ' · restituiti ' + e(X.PATRIMONIALE.entrate) + '</td></tr>';
  h += '<tr><td>Rimborsi di spese anticipate (non sono nuove spese) — ' + X.RIMBORSO.n + ' mov.</td><td class="v">' + e(X.RIMBORSO.uscite) + '</td></tr>';
  h += '</tbody></table></div>';
  // situazione finanziaria
  h += '<div class="eb-b"><h4>Situazione finanziaria al ' + ebDataIt(r.al) + '</h4><table class="eb-t"><thead><tr><th>Conto</th><th>Inizio anno</th><th>Entrate</th><th>Uscite</th><th>Saldo</th></tr></thead><tbody>';
  r.conti.forEach(function (c) {
    var ini = stampa ? e(c.inizio) : '<input type="number" step="0.01" class="eb-in" value="' + c.inizio.toFixed(2) + '" onchange="ebSalvaSaldoIniziale(\'' + c.id + '\',this.value)" title="Saldo al 1/1 (dall\'estratto)"><div class="eb-n">' + esEsc(c.fonte) + '</div>';
    h += '<tr><td>' + esEsc(c.nome) + '</td><td class="v">' + ini + '</td><td class="v">' + e(c.entrate) + '</td><td class="v">' + e(c.uscite) + '</td><td class="v"><b>' + e(c.fine) + '</b></td></tr>';
  });
  h += '<tr class="eb-tot"><td colspan="4">Disponibilità (BCC + Tasca + Cassa)</td><td class="v">' + e(r.disponibilita) + '</td></tr>';
  r.anticipi.forEach(function (p) { h += '<tr><td colspan="4">Da rimborsare a ' + esEsc(p.persona) + ' (anticipato ' + r.anno + ': ' + e(p.anticipatoAnno) + ', rimborsato: ' + e(p.rimborsatoAnno) + ')</td><td class="v">− ' + e(p.residuo) + '</td></tr>'; });
  h += '<tr class="eb-ris' + (r.disponibilitaNetta < 0 ? ' neg' : '') + '"><td colspan="4">Disponibilità netta</td><td class="v">' + e(r.disponibilitaNetta) + '</td></tr>';
  h += '</tbody></table></div>';
  // controlli
  var C = r.controlli, nr = Object.keys(C.nonRiconosciute);
  h += '<div class="eb-b"><h4>Controlli</h4><ul class="es-ul">';
  h += '<li>' + (C.senzaGestione.length ? '⚠️ ' + C.senzaGestione.length + ' movimenti senza gestione (vedi "Da attribuire"): usa Sistemazione' : '✅ Tutti i movimenti hanno la gestione') + '</li>';
  h += '<li>' + (nr.length ? '⚠️ Categorie non riconosciute: ' + nr.map(function (k) { return esEsc(k) + ' (' + C.nonRiconosciute[k] + ')'; }).join(', ') : '✅ Tutte le categorie riconosciute') + '</li>';
  if (C.daDescrivere) h += '<li>✏️ ' + C.daDescrivere + ' spese di carta senza scopo (' + esEuro(C.importoDaDescrivere) + ', es. Amazon): descrivile in "Correggi movimenti" per metterle nella voce giusta</li>';
  if (C.numeriDoppi.length) h += '<li>⚠️ ' + C.numeriDoppi.length + ' numeri movimento usati due volte (es. ' + esEsc(C.numeriDoppi.slice(0, 3).join(', ')) + '): i movimenti sono distinti, solo il numero è ripetuto</li>';
  h += '<li>Movimenti annullati nell\'anno (non contano): ' + C.annullati + ' — ' + e(C.importoAnnullato) + '</li>';
  r.conti.forEach(function (c) { if (c.fine < 0) h += '<li>⚠️ Saldo negativo su ' + esEsc(c.nome) + ': controlla il saldo iniziale o lancia Sistemazione (spese Tasca registrate sulla BCC?)</li>'; });
  h += '</ul></div>';
  h += '<p class="eb-n">Generato il ' + new Date().toLocaleString('it-IT') + ' — regole: le spese anticipate da una persona contano alla data della spesa; il rimborso non è una nuova spesa.</p></div>';
  return h;
}

// ── Previsioni (registrate a parte, mai movimenti) ──
function ebHtmlPrevisioni() {
  var cen = ER_CENTRI.map(function (c) { return [c.codice, c.descrizione]; });
  function sel(id, campo, val, opz) { return '<select onchange="ebPrevCampo(\'' + id + '\',\'' + campo + '\',this.value)">' + opz.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esEsc(o[1]) + '</option>'; }).join('') + '</select>'; }
  var h = '<div class="eb-b"><h4>Previsioni fino al 31/12/' + EB.anno + '</h4><p class="es-p">Entrate e spese che arriveranno ma non ci sono ancora (es. bollette di dicembre). Restano separate dai movimenti.</p>';
  EB.prev.forEach(function (p) {
    var cats = ER_CATEGORIE.filter(function (c) { return (!c.tipo || c.tipo === p.tipo) && !c.natura; }).map(function (c) { return [c.codice, c.descrizione]; });
    var std = erCategoriaStd(p.categoria), cenD = (ER_CENTRI.find(function (c) { return c.codice === p.centro; }) || {}).descrizione || p.centro;
    h += '<div class="eb-prev">' +
      '<div class="eb-prev-tit">' + (p.tipo === 'ENTRATA' ? '➕ Entrata' : '➖ Uscita') + ' · <b>' + esEsc(std ? std.descrizione : p.categoria) + '</b> · ' + esEsc(cenD) + ' · <b>' + esEuro(p.importo) + '</b></div>' +
      '<div class="eb-prev-riga">' + sel(p.id, 'centro', p.centro, cen) + sel(p.id, 'tipo', p.tipo, [['ENTRATA', 'Entrata'], ['USCITA', 'Uscita']]) + sel(p.id, 'categoria', p.categoria, cats) + '</div>' +
      '<div class="eb-prev-riga"><input type="number" step="0.01" class="eb-in" value="' + (Number(p.importo) || 0).toFixed(2) + '" onchange="ebPrevCampo(\'' + p.id + '\',\'importo\',this.value)"> ' +
      '<input type="text" class="eb-prev-nota" value="' + esEsc(p.nota || '') + '" onchange="ebPrevCampo(\'' + p.id + '\',\'nota\',this.value)"></div>' +
      '<button type="button" onclick="ebPrevElimina(\'' + p.id + '\')">🗑️ Togli questa previsione</button></div>';
  });
  h += '<p><button type="button" onclick="ebPrevAggiungi()">➕ Aggiungi</button> <button type="button" onclick="ebPrevProponi()">💡 Proponi dagli stessi mesi del ' + (EB.anno - 1) + '</button> <button type="button" class="es-btn" onclick="ebPrevSalva()">💾 Salva previsioni</button></p></div>';
  return h;
}
function ebPrevCampo(id, campo, v) {
  var p = EB.prev.find(function (x) { return x.id === id; }); if (!p) return;
  p[campo] = campo === 'importo' ? (parseFloat(String(v).replace(',', '.')) || 0) : v;
  if (campo === 'tipo') { var c = ER_CATEGORIE.find(function (x) { return (!x.tipo || x.tipo === v) && !x.natura && x.codice === p.categoria; }) || ER_CATEGORIE.find(function (x) { return x.tipo === v && !x.natura; }); p.categoria = c ? c.codice : ''; }
  EB.modPrev = true; ebRicalcola();
}
function ebPrevAggiungi() { EB.prev.push({ id: 'PRV' + Date.now().toString(36), centro: 'PALESTRA', tipo: 'USCITA', categoria: 'UTENZE', importo: 0, nota: '' }); EB.modPrev = true; ebRicalcola(); }
function ebPrevElimina(id) { EB.prev = EB.prev.filter(function (x) { return x.id !== id; }); EB.modPrev = true; ebRicalcola(); }
function ebPrevProponi() {
  var oggi = ebOggi(), rif = EB.al < oggi ? EB.al : oggi; // con il consuntivo al 31/12 si propone comunque dai mesi non ancora passati
  if (rif.slice(0, 4) !== String(EB.anno)) rif = EB.anno + '-01-01';
  var nuove = ebProponiPrevisioni(EB.mov, EB.cfg, EB.anno, rif);
  if (!nuove.length) { alert('Nessun movimento negli stessi mesi del ' + (EB.anno - 1) + '.'); return; }
  if (EB.prev.length && !confirm('Aggiungo ' + nuove.length + ' righe proposte a quelle che ci sono già?')) return;
  EB.prev = EB.prev.concat(nuove); EB.modPrev = true; ebRicalcola();
}
function ebPrevSalva() {
  EB.prevTutte = EB.prevTutte || {}; EB.prevTutte[EB.anno] = EB.prev;
  window._db.collection('basket052441').doc('economiaPrevisioni').set({ v: JSON.stringify(EB.prevTutte) })
    .then(function () { EB.modPrev = false; esLog('previsioni ' + EB.anno + ' salvate (' + EB.prev.length + ')', 'ok'); alert('Previsioni salvate.'); })
    .catch(function (e) { esLog('errore salvataggio previsioni: ' + e.message, 'err'); alert('Errore: ' + e.message); });
}
function ebSalvaSaldoIniziale(idConto, v) {
  var n = parseFloat(String(v).replace(',', '.')); if (isNaN(n)) return;
  var c = EB.conti.find(function (x) { return x.id === idConto; }); if (!c) return;
  c.saldoInizialeEsercizio = c.saldoInizialeEsercizio || {}; c.saldoInizialeEsercizio[EB.anno] = n;
  window._db.collection('basket052441').doc('economiaConti').set({ v: JSON.stringify(EB.conti) })
    .then(function () { esLog('saldo iniziale ' + EB.anno + ' di ' + c.nome + ' = ' + n, 'ok'); ebRicalcola(); })
    .catch(function (e) { esLog('errore saldo iniziale: ' + e.message, 'err'); alert('Errore: ' + e.message); });
}

var EB_CSS_STAMPA = 'body{font-family:Arial,sans-serif;font-size:14px;color:#000;margin:12mm}h3{font-size:20px;margin:0 0 10px}h4{font-size:17px;margin:16px 0 6px;border-bottom:2px solid #333}' +
  'table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #ccc;text-align:left}th{font-size:13px;background:#eee}.v{text-align:right;white-space:nowrap}' +
  '.eb-sez td{font-weight:bold;background:#f6f6f6}.eb-tot td{font-weight:bold;border-top:1.5px solid #333}.eb-ris td{font-weight:bold;font-size:15px;background:#e8f4e8}.eb-ris.neg td{background:#fbe6e6}' +
  '.eb-n,.eb-prec{color:#555;font-size:12px}.eb-b{page-break-inside:avoid}ul{padding-left:18px}@page{size:A4 portrait;margin:10mm}';

function ebStampa() {
  if (!EB.ultimo) { alert('Premi prima Calcola.'); return; }
  var tit = 'Bilancio ' + EB.anno + ' per gestione';
  var html = '<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>' + tit + '</title><style>' + EB_CSS_STAMPA + '</style></head><body>' +
    (typeof _LOGO_B64 !== 'undefined' ? '<img src="' + _LOGO_B64 + '" style="height:60px;float:right">' : '') + '<div style="font-size:16px;font-weight:bold">ASD Basket Campodarsego</div>' + ebHtml(EB.ultimo, true) + '</body></html>';
  if (typeof _apriStampa === 'function') _apriStampa(html, tit); else { var w = window.open(''); w.document.write(html); w.document.close(); }
}

function ebCSV() {
  var r = EB.ultimo; if (!r) { alert('Premi prima Calcola.'); return; }
  function n(x) { return (Number(x) || 0).toFixed(2).replace('.', ','); }
  var L = ['Gestione;Tipo;Voce;Consuntivo al ' + r.al + ';Previsto;Totale ' + r.anno + ';' + (r.anno - 1)];
  r.blocchi.forEach(function (b) { ['ENTRATA', 'USCITA'].forEach(function (t) { b[t].forEach(function (x) { L.push([b.descrizione, t, x.descrizione, n(x.consuntivo), n(x.previsto), n(x.totale), n(x.annoPrec)].join(';')); }); }); L.push([b.descrizione, 'RISULTATO', '', n(b.risultato.consuntivo), n(b.risultato.previsto), n(b.risultato.totale), n(b.risultato.annoPrec)].join(';')); });
  L.push(['ASD', 'RISULTATO', '', n(r.totale.consuntivo), n(r.totale.previsto), n(r.totale.totale), n(r.totale.annoPrec)].join(';'));
  var blob = new Blob(['﻿' + L.join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'Bilancio_' + r.anno + '_per_gestione.csv'; document.body.appendChild(a); a.click(); a.remove();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { ebCalcola: ebCalcola, ebProponiPrevisioni: ebProponiPrevisioni };
