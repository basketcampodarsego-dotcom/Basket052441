// ════════════════════════════════════════════════════════
// FILE: economia-app.js — ASD Basket Campodarsego
// VERSIONE: v0.1 · 01/12/2026 17:30 · BK
// v0.4: (BK_ListaModifiche 22, 25, 49-53, 58) MODALITA' PROVA (menu ☰: niente viene scritto nel database);
//   ESTRATTI PDF BCC/Tasca e CSV Tasca caricati da Registra, con scopo scrivibile riga per riga, gia' presenti
//   abbinati da soli; NOTE DEL DITTAFONO (spese/incassi da elaborare) in Da sistemare; PAGAMENTI ATLETI non
//   collegati in Da sistemare (si allinea nel gestionale con un tocco); RICEVUTA PDF + invio dopo un'entrata;
//   GIROCONTO BCC -> Tasca (ricarica carta) con i due lati; RELAZIONE ANNUALE (Conti); ascolto fino a 15 s di silenzio.
// v0.3: saldi a OGGI (la v0.2 contava BCC fino al 31/12: 14.044,03 invece di 13.931,03). La cassa aggiunge gli incassi
//   gia' registrati con data futura; per BCC/Tasca i movimenti con data futura sono segnalati e si toccano per vederli.
// v0.2: saldi di oggi = tutti i movimenti pagati dell'anno (anche con data successiva a oggi, es. Max Music 300 del 02/12 gia' in cassa).
// v0.1: creazione (Alberto 01/12/2026: "troppe strade, troppi giri, pulsanti troppo stretti").
//   UNA sola app per la parte economica, fatta per il telefono, 4 schede in basso:
//   ➕ Registra (detta/scrivi, tutto precompilato) · 📥 Da sistemare (cose da fare con
//   Conferma/Modifica/Annulla) · 📋 Movimenti (un solo elenco, tocchi e modifichi tutto) ·
//   📊 Conti e bilancio (saldi, bilancio per gestione: tocchi una voce e vedi i movimenti).
//   Dati: movimenti in memoria sul telefono (stessa memoria del Dittafono: bk-cache/movimenti-v1)
//   + ascolto delle sole modifiche: filtri, ricerche e bilancio non consumano letture Firebase.
//   Ogni modifica: campo correzioni[] (prima/dopo) + avviso con "Annulla" per qualche secondo.
//   Usa: economia-core-DRAFT.js (numero, validazione), spese-rapide-voce.js (srInterpreta),
//   economia-regole.js (categorie/gestioni), economia-bilancio.js (ebCalcola, stampa, CSV),
//   documenti-pdf.js (modulo rimborso, tramite piccoli adattatori SR/sr*).
// ════════════════════════════════════════════════════════

var EA_BUILD = 'v0.4 · 01/12/2026 22:45';
var _fbConfig = {apiKey:"AIzaSyAFnQMyoIYei-9naUbY_GSLNvYNXFJBkZY",authDomain:"basket052441.firebaseapp.com",projectId:"basket052441",storageBucket:"basket052441.appspot.com",messagingSenderId:"708269881035",appId:"1:708269881035:web:62a9d32bad5de2c68d0d4e"};
var _db = null;
var EA = {
  utente: '', cfg: null, conti: [], diz: { parole: {} }, prevTutte: {}, mov: {}, cache: null, pronto: false,
  anno: new Date().getFullYear(), tab: 'registra', r: null, sheetId: null, sheetMod: null, drill: null,
  bil: { conPrev: true, aperti: {} }, pagMov: 60, log: [], undoTimer: null, unsub: null
};
var EA_CENTRI = { PALESTRA: '🏟️ Palestra', SPORT: '🏀 Sport', GENERALE: '🏛️ Generale' };
var EA_MEZZI = {
  BONIFICO: { l: '🏦 BCC', b: 'BCC' }, CARTA_TASCA: { l: '💳 Tasca', b: 'Carta Tasca' }, CONTANTI_CASSA: { l: '💶 Cassa', b: 'Cassa ASD' },
  CARTA_PERSONALE: { l: '👤 PostePay mia', b: 'PostePay (da rimborsare)' }, CONTANTI_PERSONALI: { l: '👤 Contanti miei', b: 'Contanti miei (da rimborsare)' }
};
var EA_MESI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

// ── utilità ──
function $(id) { return document.getElementById(id); }
function eaEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function eaR2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function eaEuro(n) { return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }
function eaISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function eaOggi() { return eaISO(new Date()); }
function eaDataIt(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
function eaDataBreve(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return parseInt(p[2], 10) + ' ' + EA_MESI[parseInt(p[1], 10) - 1]; }
function eaImp(s) {
  s = String(s == null ? '' : s).trim().replace(/€/g, '').replace(/\s/g, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
  var v = parseFloat(s.replace(',', '.'));
  return isNaN(v) ? null : eaR2(v);
}
function eaImpCampo(v) { return v == null ? '' : Number(v).toFixed(2).replace('.', ','); }
function eaLog(msg, tipo) {
  EA.log.unshift('[' + new Date().toTimeString().slice(0, 8) + '] ' + (tipo === 'err' ? '❌ ' : '') + msg);
  if (EA.log.length > 200) EA.log.length = 200;
  if (tipo === 'err') console.error('[economia] ' + msg); else console.log('[economia] ' + msg);
}
window.addEventListener('error', function (e) { eaLog('Errore: ' + (e.error && e.error.message || e.message), 'err'); });
function eaCol() { return _db.collection('basket052441'); }
function eaColMov() { return eaCol().doc('economia').collection('movimenti'); }
function eaJson(snap, vuoto, nome) {
  if (!snap.exists || !snap.data().v) return vuoto;
  try { return JSON.parse(snap.data().v); } catch (ex) { throw new Error(nome + ' illeggibile: non procedo per non sovrascrivere dati.'); }
}
function eaFiltri() { try { return JSON.parse(localStorage.getItem('ea_filtri') || '{}'); } catch (e) { return {}; } }
function eaSalvaFiltri(f) { try { localStorage.setItem('ea_filtri', JSON.stringify(f)); } catch (e) { } }

// ── avviso in basso con "Annulla" ──
function eaToast(msg, undoFn, ms) {
  var t = $('toast');
  clearTimeout(EA.undoTimer);
  t.innerHTML = '<span>' + msg + '</span>' + (undoFn ? '<button id="toast-undo">Annulla</button>' : '');
  t.className = 'toast on';
  if (undoFn) $('toast-undo').onclick = function () { t.className = 'toast'; clearTimeout(EA.undoTimer); undoFn(); };
  EA.undoTimer = setTimeout(function () { t.className = 'toast'; }, ms || (undoFn ? 7000 : 3000));
}

// ════════ AVVIO ════════
function eaAvvia() {
  $('build').textContent = EA_BUILD;
  try {
    if (!firebase.apps.length) firebase.initializeApp(_fbConfig);
    _db = firebase.firestore();
    firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () { });
    firebase.auth().onAuthStateChanged(function (u) {
      if (u) { EA.utente = u.email || ''; $('login').style.display = 'none'; $('app').style.display = ''; eaCarica(); }
      else { $('login').style.display = ''; $('app').style.display = 'none'; }
    });
  } catch (e) { alert('Errore di avvio: ' + e.message); }
}
function eaLogin() {
  var em = $('l-email').value.trim(), pw = $('l-pass').value;
  if (!em || !pw) { $('l-err').textContent = 'Inserisci email e password.'; return; }
  firebase.auth().signInWithEmailAndPassword(em, pw).catch(function (e) { $('l-err').textContent = 'Accesso non riuscito: ' + e.message; });
}
function eaCarica() {
  $('main').innerHTML = '<div class="vuoto">Carico i dati…</div>';
  Promise.all(['economiaConfig', 'economiaConti', 'speseRapideConfig', 'economiaPrevisioni'].map(function (d) { return eaCol().doc(d).get(); }))
    .then(function (r) {
      EA.cfg = eaJson(r[0], { categorie: [], centriCosto: [] }, 'economiaConfig');
      EA.conti = eaJson(r[1], [], 'economiaConti');
      EA.diz = eaJson(r[2], { parole: {} }, 'speseRapideConfig'); if (!EA.diz.parole) EA.diz.parole = {};
      EA.prevTutte = eaJson(r[3], {}, 'economiaPrevisioni');
      return eaCaricaMovimenti(false);
    })
    .then(function () { EA.pronto = true; eaBannerProva(); eaAscoltaModifiche(); eaVai(localStorage.getItem('ea_tab') || 'registra'); return eaCaricaExtra().then(function () { eaRinfresca(); }); })
    .catch(function (e) {
      eaLog('Caricamento fallito: ' + e.message, 'err');
      $('main').innerHTML = '<div class="card err">Dati non caricati: ' + eaEsc(e.message) + (/quota/i.test(e.message) ? '<br><br>Limite giornaliero di Firebase raggiunto: riprova dopo le 9:00.' : '') + '<br><br><button class="btn" onclick="eaCarica()">Riprova</button></div>';
    });
}

// ── memoria locale (condivisa col Dittafono) ──
var EA_IDB = 'bk-cache', EA_IDB_KEY = 'movimenti-v1', EA_GIORNI = 7, EA_MARGINE = 2 * 86400000;
function eaIdb(modo, fn) {
  return new Promise(function (res, rej) {
    if (!window.indexedDB) return rej(new Error('memoria locale assente'));
    var r = indexedDB.open(EA_IDB, 1);
    r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
    r.onerror = function () { rej(r.error); };
    r.onsuccess = function () {
      var q = fn(r.result.transaction('kv', modo).objectStore('kv'));
      q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); };
    };
  });
}
function eaCaricaMovimenti(forza) {
  return eaIdb('readonly', function (st) { return st.get(EA_IDB_KEY); }).catch(function () { return null; })
    .then(function (c) {
      var vecchia = !c || !c.docs || !c.completaIl || (Date.now() - Date.parse(c.completaIl)) > EA_GIORNI * 86400000;
      if (forza || vecchia) {
        return eaColMov().get().then(function (snap) {
          var docs = {}, max = '';
          snap.forEach(function (d) { var m = d.data(); docs[d.id] = m; if (String(m.updatedAt || '') > max) max = String(m.updatedAt || ''); });
          eaLog('Caricamento completo: ' + snap.size + ' movimenti');
          return { completaIl: new Date().toISOString(), ultimo: max, docs: docs };
        });
      }
      var da = new Date(Date.parse(c.ultimo || c.completaIl) - EA_MARGINE).toISOString();
      return eaColMov().where('updatedAt', '>', da).get().then(function (snap) {
        snap.forEach(function (d) { var m = d.data(); c.docs[d.id] = m; if (String(m.updatedAt || '') > String(c.ultimo || '')) c.ultimo = String(m.updatedAt); });
        eaLog('Dalla memoria del telefono: ' + Object.keys(c.docs).length + ' movimenti, ' + snap.size + ' letti dal database');
        return c;
      });
    })
    .then(function (c) { EA.cache = c; EA.mov = c.docs; return eaSalvaCache(); });
}
function eaSalvaCache() {
  if (!EA.cache || EA.prova) return Promise.resolve(); // v0.4: in prova la memoria del telefono non cambia
  return eaIdb('readwrite', function (st) { return st.put(EA.cache, EA_IDB_KEY); }).catch(function (e) { eaLog('Memoria locale non salvata: ' + e.message, 'err'); });
}
// modifiche fatte altrove (altro telefono, gestionale): arrivano da sole, 1 lettura per modifica
function eaAscoltaModifiche() {
  if (EA.unsub) EA.unsub();
  var da = EA.cache.ultimo || new Date().toISOString();
  EA.unsub = eaColMov().where('updatedAt', '>', da).onSnapshot(function (snap) {
    var n = 0;
    snap.docChanges().forEach(function (ch) {
      var m = ch.doc.data(), vecchio = EA.mov[m.id];
      if (vecchio && vecchio.updatedAt === m.updatedAt) return;
      EA.mov[m.id] = m; n++;
      if (String(m.updatedAt || '') > String(EA.cache.ultimo || '')) EA.cache.ultimo = String(m.updatedAt);
    });
    if (n) { eaLog(n + ' movimenti aggiornati da un altro dispositivo'); eaSalvaCache(); eaRinfresca(); }
  }, function (e) { eaLog('Ascolto modifiche interrotto: ' + e.message, 'err'); });
}
function eaRicaricaTutto() {
  if (EA.prova) { alert('Esci prima dalla modalità prova.'); return; }
  if (!confirm('Ricarico tutti i movimenti dal database? Serve solo se qualcosa non torna (consuma letture).')) return;
  eaChiudiMenu();
  eaCaricaMovimenti(true).then(function () { eaAscoltaModifiche(); eaRinfresca(); eaToast('Ricaricati ' + Object.keys(EA.mov).length + ' movimenti'); })
    .catch(function (e) { alert('Ricarica non riuscita: ' + e.message); });
}

// ── scrittura ──
function eaScrivi(lista) {
  var b = eaBatch();
  lista.forEach(function (m) { b.set(eaColMov().doc(m.id), m); });
  return b.commit().then(function () {
    lista.forEach(function (m) { EA.mov[m.id] = m; if (String(m.updatedAt) > String(EA.cache.ultimo || '')) EA.cache.ultimo = m.updatedAt; });
    eaSalvaCache();
  });
}
// cambi: {campo: valore}; con undo (ripristina i valori di prima)
function eaModifica(id, cambi, motivo, senzaUndo) {
  var o = EA.mov[id]; if (!o) return Promise.reject(new Error('movimento non trovato'));
  var prima = {}, m = JSON.parse(JSON.stringify(o)), adesso = new Date().toISOString(), diverso = false;
  Object.keys(cambi).forEach(function (k) {
    var v = cambi[k] === undefined ? null : cambi[k];
    if (JSON.stringify(o[k] === undefined ? null : o[k]) === JSON.stringify(v)) return;
    prima[k] = o[k] === undefined ? null : o[k]; m[k] = v; diverso = true;
  });
  if (!diverso) return Promise.resolve(false);
  m.correzioni = (m.correzioni || []).concat([{ il: adesso, sessione: 'APP_ECONOMIA', regole: [motivo || 'modifica'], prima: prima }]);
  m.updatedAt = adesso; m.updatedBy = EA.utente;
  return eaScrivi([m]).then(function () {
    eaLog('Modificato ' + (m.numeroMovimento || id) + ': ' + Object.keys(prima).join(', '));
    if (!senzaUndo) eaToast('✅ ' + (motivo || 'Salvato'), function () {
      eaModifica(id, prima, 'annullata la modifica', true).then(function () { eaRinfresca(); eaToast('Modifica annullata'); });
    });
    return true;
  });
}

// ════════ CONFIG: conti, categorie, gestioni ══════
function eaConto(tipo) { return (EA.conti || []).find(function (c) { return c.tipo === tipo && c.attivo !== false; }) || null; }
function eaContoDi(id) { return (EA.conti || []).find(function (c) { return c.id === id; }) || null; }
function eaDescrCat(cod) { var c = (EA.cfg.categorie || []).find(function (x) { return x.codice === cod; }); return c ? c.descrizione : (cod || ''); }
function eaStd(m) { return erAffinaCategoria(m, erMappaCategoria(m.categoriaCodice, eaDescrCat(m.categoriaCodice), m.tipoMovimento)); }
function eaNomeCat(m) { var s = eaStd(m); return s ? s.descrizione : (eaDescrCat(m.categoriaCodice) || 'senza voce'); }
// voci tra cui scegliere: piano dei conti standard, collegato ai codici esistenti
function eaVoci(tipo) {
  var out = [], usati = {};
  ER_CATEGORIE.forEach(function (s) {
    if (s.tipo && s.tipo !== tipo) return;
    var c = (EA.cfg.categorie || []).find(function (k) { if (k.attivo === false) return false; var x = erMappaCategoria(k.codice, k.descrizione, tipo); return x && x.codice === s.codice; });
    if (c && !usati[c.codice]) { usati[c.codice] = 1; out.push({ cod: c.codice, descr: s.descrizione, std: s }); }
  });
  (EA.cfg.categorie || []).forEach(function (k) {
    if (k.attivo === false || usati[k.codice] || (k.tipo && k.tipo !== tipo)) return;
    out.push({ cod: k.codice, descr: k.descrizione, std: null });
  });
  return out;
}
function eaVociFrequenti(tipo) {
  var da = eaISO(new Date(Date.now() - 365 * 86400000)), n = {};
  Object.keys(EA.mov).forEach(function (id) { var m = EA.mov[id]; if (m.tipoMovimento === tipo && m.stato !== 'ANNULLATO' && (m.dataDocumento || '') >= da) n[m.categoriaCodice] = (n[m.categoriaCodice] || 0) + 1; });
  var voci = eaVoci(tipo).filter(function (v) { return !/^(GIRO|CAUZ|RIMBANT|STORNO)/.test(v.std ? v.std.codice : ''); });
  return voci.sort(function (a, b) { return (n[b.cod] || 0) - (n[a.cod] || 0); }).slice(0, 6);
}
function eaCodDaStd(stdCod, tipo) { var v = eaVoci(tipo).find(function (x) { return x.std && x.std.codice === stdCod; }); return v ? v.cod : null; }
function eaCentroDi(m) { // gestione "pulita" del movimento (null se manca)
  var cc = m.centroCostoCodice; if (!cc) return null;
  if (EA_CENTRI[cc]) return cc;
  var c = (EA.cfg.centriCosto || []).find(function (x) { return x.codice === cc; });
  return erMappaCentro(cc, c && c.descrizione);
}
function eaMezzoDi(m) {
  if (m.anticipatoDa) return m.mezzoPagamento === 'CONTANTI_PERSONALI' ? 'CONTANTI_PERSONALI' : 'CARTA_PERSONALE';
  var c = eaContoDi(m.contoFinanziarioId);
  if (!c) return null;
  return c.tipo === 'CASSA' ? 'CONTANTI_CASSA' : c.tipo === 'CARTA' ? 'CARTA_TASCA' : 'BONIFICO';
}
function eaBloccato(m) { return !!(m.riconciliatoIl || m.rimborso); }
// campi da cambiare per passare a un altro "pagato con"
function eaCambiMezzo(m, mezzo) {
  var pers = /PERSONAL/.test(mezzo), c = {};
  c.mezzoPagamento = mezzo;
  if (pers) { c.stato = 'DA_PAGARE'; c.dataPagamento = null; c.anticipatoDa = 'Alberto'; c.contoFinanziarioId = null; c.metodoPagamento = null; c.daRiconciliare = false; c.riconciliaSu = null; }
  else {
    var conto = mezzo === 'CONTANTI_CASSA' ? eaConto('CASSA') : mezzo === 'CARTA_TASCA' ? (eaConto('CARTA') || eaConto('BANCA')) : eaConto('BANCA');
    c.stato = m.stato === 'ANNULLATO' ? 'ANNULLATO' : 'PAGATO'; c.dataPagamento = m.dataPagamento || m.dataDocumento; c.anticipatoDa = null;
    c.contoFinanziarioId = conto ? conto.id : null; c.metodoPagamento = mezzo === 'CONTANTI_CASSA' ? 'contanti' : mezzo === 'CARTA_TASCA' ? 'carta' : 'bonifico';
  }
  return c;
}
function eaSaldoCassa() {
  var c = eaConto('CASSA'); if (!c) return null;
  var r = ebCalcola(eaLista(), EA.cfg, [c], [], { anno: new Date().getFullYear(), al: eaOggi(), conPrevisioni: false });
  return r.conti[0] ? eaR2(r.conti[0].fine + eaFuturi(c.id).entrate) : null;
}
// v0.3: movimenti pagati con data successiva a oggi (es. rate di un incasso gia' in cassa)
function eaFuturi(contoId) {
  var oggi = eaOggi(), fine = new Date().getFullYear() + '-12-31', o = { entrate: 0, uscite: 0, n: 0 };
  eaLista().forEach(function (m) {
    var d = m.dataPagamento || m.dataDocumento || '';
    if (m.contoFinanziarioId !== contoId || m.stato === 'ANNULLATO' || m.stato === 'DA_PAGARE' || d <= oggi || d > fine) return;
    if (m.tipoMovimento === 'ENTRATA') o.entrate += m.importoEur; else o.uscite += m.importoEur; o.n++;
  });
  o.entrate = eaR2(o.entrate); o.uscite = eaR2(o.uscite); return o;
}
function eaLista() { return Object.keys(EA.mov).map(function (k) { return EA.mov[k]; }); }

// ════════ NAVIGAZIONE ════════
function eaVai(tab) {
  EA.tab = tab; try { localStorage.setItem('ea_tab', tab); } catch (e) { }
  document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-t') === tab); });
  eaRinfresca(true);
  window.scrollTo(0, 0);
}
function eaRinfresca(nuovaPagina) {
  if (!EA.pronto) return;
  var n = eaDaSistemare().totale;
  $('badge').textContent = n > 99 ? '99+' : n; $('badge').style.display = n ? '' : 'none';
  $('cassa-top').textContent = 'Cassa ' + eaEuro(eaSaldoCassa());
  if (EA.tab === 'registra') { if (nuovaPagina || !$('r-form')) eaRenderRegistra(); }
  else if (EA.tab === 'sistema') eaRenderSistema();
  else if (EA.tab === 'movimenti') eaRenderMovimenti(nuovaPagina);
  else if (EA.tab === 'conti') eaRenderConti();
  if (EA.sheetId && $('sheet').classList.contains('on') && !EA.sheetMod) eaApriMov(EA.sheetId);
  if (EA.drill && $('drill').classList.contains('on')) eaRenderDrill();
}

// ════════ DETTATURA (ascolto lungo: si ferma col pulsante o dopo 10 s di silenzio) ════════
var EA_SILENZIO = 15000, eaRec = null;
function eaDetta(btn, campo, onFine) {
  if (eaRec) { eaRec.stop(); return; }
  var SRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SRec) { alert('Dettatura non disponibile in questo browser: usa il microfono della tastiera.'); campo.focus(); return; }
  var etichetta = btn.innerHTML, st = { attivo: true, chiuso: false, rec: null, finale: '', ultima: Date.now() };
  var testo = function (p) { return [st.finale, p || ''].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(); };
  var chiudi = function () { if (st.chiuso) return; st.chiuso = true; eaRec = null; btn.classList.remove('rec'); btn.innerHTML = etichetta; campo.value = testo(); if (onFine) onFine(campo.value); };
  var fine = function () { if (!st.attivo) return; st.attivo = false; clearInterval(st.t); if (st.rec) { try { st.rec.stop(); } catch (e) { } setTimeout(chiudi, 1500); } else chiudi(); };
  var avvia = function () {
    if (!st.attivo) return;
    var rec = new SRec(), fin = '';
    rec.lang = 'it-IT'; rec.interimResults = true; rec.continuous = false;
    rec.onresult = function (ev) { var tx = ''; fin = ''; for (var i = 0; i < ev.results.length; i++) { if (ev.results[i].isFinal) fin += ev.results[i][0].transcript; else tx += ev.results[i][0].transcript; } st.ultima = Date.now(); campo.value = testo((fin + ' ' + tx).trim()); };
    rec.onerror = function (ev) { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { alert('Permesso microfono negato: abilitalo nelle impostazioni del browser.'); fine(); } };
    rec.onend = function () { if (fin.trim()) st.finale = testo(fin.trim()); st.rec = null; if (!st.attivo) { chiudi(); return; } if (Date.now() - st.ultima >= EA_SILENZIO) { fine(); return; } setTimeout(avvia, 120); };
    try { rec.start(); st.rec = rec; } catch (e) { fine(); }
  };
  campo.value = ''; btn.classList.add('rec'); btn.innerHTML = '⏺️ Ascolto… tocca per finire';
  st.t = setInterval(function () { if (Date.now() - st.ultima >= EA_SILENZIO) fine(); }, 500);
  avvia();
  eaRec = { stop: fine };
}

// ════════ ➕ REGISTRA ════════
function eaNuovoR() { return { tipo: 'USCITA', importo: null, candidati: [], data: eaOggi(), scopo: '', cat: null, centro: null, mezzo: null, frase: '', parole: [], foto: null }; }
function eaRenderRegistra() {
  if (!EA.r) EA.r = eaNuovoR();
  var r = EA.r;
  var h = '<div id="r-form">' +
    '<button class="mic" id="r-mic" onclick="eaDetta(this,$(\'r-frase\'),eaInterpreta)">🎤 Detta la spesa</button>' +
    '<div class="hint">Esempio: «Tapo 39,99 PostePay palestra» · «benzina 50 carta tasca trasferta» · «incassato 30 quota contanti»</div>' +
    '<div class="riga"><input id="r-frase" placeholder="…oppure scrivi qui" value="' + eaEsc(r.frase) + '" onkeydown="if(event.key===\'Enter\')eaInterpreta(this.value)"><button class="btn sec" onclick="eaInterpreta($(\'r-frase\').value)">Capisci</button></div>' +
    '<div class="card">' +
    eaChips('Tipo', [{ v: 'USCITA', l: '➖ Spesa' }, { v: 'ENTRATA', l: '➕ Entrata' }], r.tipo, 'eaRSet(\'tipo\',', false) +
    '<label>Importo</label><input id="r-imp" class="imp' + (r.importo == null ? ' manca' : '') + '" inputmode="decimal" placeholder="0,00" value="' + eaImpCampo(r.importo) + '" onchange="eaRSet(\'importo\',eaImp(this.value))">' +
    (r.candidati.length > 1 ? '<div class="chips">' + r.candidati.map(function (v) { return '<button class="chip" onclick="eaRSet(\'importo\',' + v + ')">' + eaEuro(v) + '</button>'; }).join('') + '</div>' : '') +
    '<label>Scopo (cosa e perché)</label><input id="r-scopo" value="' + eaEsc(r.scopo) + '" placeholder="es. prese Tapo per spogliatoi" onchange="EA.r.scopo=this.value">' +
    eaChipsVoce(r.tipo, r.cat, 'eaRCat') +
    eaChips('Gestione', Object.keys(EA_CENTRI).map(function (k) { return { v: k, l: EA_CENTRI[k] }; }), r.centro, 'eaRSet(\'centro\',', !r.centro) +
    eaChips('Pagato con', eaMezziPer(r.tipo).map(function (k) { return { v: k, l: EA_MEZZI[k].l }; }), r.mezzo, 'eaRSet(\'mezzo\',', !r.mezzo) +
    '<label>Data</label><input type="date" id="r-data" value="' + r.data + '" onchange="EA.r.data=this.value||eaOggi()">' +
    '<div class="riga"><label class="btn sec file">📷 ' + (r.foto ? 'Foto allegata ✓' : 'Foto scontrino') + '<input type="file" accept="image/*" onchange="eaFoto(this)"></label></div>' +
    '</div>' +
    '<div id="r-manca" class="manca-txt">' + eaRManca().join(' · ') + '</div>' +
    '<button class="btn big oro" onclick="eaRSalva()">💾 Salva</button>' +
    '<button class="btn sec" style="width:100%;margin-top:8px" onclick="EA.r=eaNuovoR();eaRenderRegistra()">Svuota</button>' +
    '<div class="card"><b>📄 Carica un estratto</b><div class="sub">PDF della BCC, PDF "Lista movimenti" della Tasca o CSV della Tasca: le righe già registrate si riconoscono da sole.</div>' +
    '<label class="btn sec file">📄 Scegli il file<input type="file" accept=".pdf,.csv,application/pdf,text/csv,text/plain" multiple onchange="eaImportFile(this)"></label></div>' +
    eaUltimiInseriti() + '</div>';
  if (EA.ultimaEntrata && EA.mov[EA.ultimaEntrata]) h = '<div class="card sez"><div class="sez-t">🧾 Ricevuta per ' + eaEuro(EA.mov[EA.ultimaEntrata].importoEur) + '?</div><div class="riga"><button class="btn" style="flex:1" onclick="eaRicevuta(\'' + EA.ultimaEntrata + '\')">Fai la ricevuta</button><button class="btn sec" onclick="EA.ultimaEntrata=null;eaRenderRegistra()">No</button></div></div>' + h;
  $('main').innerHTML = h;
}
function eaMezziPer(tipo) { return tipo === 'ENTRATA' ? ['CONTANTI_CASSA', 'BONIFICO'] : ['CARTA_TASCA', 'BONIFICO', 'CONTANTI_CASSA', 'CARTA_PERSONALE', 'CONTANTI_PERSONALI']; }
function eaChips(lab, opz, val, fn, manca) {
  return '<label>' + lab + '</label><div class="chips' + (manca ? ' manca' : '') + '">' + opz.map(function (o) {
    return '<button class="chip' + (o.v === val ? ' sel' : '') + '" onclick="' + fn + '\'' + o.v + '\')">' + eaEsc(o.l) + '</button>';
  }).join('') + '</div>';
}
function eaChipsVoce(tipo, cod, fn) {
  var fr = eaVociFrequenti(tipo), sel = cod && !fr.some(function (v) { return v.cod === cod; }) ? eaVoci(tipo).find(function (v) { return v.cod === cod; }) : null;
  if (sel) fr = [sel].concat(fr.slice(0, 5));
  return '<label>Voce</label><div class="chips' + (!cod ? ' manca' : '') + '">' + fr.map(function (v) {
    return '<button class="chip' + (v.cod === cod ? ' sel' : '') + '" onclick="' + fn + '(\'' + v.cod + '\')">' + eaEsc(v.descr) + '</button>';
  }).join('') + '<button class="chip altro" onclick="eaSceltaVoce(\'' + tipo + '\',\'' + fn + '\')">Altra voce…</button></div>';
}
function eaSceltaVoce(tipo, fn) {
  var voci = eaVoci(tipo).slice().sort(function (a, b) { return a.descr.localeCompare(b.descr); });
  var h = '<div class="sheet-h"><b>Scegli la voce</b><button class="x" onclick="eaChiudiPicker()">✕</button></div><input placeholder="Cerca…" oninput="eaFiltraPicker(this.value)" style="margin-bottom:8px">' +
    '<div id="pick-l">' + voci.map(function (v) { return '<button class="pick" data-t="' + eaEsc(v.descr.toLowerCase()) + '" onclick="eaChiudiPicker();' + fn + '(\'' + v.cod + '\')">' + eaEsc(v.descr) + (v.std ? '' : ' <small>(vecchia)</small>') + '</button>'; }).join('') + '</div>';
  $('picker').innerHTML = h; $('picker').classList.add('on'); $('velo2').classList.add('on');
}
function eaFiltraPicker(q) { q = q.toLowerCase(); document.querySelectorAll('#pick-l .pick').forEach(function (b) { b.style.display = b.getAttribute('data-t').indexOf(q) >= 0 ? '' : 'none'; }); }
function eaChiudiPicker() { $('picker').classList.remove('on'); $('velo2').classList.remove('on'); }
function eaRLeggiCampi() { var r = EA.r; if (!$('r-imp')) return; r.importo = eaImp($('r-imp').value); r.scopo = $('r-scopo').value; r.data = $('r-data').value || eaOggi(); r.frase = $('r-frase').value; }
function eaRSet(k, v) {
  eaRLeggiCampi(); var r = EA.r; r[k] = v;
  if (k === 'tipo') { if (eaMezziPer(v).indexOf(r.mezzo) < 0) r.mezzo = null; if (r.cat && !eaVoci(v).some(function (x) { return x.cod === r.cat; })) r.cat = null; }
  if (k === 'importo') r.candidati = [];
  eaRenderRegistra();
}
function eaRCat(cod) {
  eaRLeggiCampi(); var r = EA.r; r.cat = cod;
  var v = eaVoci(r.tipo).find(function (x) { return x.cod === cod; });
  if (v && v.std && (v.std.centroFisso || !r.centro)) r.centro = v.std.centroFisso || v.std.centroDefault || r.centro;
  eaRenderRegistra();
}
function eaRManca() {
  var r = EA.r, m = [];
  if (!(r.importo > 0)) m.push('importo'); if (!r.cat) m.push('voce'); if (!r.centro) m.push('gestione'); if (!r.mezzo) m.push('pagato con');
  return m.length ? ['Manca: ' + m.join(', ')] : [];
}
function eaInterpreta(frase) {
  frase = String(frase || '').trim(); if (!frase) return;
  var vecchio = EA.r || {}, r = eaNuovoR(); r.foto = vecchio.foto || null; // ogni dettatura riparte da zero (foto tenuta)
  var x = srInterpreta(frase, { oggiISO: eaOggi(), diz: EA.diz, categorieAttive: (EA.cfg.categorie || []).filter(function (c) { return c.attivo !== false; }) });
  var t = srNorm(frase);
  r.frase = frase; r.parole = x.parole || [];
  r.tipo = x.tipoMov || r.tipo || 'USCITA';
  r.importo = x.importo != null ? x.importo : r.importo; r.candidati = x.importo == null ? (x.candidatiImporto || []) : [];
  if (x.data) r.data = x.data;
  var mezzo = x.mezzo;
  if (/\bpostepay|poste pay|carta mia|mia carta\b/.test(t)) mezzo = 'CARTA_PERSONALE';
  else if (/\b(contanti miei|miei contanti|soldi miei|di tasca mia|esterno|anticipat\w*)\b/.test(t)) mezzo = /carta/.test(t) ? 'CARTA_PERSONALE' : 'CONTANTI_PERSONALI';
  if (mezzo && eaMezziPer(r.tipo).indexOf(mezzo) >= 0) r.mezzo = mezzo;
  var cod = x.categoria && eaVoci(r.tipo).some(function (v) { return v.cod === x.categoria; }) ? x.categoria : null;
  if (!cod) { var std = erCategoriaDaTesto(frase, r.tipo) || ER_CATEGORIE.find(function (c) { return c.tipo === r.tipo && c.re.test(t); }); if (std) cod = eaCodDaStd(std.codice, r.tipo); }
  if (cod) r.cat = cod;
  var cen = x.centro === 'PALESTRA' || x.centro === 'SPORT' || x.centro === 'GENERALE' ? x.centro : null;
  if (/\bgeneral\w*|amministra\w*|commercialist\w*|assemblea\b/.test(t)) cen = 'GENERALE';
  var v = r.cat ? eaVoci(r.tipo).find(function (y) { return y.cod === r.cat; }) : null;
  if (v && v.std && v.std.centroFisso) cen = v.std.centroFisso;
  if (!cen && v && v.std) cen = v.std.centroDefault || null;
  if (cen) r.centro = cen;
  r.scopo = frase.replace(/\b\d+([.,]\d{1,2})?\s*(euro|€)?/gi, '').replace(/\b(con (la )?)?(postepay|poste pay|carta tasca|tasca|carta mia|mia carta|contanti( miei)?|miei contanti|bonifico|in cassa|dalla cassa)\b/gi, '').replace(/\s+/g, ' ').trim() || frase;
  EA.r = r;
  eaLog('Dettato: "' + frase + '" → ' + r.importo + ' ' + r.cat + ' ' + r.centro + ' ' + r.mezzo);
  eaRenderRegistra();
}
function eaComprimi(file, lato, q) {
  return new Promise(function (res, rej) {
    var rd = new FileReader(); rd.onerror = function () { rej(new Error('lettura file')); };
    rd.onload = function (e) {
      var img = new Image(); img.onerror = function () { rej(new Error('non è un\'immagine')); };
      img.onload = function () { var sc = Math.min(1, lato / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); var b = cv.toDataURL('image/jpeg', q).split(',')[1]; res({ base64: b, kb: Math.round(b.length * 0.75 / 1024) }); };
      img.src = e.target.result;
    };
    rd.readAsDataURL(file);
  });
}
function eaFoto(inp) {
  var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
  eaRLeggiCampi();
  Promise.all([eaComprimi(f, 1600, 0.68), eaComprimi(f, 240, 0.6)]).then(function (x) {
    if (x[0].base64.length > 700000) throw new Error('foto troppo grande');
    EA.r.foto = { full: x[0], mini: x[1] }; eaRenderRegistra();
  }).catch(function (e) { alert('Foto non usabile: ' + e.message); });
}
function eaRSalva() {
  eaRLeggiCampi(); var r = EA.r;
  if (eaRManca().length) { eaRenderRegistra(); eaToast('⚠️ ' + eaRManca()[0]); return; }
  if (r.mezzo === 'CONTANTI_CASSA' && r.tipo === 'USCITA') {
    var sc = eaSaldoCassa();
    if (sc != null && r.importo > sc + 0.004 && confirm('In cassa risultano ' + eaEuro(sc) + ', meno di ' + eaEuro(r.importo) + '.\n\nOK = l\'hai pagata con soldi TUOI (da rimborsarti)\nAnnulla = dalla cassa comunque')) r.mezzo = 'CONTANTI_PERSONALI';
  }
  var adesso = new Date().toISOString(), anno = parseInt(r.data.slice(0, 4), 10);
  var m = {
    id: ecoNewId('MOV'), tipoMovimento: r.tipo, importoEur: eaR2(r.importo), categoriaCodice: r.cat, sottocategoriaCodice: null, centroCostoCodice: r.centro,
    contoFinanziarioId: null, dataDocumento: r.data, dataScadenza: null, annoEsercizio: anno, numeroDocumento: null,
    note: (r.scopo || r.frase || '').substring(0, 300) || null, descrizioneUtente: (r.scopo || '').trim() || null, stato: 'PAGATO', dataPagamento: r.data, metodoPagamento: null,
    riferimentoBancario: null, dataRegistrazione: adesso, createdAt: adesso, createdBy: EA.utente, updatedAt: adesso, updatedBy: EA.utente,
    origine: 'SPESA_RAPIDA', mezzoPagamento: r.mezzo, natura: null, documento: r.foto ? 'SCONTRINO' : null, fotoDocId: null,
    daRiconciliare: r.mezzo === 'BONIFICO' || r.mezzo === 'CARTA_TASCA', riconciliaSu: r.mezzo === 'BONIFICO' ? 'BANCA' : r.mezzo === 'CARTA_TASCA' ? 'CARTA' : null,
    anticipatoDa: null, fraseOriginale: r.frase || null
  };
  Object.assign(m, eaCambiMezzo(m, r.mezzo));
  m.daRiconciliare = r.mezzo === 'BONIFICO' || r.mezzo === 'CARTA_TASCA';
  if (!/PERSONAL/.test(r.mezzo) && !m.contoFinanziarioId) { alert('Manca il conto per "' + EA_MEZZI[r.mezzo].b + '" nelle impostazioni dei conti.'); return; }
  var movAnno = eaLista().filter(function (x) { return x.annoEsercizio === anno; });
  m.numeroMovimento = ecoNextNumeroMovimento(movAnno, anno);
  var v = ecoValidaMovimento(m, EA.cfg, {});
  if (!v.valido) { alert('Movimento non valido: ' + v.errori.join(', ')); return; }
  var b = eaBatch();
  if (r.foto) {
    m.fotoDocId = 'foto';
    var col = eaCol().doc('documentiMovimenti').collection(m.id);
    b.set(col.doc('foto'), { mimeType: 'image/jpeg', base64: r.foto.full.base64, kb: r.foto.full.kb, caricatoIl: adesso, caricatoDa: EA.utente });
    b.set(col.doc('mini'), { mimeType: 'image/jpeg', base64: r.foto.mini.base64, kb: r.foto.mini.kb });
  }
  b.set(eaColMov().doc(m.id), m);
  b.commit().then(function () {
    EA.mov[m.id] = m; if (!EA.prova) EA.cache.ultimo = m.updatedAt; eaSalvaCache();
    if (r.parole && r.parole.length) { srImpara(EA.diz, r.parole, { categoria: r.cat, centro: r.centro }); eaSetDoc(eaCol().doc('speseRapideConfig'), { v: JSON.stringify(EA.diz) }).catch(function () { }); }
    if (r.notaId) eaNotaElaborata(r.notaId, m);
    EA.ultimaEntrata = m.tipoMovimento === 'ENTRATA' ? m.id : null;
    EA.r = eaNuovoR(); eaRinfresca(); eaRenderRegistra();
    eaToast('✅ Salvato ' + eaEuro(m.importoEur) + (m.anticipatoDa ? ' · da rimborsarti' : ''), function () {
      eaModifica(m.id, { stato: 'ANNULLATO', motivoAnnullamento: 'annullato subito dopo l\'inserimento', dataAnnullamento: eaOggi() }, 'annullato', true).then(function () { eaRinfresca(); eaToast('Inserimento annullato'); });
    });
  }).catch(function (e) { eaLog('Salvataggio fallito: ' + e.message, 'err'); alert('NON salvato: ' + e.message + '\nI dati sono ancora qui: riprova.'); });
}
function eaUltimiInseriti() {
  var l = eaLista().filter(function (m) { return m.createdBy === EA.utente && m.origine === 'SPESA_RAPIDA'; }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 5);
  return l.length ? '<h3>Ultimi inseriti</h3>' + l.map(eaRigaMov).join('') : '';
}

// ════════ 📥 DA SISTEMARE ════════
function eaClass(m, anno, al) { // come ebCalcola: {centro, tipo, chiave} se conta nel bilancio dell'anno
  if (!m || m.stato === 'ANNULLATO') return null;
  if (!(m.stato === 'PAGATO' || m.stato === 'PARZIALE' || (m.stato === 'DA_PAGARE' && m.anticipatoDa))) return null;
  var d = m.dataDocumento || m.dataPagamento || '', a = parseInt(d.slice(0, 4), 10) || m.annoEsercizio;
  if (a !== anno || (al && d > al)) return null;
  var std = eaStd(m); if (erNatura(m, std) !== 'ECONOMICA') return null;
  var cc = m.centroCostoCodice, att = cc ? (EA_CENTRI[cc] ? cc : erMappaCentro(cc, ((EA.cfg.centriCosto || []).find(function (x) { return x.codice === cc; }) || {}).descrizione)) : null;
  var centro = att && !(std && std.centroFisso) ? att : (erCentroProposto(m, std, att) || 'DA_ATTRIBUIRE');
  return { centro: centro, tipo: m.tipoMovimento, chiave: std ? std.codice : (m.categoriaCodice || '?'), std: std };
}
function eaDaSistemare() {
  var anno = EA.anno, L = eaLista(), out = { gestione: [], voce: [], scopo: [], doppi: [], rimborsi: [], cassa: null, totale: 0 };
  L.forEach(function (m) {
    var k = eaClass(m, anno);
    if (k && k.centro === 'DA_ATTRIBUIRE') out.gestione.push(m);
    else if (k && !k.std) out.voce.push(m);
    if (m.stato !== 'ANNULLATO' && m.annoEsercizio === anno && m.tipoMovimento === 'USCITA' && !m.descrizioneUtente && erRigaCarta(m) &&
      !/^(GEROTTO|DISTRIBUTORE|AGIP|ZENA|VEGA|SG CARBURANTI|IMPOSTA DI BOLLO|WWW\.CSI|FEDERAZIONE)/i.test(String(m.note || '').trim())) out.scopo.push(m);
    if (m.stato === 'DA_PAGARE' && m.anticipatoDa) out.rimborsi.push(m);
  });
  // possibili doppioni: stessa cifra e tipo, entro 5 giorni, uno dall'estratto e uno inserito a mano
  var imp = L.filter(function (m) { return m.stato !== 'ANNULLATO' && m.annoEsercizio === anno && erDaImport(m); });
  var man = L.filter(function (m) { return m.stato !== 'ANNULLATO' && m.annoEsercizio === anno && !erDaImport(m) && !m.giroId && !m.rimborso; });
  var usati = {};
  man.forEach(function (a) {
    var b = imp.find(function (x) {
      return !usati[x.id] && x.tipoMovimento === a.tipoMovimento && Math.abs(x.importoEur - a.importoEur) < 0.005 && erGiorni(x.dataDocumento, a.dataDocumento) <= 5 &&
        (a.nonDoppioneDi || []).indexOf(x.id) < 0 && (x.nonDoppioneDi || []).indexOf(a.id) < 0 && eaMezzoDi(a) !== 'CONTANTI_CASSA' && !(a.anticipatoDa && eaMezzoDi(x) === 'BONIFICO' && a.rimborso);
    });
    if (b) { usati[b.id] = 1; out.doppi.push({ man: a, imp: b }); }
  });
  var uc = EA.diz.ultimaConta;
  if (eaConto('CASSA') && (!uc || erGiorni(uc.data, eaOggi()) > 30)) out.cassa = uc || { data: null };
  out.note = EA.note || []; out.pag = eaPagamentiScollegati();
  out.totale = out.gestione.length + out.voce.length + out.scopo.length + out.doppi.length + (out.rimborsi.length ? 1 : 0) + (out.cassa ? 1 : 0) + out.note.length + (out.pag.length ? 1 : 0);
  return out;
}
function eaRenderSistema() {
  var d = eaDaSistemare(), h = '';
  if (!d.totale) { $('main').innerHTML = '<div class="vuoto big">✅ Tutto a posto per il ' + EA.anno + '.</div>'; return; }
  h += '<div class="intro">' + d.totale + ' cose da sistemare (' + EA.anno + ')</div>';
  if (d.rimborsi.length) {
    var tot = d.rimborsi.reduce(function (s, m) { return s + m.importoEur; }, 0);
    h += '<div class="card sez"><div class="sez-t">↩️ Da rimborsarti: <b>' + eaEuro(tot) + '</b> (' + d.rimborsi.length + ' spese)</div>' +
      '<button class="btn" onclick="eaApriRimborso()">Vedi e rimborsa</button></div>';
  }
  if (d.cassa) {
    h += '<div class="card sez"><div class="sez-t">💶 Conta la cassa</div><div class="sub">' + (d.cassa.data ? 'Ultima conta il ' + eaDataIt(d.cassa.data) : 'Mai contata nell\'app') + ' · secondo l\'app: <b>' + eaEuro(eaSaldoCassa()) + '</b></div>' +
      '<div class="riga"><input id="conta" inputmode="decimal" placeholder="Quanti contanti ci sono?"><button class="btn" onclick="eaContaCassa($(\'conta\').value)">OK</button></div></div>';
  }
  if (d.note.length) {
    h += '<h3>🎙️ Note dettate da registrare (' + d.note.length + ')</h3>';
    d.note.slice().sort(function (a, b) { return String(a.creataIl).localeCompare(String(b.creataIl)); }).forEach(function (n) {
      h += '<div class="card"><div class="ri-top"><span>' + eaDataBreve(String(n.creataIl).slice(0, 10)) + ' · ' + (n.tipo === 'INCASSO' ? '💰 Incasso' : '💸 Spesa') + (n.foto ? ' · 📷' : '') + '</span>' + (n.importo ? '<b>' + eaEuro(n.importo) + '</b>' : '') + '</div>' +
        '<div class="ri-desc">' + eaEsc(n.testo || '') + '</div><div class="chips due"><button class="chip" onclick="eaNotaRegistra(\'' + n.id + '\')">✅ Registra</button><button class="chip" onclick="eaNotaScarta(\'' + n.id + '\')">🗑️ Scarta</button></div></div>';
    });
  }
  if (d.pag.length) {
    h += '<div class="card sez"><div class="sez-t">🏀 ' + d.pag.length + ' pagamenti atleti non ancora in Economia</div><div class="sub">' +
      d.pag.slice(0, 8).map(function (x) { return eaDataBreve(x.data) + ' ' + eaEsc(x.nome) + ' ' + eaEuro(x.importo); }).join('<br>') + (d.pag.length > 8 ? '<br>…e altri ' + (d.pag.length - 8) : '') + '</div>' +
      '<a class="btn" style="display:block;text-align:center;text-decoration:none;margin-top:8px" href="basket052441.html?allinea=1">⇄ Allinea nel gestionale</a></div>';
  }
  if (d.doppi.length) {
    h += '<h3>🔁 Forse registrate due volte (' + d.doppi.length + ')</h3>';
    d.doppi.slice(0, 20).forEach(function (p) {
      h += '<div class="card"><div class="sub">Stessa cifra: <b>' + eaEuro(p.man.importoEur) + '</b></div>' +
        '<div class="doppio"><b>Inserita a mano</b> ' + eaDataBreve(p.man.dataDocumento) + ' · ' + eaEsc(EA_MEZZI[eaMezzoDi(p.man)] ? EA_MEZZI[eaMezzoDi(p.man)].b : '') + '<br>' + eaEsc(p.man.descrizioneUtente || p.man.note || '') + '</div>' +
        '<div class="doppio"><b>Dall\'estratto</b> ' + eaDataBreve(p.imp.dataDocumento) + ' · ' + eaEsc(EA_MEZZI[eaMezzoDi(p.imp)] ? EA_MEZZI[eaMezzoDi(p.imp)].b : '') + '<br>' + eaEsc(p.imp.note || '') + '</div>' +
        '<button class="btn" onclick="eaUnisci(\'' + p.man.id + '\',\'' + p.imp.id + '\')">✅ È la stessa: tieni una sola</button>' +
        '<button class="btn sec" onclick="eaNonDoppio(\'' + p.man.id + '\',\'' + p.imp.id + '\')">Sono due spese diverse</button></div>';
    });
  }
  if (d.gestione.length) {
    h += '<h3>🏷️ Manca la gestione (' + d.gestione.length + ')</h3>';
    d.gestione.slice(0, 30).forEach(function (m) {
      h += '<div class="card">' + eaRigaInfo(m) + '<div class="chips tre">' + Object.keys(EA_CENTRI).map(function (k) { return '<button class="chip" onclick="eaSetGestione(\'' + m.id + '\',\'' + k + '\')">' + EA_CENTRI[k] + '</button>'; }).join('') + '</div></div>';
    });
  }
  if (d.scopo.length) {
    h += '<h3>✍️ Scrivi a cosa sono servite (' + d.scopo.length + ')</h3><div class="sub" style="margin-bottom:8px">Detta o scrivi lo scopo: la voce si sistema da sola.</div>';
    d.scopo.slice(0, 30).forEach(function (m) {
      h += '<div class="card">' + eaRigaInfo(m) + '<div class="riga"><input id="sc-' + m.id + '" placeholder="es. detersivo spogliatoi"><button class="btn sec ico" onclick="eaDetta(this,$(\'sc-' + m.id + '\'))">🎤</button></div>' +
        '<button class="btn" onclick="eaSalvaScopo(\'' + m.id + '\',$(\'sc-' + m.id + '\').value)">Salva</button></div>';
    });
  }
  if (d.voce.length) {
    h += '<h3>❓ Voce non riconosciuta (' + d.voce.length + ')</h3>';
    d.voce.slice(0, 30).forEach(function (m) { h += '<div class="card tap" onclick="eaApriMov(\'' + m.id + '\')">' + eaRigaInfo(m) + '<div class="sub">Tocca per scegliere la voce</div></div>'; });
  }
  $('main').innerHTML = h;
}
function eaRigaInfo(m) {
  return '<div class="ri-top"><span>' + eaDataBreve(m.dataDocumento) + ' · ' + eaEsc(EA_MEZZI[eaMezzoDi(m)] ? EA_MEZZI[eaMezzoDi(m)].b : '—') + '</span><b class="' + (m.tipoMovimento === 'ENTRATA' ? 'pos' : 'neg') + '">' + (m.tipoMovimento === 'ENTRATA' ? '+' : '−') + eaEuro(m.importoEur) + '</b></div>' +
    '<div class="ri-desc">' + eaEsc(m.descrizioneUtente || m.note || '') + '</div><div class="ri-sub">' + eaEsc(eaNomeCat(m)) + '</div>';
}
function eaSetGestione(id, c) { eaModifica(id, { centroCostoCodice: c }, 'Gestione: ' + EA_CENTRI[c].replace(/^\S+ /, '')).then(eaRinfresca).catch(eaErr); }
function eaCambiDaScopo(m, scopo) { // scopo -> voce proposta (+ gestione se la voce ne ha una fissa)
  var c = { descrizioneUtente: String(scopo || '').trim() || null }, std = erCategoriaDaTesto(scopo, m.tipoMovimento);
  if (std) {
    var cod = eaCodDaStd(std.codice, m.tipoMovimento);
    if (cod) { c.categoriaCodice = cod; if (std.centroFisso) c.centroCostoCodice = std.centroFisso; else if (!eaCentroDi(m) && std.centroDefault) c.centroCostoCodice = std.centroDefault; }
  }
  return c;
}
function eaSalvaScopo(id, v) {
  if (!String(v || '').trim()) { eaToast('Scrivi lo scopo'); return; }
  var c = eaCambiDaScopo(EA.mov[id], v);
  eaModifica(id, c, 'Scopo salvato' + (c.categoriaCodice ? ' · voce: ' + eaDescrCatStd(c.categoriaCodice, EA.mov[id].tipoMovimento) : '')).then(eaRinfresca).catch(eaErr);
}
function eaDescrCatStd(cod, tipo) { var v = eaVoci(tipo).find(function (x) { return x.cod === cod; }); return v ? v.descr : cod; }
function eaUnisci(idMan, idImp) {
  var a = EA.mov[idMan], b = EA.mov[idImp], adesso = new Date().toISOString();
  var nb = JSON.parse(JSON.stringify(b)), na = JSON.parse(JSON.stringify(a));
  var primaB = { descrizioneUtente: b.descrizioneUtente || null, categoriaCodice: b.categoriaCodice, centroCostoCodice: b.centroCostoCodice || null };
  if (!nb.descrizioneUtente) nb.descrizioneUtente = a.descrizioneUtente || a.note || null;
  if (a.categoriaCodice) nb.categoriaCodice = a.categoriaCodice;
  if (a.centroCostoCodice) nb.centroCostoCodice = a.centroCostoCodice;
  nb.correzioni = (nb.correzioni || []).concat([{ il: adesso, sessione: 'APP_ECONOMIA', regole: ['doppione unito: dati presi da ' + (a.numeroMovimento || a.id)], prima: primaB }]);
  na.correzioni = (na.correzioni || []).concat([{ il: adesso, sessione: 'APP_ECONOMIA', regole: ['doppione di ' + (b.numeroMovimento || b.id)], prima: { stato: a.stato, motivoAnnullamento: a.motivoAnnullamento || null } }]);
  na.stato = 'ANNULLATO'; na.motivoAnnullamento = 'doppione di ' + (b.numeroMovimento || b.id); na.dataAnnullamento = eaOggi();
  [na, nb].forEach(function (m) { m.updatedAt = adesso; m.updatedBy = EA.utente; });
  eaScrivi([na, nb]).then(function () {
    eaRinfresca();
    eaToast('✅ Tenuta quella dell\'estratto', function () {
      var ra = JSON.parse(JSON.stringify(a)), rb = JSON.parse(JSON.stringify(b)), t = new Date().toISOString();
      ra.updatedAt = rb.updatedAt = t; ra.updatedBy = rb.updatedBy = EA.utente;
      eaScrivi([ra, rb]).then(function () { eaRinfresca(); eaToast('Ripristinate'); }).catch(eaErr);
    });
  }).catch(eaErr);
}
function eaNonDoppio(idA, idB) {
  var a = EA.mov[idA], b = EA.mov[idB];
  Promise.all([eaModifica(idA, { nonDoppioneDi: (a.nonDoppioneDi || []).concat([idB]) }, 'Segnate come diverse', true), eaModifica(idB, { nonDoppioneDi: (b.nonDoppioneDi || []).concat([idA]) }, 'diverse', true)])
    .then(function () { eaRinfresca(); eaToast('Ok, sono diverse'); }).catch(eaErr);
}
function eaErr(e) { eaLog(e.message || e, 'err'); alert('Non salvato: ' + (e.message || e)); }

// ── conta cassa e giroconti (stessa forma del Dittafono) ──
function eaCatTecnica(codici, re, nuova) {
  var c = (EA.cfg.categorie || []).find(function (k) { return codici.indexOf(k.codice) >= 0; }) || (EA.cfg.categorie || []).find(function (k) { return re.test(String(k.descrizione || '').toLowerCase()); });
  if (c) return Promise.resolve(c.codice);
  return eaCol().doc('economiaConfig').get().then(function (s) {
    var cfg = eaJson(s, { categorie: [] }, 'economiaConfig'); cfg.categorie = cfg.categorie || [];
    if (!cfg.categorie.some(function (k) { return k.codice === nuova.codice; })) cfg.categorie.push({ codice: nuova.codice, descrizione: nuova.descrizione, tipo: null, attivo: true });
    return eaSetDoc(eaCol().doc('economiaConfig'), { v: JSON.stringify(cfg) }).then(function () { EA.cfg = cfg; return nuova.codice; });
  });
}
function eaMovTecnico(extra) {
  var adesso = new Date().toISOString(), d = extra.dataDocumento || eaOggi(), anno = parseInt(d.slice(0, 4), 10);
  var m = Object.assign({ id: ecoNewId('MOV'), sottocategoriaCodice: null, centroCostoCodice: null, dataDocumento: d, dataScadenza: null, annoEsercizio: anno, numeroDocumento: null, stato: 'PAGATO', dataPagamento: d,
    riferimentoBancario: null, dataRegistrazione: adesso, createdAt: adesso, createdBy: EA.utente, updatedAt: adesso, updatedBy: EA.utente, natura: null, documento: null, fotoDocId: null, daRiconciliare: false, riconciliaSu: null, anticipatoDa: null }, extra);
  return m;
}
function eaNumera(lista) {
  lista.forEach(function (m, i) { var movAnno = eaLista().filter(function (x) { return x.annoEsercizio === m.annoEsercizio; }).concat(lista.slice(0, i)); m.numeroMovimento = ecoNextNumeroMovimento(movAnno, m.annoEsercizio); var v = ecoValidaMovimento(m, EA.cfg, {}); if (!v.valido) throw new Error(v.errori.join(', ')); });
  return lista;
}
function eaContaCassa(val) {
  var reale = eaImp(val), teor = eaSaldoCassa();
  if (reale == null || reale < 0) { eaToast('Scrivi quanti contanti hai contato'); return; }
  var diff = eaR2(reale - teor);
  var registra = function (d) { EA.diz.ultimaConta = { data: eaOggi(), reale: reale, teorico: teor, differenza: d, utente: EA.utente }; return eaSetDoc(eaCol().doc('speseRapideConfig'), { v: JSON.stringify(EA.diz) }); };
  if (Math.abs(diff) < 0.005) { registra(0).then(function () { eaRinfresca(); eaToast('✅ Cassa giusta: ' + eaEuro(reale)); }).catch(eaErr); return; }
  if (!confirm('L\'app dice ' + eaEuro(teor) + ', hai contato ' + eaEuro(reale) + ': differenza ' + (diff > 0 ? '+' : '') + eaEuro(diff) + '.\n\nRegistro la differenza come rettifica di cassa?\n(Se pensi di aver dimenticato una spesa, premi Annulla e registrala prima.)')) return;
  eaCatTecnica(['RETTCASSA', 'RETTIFICA_CASSA'], /rettific/, { codice: 'RETTCASSA', descrizione: 'Rettifica di cassa (differenza conta)' }).then(function (cod) {
    var m = eaNumera([eaMovTecnico({ tipoMovimento: diff > 0 ? 'ENTRATA' : 'USCITA', importoEur: Math.abs(diff), categoriaCodice: cod, contoFinanziarioId: eaConto('CASSA').id, metodoPagamento: 'contanti',
      note: 'Conta cassa: contati ' + eaEuro(reale) + ', teorico ' + eaEuro(teor), origine: 'CONTA_CASSA', mezzoPagamento: 'CONTANTI_CASSA' })])[0];
    return eaScrivi([m]).then(function () { return registra(diff); });
  }).then(function () { eaRinfresca(); eaToast('✅ Rettifica ' + (diff > 0 ? '+' : '') + eaEuro(diff) + ' · cassa ' + eaEuro(reale)); }).catch(eaErr);
}
function eaGiroconto(verso, val) {
  var imp = eaImp(val), banca = eaConto('BANCA'), cassa = eaConto('CASSA');
  if (!(imp > 0)) { eaToast('Scrivi l\'importo'); return; }
  if (!banca || !cassa) { alert('Servono il conto BCC e la Cassa.'); return; }
  var ric = verso === 'RICARICA', prel = verso === 'PRELIEVO' || ric;
  if (ric) { cassa = eaConto('CARTA'); if (!cassa) { alert('Manca il conto Carta Tasca.'); return; } }
  if (!confirm((ric ? 'Ricarica della carta Tasca dalla BCC' : prel ? 'Prelievo dalla BCC alla cassa' : 'Versamento dalla cassa alla BCC') + ' di ' + eaEuro(imp) + '?')) return;
  eaCatTecnica(['GIROCONTO'], /giroconto|spostament/, { codice: 'GIROCONTO', descrizione: 'Spostamenti tra conti propri (banca/cassa/carta)' }).then(function (cod) {
    var g = ecoNewId('GIRO'), nota = ric ? 'Ricarica carta Tasca da BCC' : prel ? 'Prelievo banca → cassa' : 'Versamento cassa → banca';
    var lb = eaMovTecnico({ tipoMovimento: prel ? 'USCITA' : 'ENTRATA', importoEur: imp, categoriaCodice: cod, contoFinanziarioId: banca.id, metodoPagamento: 'bonifico', note: nota, origine: 'GIROCONTO_RAPIDO', mezzoPagamento: 'BONIFICO', giroId: g, daRiconciliare: true, riconciliaSu: 'BANCA' });
    var lc = eaMovTecnico({ tipoMovimento: prel ? 'ENTRATA' : 'USCITA', importoEur: imp, categoriaCodice: cod, contoFinanziarioId: cassa.id, metodoPagamento: ric ? 'carta' : 'contanti', note: nota, origine: 'GIROCONTO_RAPIDO', mezzoPagamento: ric ? 'CARTA_TASCA' : 'CONTANTI_CASSA', giroId: g, daRiconciliare: ric, riconciliaSu: ric ? 'CARTA' : null });
    return eaScrivi(eaNumera([lb, lc]));
  }).then(function () { eaRinfresca(); eaToast('✅ ' + (ric ? 'Ricarica Tasca' : prel ? 'Prelievo' : 'Versamento') + ' di ' + eaEuro(imp) + ' registrato'); }).catch(eaErr);
}

// ── rimborsi (modulo PDF da documenti-pdf.js tramite adattatori) ──
var SR = { anticipi: [], rimbModo: 'CONTANTI', rimbSel: {} };
function srLog(m, t) { eaLog(m, t); }
function srEsc(s) { return eaEsc(s); }
function srEuro(n) { return eaEuro(n); }
function srR2(n) { return eaR2(n); }
function srOggi() { return eaOggi(); }
function srDataIt(d) { return eaDataIt(d); }
function srNomeCategoria(cod) { var c = (EA.cfg.categorie || []).find(function (k) { return k.codice === cod; }); return c ? c.descrizione : (cod || '—'); }
function srCentroDi(m) { return eaCentroDi(m) || 'NESSUNO'; }
function srAnticipiAperti() { return SR.anticipi.filter(function (m) { return m.stato === 'DA_PAGARE'; }); }
function eaAggiornaSR() { SR.anticipi = eaLista().filter(function (m) { return m.anticipatoDa === 'Alberto'; }); }
function eaApriRimborso() {
  eaAggiornaSR();
  var aperti = srAnticipiAperti().sort(function (a, b) { return (a.dataDocumento || '').localeCompare(b.dataDocumento || ''); });
  if (!Object.keys(SR.rimbSel).length) aperti.forEach(function (m) { SR.rimbSel[m.id] = true; });
  var sel = aperti.filter(function (m) { return SR.rimbSel[m.id]; }), tot = sel.reduce(function (s, m) { return s + m.importoEur; }, 0);
  var h = '<div class="sheet-h"><b>↩️ Rimborso spese anticipate</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
    aperti.map(function (m) { return '<label class="check"><input type="checkbox" ' + (SR.rimbSel[m.id] ? 'checked' : '') + ' onchange="SR.rimbSel[\'' + m.id + '\']=this.checked;eaApriRimborso()"><div style="flex:1">' + eaRigaInfo(m) + '</div></label>'; }).join('') +
    '<div class="tot-big">Selezionate: ' + eaEuro(tot) + '</div>' +
    eaChips('Come ti rimborsi', [{ v: 'CONTANTI', l: '💶 Contanti dalla cassa' }, { v: 'BONIFICO', l: '🏦 Bonifico BCC' }], SR.rimbModo, 'SR.rimbModo=(', false).replace(/SR\.rimbModo=\('(\w+)'\)/g, "SR.rimbModo='$1';eaApriRimborso()") +
    '<button class="btn big oro" onclick="eaRimborsa()">Registra rimborso</button><div id="rimb-pdf" style="margin-top:10px"></div>';
  eaApriSheet(h);
}
function eaRimborsa() {
  var scelti = srAnticipiAperti().filter(function (m) { return SR.rimbSel[m.id]; });
  if (!scelti.length) { eaToast('Seleziona almeno una spesa'); return; }
  var totale = eaR2(scelti.reduce(function (s, m) { return s + m.importoEur; }, 0)), conto = SR.rimbModo === 'BONIFICO' ? eaConto('BANCA') : eaConto('CASSA');
  if (!conto) { alert('Manca il conto.'); return; }
  if (!confirm('Rimborso di ' + eaEuro(totale) + ' (' + scelti.length + ' spese) con ' + (SR.rimbModo === 'BONIFICO' ? 'bonifico' : 'contanti dalla cassa') + '?')) return;
  var g = { gruppoId: ecoNewId('RIMB'), totale: totale, data: eaOggi(), modo: SR.rimbModo, spese: scelti.length }, adesso = new Date().toISOString();
  var copie = scelti.map(function (m) {
    var c = JSON.parse(JSON.stringify(m)); c.stato = 'PAGATO'; c.dataPagamento = eaOggi(); c.contoFinanziarioId = conto.id; c.metodoPagamento = SR.rimbModo === 'BONIFICO' ? 'bonifico' : 'contanti';
    c.rimborso = g; c.daRiconciliare = SR.rimbModo === 'BONIFICO'; c.riconciliaSu = SR.rimbModo === 'BONIFICO' ? 'BANCA' : null; c.updatedAt = adesso; c.updatedBy = EA.utente; return c;
  });
  eaScrivi(copie).then(function () {
    SR.rimbSel = {}; eaAggiornaSR(); eaRinfresca();
    $('sheet-c').innerHTML = '<div class="sheet-h"><b>✅ Rimborso registrato: ' + eaEuro(totale) + '</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
      (g.modo === 'BONIFICO' ? '<p>Fai il bonifico di esattamente ' + eaEuro(totale) + '.</p>' : '<p>Prendi ' + eaEuro(totale) + ' dalla cassa.</p>') + '<div id="rimb-pdf"></div>';
    if (typeof dpModuloRimborso === 'function') dpModuloRimborso({ gruppoId: g.gruppoId }, 'rimb-pdf');
  }).catch(eaErr);
}

// ════════ 📋 MOVIMENTI ════════
function eaRenderMovimenti(reset) {
  var f = eaFiltri(); if (reset) EA.pagMov = 60;
  f.anno = f.anno || EA.anno; f.tipo = f.tipo || ''; f.conto = f.conto || ''; f.gest = f.gest || ''; f.mese = f.mese || ''; f.q = f.q || '';
  var anni = []; for (var y = new Date().getFullYear() + 1; y >= 2023; y--) anni.push(y);
  var h = '<div class="filtri"><input id="m-q" type="search" placeholder="🔍 Cerca (testo, cifra, numero)" value="' + eaEsc(f.q) + '" oninput="eaFiltro(\'q\',this.value,true)">' +
    '<div class="riga"><select onchange="eaFiltro(\'anno\',parseInt(this.value,10))">' + anni.map(function (y) { return '<option' + (y == f.anno ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select>' +
    '<select onchange="eaFiltro(\'mese\',this.value)"><option value="">Tutto l\'anno</option>' + EA_MESI.map(function (n, i) { var v = String(i + 1).padStart(2, '0'); return '<option value="' + v + '"' + (f.mese === v ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
    eaChipsF('tipo', [['', 'Tutti'], ['USCITA', 'Spese'], ['ENTRATA', 'Entrate']], f.tipo) +
    eaChipsF('conto', [['', 'Tutti'], ['BANCA', '🏦 BCC'], ['CARTA', '💳 Tasca'], ['CASSA', '💶 Cassa'], ['EST', '👤 Esterni'], ['ANN', '🗑️ Annullati']], f.conto) +
    eaChipsF('gest', [['', 'Tutte'], ['PALESTRA', '🏟️'], ['SPORT', '🏀'], ['GENERALE', '🏛️'], ['NO', '❓ Senza']], f.gest) + '</div><div id="m-lista"></div>';
  $('main').innerHTML = h;
  eaRenderListaMov();
}
function eaChipsF(k, opz, val) { return '<div class="chips scorri">' + opz.map(function (o) { return '<button class="chip' + (o[0] === val ? ' sel' : '') + '" onclick="eaFiltro(\'' + k + '\',\'' + o[0] + '\')">' + o[1] + '</button>'; }).join('') + '</div>'; }
var eaQT = null;
function eaFiltro(k, v, soloLista) {
  var f = eaFiltri(); f[k] = v; eaSalvaFiltri(f); EA.pagMov = 60;
  if (soloLista) { clearTimeout(eaQT); eaQT = setTimeout(eaRenderListaMov, 250); } else eaRenderMovimenti(false);
}
function eaMovFiltrati() {
  var f = eaFiltri(), anno = f.anno || EA.anno, q = String(f.q || '').toLowerCase().trim(), qn = eaImp(q);
  return eaLista().filter(function (m) {
    if (m.annoEsercizio !== anno && String(m.dataDocumento || '').slice(0, 4) !== String(anno)) return false;
    if (f.conto === 'ANN') { if (m.stato !== 'ANNULLATO') return false; } else if (m.stato === 'ANNULLATO') return false;
    if (f.mese && String(m.dataDocumento || '').slice(5, 7) !== f.mese) return false;
    if (f.tipo && m.tipoMovimento !== f.tipo) return false;
    if (f.conto && f.conto !== 'ANN') { if (f.conto === 'EST') { if (!m.anticipatoDa) return false; } else { var c = eaContoDi(m.contoFinanziarioId); if (!c || c.tipo !== f.conto || (m.anticipatoDa && !m.rimborso)) return false; } }
    if (f.gest) { var g = eaCentroDi(m); if (f.gest === 'NO' ? !!g : g !== f.gest) return false; }
    if (q) {
      if (qn != null && Math.abs((Number(m.importoEur) || 0) - qn) < 0.005) return true;
      var t = [m.descrizioneUtente, m.note, m.numeroMovimento, eaNomeCat(m), m.anticipatoDa].join(' ').toLowerCase();
      if (q.split(/\s+/).some(function (w) { return t.indexOf(w) < 0; })) return false;
    }
    return true;
  }).sort(function (a, b) { return String(b.dataDocumento || '').localeCompare(String(a.dataDocumento || '')) || String(b.numeroMovimento || '').localeCompare(String(a.numeroMovimento || '')); });
}
function eaRenderListaMov() {
  var L = eaMovFiltrati(), en = 0, us = 0;
  L.forEach(function (m) { if (m.tipoMovimento === 'ENTRATA') en += m.importoEur; else us += m.importoEur; });
  $('m-lista').innerHTML = '<div class="tot-riga"><span>' + L.length + ' movimenti</span><span class="pos">+' + eaEuro(en) + '</span><span class="neg">−' + eaEuro(us) + '</span></div>' +
    L.slice(0, EA.pagMov).map(eaRigaMov).join('') + (L.length > EA.pagMov ? '<button class="btn sec" style="width:100%" onclick="EA.pagMov+=100;eaRenderListaMov()">Mostra altri ' + Math.min(100, L.length - EA.pagMov) + '</button>' : '') +
    (L.length ? '' : '<div class="vuoto">Nessun movimento con questi filtri.</div>');
}
function eaRigaMov(m) {
  var g = eaCentroDi(m), mz = eaMezzoDi(m);
  return '<div class="mov' + (m.stato === 'ANNULLATO' ? ' ann' : '') + '" onclick="eaApriMov(\'' + m.id + '\')"><div class="ri-top"><span>' + eaDataBreve(m.dataDocumento) + (mz ? ' · ' + EA_MEZZI[mz].l : '') + '</span><b class="' + (m.tipoMovimento === 'ENTRATA' ? 'pos' : 'neg') + '">' + (m.tipoMovimento === 'ENTRATA' ? '+' : '−') + eaEuro(m.importoEur) + '</b></div>' +
    '<div class="ri-desc">' + eaEsc(m.descrizioneUtente || m.note || '—') + '</div><div class="ri-sub">' + eaEsc(eaNomeCat(m)) + ' · ' + (g ? EA_CENTRI[g] : '<span class="neg">gestione?</span>') +
    (m.anticipatoDa && m.stato === 'DA_PAGARE' ? ' · <span class="warn">da rimborsare</span>' : '') + (m.stato === 'ANNULLATO' ? ' · annullato' : '') + '</div></div>';
}

// ── scheda di modifica (pannello dal basso; sul PC a destra) ──
function eaApriSheet(html) { $('sheet-c').innerHTML = html; $('sheet').classList.add('on'); $('velo').classList.add('on'); document.body.classList.add('bloc'); }
function eaChiudi() { $('sheet').classList.remove('on'); $('velo').classList.remove('on'); document.body.classList.remove('bloc'); EA.sheetId = null; EA.sheetMod = null; }
function eaApriMov(id) {
  var o = EA.mov[id]; if (!o) return;
  EA.sheetId = id; EA.sheetMod = EA.sheetMod && EA.sheetMod.id === id ? EA.sheetMod : { id: id, c: {} };
  var m = Object.assign({}, o, EA.sheetMod.c), blocc = eaBloccato(o), mz = m.mezzoPagamento && /PERSONAL/.test(m.mezzoPagamento) && m.anticipatoDa ? m.mezzoPagamento : eaMezzoDi(m);
  var mod = Object.keys(EA.sheetMod.c).length > 0;
  var h = '<div class="sheet-h"><b>' + eaEsc(m.numeroMovimento || '') + '</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
    (m.stato === 'ANNULLATO' ? '<div class="card err">Annullato' + (m.motivoAnnullamento ? ': ' + eaEsc(m.motivoAnnullamento) : '') + '</div>' : '') +
    (m.note && m.note !== m.descrizioneUtente ? '<div class="banca">📄 ' + eaEsc(m.note) + '</div>' : '') +
    eaChips('Tipo', [{ v: 'USCITA', l: '➖ Spesa' }, { v: 'ENTRATA', l: '➕ Entrata' }], m.tipoMovimento, blocc ? 'void(' : 'eaSM(\'tipoMovimento\',', false) +
    '<label>Importo' + (blocc ? ' (bloccato: già abbinato all\'estratto o rimborsato)' : '') + '</label><input class="imp" inputmode="decimal" value="' + eaImpCampo(m.importoEur) + '"' + (blocc ? ' disabled' : '') + ' onchange="eaSM(\'importoEur\',eaImp(this.value))">' +
    '<label>Scopo</label><div class="riga"><input id="s-scopo" value="' + eaEsc(m.descrizioneUtente || '') + '" placeholder="a cosa è servita" onchange="eaSMScopo(this.value)"><button class="btn sec ico" onclick="eaDetta(this,$(\'s-scopo\'),eaSMScopo)">🎤</button></div>' +
    eaChipsVoce(m.tipoMovimento, m.categoriaCodice, 'eaSMCat') +
    eaChips('Gestione', Object.keys(EA_CENTRI).map(function (k) { return { v: k, l: EA_CENTRI[k] }; }), eaCentroDi(m), 'eaSM(\'centroCostoCodice\',', !eaCentroDi(m)) +
    eaChips('Pagato con' + (blocc ? ' (bloccato)' : ''), eaMezziPer(m.tipoMovimento).map(function (k) { return { v: k, l: EA_MEZZI[k].l }; }), mz, blocc ? 'void(' : 'eaSMMezzo(', false) +
    '<label>Data</label><input type="date" value="' + (m.dataDocumento || '') + '" onchange="eaSMData(this.value)">' +
    (m.fotoDocId ? '<button class="btn sec" style="width:100%;margin-top:8px" onclick="eaVediFoto(\'' + id + '\')">📷 Vedi foto</button>' : '') +
    (o.tipoMovimento === 'ENTRATA' && o.stato !== 'ANNULLATO' ? '<button class="btn sec" style="width:100%;margin-top:8px" onclick="eaRicevuta(\'' + id + '\')">🧾 Ricevuta' + (o.ricevutaNumero ? ' n. ' + eaEsc(o.ricevutaNumero) : '') + '</button>' : '') +
    '<div class="sheet-az">' +
    '<button class="btn big oro"' + (mod ? '' : ' disabled') + ' onclick="eaSalvaSheet()">💾 Salva</button>' +
    (m.stato === 'ANNULLATO' ? '<button class="btn sec" onclick="eaRipristina(\'' + id + '\')">↩️ Ripristina</button>' : '<button class="btn rosso" onclick="eaAnnullaMov(\'' + id + '\')">🗑️ Annulla questo movimento</button>') + '</div>' +
    '<div class="sub" style="margin-top:10px">' + eaEsc([m.anticipatoDa && m.stato === 'DA_PAGARE' ? 'da rimborsare a ' + m.anticipatoDa : '', m.rimborso ? 'rimborsato il ' + eaDataIt(m.rimborso.data) : '', m.riconciliatoIl ? 'abbinato all\'estratto' : '', (m.correzioni || []).length ? (m.correzioni.length + ' correzioni') : ''].filter(Boolean).join(' · ')) + '</div>';
  eaApriSheet(h);
}
function eaSM(k, v) { if (!EA.sheetMod) return; EA.sheetMod.c[k] = v; if (k === 'tipoMovimento') { var o = Object.assign({}, EA.mov[EA.sheetId], EA.sheetMod.c); if (!eaVoci(v).some(function (x) { return x.cod === o.categoriaCodice; })) EA.sheetMod.c.categoriaCodice = null; } eaApriMov(EA.sheetId); }
function eaSMScopo(v) { var m = Object.assign({}, EA.mov[EA.sheetId], EA.sheetMod.c); var c = eaCambiDaScopo(m, v); Object.assign(EA.sheetMod.c, c); eaApriMov(EA.sheetId); }
function eaSMCat(cod) {
  var m = Object.assign({}, EA.mov[EA.sheetId], EA.sheetMod.c), v = eaVoci(m.tipoMovimento).find(function (x) { return x.cod === cod; });
  EA.sheetMod.c.categoriaCodice = cod;
  if (v && v.std && v.std.centroFisso) EA.sheetMod.c.centroCostoCodice = v.std.centroFisso; else if (v && v.std && !eaCentroDi(m) && v.std.centroDefault) EA.sheetMod.c.centroCostoCodice = v.std.centroDefault;
  eaApriMov(EA.sheetId);
}
function eaSMMezzo(mz) { var m = Object.assign({}, EA.mov[EA.sheetId], EA.sheetMod.c); Object.assign(EA.sheetMod.c, eaCambiMezzo(m, mz)); eaApriMov(EA.sheetId); }
function eaSMData(d) {
  if (!d) return; var o = EA.mov[EA.sheetId], m = Object.assign({}, o, EA.sheetMod.c);
  EA.sheetMod.c.dataDocumento = d;
  if (m.dataPagamento && (m.dataPagamento === o.dataDocumento || !erDaImport(o))) EA.sheetMod.c.dataPagamento = d;
  var a = parseInt(d.slice(0, 4), 10);
  if (a !== o.annoEsercizio) { EA.sheetMod.c.annoEsercizio = a; EA.sheetMod.c.numeroMovimento = ecoNextNumeroMovimento(eaLista().filter(function (x) { return x.annoEsercizio === a; }), a); }
  else { delete EA.sheetMod.c.annoEsercizio; delete EA.sheetMod.c.numeroMovimento; }
  eaApriMov(EA.sheetId);
}
function eaSalvaSheet() {
  var id = EA.sheetId, c = EA.sheetMod.c, m = Object.assign({}, EA.mov[id], c);
  if (!(m.importoEur > 0)) { eaToast('Importo non valido'); return; }
  if (!m.categoriaCodice) { eaToast('Scegli la voce'); return; }
  if (m.stato === 'PAGATO' && !m.contoFinanziarioId) { eaToast('Scegli "Pagato con"'); return; }
  eaModifica(id, c, 'Modifica salvata').then(function () { EA.sheetMod = { id: id, c: {} }; eaChiudi(); eaRinfresca(); }).catch(eaErr);
}
function eaAnnullaMov(id) {
  var m = EA.mov[id];
  var mot = prompt('Annullo ' + eaEuro(m.importoEur) + ' del ' + eaDataIt(m.dataDocumento) + '.\nMotivo:', 'doppione'); if (mot === null) return;
  eaModifica(id, { stato: 'ANNULLATO', motivoAnnullamento: (mot || 'annullato') + ' — app Economia', dataAnnullamento: eaOggi() }, 'Movimento annullato').then(function () { eaChiudi(); eaRinfresca(); }).catch(eaErr);
}
function eaRipristina(id) {
  var m = EA.mov[id], c = (m.correzioni || []).slice().reverse().find(function (x) { return x.prima && x.prima.stato && x.prima.stato !== 'ANNULLATO'; });
  var stato = c ? c.prima.stato : (m.anticipatoDa && !m.rimborso ? 'DA_PAGARE' : 'PAGATO');
  eaModifica(id, { stato: stato, motivoAnnullamento: null, dataAnnullamento: null }, 'Movimento ripristinato').then(function () { eaChiudi(); eaRinfresca(); }).catch(eaErr);
}
function eaVediFoto(id) {
  eaCol().doc('documentiMovimenti').collection(id).doc('foto').get().then(function (d) {
    if (!d.exists) { eaToast('Foto non trovata'); return; }
    var w = window.open(''); w.document.write('<img src="data:image/jpeg;base64,' + d.data().base64 + '" style="max-width:100%">');
  }).catch(eaErr);
}

// ════════ 📊 CONTI E BILANCIO ════════
function eaCalcola() {
  EA.bilAnno = EA.bilAnno || EA.anno;
  var prev = EA.prevTutte[EA.bilAnno] || [];
  return ebCalcola(eaLista(), EA.cfg, EA.conti, prev, { anno: EA.bilAnno, al: EA.bilAnno + '-12-31', conPrevisioni: EA.bil.conPrev, conAnnoPrec: false });
}
function eaRenderConti() {
  var oggi = ebCalcola(eaLista(), EA.cfg, EA.conti, [], { anno: new Date().getFullYear(), al: eaOggi(), conPrevisioni: false }); // v0.3: saldi a oggi
  var r = eaCalcola(), h = '<h3>Dove sono i soldi oggi</h3><div class="saldi">', extra = 0;
  oggi.conti.forEach(function (c) {
    var f = eaFuturi(c.id), v = c.fine, nota = '';
    if (c.tipo === 'CASSA' && f.entrate) { v = eaR2(v + f.entrate); extra += f.entrate; nota = 'compresi ' + eaEuro(f.entrate) + ' già incassati con data futura'; }
    else if (f.n) nota = 'non contati ' + f.n + ' movimenti con data futura (' + (f.entrate ? '+' + eaEuro(f.entrate) : '') + (f.uscite ? ' −' + eaEuro(f.uscite) : '') + ')';
    h += '<div class="saldo"' + (f.n && c.tipo !== 'CASSA' ? ' onclick="eaFuturiVedi(\'' + c.id + '\')" style="cursor:pointer"' : '') + '><div class="s-n">' + (c.tipo === 'BANCA' ? '🏦' : c.tipo === 'CARTA' ? '💳' : c.tipo === 'CASSA' ? '💶' : '') + ' ' + eaEsc(c.nome) + '</div><div class="s-v">' + eaEuro(v) + '</div>' + (nota ? '<div class="sub" style="font-size:13px">' + nota + '</div>' : '') + '</div>';
  });
  oggi.disponibilitaNetta = eaR2(oggi.disponibilitaNetta + extra);
  h += '<div class="saldo"><div class="s-n">👤 Da rimborsare</div><div class="s-v neg">−' + eaEuro(oggi.debiti) + '</div></div></div>' +
    '<div class="tot-big">Disponibile netto: ' + eaEuro(oggi.disponibilitaNetta) + '</div>' +
    '<details class="card"><summary>💶 Cassa e giroconti: conta, prelievo, versamento, ricarica Tasca</summary>' +
    '<label>Conta (quanti contanti ci sono)</label><div class="riga"><input id="c-conta" inputmode="decimal" placeholder="0,00"><button class="btn" onclick="eaContaCassa($(\'c-conta\').value)">OK</button></div>' +
    '<label>Prelievo, versamento o ricarica della Tasca (importo)</label><input id="c-giro" inputmode="decimal" placeholder="0,00"><div class="chips due"><button class="chip" onclick="eaGiroconto(\'PRELIEVO\',$(\'c-giro\').value)">🏦→💶 Prelievo</button><button class="chip" onclick="eaGiroconto(\'VERSAMENTO\',$(\'c-giro\').value)">💶→🏦 Versamento</button></div><div class="chips"><button class="chip" style="flex:1" onclick="eaGiroconto(\'RICARICA\',$(\'c-giro\').value)">🏦→💳 Ricarica carta Tasca</button></div>' +
    (EA.diz.ultimaConta ? '<div class="sub">Ultima conta: ' + eaDataIt(EA.diz.ultimaConta.data) + ' (' + eaEuro(EA.diz.ultimaConta.reale) + ')</div>' : '') + '</details>';
  // bilancio
  var anni = []; for (var y = new Date().getFullYear() + 1; y >= 2023; y--) anni.push(y);
  h += '<h3>Bilancio per gestione</h3><div class="riga"><select onchange="EA.bilAnno=parseInt(this.value,10);eaRenderConti()">' + anni.map(function (y) { return '<option' + (y === EA.bilAnno ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select>' +
    '<label class="tog"><input type="checkbox"' + (EA.bil.conPrev ? ' checked' : '') + ' onchange="EA.bil.conPrev=this.checked;eaRenderConti()"> con previsioni</label></div>';
  var tot = EA.bil.conPrev ? r.totale.totale : r.totale.consuntivo;
  h += '<div class="tot-big ' + (tot < 0 ? 'neg' : 'pos') + '">Risultato ' + r.anno + ': ' + (tot >= 0 ? '+' : '') + eaEuro(tot) + '</div>';
  r.blocchi.forEach(function (b) {
    var ris = EA.bil.conPrev ? b.risultato.totale : b.risultato.consuntivo, ap = EA.bil.aperti[b.codice];
    h += '<div class="card gest"><div class="g-h" onclick="EA.bil.aperti[\'' + b.codice + '\']=!EA.bil.aperti[\'' + b.codice + '\'];eaRenderConti()"><span>' + (EA_CENTRI[b.codice] || '❓ ' + eaEsc(b.descrizione)) + '</span><b class="' + (ris < 0 ? 'neg' : 'pos') + '">' + (ris >= 0 ? '+' : '') + eaEuro(ris) + ' ' + (ap ? '▲' : '▼') + '</b></div>';
    if (ap) ['ENTRATA', 'USCITA'].forEach(function (t) {
      h += '<div class="g-t">' + (t === 'ENTRATA' ? 'Entrate' : 'Uscite') + ' · ' + eaEuro(EA.bil.conPrev ? b.tot[t].totale : b.tot[t].consuntivo) + '</div>';
      b[t].forEach(function (x) {
        h += '<div class="g-r" onclick="eaDrill(\'' + b.codice + '\',\'' + t + '\',\'' + eaEsc(x.chiave) + '\',\'' + eaEsc(x.descrizione).replace(/'/g, '') + '\')"><span>' + eaEsc(x.descrizione) + ' <small>(' + x.n + ')</small>' +
          (EA.bil.conPrev && x.previsto ? '<br><small>di cui previsto ' + eaEuro(x.previsto) + '</small>' : '') + '</span><b>' + eaEuro(EA.bil.conPrev ? x.totale : x.consuntivo) + ' ›</b></div>';
      });
    });
    h += '</div>';
  });
  var ct = r.controlli;
  if (ct.senzaGestione.length || ct.daDescrivere) h += '<div class="card warnc" onclick="eaVai(\'sistema\')">⚠️ ' + [ct.senzaGestione.length ? ct.senzaGestione.length + ' senza gestione' : '', ct.daDescrivere ? ct.daDescrivere + ' senza scopo' : ''].filter(Boolean).join(' · ') + ' → Da sistemare</div>';
  h += '<div class="riga"><button class="btn sec" onclick="eaStampa()">🖨️ Stampa</button><button class="btn sec" onclick="eaCSV()">⬇️ CSV</button></div>' +
    '<button class="btn sec" style="width:100%" onclick="eaRelazione()">📑 Relazione annuale ' + EA.bilAnno + ' (consuntivo, per consiglio e assemblea)</button>';
  h += eaHtmlPrevisioni();
  $('main').innerHTML = h;
}
function eaFuturiVedi(contoId) {
  var oggi = eaOggi(), L = eaLista().filter(function (m) { var d = m.dataPagamento || m.dataDocumento || ''; return m.contoFinanziarioId === contoId && m.stato !== 'ANNULLATO' && m.stato !== 'DA_PAGARE' && d > oggi; });
  EA.drill = null; $('drill').classList.add('on');
  $('drill').innerHTML = '<div class="drill-h"><button class="x" onclick="$(\'drill\').classList.remove(\'on\')">‹ Indietro</button><b>Con data futura</b></div><div class="sub">Pagati ma con data dopo oggi: non contano nel saldo di oggi. Se sono già avvenuti, correggi la data.</div>' + L.map(eaRigaMov).join('');
}
function eaDrill(centro, tipo, chiave, descr) { EA.drill = { centro: centro, tipo: tipo, chiave: chiave, descr: descr }; $('drill').classList.add('on'); eaRenderDrill(); }
function eaRenderDrill() {
  var d = EA.drill, anno = EA.bilAnno, tot = 0;
  var L = eaLista().filter(function (m) { var k = eaClass(m, anno, anno + '-12-31'); return k && k.centro === d.centro && k.tipo === d.tipo && k.chiave === d.chiave; })
    .sort(function (a, b) { return String(b.dataDocumento).localeCompare(String(a.dataDocumento)); });
  L.forEach(function (m) { tot += m.importoEur; });
  var prev = (EA.prevTutte[anno] || []).filter(function (p) { return p.centro === d.centro && p.tipo === d.tipo && p.categoria === d.chiave; });
  $('drill').innerHTML = '<div class="drill-h"><button class="x" onclick="$(\'drill\').classList.remove(\'on\');EA.drill=null;eaRenderConti()">‹ Indietro</button><b>' + eaEsc(d.descr) + '</b></div>' +
    '<div class="sub">' + (EA_CENTRI[d.centro] || d.centro) + ' · ' + anno + ' · ' + L.length + ' movimenti · ' + eaEuro(tot) + '</div>' +
    (prev.length ? '<div class="card">Previsto: ' + prev.map(function (p) { return eaEuro(p.importo) + (p.nota ? ' (' + eaEsc(p.nota) + ')' : ''); }).join(', ') + '</div>' : '') +
    L.map(eaRigaMov).join('') + '<div class="sub">Tocca un movimento per correggerlo: il totale si aggiorna subito.</div>';
}
// previsioni: si modificano in loco e si salvano da sole
function eaHtmlPrevisioni() {
  var anno = EA.bilAnno, P = EA.prevTutte[anno] || [];
  var h = '<details class="card"' + (EA.bil.prevAperte ? ' open' : '') + ' ontoggle="EA.bil.prevAperte=this.open"><summary>🔮 Previsioni ' + anno + ' (' + P.length + ')</summary>';
  P.forEach(function (p) {
    var voci = eaVociStd(p.tipo);
    h += '<div class="prev"><div class="riga"><select onchange="eaPrev(\'' + p.id + '\',\'tipo\',this.value)"><option value="USCITA"' + (p.tipo === 'USCITA' ? ' selected' : '') + '>Spesa</option><option value="ENTRATA"' + (p.tipo === 'ENTRATA' ? ' selected' : '') + '>Entrata</option></select>' +
      '<select onchange="eaPrev(\'' + p.id + '\',\'centro\',this.value)">' + Object.keys(EA_CENTRI).map(function (k) { return '<option value="' + k + '"' + (p.centro === k ? ' selected' : '') + '>' + EA_CENTRI[k] + '</option>'; }).join('') + '</select></div>' +
      '<select onchange="eaPrev(\'' + p.id + '\',\'categoria\',this.value)">' + voci.map(function (s) { return '<option value="' + s.codice + '"' + (p.categoria === s.codice ? ' selected' : '') + '>' + eaEsc(s.descrizione) + '</option>'; }).join('') + '</select>' +
      '<div class="riga"><input inputmode="decimal" class="imp" value="' + eaImpCampo(p.importo) + '" onchange="eaPrev(\'' + p.id + '\',\'importo\',eaImp(this.value)||0)"><button class="btn rosso ico" onclick="eaPrevTogli(\'' + p.id + '\')">🗑️</button></div>' +
      '<input placeholder="nota" value="' + eaEsc(p.nota || '') + '" onchange="eaPrev(\'' + p.id + '\',\'nota\',this.value)"></div>';
  });
  return h + '<button class="btn" onclick="eaPrevAggiungi()">➕ Aggiungi previsione</button></details>';
}
function eaVociStd(tipo) { return ER_CATEGORIE.filter(function (s) { return !s.tipo || s.tipo === tipo; }); }
function eaPrevSalva(msg, prima) {
  var anno = EA.bilAnno;
  eaSetDoc(eaCol().doc('economiaPrevisioni'), { v: JSON.stringify(EA.prevTutte) }).then(function () {
    eaRenderConti();
    eaToast('✅ ' + msg, prima ? function () { EA.prevTutte[anno] = prima; eaPrevSalva('Previsioni ripristinate'); } : null);
  }).catch(eaErr);
}
function eaPrev(id, k, v) {
  var anno = EA.bilAnno, P = EA.prevTutte[anno] || [], prima = JSON.parse(JSON.stringify(P)), p = P.find(function (x) { return x.id === id; }); if (!p) return;
  p[k] = v; if (k === 'tipo' && !eaVociStd(v).some(function (s) { return s.codice === p.categoria; })) p.categoria = eaVociStd(v)[0].codice;
  eaPrevSalva('Previsione salvata', prima);
}
function eaPrevTogli(id) { var anno = EA.bilAnno, prima = JSON.parse(JSON.stringify(EA.prevTutte[anno] || [])); EA.prevTutte[anno] = prima.filter(function (x) { return x.id !== id; }); eaPrevSalva('Previsione tolta', prima); }
function eaPrevAggiungi() {
  var anno = EA.bilAnno, prima = JSON.parse(JSON.stringify(EA.prevTutte[anno] || []));
  EA.prevTutte[anno] = prima.concat([{ id: 'PRV' + Date.now().toString(36), centro: 'PALESTRA', tipo: 'USCITA', categoria: 'UTENZE', importo: 0, nota: '' }]); EA.bil.prevAperte = true;
  eaPrevSalva('Previsione aggiunta: scrivi l\'importo', prima);
}
function eaPrepEB() { EB.ultimo = eaCalcola(); EB.anno = EA.bilAnno; EB.conPrevisioni = EA.bil.conPrev; EB.conAnnoPrec = false; }
function eaStampa() { eaPrepEB(); ebStampa(); }
function eaCSV() { eaPrepEB(); ebCSV(); }
if (typeof esEuro === 'undefined') { window.esEuro = eaEuro; window.esEsc = eaEsc; }

// ════════ MENU ════════
function eaMenu() {
  $('sheet-c').innerHTML = '<div class="sheet-h"><b>Altro</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
    (EA.prova ? '<button class="pick" onclick="eaImpostaProva(false)">🧪 Esci dalla modalità prova</button>' : '<button class="pick" onclick="eaImpostaProva(true)">🧪 Modalità prova (non salva niente)</button>') +
    '<button class="pick" onclick="eaRicaricaTutto()">🔄 Ricarica tutti i movimenti</button>' +
    '<a class="pick" href="spese-rapide.html">🎙️ Dittafono (note, conta, affitti)</a>' +
    '<a class="pick" href="basket052441.html">🏀 Gestionale (import estratti PDF, pagamenti atleti)</a>' +
    '<a class="pick" href="basket052441-admin.html">⚙️ Admin (categorie, conti, sistemazione)</a>' +
    '<button class="pick" onclick="firebase.auth().signOut()">🚪 Esci (' + eaEsc(EA.utente) + ')</button>' +
    '<details><summary class="sub">Registro tecnico · ' + EA_BUILD + '</summary><pre class="log">' + eaEsc(EA.log.join('\n')) + '</pre></details>';
  $('sheet').classList.add('on'); $('velo').classList.add('on');
}
function eaChiudiMenu() { eaChiudi(); }

// ════════ v0.4: MODALITA' PROVA ════════
EA.prova = (function () { try { return localStorage.getItem('ea_prova') === '1'; } catch (e) { return false; } })();
function eaBatch() {
  if (!EA.prova) return _db.batch();
  return { set: function () { }, commit: function () { return Promise.resolve(); } };
}
function eaSetDoc(ref, dati) { return EA.prova ? Promise.resolve() : ref.set(dati); }
function eaBannerProva() {
  var b = $('prova-bar'); if (!b) return;
  b.style.display = EA.prova ? '' : 'none';
  document.body.classList.toggle('in-prova', !!EA.prova);
}
function eaImpostaProva(v) {
  if (!v && !confirm('Esco dalla prova: tutto quello che hai registrato in prova sparisce e ricarico i dati veri. Va bene?')) return;
  EA.prova = !!v; try { localStorage.setItem('ea_prova', v ? '1' : '0'); } catch (e) { }
  eaChiudi(); eaBannerProva(); EA.r = null;
  if (!v) { eaCarica(); eaToast('Prova finita: dati veri ricaricati'); }
  else { eaRinfresca(true); eaToast('🧪 Modalità prova: niente viene salvato'); }
}

// ════════ v0.4: DATI DEL GESTIONALE (atleti e pagamenti, sola lettura) e NOTE DEL DITTAFONO ════════
EA.atleti = []; EA.pagamenti = {}; EA.note = [];
function eaCaricaExtra() {
  var a = Promise.all([eaCol().doc('atleti').get(), eaCol().doc('pagamenti').get()]).then(function (r) {
    EA.atleti = eaJson(r[0], [], 'atleti') || []; EA.pagamenti = eaJson(r[1], {}, 'pagamenti') || {};
  }).catch(function (e) { eaLog('Atleti/pagamenti non letti: ' + e.message, 'err'); });
  var n = eaCol().doc('dittafono').collection('note').where('stato', '==', 'NUOVA').get().then(function (snap) {
    EA.note = []; snap.forEach(function (d) { var x = d.data(); if (x.tipo === 'SPESA' || x.tipo === 'INCASSO') EA.note.push(x); });
  }).catch(function (e) { eaLog('Note del dittafono non lette: ' + e.message, 'err'); });
  return Promise.all([a, n]);
}
function eaInizioStagione() { var o = new Date(); return (o.getMonth() >= 8 ? o.getFullYear() : o.getFullYear() - 1) + '-09-01'; }
function eaPagamentiScollegati() {
  var ini = eaInizioStagione(), out = [];
  Object.keys(EA.pagamenti || {}).forEach(function (k) {
    var id = parseInt(k, 10), a = (EA.atleti || []).find(function (x) { return x.id === id; }) || { cog: '?', nom: '' };
    (EA.pagamenti[k] || []).forEach(function (p) {
      if (!p || !(+p.importo > 0) || String(p.data) < ini) return;
      var m = p.movId && EA.mov[p.movId];
      if (m && m.stato !== 'ANNULLATO') return;
      out.push({ nome: ((a.cog || '') + ' ' + (a.nom || '')).trim(), data: p.data, importo: +p.importo, tipo: p.tipo || '' });
    });
  });
  return out.sort(function (x, y) { return String(x.data).localeCompare(String(y.data)); });
}
function eaNotaElaborata(notaId, m) {
  var n = EA.note.find(function (x) { return x.id === notaId; }); if (!n) return;
  var c = JSON.parse(JSON.stringify(n)), adesso = new Date().toISOString();
  c.stato = 'ELABORATA'; c.collegamenti = (n.collegamenti || []).concat([{ tipo: 'MOVIMENTO', id: m.id, numero: m.numeroMovimento, il: adesso }]);
  c.storia = (n.storia || []).concat([{ il: adesso, da: EA.utente, azione: 'registrata da app Economia come ' + m.numeroMovimento }]);
  eaSetDoc(eaCol().doc('dittafono').collection('note').doc(n.id), c).then(function () { EA.note = EA.note.filter(function (x) { return x.id !== notaId; }); eaRinfresca(); })
    .catch(function (e) { eaLog('Nota non aggiornata: ' + e.message, 'err'); });
}
function eaNotaRegistra(id) {
  var n = EA.note.find(function (x) { return x.id === id; }); if (!n) return;
  eaVai('registra'); eaInterpreta(n.testo || '');
  if (n.tipo === 'INCASSO' && EA.r.tipo !== 'ENTRATA') { EA.r.tipo = 'ENTRATA'; if (eaMezziPer('ENTRATA').indexOf(EA.r.mezzo) < 0) EA.r.mezzo = null; }
  var d = new Date(n.creataIl);
  if (!isNaN(d) && !/\b(ieri|altro ieri|l'altro ieri)\b/i.test(n.testo || '')) EA.r.data = eaISO(d);
  EA.r.notaId = id; eaRenderRegistra();
  eaToast('🎙️ Nota caricata: controlla e Salva');
}
function eaNotaScarta(id) {
  var n = EA.note.find(function (x) { return x.id === id; }); if (!n) return;
  if (!confirm('Scarto la nota? Resta nell\'archivio del Dittafono.')) return;
  var c = JSON.parse(JSON.stringify(n)), adesso = new Date().toISOString();
  c.stato = 'SCARTATA'; c.storia = (n.storia || []).concat([{ il: adesso, da: EA.utente, azione: 'scartata da app Economia' }]);
  eaSetDoc(eaCol().doc('dittafono').collection('note').doc(id), c).then(function () { EA.note = EA.note.filter(function (x) { return x.id !== id; }); eaRinfresca(); eaToast('Nota scartata'); }).catch(eaErr);
}

// ════════ v0.4: RICEVUTA PDF (stessa numerazione del gestionale: doc ricevute) ════════
function eaRicevuta(movId) {
  var m = EA.mov[movId]; if (!m) return;
  var h = '<div class="sheet-h"><b>🧾 Ricevuta ' + eaEuro(m.importoEur) + '</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
    (m.ricevutaNumero ? '<div class="sub">Ricevuta già emessa: n. ' + eaEsc(m.ricevutaNumero) + ' (la rifaccio con lo stesso numero)</div>' : '') +
    '<label>Ricevuto da (nome e cognome)</label><input id="rc-pag" value="' + eaEsc(m.ricevutaPagante || '') + '" placeholder="es. Mario Rossi">' +
    '<label>Causale</label><input id="rc-cau" value="' + eaEsc(m.ricevutaCausale || m.descrizioneUtente || eaNomeCat(m)) + '">' +
    '<button class="btn big oro" onclick="eaRicevutaCrea(\'' + movId + '\')">Crea ricevuta</button><div id="rc-out"></div>';
  eaApriSheet(h);
}
function eaRicevutaCrea(movId) {
  var m = EA.mov[movId], pag = $('rc-pag').value.trim(), cau = $('rc-cau').value.trim();
  if (!pag) { eaToast('Scrivi chi ha pagato'); return; }
  if (typeof dpRicevutaPDF !== 'function' || !window.jspdf) { alert('Modulo PDF non caricato: controlla la connessione e riapri l\'app.'); return; }
  var oggi = eaOggi(), adesso = new Date().toISOString(), numero = m.ricevutaNumero || null;
  var metodo = eaMezzoDi(m) === 'CONTANTI_CASSA' ? 'Contanti' : 'Bonifico';
  var crea = function () {
    var doc = dpRicevutaPDF({ numero: numero, dataEmissione: oggi, pagante: pag, importo: m.importoEur, causale: cau, atleta: null, metodo: metodo, dataPagamento: m.dataPagamento || m.dataDocumento });
    dpMostraAzioni('rc-out', doc, 'Ricevuta_' + numero + '.pdf', 'Ricevuta n. ' + numero + ' – ASD Basket Campodarsego');
    eaModifica(movId, { ricevutaNumero: numero, ricevutaPagante: pag, ricevutaCausale: cau }, 'Ricevuta ' + numero, true).catch(function () { });
  };
  if (numero) { crea(); return; }
  if (EA.prova) { numero = 'PROVA'; crea(); return; }
  var ref = eaCol().doc('ricevute');
  _db.runTransaction(function (tx) {
    return tx.get(ref).then(function (d) {
      var arr = d.exists && d.data().v ? JSON.parse(d.data().v) : [], anno = oggi.slice(0, 4), max = 0;
      arr.forEach(function (r) { if (r.numero && String(r.numero).indexOf(anno + '-') === 0) { var k = parseInt(String(r.numero).split('-')[1], 10) || 0; if (k > max) max = k; } });
      numero = anno + '-' + String(max + 1).padStart(3, '0');
      arr.push({ numero: numero, pagante: pag, importo: m.importoEur, data: m.dataDocumento, tipo: cau, detraibile: false, emessa: adesso, origine: 'economia', movId: movId });
      tx.set(ref, { v: JSON.stringify(arr), ts: adesso, da: 'economia ' + EA.utente });
    });
  }).then(crea).catch(eaErr);
}

// ════════ v0.4: ESTRATTI (PDF BCC, PDF Tasca, CSV Tasca) ════════
var EA_IMP = null;
function diag(m, t) { eaLog(m, t === 'err' ? 'err' : ''); }
function loadPdfJs(cb) {
  if (window.pdfjsLib) { cb(); return; }
  var sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  sc.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; cb(); };
  sc.onerror = function () { alert('Lettore PDF non scaricato: controlla la connessione.'); };
  document.head.appendChild(sc);
}
function eaShimImport() {
  window.ecoConfigCache = EA.cfg; window.ecoMovimenti = eaLista().filter(function (m) { return m.stato !== 'ANNULLATO'; }).map(function (m) { // righe gia' importate: la descrizione dell'estratto e' nelle note
    if (m.descrizioneEstratto || !erDaImport(m)) return m; var c = Object.assign({}, m); c.descrizioneEstratto = String(m.note || '').replace(/\s*\[[A-Z]+-IMPORT[^\]]*\]\s*$/, ''); return c; });
  window.ecoAnnoCorrente = new Date().getFullYear(); window.DB = { atleti: EA.atleti || [], pagamenti: EA.pagamenti || {} };
}
function eaImportFile(inp) {
  var files = Array.from(inp.files || []); inp.value = ''; if (!files.length) return;
  eaShimImport(); EA_IMP = { righe: [], file: files.map(function (f) { return f.name; }).join(', ') };
  eaApriSheet('<div class="sheet-h"><b>📄 Leggo l\'estratto…</b><button class="x" onclick="eaChiudi()">✕</button></div><div class="vuoto">Un momento…</div>');
  var fatti = 0, fine = function () { if (++fatti === files.length) eaImportMostra(); };
  files.forEach(function (f) {
    if (/\.csv$/i.test(f.name) || /csv|text/.test(f.type)) {
      var rd = new FileReader();
      rd.onload = function () {
        try { EA_IMP.righe = EA_IMP.righe.concat(eaImportCSV(String(rd.result))); } catch (e) { alert(f.name + ': ' + e.message); }
        fine();
      };
      rd.readAsText(f, 'utf-8'); return;
    }
    loadPdfJs(function () {
      ecoImportEstraiTestoPDF(f, function (txt, pagine) {
        try {
          var tipo = ecoImportRilevaTipoPDF(txt);
          var r = tipo === 'CARTA' ? ecoImportPreparaElencoCarta(txt) : ecoImportPreparaElenco(ecoImportRiordinaRigheBanca(pagine), EA_IMP.righe);
          r.forEach(function (x) { x.fonte = x.fonte || (tipo === 'CARTA' ? 'CARTA' : 'BANCA'); });
          EA_IMP.righe = EA_IMP.righe.concat(r);
          eaLog(f.name + ': ' + tipo + ', ' + r.length + ' righe');
        } catch (e) { eaLog(f.name + ': ' + e.message, 'err'); alert(f.name + ': non letto (' + e.message + ')'); }
        fine();
      }, function (e) { alert(f.name + ': PDF non leggibile (' + e.message + ')'); fine(); });
    });
  });
}
// CSV della carta Tasca: data;descrizione;importo (data ISO o gg/mm/aaaa, importo con segno)
function eaImportCSV(txt) {
  var righe = [];
  txt.replace(/^﻿/, '').split(/\r?\n/).forEach(function (l, i) {
    var c = l.split(';'); if (c.length < 3 || (i === 0 && /data/i.test(c[0]))) return;
    var d = c[0].trim(), imp = parseFloat(String(c[c.length - 1]).trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) d = d.split('-').reverse().join('/');
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(d) || isNaN(imp)) return;
    righe.push({ dataContabile: d, dataValuta: d, importo: imp, descrizione: c.slice(1, c.length - 1).join(';').trim() });
  });
  if (!righe.length) throw new Error('nessuna riga riconosciuta (servono le colonne data;descrizione;importo)');
  var orig = window.ecoImportEstraiRigheCarta;
  try { window.ecoImportEstraiRigheCarta = function () { return righe; }; return ecoImportPreparaElencoCarta(''); }
  finally { window.ecoImportEstraiRigheCarta = orig; }
}
function eaImportMostra() {
  var R = EA_IMP.righe, gia = R.filter(function (e) { return e.duplicato && !e.riconcilia; }), abb = R.filter(function (e) { return e.riconcilia; }), nuove = R.filter(function (e) { return !e.duplicato && !e.riconcilia; });
  nuove.forEach(function (e) { if (e._sel === undefined) e._sel = !e.possibileDuplicato && !e.verifica; if (e._centro === undefined) e._centro = ecoImportCentro(e, e.importo >= 0 ? 'ENTRATA' : 'USCITA'); });
  var h = '<div class="sheet-h"><b>📄 Estratto</b><button class="x" onclick="eaChiudi()">✕</button></div>' +
    '<div class="sub">' + eaEsc(EA_IMP.file) + '</div>' +
    '<div class="saldi" style="margin:10px 0"><div class="saldo"><div class="s-n">Già presenti</div><div class="s-v">' + gia.length + '</div></div>' +
    '<div class="saldo"><div class="s-n">Spese già registrate da abbinare</div><div class="s-v">' + abb.length + '</div></div>' +
    '<div class="saldo"><div class="s-n">Nuove</div><div class="s-v">' + nuove.length + '</div></div></div>';
  nuove.forEach(function (e) {
    var i = R.indexOf(e), tipo = e.importo >= 0 ? 'ENTRATA' : 'USCITA';
    h += '<div class="card"><label class="check"><input type="checkbox"' + (e._sel ? ' checked' : '') + ' onchange="EA_IMP.righe[' + i + ']._sel=this.checked"><div style="flex:1">' +
      '<div class="ri-top"><span>' + eaEsc(e.dataContabile) + ' · ' + (e.fonte === 'CARTA' ? '💳 Tasca' : '🏦 BCC') + '</span><b class="' + (tipo === 'ENTRATA' ? 'pos' : 'neg') + '">' + (tipo === 'ENTRATA' ? '+' : '−') + eaEuro(Math.abs(e.importo)) + '</b></div>' +
      '<div class="ri-desc">' + eaEsc(e.descrizione) + '</div>' +
      '<div class="ri-sub">' + eaEsc(e.categoriaCodice ? eaDescrCatStd(e.categoriaCodice, tipo) : 'voce da scegliere') + (e._centro ? ' · ' + EA_CENTRI[e._centro] : '') + (e.atleta ? ' · 🏀 ' + eaEsc(e.atleta.cog + ' ' + (e.atleta.nom || '')) : '') + '</div>' +
      (e.possibileDuplicato ? '<div class="warn">⚠️ forse già registrata: controlla</div>' : '') + (e.verifica ? '<div class="warn">Ricarica della carta: di solito è già registrata come giroconto</div>' : '') +
      '</div></label><input placeholder="Scopo (facoltativo)" value="' + eaEsc(e._scopo || '') + '" onchange="EA_IMP.righe[' + i + ']._scopo=this.value"></div>';
  });
  if (!nuove.length && !abb.length) h += '<div class="vuoto">Niente di nuovo: l\'estratto è già tutto registrato. ✅</div>';
  else h += '<button class="btn big oro" onclick="eaImportConferma()">Registra ' + (nuove.length ? 'le nuove' : '') + (abb.length ? (nuove.length ? ' e ' : '') + 'abbina' : '') + '</button>' +
    '<div class="sub">Quelle senza voce, gestione o scopo finiscono in 📥 Da sistemare.</div>';
  eaApriSheet(h);
}
function eaImportConferma() {
  var R = EA_IMP.righe, adesso = new Date().toISOString(), lista = [], cartaC = eaConto('CARTA'), bancaC = eaConto('BANCA'), errori = [];
  if (!bancaC) { alert('Manca il conto BCC.'); return; }
  R.filter(function (e) { return !e.duplicato && !e.riconcilia && e._sel; }).forEach(function (e) {
    var tipo = e.importo >= 0 ? 'ENTRATA' : 'USCITA', dd = ecoImportISOData(e.dataContabile), anno = parseInt(dd.slice(0, 4), 10), carta = e.fonte === 'CARTA';
    var std = e.categoriaCodice ? null : erCategoriaDaTesto((e._scopo || '') + ' ' + e.descrizione, tipo);
    var m = { id: ecoNewId('MOV'), tipoMovimento: tipo, importoEur: eaR2(Math.abs(e.importo)), categoriaCodice: e.categoriaCodice || (std ? eaCodDaStd(std.codice, tipo) : null), sottocategoriaCodice: null,
      centroCostoCodice: e._centro || null, contoFinanziarioId: carta && cartaC ? cartaC.id : bancaC.id, dataDocumento: dd, dataScadenza: null, annoEsercizio: anno, numeroDocumento: null,
      note: String(e.descrizione || '').substring(0, 300), descrizioneUtente: (e._scopo || '').trim() || null, stato: 'PAGATO', dataPagamento: ecoImportISOData(e.dataValuta) || dd,
      metodoPagamento: carta ? 'carta' : 'bonifico', mezzoPagamento: carta ? 'CARTA_TASCA' : 'BONIFICO', fonte: carta ? 'CARTA' : 'BANCA', riferimentoBancario: e.riferimento ? e.riferimento.valore : null,
      dataRegistrazione: adesso, createdAt: adesso, createdBy: EA.utente, updatedAt: adesso, updatedBy: EA.utente, origine: 'IMPORT_ESTRATTO_APP', atletaId: e.atleta ? e.atleta.id : null };
    if (!m.categoriaCodice) m.categoriaCodice = eaCodDaStd('ALTRO', tipo) || (eaVoci(tipo)[0] || {}).cod;
    var movAnno = eaLista().filter(function (x) { return x.annoEsercizio === anno; }).concat(lista);
    m.numeroMovimento = ecoNextNumeroMovimento(movAnno, anno);
    var v = ecoValidaMovimento(m, EA.cfg, {});
    if (!v.valido) { errori.push(e.dataContabile + ' ' + e.importo + ': ' + v.errori.join(', ')); return; }
    lista.push(m);
  });
  R.filter(function (e) { return e.riconcilia; }).forEach(function (e) {
    (e.riconcilia || []).forEach(function (id) {
      var o = EA.mov[id]; if (!o) return;
      var m = JSON.parse(JSON.stringify(o));
      m.daRiconciliare = false; m.riconciliatoIl = adesso; m.dataContabileEstratto = ecoImportISOData(e.dataContabile); m.dataValutaEstratto = ecoImportISOData(e.dataValuta);
      m.descrizioneEstratto = String(e.descrizione || '').substring(0, 200); if (!m.riferimentoBancario && e.riferimento && e.riconciliaTipo !== 'RIMBORSO') m.riferimentoBancario = e.riferimento.valore;
      m.updatedAt = adesso; m.updatedBy = EA.utente; lista.push(m);
    });
  });
  if (!lista.length) { alert('Niente da registrare.' + (errori.length ? '\n' + errori.join('\n') : '')); return; }
  var blocchi = []; for (var i = 0; i < lista.length; i += 400) blocchi.push(lista.slice(i, i + 400));
  blocchi.reduce(function (p, b) { return p.then(function () { return eaScrivi(b); }); }, Promise.resolve()).then(function () {
    eaChiudi(); eaRinfresca();
    eaToast('✅ Estratto registrato: ' + lista.length + ' movimenti' + (errori.length ? ' (' + errori.length + ' saltati)' : ''));
    if (errori.length) alert('Righe non registrate:\n' + errori.join('\n'));
  }).catch(eaErr);
}

// ════════ v0.4: RELAZIONE ANNUALE (consuntivo al 31/12, per il consiglio e l'assemblea) ════════
// Risultati ufficiali degli anni chiusi (dai bilanci approvati) e utilizzi gratuiti della palestra (stima 01/12/2026, ore a stagione).
var EA_STORICO = { 2023: -5061.11, 2024: 6452.37, 2025: 3019.28 };
var EA_USI_GRATUITI = [['Scuola (orario affisso)', 416], ['Centro diurno', 66], ['APIS', 90], ['Difesa personale (Comune, terminata 27/11/2026)', 8]];
var EA_TARIFFA = 14;
function eaRelazione() {
  var anno = EA.bilAnno || EA.anno, r = ebCalcola(eaLista(), EA.cfg, EA.conti, [], { anno: anno, al: anno + '-12-31', conPrevisioni: false, conAnnoPrec: false });
  var E = function (n) { return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; };
  var DA = function (t) { return '<span class="da">[' + t + ']</span>'; };
  var ris = r.totale.consuntivo, pal = r.blocchi.find(function (b) { return b.codice === 'PALESTRA'; });
  var righe = r.blocchi.map(function (b) { return '<tr><td>' + eaEsc(b.descrizione) + '</td><td class="n">' + E(b.tot.ENTRATA.consuntivo) + '</td><td class="n">' + E(b.tot.USCITA.consuntivo) + '</td><td class="n">' + E(b.risultato.consuntivo) + '</td></tr>'; }).join('');
  var storico = Object.keys(EA_STORICO).filter(function (y) { return +y < anno; }).map(function (y) { return '<tr><td>' + y + ' (bilancio approvato)</td><td class="n">' + E(EA_STORICO[y]) + '</td></tr>'; }).join('') +
    '<tr><td><b>' + anno + '</b></td><td class="n"><b>' + E(ris) + '</b></td></tr>';
  var conti = r.conti.map(function (c) { return '<tr><td>' + eaEsc(c.nome) + '</td><td class="n">' + E(c.fine) + '</td></tr>'; }).join('') + (r.debiti ? '<tr><td>Spese anticipate da rimborsare</td><td class="n">−' + E(r.debiti) + '</td></tr>' : '') +
    '<tr><td><b>Disponibilità netta al 31/12/' + anno + '</b></td><td class="n"><b>' + E(r.disponibilitaNetta) + '</b></td></tr>';
  var oreTot = EA_USI_GRATUITI.reduce(function (s, x) { return s + x[1]; }, 0);
  var usi = EA_USI_GRATUITI.map(function (x) { return '<tr><td>' + x[0] + '</td><td class="n">' + x[1] + '</td><td class="n">' + E(x[1] * EA_TARIFFA) + '</td></tr>'; }).join('') +
    '<tr><td><b>Totale</b></td><td class="n"><b>' + oreTot + '</b></td><td class="n"><b>' + E(oreTot * EA_TARIFFA) + '</b></td></tr>';
  var avviso = r.controlli.senzaGestione.length || r.controlli.daDescrivere ? '<p class="da">Attenzione: ' + r.controlli.senzaGestione.length + ' movimenti senza gestione e ' + r.controlli.daDescrivere + ' spese senza scopo. Sistemali prima di presentare la relazione.</p>' : '';
  var css = 'body{font-family:Arial,sans-serif;font-size:13px;color:#111;max-width:760px;margin:20px auto;line-height:1.45}h1{font-size:19px}h2{font-size:15px;margin-top:22px;border-bottom:1px solid #999}' +
    'table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left}.n{text-align:right;white-space:nowrap}.da{background:#fff3b0}' +
    '@media print{.da{background:#fff3b0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.noprint{display:none}}';
  var html = '<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>Relazione ' + anno + '</title><style>' + (typeof EB_CSS_STAMPA !== 'undefined' ? EB_CSS_STAMPA : '') + css + '</style></head><body>' +
    '<p class="noprint da">Bozza generata dall\'app il ' + eaDataIt(eaOggi()) + '. Le parti evidenziate in giallo vanno completate o controllate. Per il PDF: menu del browser → Stampa → Salva come PDF.</p>' +
    '<div style="font-weight:bold">ASD Basket Campodarsego</div><h1>Relazione del Consiglio Direttivo sul rendiconto economico-finanziario ' + anno + '</h1>' +
    '<p>Il Consiglio Direttivo presenta all\'assemblea dei soci il rendiconto dell\'esercizio ' + anno + ' (1 gennaio – 31 dicembre), predisposto secondo l\'art. 13 dello statuto. I conti della gestione della palestra comunale di Via Hermagor sono tenuti separati, come richiesto dalla convenzione con il Comune.</p>' + avviso +
    '<h2>1. Risultato dell\'esercizio</h2><table><tr><th>Gestione</th><th class="n">Entrate</th><th class="n">Uscite</th><th class="n">Risultato</th></tr>' + righe +
    '<tr><td><b>Totale associazione</b></td><td class="n"><b>' + E(r.blocchi.reduce(function (s, b) { return s + b.tot.ENTRATA.consuntivo; }, 0)) + '</b></td><td class="n"><b>' + E(r.blocchi.reduce(function (s, b) { return s + b.tot.USCITA.consuntivo; }, 0)) + '</b></td><td class="n"><b>' + E(ris) + '</b></td></tr></table>' +
    '<p>L\'esercizio chiude con ' + (ris >= 0 ? 'un avanzo' : 'un disavanzo') + ' di ' + E(Math.abs(ris)) + '. ' + DA('commento: cause principali del risultato, fatti di rilievo dell\'anno') + '</p>' +
    '<h2>2. Andamento negli anni</h2><table><tr><th>Anno</th><th class="n">Risultato</th></tr>' + storico + '</table>' +
    '<p>' + DA('commento sull\'andamento: entrate della palestra spostate tra un anno e l\'altro per la fatturazione, contributi in due rate, investimenti') + '</p>' +
    '<h2>3. Gestione della palestra comunale</h2>' + (pal ? '<p>Entrate ' + E(pal.tot.ENTRATA.consuntivo) + ', uscite ' + E(pal.tot.USCITA.consuntivo) + ', risultato ' + E(pal.risultato.consuntivo) + '. Il dettaglio per voce è nell\'allegato.</p>' : '') +
    '<p>La gestione dell\'impianto (apertura, custodia, controllo degli accessi, organizzazione degli orari, rapporti con gli utilizzatori) è svolta gratuitamente dal presidente e non compare tra i costi. ' +
    'Nel corso dell\'anno sono proseguiti gli interventi per automatizzare le pulizie e migliorare il controllo degli accessi e i consumi. ' + DA('interventi dell\'anno da elencare') + '</p>' +
    '<p>La palestra è messa a disposizione gratuitamente di scuola, centro diurno, APIS e iniziative del Comune. Valore delle ore assegnate in una stagione, alla tariffa approvata di ' + EA_TARIFFA + ' €/ora:</p>' +
    '<table><tr><th>Utilizzatore</th><th class="n">Ore</th><th class="n">Valore</th></tr>' + usi + '</table><p>' + DA('ore da confermare con l\'orario effettivo della stagione') + '</p>' +
    '<h2>4. Situazione finanziaria al 31/12/' + anno + '</h2><table>' + conti + '</table>' +
    '<h2>5. Proposta all\'assemblea</h2><p>Il Consiglio propone di approvare il rendiconto ' + anno + ' e di ' + (ris >= 0 ? 'destinare l\'avanzo di ' + E(ris) + ' allo svolgimento dell\'attività statutaria (art. 14 dello statuto).' : 'coprire il disavanzo di ' + E(-ris) + ' con le disponibilità accumulate negli esercizi precedenti.') + '</p>' +
    '<p>Campodarsego, ' + DA('data') + '</p><p>Per il Consiglio Direttivo, il Presidente ' + DA('firma') + '</p>' +
    '<div style="page-break-before:always"></div><h2>Allegato – Rendiconto per gestione</h2>' + (function () { EB.conPrevisioni = false; EB.conAnnoPrec = false; return ebHtml(r, true); })() +
    '<div style="page-break-before:always"></div><h2>Bozza di verbale di approvazione</h2>' +
    '<p>Il giorno ' + DA('data') + ' alle ore ' + DA('ora') + ', presso la sede dell\'associazione, si è riunita l\'assemblea ordinaria dei soci dell\'ASD Basket Campodarsego, regolarmente convocata, per discutere il seguente ordine del giorno: approvazione del rendiconto economico-finanziario ' + anno + '.</p>' +
    '<p>Presiede il Presidente, verbalizza il Segretario. Sono presenti ' + DA('n.') + ' soci su ' + DA('n.') + '.</p>' +
    '<p>Il Presidente illustra la relazione del Consiglio Direttivo e il rendiconto, che chiude con ' + (ris >= 0 ? 'un avanzo' : 'un disavanzo') + ' di ' + E(Math.abs(ris)) + '. Dopo breve discussione l\'assemblea approva ' + DA('all\'unanimità / con … voti favorevoli') + ' il rendiconto ' + anno + ' e la proposta del Consiglio.</p>' +
    '<p>Non essendovi altro da deliberare, la seduta è chiusa alle ore ' + DA('ora') + '.</p><p>Il Presidente ' + DA('firma') + ' &nbsp;&nbsp;&nbsp; Il Segretario ' + DA('firma') + '</p>' +
    '<p class="noprint sub">Scadenze (statuto art. 13): rendiconto predisposto entro il 31/03/' + (anno + 1) + ', approvato entro il 30/04/' + (anno + 1) + '.</p></body></html>';
  var w = window.open(''); if (!w) { alert('Il browser ha bloccato la nuova finestra: consenti i popup.'); return; }
  w.document.write(html); w.document.close();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { eaImp: eaImp };
