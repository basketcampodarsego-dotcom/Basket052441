// ════════════════════════════════════════════════════════
// FILE: economia-correzioni.js — ASD Basket Campodarsego
// VERSIONE: v0.5 · 01/12/2026 12:35 · BK
// v0.5: data modificabile su ogni movimento; "Esporta CSV" dell'elenco filtrato (con lo scopo).
// v0.4: "Annulla i selezionati" (annullamento in blocco, con un motivo).
// v0.3: pulsante "Annulla questa spesa" su ogni movimento (con motivo, ripristinabile prima del salvataggio).
// v0.2: elenco a schede una sotto l'altra (leggibile da telefono): data/importo, descrizione banca, scopo, categoria, gestione.
// CORREGGI MOVIMENTI (admin › Economia › ✏️ Correggi movimenti) — richiesta Alberto 30/11 e 01/12/2026:
// la descrizione della banca/carta ("AMAZON* DU81T6Z15") non dice a cosa e' servita la spesa.
//   - SCOPO: testo di Alberto (campo descrizioneUtente), la descrizione della banca resta intatta in note.
//   - Scrivendo lo scopo l'app propone la categoria (tapo -> Migliorie e sicurezza, robot -> Attrezzature
//     di pulizia, benzina -> Carburante...) e la gestione; si puo' sempre cambiare.
//   - Elenco filtrabile (testo, categoria, gestione, conto, date, entrate/uscite, "da descrivere")
//     con modifica riga per riga e modifica MULTIPLA di categoria e gestione sui selezionati.
//   - Ogni modifica salvata aggiunge correzioni[] con i valori di prima.
// Dipende da: economia-regole.js, economia-sistemazione.js (esCaricaTutto, esEsc, esEuro, esLog, esUtente,
// esScriviMovimenti).
// ════════════════════════════════════════════════════════

var EC = { mov: [], cfg: null, conti: [], mod: {}, sel: {}, toccataCat: {}, caricato: false, vista: [] };

function ecUIInit() {
  var a = new Date().getFullYear(), opt = '';
  for (var y = a + 1; y >= a - 3; y--) opt += '<option value="' + y + '"' + (y === a ? ' selected' : '') + '>' + y + '</option>';
  var s = document.getElementById('ec-anno'); if (s && !s.innerHTML) s.innerHTML = opt;
  if (!EC.caricato) document.getElementById('ec-out').innerHTML = '<p class="es-p">Premi <b>Carica</b>.</p>';
}

function ecCarica() {
  if (Object.keys(EC.mod).length && !confirm('Ci sono modifiche non salvate: le perdo?')) return;
  document.getElementById('ec-out').innerHTML = '<p class="es-p">Caricamento…</p>';
  esCaricaTutto(function (cfg, conti, mov) {
    EC.cfg = cfg; EC.conti = conti; EC.mov = mov; EC.mod = {}; EC.sel = {}; EC.toccataCat = {}; EC.caricato = true;
    ecPopolaFiltri(); ecFiltra();
  });
}

function ecCategorie(tipo) {
  return ((EC.cfg && EC.cfg.categorie) || []).filter(function (c) { return c.attivo !== false && (!tipo || !c.tipo || c.tipo === tipo); })
    .sort(function (a, b) { return String(a.descrizione).localeCompare(String(b.descrizione), 'it'); });
}
function ecCentri() { return ((EC.cfg && EC.cfg.centriCosto) || []).filter(function (c) { return c.attivo !== false; }); }
function ecNomeConto(id) { var c = EC.conti.find(function (x) { return x.id === id; }); return c ? c.nome : (id ? id : 'pagamento esterno'); }
function ecDescrCat(cod) { var c = ((EC.cfg && EC.cfg.categorie) || []).find(function (x) { return x.codice === cod; }); return c ? c.descrizione : (cod || '— nessuna —'); }

function ecPopolaFiltri() {
  var o = '<option value="">Tutte</option><option value="__GEN">Da verificare (manutenzione, altro, senza)</option>';
  ecCategorie().forEach(function (c) { o += '<option value="' + esEsc(c.codice) + '">' + esEsc(c.descrizione) + '</option>'; });
  document.getElementById('ec-f-cat').innerHTML = o;
  var g = '<option value="">Tutte</option><option value="__NO">Senza gestione</option>';
  ecCentri().forEach(function (c) { g += '<option value="' + esEsc(c.codice) + '">' + esEsc(c.descrizione) + '</option>'; });
  document.getElementById('ec-f-cen').innerHTML = g;
  var k = '<option value="">Tutti</option><option value="__EST">Pagamento esterno</option>';
  EC.conti.filter(function (c) { return c.attivo !== false; }).forEach(function (c) { k += '<option value="' + esEsc(c.id) + '">' + esEsc(c.nome) + '</option>'; });
  document.getElementById('ec-f-conto').innerHTML = k;
  // selezioni per la modifica multipla
  var mc = '<option value="">— categoria —</option>'; ecCategorie().forEach(function (c) { mc += '<option value="' + esEsc(c.codice) + '">' + esEsc(c.descrizione) + '</option>'; });
  document.getElementById('ec-m-cat').innerHTML = mc;
  var mg = '<option value="">— gestione —</option>'; ecCentri().forEach(function (c) { mg += '<option value="' + esEsc(c.codice) + '">' + esEsc(c.descrizione) + '</option>'; });
  document.getElementById('ec-m-cen').innerHTML = mg;
}

// Spesa poco chiara: uscita senza scopo, riga di carta di un negozio generico (Amazon, Eurobrico, Prix...)
// oppure categoria generica (manutenzione, altro, nessuna). Carburante, CSI, FIP, bollo, commissioni sono gia' chiari.
function ecDaSistemare(m) {
  if (m.tipoMovimento !== 'USCITA' || m.descrizioneUtente) return false;
  var n = String(m.note || '').trim();
  if (/^(GEROTTO|DISTRIBUTORE|AGIP|ZENA|VEGA|SG CARBURANTI|Q8|ENI|IP |TAMOIL|IMPOSTA DI BOLLO|WWW\.CSI|FEDERAZIONE|SPECIAL OLYMPICS|WORLDPAY PAGOPA)/i.test(n)) return false;
  if (/^(Commissioni|Imposte e tasse|Imposta di bollo|Interessi|Bonifico a vs favore)/i.test(n)) return false;
  var st = erMappaCategoria(m.categoriaCodice, ecDescrCat(m.categoriaCodice), m.tipoMovimento);
  if (st && st.natura) return false;
  if (!m.categoriaCodice || !st) return true;
  if (!erRigaCarta(m)) return false; // descrizione scritta a mano o bonifico con causale: gia' leggibile
  return /^(MANUT|ALTRO|PUL)$/.test(st.codice) || /AMAZON|EUROBRICO|PRIX|VERY|DECATHLON|LEROY|BRICO|IKEA|ELECO|MEDIAWORLD|UNIEURO|S\.GIORGIO/i.test(n);
}
function ecVal(id) { var e = document.getElementById(id); return e ? e.value : ''; }
function ecCorrente(m) { return EC.mod[m.id] ? EC.mod[m.id].nuovo : m; }

function ecFiltra() {
  if (!EC.caricato) return;
  var anno = parseInt(ecVal('ec-anno'), 10), txt = erNorm(ecVal('ec-f-testo')), cat = ecVal('ec-f-cat'), cen = ecVal('ec-f-cen'), conto = ecVal('ec-f-conto');
  var da = ecVal('ec-f-da'), a = ecVal('ec-f-a'), tipo = ecVal('ec-f-tipo'), soloDesc = document.getElementById('ec-f-desc').checked;
  EC.vista = EC.mov.filter(function (m0) {
    var m = ecCorrente(m0);
    if (m.annoEsercizio !== anno || (m0.stato === 'ANNULLATO')) return false;
    if (tipo && m.tipoMovimento !== tipo) return false;
    if (da && (m.dataDocumento || '') < da) return false;
    if (a && (m.dataDocumento || '') > a) return false;
    if (conto === '__EST') { if (m.contoFinanziarioId || !m.anticipatoDa) return false; } else if (conto && m.contoFinanziarioId !== conto) return false;
    if (cen === '__NO') { if (m.centroCostoCodice) return false; } else if (cen && m.centroCostoCodice !== cen) return false;
    if (cat === '__GEN') { var st = erMappaCategoria(m.categoriaCodice, ecDescrCat(m.categoriaCodice), m.tipoMovimento); if (m.categoriaCodice && st && !/^(MANUT|ALTRO)$/.test(st.codice)) return false; }
    else if (cat && m.categoriaCodice !== cat) return false;
    if (soloDesc && !ecDaSistemare(m0)) return false;
    if (txt && erNorm([m.numeroMovimento, m.note, m.descrizioneUtente, ecDescrCat(m.categoriaCodice), String(m.importoEur)].join(' ')).indexOf(txt) < 0) return false;
    return true;
  }).sort(function (x, y) { return (x.dataDocumento || '') < (y.dataDocumento || '') ? 1 : -1; });
  ecRender();
}

function ecRender() {
  var tot = 0, h = '';
  var nMod = Object.keys(EC.mod).length, nSel = Object.keys(EC.sel).filter(function (k) { return EC.sel[k]; }).length;
  document.getElementById('ec-stato').textContent = EC.vista.length + ' movimenti · ' + nSel + ' selezionati · ' + nMod + ' modifiche da salvare';
  document.getElementById('ec-btn-salva').disabled = !nMod;
  h += '<div class="ec-tutti"><label><input type="checkbox" onchange="ecSelTutti(this.checked)"> seleziona tutti quelli in elenco</label></div>';
  EC.vista.forEach(function (m0) {
    var m = ecCorrente(m0), id = m0.id, mod = !!EC.mod[id];
    tot += (m.tipoMovimento === 'ENTRATA' ? 1 : -1) * (Number(m.importoEur) || 0);
    var oc = '<option value="">— categoria: nessuna —</option>';
    var cats = ecCategorie(m.tipoMovimento);
    if (m.categoriaCodice && !cats.some(function (c) { return c.codice === m.categoriaCodice; })) oc += '<option value="' + esEsc(m.categoriaCodice) + '" selected>' + esEsc(ecDescrCat(m.categoriaCodice)) + '</option>';
    cats.forEach(function (c) { oc += '<option value="' + esEsc(c.codice) + '"' + (c.codice === m.categoriaCodice ? ' selected' : '') + '>' + esEsc(c.descrizione) + '</option>'; });
    var og = '<option value="">— gestione: nessuna —</option>';
    ecCentri().forEach(function (c) { og += '<option value="' + esEsc(c.codice) + '"' + (c.codice === m.centroCostoCodice ? ' selected' : '') + '>' + esEsc(c.descrizione) + '</option>'; });
    h += '<div class="ec-card' + (mod ? ' ec-mod' : '') + '">' +
      '<div class="ec-riga1"><input type="checkbox"' + (EC.sel[id] ? ' checked' : '') + ' onchange="EC.sel[\'' + id + '\']=this.checked;ecRender()"> ' +
      '<b>' + esEsc((m.dataDocumento || '').split('-').reverse().join('/')) + '</b> · <b>' + (m.tipoMovimento === 'ENTRATA' ? '+' : '−') + esEuro(m.importoEur) + '</b> · <span class="es-n">' + esEsc(ecNomeConto(m.contoFinanziarioId)) + (m.anticipatoDa ? ' · da rimborsare' : '') + ' · ' + esEsc(m.numeroMovimento || '') + '</span></div>' +
      '<div class="es-nota ec-banca">' + esEsc(m.note || '') + '</div>' +
      '<div class="ec-data">Data: <input type="date" value="' + esEsc(m.dataDocumento || '') + '" onchange="ecData(\'' + id + '\',this.value)"></div>' +
      '<input type="text" class="ec-scopo" placeholder="Scopo: a cosa è servita (es. Tapo T110 sensori porta)" value="' + esEsc(m.descrizioneUtente || '') + '" onchange="ecScopo(\'' + id + '\',this.value)">' +
      '<select class="ec-sel" onchange="ecCampo(\'' + id + '\',\'categoriaCodice\',this.value,true)">' + oc + '</select>' +
      '<select class="ec-sel" onchange="ecCampo(\'' + id + '\',\'centroCostoCodice\',this.value)">' + og + '</select>' +
      (m.stato === 'ANNULLATO' ? '<div class="ec-ann">ANNULLATO (al salvataggio): ' + esEsc(m.motivoAnnullamento || '') + ' <button type="button" onclick="ecRipristina(\'' + id + '\')">↩️ Ripristina</button></div>'
        : '<button type="button" class="ec-btn-ann" onclick="ecAnnulla(\'' + id + '\')">🗑️ Annulla questa spesa</button>') + '</div>';
  });
  h += '<p class="es-p">Saldo dei movimenti in elenco: <b>' + esEuro(tot) + '</b></p>';
  document.getElementById('ec-out').innerHTML = h;
}

function ecModifica(id) {
  if (!EC.mod[id]) { var o = EC.mov.find(function (x) { return x.id === id; }); EC.mod[id] = { prima: {}, nuovo: JSON.parse(JSON.stringify(o)) }; }
  return EC.mod[id];
}
function ecSet(id, campo, v) {
  var r = ecModifica(id), o = EC.mov.find(function (x) { return x.id === id; });
  if (!(campo in r.prima)) r.prima[campo] = o[campo] === undefined ? null : o[campo];
  r.nuovo[campo] = v;
  // nessuna differenza rimasta -> non e' piu' una modifica
  if (Object.keys(r.prima).every(function (k) { return (r.prima[k] || null) === (r.nuovo[k] || null); })) delete EC.mod[id];
}
function ecCampo(id, campo, v, manuale) {
  ecSet(id, campo, v || null);
  if (campo === 'categoriaCodice') {
    if (manuale) EC.toccataCat[id] = true;
    var m = ecCorrente(EC.mov.find(function (x) { return x.id === id; }));
    var std = erMappaCategoria(v, ecDescrCat(v), m.tipoMovimento);
    var cen = std ? erCentroProposto(m, std, null) : null;
    if (cen && ecCentri().some(function (c) { return c.codice === cen; }) && (std.centroFisso || !m.centroCostoCodice)) ecSet(id, 'centroCostoCodice', cen);
  }
  ecRender();
}
// Lo scopo propone la categoria (se non l'hai gia' scelta a mano in questa sessione)
function ecScopo(id, v) {
  ecSet(id, 'descrizioneUtente', String(v || '').trim() || null);
  var m = ecCorrente(EC.mov.find(function (x) { return x.id === id; }));
  if (!EC.toccataCat[id]) {
    var std = erCategoriaDaTesto(v, m.tipoMovimento);
    if (std) {
      var cod = (ecCategorie(m.tipoMovimento).find(function (c) { var s = erMappaCategoria(c.codice, c.descrizione, m.tipoMovimento); return s && s.codice === std.codice; }) || {}).codice;
      if (cod && cod !== m.categoriaCodice) { ecCampo(id, 'categoriaCodice', cod, false); return; }
    }
  }
  ecRender();
}
// Annulla un movimento dall'elenco (resta registrato come ANNULLATO, mai cancellato); vale al salvataggio
function ecAnnulla(id) {
  var mot = prompt('Motivo dell\'annullamento (es. doppione, mai pagata):', 'doppione');
  if (mot === null) return;
  ecSet(id, 'stato', 'ANNULLATO');
  ecSet(id, 'motivoAnnullamento', (mot || 'annullato') + ' — Correggi movimenti');
  ecSet(id, 'dataAnnullamento', new Date().toISOString().slice(0, 10));
  ecRender();
}
// Annulla in blocco i movimenti selezionati (un solo motivo per tutti); vale al salvataggio
function ecAnnullaSelezionati() {
  var ids = Object.keys(EC.sel).filter(function (k) { return EC.sel[k]; });
  if (!ids.length) { alert('Seleziona prima i movimenti da annullare.'); return; }
  var tot = ids.reduce(function (t, id) { var m = ecCorrente(EC.mov.find(function (x) { return x.id === id; })); return t + (Number(m.importoEur) || 0); }, 0);
  var mot = prompt('Annullo ' + ids.length + ' movimenti (' + esEuro(tot) + '). Motivo:', 'doppione');
  if (mot === null) return;
  ids.forEach(function (id) {
    ecSet(id, 'stato', 'ANNULLATO'); ecSet(id, 'motivoAnnullamento', (mot || 'annullato') + ' — Correggi movimenti');
    ecSet(id, 'dataAnnullamento', new Date().toISOString().slice(0, 10)); EC.sel[id] = false;
  });
  ecRender();
}
function ecRipristina(id) {
  var r = EC.mod[id]; if (!r) return;
  ['stato', 'motivoAnnullamento', 'dataAnnullamento'].forEach(function (k) { if (k in r.prima) ecSet(id, k, r.prima[k]); });
  ecRender();
}
// Cambio data: se il movimento era pagato lo stesso giorno, sposta anche la data di pagamento; l'anno segue la data
function ecData(id, v) {
  if (!/^\d{4}-\d\d-\d\d$/.test(v)) return;
  var m = ecCorrente(EC.mov.find(function (x) { return x.id === id; }));
  if (m.dataPagamento && m.dataPagamento === m.dataDocumento) ecSet(id, 'dataPagamento', v);
  ecSet(id, 'dataDocumento', v);
  var a = parseInt(v.slice(0, 4), 10); if (a !== m.annoEsercizio) ecSet(id, 'annoEsercizio', a);
  ecRender();
}
// Esporta in CSV l'elenco filtrato (con lo scopo)
function ecCSV() {
  if (!EC.vista.length) { alert('Nessun movimento in elenco.'); return; }
  function c(v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  var L = ['Data;Numero;Tipo;Importo;Conto;Stato;Categoria;Gestione;Descrizione banca;Scopo;Da rimborsare'];
  EC.vista.forEach(function (m0) {
    var m = ecCorrente(m0), cen = ecCentri().find(function (x) { return x.codice === m.centroCostoCodice; });
    L.push([m.dataDocumento, m.numeroMovimento, m.tipoMovimento === 'ENTRATA' ? 'Entrata' : 'Uscita', (Number(m.importoEur) || 0).toFixed(2).replace('.', ','),
      ecNomeConto(m.contoFinanziarioId), m.stato, ecDescrCat(m.categoriaCodice), cen ? cen.descrizione : (m.centroCostoCodice || ''), m.note, m.descrizioneUtente, m.anticipatoDa && m.stato === 'DA_PAGARE' ? 'si' : ''].map(c).join(';'));
  });
  var blob = new Blob(['\ufeff' + L.join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'movimenti_filtrati_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove(); esLog('esportati ' + EC.vista.length + ' movimenti (Correggi)', 'ok');
}
function ecSelTutti(v) { EC.vista.forEach(function (m) { EC.sel[m.id] = v; }); ecRender(); }
function ecApplicaMultipla() {
  var cat = ecVal('ec-m-cat'), cen = ecVal('ec-m-cen'), ids = Object.keys(EC.sel).filter(function (k) { return EC.sel[k]; });
  if (!ids.length) { alert('Seleziona prima i movimenti.'); return; }
  if (!cat && !cen) { alert('Scegli la categoria e/o la gestione da dare ai selezionati.'); return; }
  ids.forEach(function (id) { if (cat) { EC.toccataCat[id] = true; ecSet(id, 'categoriaCodice', cat); } if (cen) ecSet(id, 'centroCostoCodice', cen); });
  if (cat && !cen) ids.forEach(function (id) { ecCampo(id, 'categoriaCodice', cat, true); });
  ecRender();
}
function ecSalva() {
  var ids = Object.keys(EC.mod); if (!ids.length) return;
  var adesso = new Date().toISOString(), utente = esUtente();
  var lista = ids.map(function (id) {
    var r = EC.mod[id], m = r.nuovo;
    m.correzioni = (m.correzioni || []).concat([{ il: adesso, sessione: 'MANUALE', regole: ['correzione manuale'], prima: r.prima }]);
    m.updatedAt = adesso; m.updatedBy = utente;
    return m;
  });
  esScriviMovimenti(lista).then(function () {
    lista.forEach(function (m) { var i = EC.mov.findIndex(function (x) { return x.id === m.id; }); if (i >= 0) EC.mov[i] = m; });
    EC.mod = {}; esLog(lista.length + ' movimenti corretti a mano', 'ok'); ecFiltra(); alert('Salvati ' + lista.length + ' movimenti.');
  }).catch(function (e) { esLog('errore salvataggio correzioni: ' + e.message, 'err'); alert('Errore: ' + e.message); });
}

if (typeof module !== 'undefined' && module.exports) module.exports = {};
