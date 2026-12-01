// ════════════════════════════════════════════════════════
// FILE: economia-sistemazione.js — ASD Basket Campodarsego
// VERSIONE: v0.5 · 01/12/2026 04:00 · BK
// v0.5: l'estratto Tasca caricato resta salvato (economiaEstrattoTasca) e si usa da solo nelle analisi successive;
//   senza estratto le spese gia' sul conto Tasca non vengono piu' proposte come pagamento esterno.
// v0.4: gruppo CASSA: spese in cassa doppioni di altre (Annulla) o acquisti online con PostePay (Pagamento esterno).
// v0.3: doppioni: la descrizione scritta a mano diventa lo scopo (descrizioneUtente) del movimento dell'estratto,
//   che prende anche la categoria/gestione scelte a mano.
// v0.3: estratto della carta Tasca (CSV) facoltativo: ogni riga trova il suo movimento -> conto Tasca; righe
//   dell'estratto mancanti nell'app e movimenti Tasca assenti dall'estratto elencati.
// v0.2: spesa >= 300 senza riscontro con ricarica Tasca vicina -> proposta Carta Tasca (robot pagati con la Tasca).
// SISTEMAZIONE ECONOMIA (richiesta Alberto 01/12/2026): legge tutti i movimenti di un anno,
// PROPONE le correzioni e le applica SOLO dopo la conferma, riga per riga.
//   1. Piano dei conti: 3 gestioni (Palestra, Attivita' sportiva, Generale); categorie
//      uniformate (niente doppioni MAIUSCOLI); conti BCC, Carta Tasca, Cassa ASD.
//   2. Categoria e gestione di ogni movimento (robot -> attrezzature di pulizia, Tapo/router ->
//      migliorie e sicurezza, erogazioni delle associazioni -> uso palestra, ...).
//   3. Spese della carta Tasca registrate sul conto BCC -> conto Carta Tasca.
//   4. Ricariche della Tasca registrate da un solo lato -> creata l'entrata sulla Tasca.
//   5. Doppioni (inserito a mano + importato dall'estratto): si tiene quello dell'estratto,
//      gli si aggiunge la descrizione scritta a mano, l'altro viene ANNULLATO (mai cancellato).
//   6. Spese inserite a mano senza riscontro in banca/carta: scegli tu se carta Tasca o
//      PAGAMENTO ESTERNO (anticipata da una persona -> va nei rimborsi).
// Ogni movimento modificato riceve correzioni[] con i valori di prima: "Annulla sistemazione"
// rimette tutto com'era.
// Dipende da: economia-regole.js, economia-core-DRAFT.js (ecoNewId, ecoNextNumeroMovimento).
// ════════════════════════════════════════════════════════

var ES = { anno: new Date().getFullYear(), mov: [], tutti: [], cfg: null, conti: [], proposte: [], scelte: {}, caricato: false, sessione: null };

// ── MOTORE (puro) ──
// Ritorna { config: {...modifiche}, conti: {...}, proposte: [ {id, gruppo, movId, cambi:{}, nuovo: mov|null, testo, certezza, sceltaDefault, opzioni} ] }
function esCalcola(movimenti, cfg, conti, anno, estratto) {
  cfg = cfg || { categorie: [], sottocategorie: [], centriCosto: [] };
  var out = { proposte: [], cfgCentri: [], cfgCategorie: [], conti: [], mappaCat: {}, mappaCentro: {} };
  var attivi = movimenti.filter(function (m) { return m && m.annoEsercizio === anno && m.stato !== 'ANNULLATO'; });

  // ── 1a. centri: i 3 centri standard (riusa i codici esistenti se ci sono)
  var centriCfg = cfg.centriCosto || [];
  ER_CENTRI.forEach(function (c) {
    var es = centriCfg.find(function (x) { return x.codice === c.codice; });
    if (!es) out.cfgCentri.push({ azione: 'crea', codice: c.codice, descrizione: c.descrizione });
    else if (es.attivo === false) out.cfgCentri.push({ azione: 'riattiva', codice: c.codice, descrizione: es.descrizione });
  });
  centriCfg.forEach(function (x) {
    var t = erMappaCentro(x.codice, x.descrizione);
    out.mappaCentro[x.codice] = t;
    if (ER_CENTRI.some(function (c) { return c.codice === x.codice; })) {
      if (x.codice === 'GENERALE' && /non attribuibil/i.test(x.descrizione || '')) out.cfgCentri.push({ azione: 'rinomina', codice: 'GENERALE', descrizione: 'Gestione generale ASD', prima: x.descrizione });
      return;
    }
    if (x.attivo !== false) out.cfgCentri.push({ azione: 'disattiva', codice: x.codice, descrizione: x.descrizione, verso: t });
  });

  // ── 1b. categorie: categoria esistente -> categoria standard -> codice di destinazione in config
  var catCfg = cfg.categorie || [];
  var destStd = {}; // codice std -> codice config di destinazione
  ER_CATEGORIE.forEach(function (s) {
    var es = catCfg.find(function (x) { return x.codice === s.codice; });
    if (!es) es = catCfg.find(function (x) { var mm = erMappaCategoria(x.codice, x.descrizione, s.tipo); return mm && mm.codice === s.codice && x.attivo !== false; });
    if (es) { destStd[s.codice] = es.codice; if (s.natura && es.natura !== s.natura) out.cfgCategorie.push({ azione: 'natura', codice: es.codice, natura: s.natura, descrizione: es.descrizione }); }
  });
  var usate = {};
  attivi.forEach(function (m) { usate[m.categoriaCodice || ''] = (usate[m.categoriaCodice || ''] || 0) + 1; });
  function destinazione(std) {
    if (!std) return null;
    if (!destStd[std.codice]) {
      destStd[std.codice] = std.codice;
      out.cfgCategorie.push({ azione: 'crea', codice: std.codice, descrizione: std.descrizione, tipo: std.tipo || null, natura: std.natura || 'ECONOMICA', centroDefault: std.centroFisso || std.centroDefault || null });
    }
    return destStd[std.codice];
  }
  function descrCat(cod) { var c = catCfg.find(function (x) { return x.codice === cod; }); return c ? c.descrizione : cod; }
  function descrCentro(cod) { if (!cod) return 'nessuna'; var c = ER_CENTRI.find(function (x) { return x.codice === cod; }); if (c) return c.descrizione; var y = centriCfg.find(function (x) { return x.codice === cod; }); return y ? y.descrizione : cod; }

  // ── conti
  var banca = conti.filter(function (c) { return c.tipo === 'BANCA' && c.attivo !== false; })[0] || null;
  var carte = conti.filter(function (c) { return c.tipo === 'CARTA' || /tasca/i.test(c.nome || ''); });
  var tasca = carte[0] || null;
  var cassa = conti.filter(function (c) { return c.tipo === 'CASSA'; })[0] || null;
  if (!tasca) out.conti.push({ azione: 'crea', nome: 'Carta Tasca', tipo: 'CARTA' });
  else if (tasca.nome !== 'Carta Tasca' || tasca.tipo !== 'CARTA') out.conti.push({ azione: 'rinomina', id: tasca.id, nome: 'Carta Tasca', tipo: 'CARTA', prima: tasca.nome + ' (' + tasca.tipo + ')' });
  if (banca && banca.nome !== 'Conto BCC' && !/bcc/i.test(banca.nome)) out.conti.push({ azione: 'rinomina', id: banca.id, nome: banca.nome + ' (BCC)', tipo: 'BANCA', prima: banca.nome });
  var idTasca = tasca ? tasca.id : '__NUOVA_TASCA__';
  carte.slice(1).forEach(function (c) { out.conti.push({ azione: 'unisci', id: c.id, nome: c.nome, verso: 'Carta Tasca' }); });
  var idsCarte = carte.map(function (c) { return c.id; });

  function nuovaProposta(p) { p.id = 'P' + (out.proposte.length + 1); if (p.sceltaDefault === undefined) p.sceltaDefault = true; out.proposte.push(p); return p; }
  function riassunto(m) { return { numero: m.numeroMovimento, data: m.dataDocumento, importo: m.importoEur, tipo: m.tipoMovimento, note: m.note || '', conto: m.contoFinanziarioId }; }

  // ── 2. categoria e gestione
  attivi.forEach(function (m) {
    var catAtt = m.categoriaCodice;
    var std = erMappaCategoria(catAtt, descrCat(catAtt), m.tipoMovimento);
    var stdAff = erAffinaCategoria(m, std);
    var catNuova = stdAff ? destinazione(stdAff) : catAtt;
    var centroAtt = m.centroCostoCodice ? (ER_CENTRI.some(function (c) { return c.codice === m.centroCostoCodice; }) ? m.centroCostoCodice : (out.mappaCentro[m.centroCostoCodice] || erMappaCentro(m.centroCostoCodice, ''))) : null;
    var natura = erNatura(m, stdAff);
    var centroNuovo = natura === 'ECONOMICA' ? erCentroProposto(m, stdAff, centroAtt) : null;
    var cambi = {};
    if (catNuova && catNuova !== catAtt) cambi.categoriaCodice = catNuova;
    if (natura === 'ECONOMICA' && centroNuovo && centroNuovo !== m.centroCostoCodice) cambi.centroCostoCodice = centroNuovo;
    var testo = [];
    if (cambi.categoriaCodice) testo.push('Categoria: ' + descrCat(catAtt) + ' → ' + (stdAff ? stdAff.descrizione : catNuova));
    if (cambi.centroCostoCodice) testo.push('Gestione: ' + descrCentro(m.centroCostoCodice) + ' → ' + descrCentro(centroNuovo));
    var soloCodice = !cambi.categoriaCodice && cambi.centroCostoCodice && centroAtt === centroNuovo; // stesso centro, cambia solo il vecchio codice
    if (soloCodice) testo = ['Gestione: codice vecchio ' + m.centroCostoCodice + ' unificato in ' + descrCentro(centroNuovo)];
    if (testo.length) {
      var incerto = (!stdAff) || (stdAff.codice === 'ASSSPORT') || (stdAff.codice === 'ALTRO') || (stdAff.codice === 'USOPAL' && std && std.codice === 'DONAZ');
      nuovaProposta({ gruppo: soloCodice ? 'UNIFORMA' : 'CLASSIFICA', movId: m.id, mov: riassunto(m), cambi: cambi, testo: testo.join(' · '), certezza: incerto ? 'bassa' : 'alta', sceltaDefault: true });
    }
    if (natura === 'ECONOMICA' && !centroNuovo) {
      nuovaProposta({ gruppo: 'SENZA_GESTIONE', movId: m.id, mov: riassunto(m), cambi: {}, testo: 'Manca la gestione: scegli', certezza: 'bassa', opzioni: ['PALESTRA', 'SPORT', 'GENERALE'], sceltaDefault: false });
    }
  });

  // ── 3. spese/entrate della carta Tasca sul conto BCC
  var spostaTasca = {};
  attivi.forEach(function (m) {
    if (!banca || m.contoFinanziarioId !== banca.id) return;
    if (!erRigaCarta(m)) return;
    if (/ricarica carta prepagata/i.test(m.note || '')) return; // la ricarica dal conto resta sulla BCC
    spostaTasca[m.id] = true;
    nuovaProposta({ gruppo: 'TASCA', movId: m.id, mov: riassunto(m), cambi: { contoFinanziarioId: idTasca, mezzoPagamento: 'CARTA_TASCA' }, testo: 'Conto: BCC → Carta Tasca (riga dell\'estratto della carta)', certezza: m.fonte === 'CARTA' ? 'alta' : 'media' });
  });
  // movimenti su conti carta duplicati -> conto unico
  attivi.forEach(function (m) {
    if (idsCarte.length > 1 && idsCarte.indexOf(m.contoFinanziarioId) > 0) nuovaProposta({ gruppo: 'TASCA', movId: m.id, mov: riassunto(m), cambi: { contoFinanziarioId: idTasca }, testo: 'Conto unico Carta Tasca', certezza: 'alta' });
  });
  function contoDopo(m) { return spostaTasca[m.id] ? idTasca : m.contoFinanziarioId; }

  // ── 5. doppioni: a mano + estratto
  var giaAccoppiato = {};
  var candidati = attivi.filter(function (m) { return m.stato === 'PAGATO'; });
  candidati.forEach(function (man) {
    if (erDaImport(man) || giaAccoppiato[man.id]) return;
    var catStd = erMappaCategoria(man.categoriaCodice, descrCat(man.categoriaCodice), man.tipoMovimento);
    if (catStd && catStd.natura === 'GIROCONTO') return;
    var best = null, bestG = 99;
    candidati.forEach(function (imp) {
      if (imp.id === man.id || giaAccoppiato[imp.id] || !erDaImport(imp)) return;
      if (imp.tipoMovimento !== man.tipoMovimento || Math.abs((imp.importoEur || 0) - (man.importoEur || 0)) > 0.009) return;
      var g = erGiorni(imp.dataDocumento, man.dataDocumento);
      if (g > 10) return;
      if (man.tipoMovimento === 'ENTRATA') { // incassi uguali sono frequenti: serve un nome in comune
        var p1 = erParole(man.note), p2 = erParole(imp.note);
        if (!p1.some(function (w) { return p2.indexOf(w) >= 0; })) return;
      }
      if (g < bestG) { bestG = g; best = imp; }
    });
    if (!best) return;
    giaAccoppiato[man.id] = giaAccoppiato[best.id] = true;
    var cambiImp = {};
    if (man.note && !best.descrizioneUtente && String(best.note || '').indexOf(man.note) < 0) cambiImp.descrizioneUtente = man.note.substring(0, 300); // la tua descrizione diventa lo scopo
    if (man.categoriaCodice && man.categoriaCodice !== best.categoriaCodice) cambiImp.categoriaCodice = man.categoriaCodice;
    if (man.centroCostoCodice && !best.centroCostoCodice) cambiImp.centroCostoCodice = man.centroCostoCodice;
    nuovaProposta({ gruppo: 'DOPPIONI', movId: man.id, mov: riassunto(man), coppia: { movId: best.id, mov: riassunto(best), cambi: cambiImp },
      cambi: { stato: 'ANNULLATO', motivoAnnullamento: 'Doppione di ' + best.numeroMovimento + ' (importato dall\'estratto): sistemazione economia' },
      testo: 'Doppione: inserito a mano ' + man.numeroMovimento + ' = estratto ' + best.numeroMovimento + ' (' + Math.round(bestG) + ' gg). Si tiene l\'estratto con la tua descrizione, questo viene annullato.',
      certezza: bestG <= 4 ? 'alta' : 'media', sceltaDefault: bestG <= 4 });
  });

  // ── 5b. estratto della carta Tasca caricato (facoltativo): ogni riga dell'estratto cerca il suo movimento
  // (stesso importo e segno, +-4 giorni; prima quelli gia' sulla Tasca o importati dalla carta). Quelli trovati
  // fuori dal conto Tasca -> Carta Tasca; le righe senza movimento vengono elencate.
  var inEstratto = {}, estrDa = null, estrA = null, manDoppi = {};
  out.proposte.forEach(function (p) { if (p.gruppo === 'DOPPIONI') manDoppi[p.movId] = true; });
  out.estrattoMancanti = [];
  if (estratto && estratto.length) {
    var righe = estratto.filter(function (r) { return String(r.data).slice(0, 4) === String(anno) && !/ricarica/i.test(r.descrizione || ''); });
    estratto.forEach(function (r) { if (!estrDa || r.data < estrDa) estrDa = r.data; if (!estrA || r.data > estrA) estrA = r.data; });
    righe.sort(function (a, b) { return a.data < b.data ? -1 : 1; }).forEach(function (r) {
      var tipo = r.importo < 0 ? 'USCITA' : 'ENTRATA', imp = Math.abs(r.importo);
      var cand = attivi.filter(function (m) { return !inEstratto[m.id] && !manDoppi[m.id] && m.tipoMovimento === tipo && Math.abs(m.importoEur - imp) < 0.01 && erGiorni(m.dataDocumento, r.data) <= 4 && !(erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), tipo) || {}).natura; });
      cand.sort(function (a, b) {
        var pa = (contoDopo(a) === idTasca || a.fonte === 'CARTA') ? 0 : 1, pb = (contoDopo(b) === idTasca || b.fonte === 'CARTA') ? 0 : 1;
        return pa - pb || erGiorni(a.dataDocumento, r.data) - erGiorni(b.dataDocumento, r.data);
      });
      var m = cand[0];
      if (!m) { out.estrattoMancanti.push(r); return; }
      inEstratto[m.id] = r;
      if (contoDopo(m) === idTasca || idsCarte.indexOf(m.contoFinanziarioId) >= 0) return;
      spostaTasca[m.id] = true;
      nuovaProposta({ gruppo: 'TASCA', movId: m.id, mov: riassunto(m), cambi: { contoFinanziarioId: idTasca, mezzoPagamento: 'CARTA_TASCA', stato: 'PAGATO', anticipatoDa: null }, testo: 'C\'è nell\'estratto Tasca: ' + r.data.split('-').reverse().join('/') + ' ' + (r.descrizione || '') + ' → conto Carta Tasca', certezza: 'alta' });
    });
  }

  // ── 6. spese a mano senza riscontro (dopo i doppioni): Tasca o pagamento esterno?
  var ultimaImport = {};
  attivi.forEach(function (m) { if (erDaImport(m)) { var c = contoDopo(m); if (!ultimaImport[c] || m.dataDocumento > ultimaImport[c]) ultimaImport[c] = m.dataDocumento; } });
  attivi.forEach(function (m) {
    if (!estrDa && idsCarte.indexOf(m.contoFinanziarioId) >= 0) return; // gia' sulla Tasca e senza estratto caricato: non si tocca
    if (giaAccoppiato[m.id] || inEstratto[m.id] || m.tipoMovimento !== 'USCITA' || m.stato !== 'PAGATO' || erDaImport(m) || m.anticipatoDa) return;
    var catStd = erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), 'USCITA');
    if (catStd && catStd.natura) return;
    var c = m.contoFinanziarioId, personale = /rimbors|nota spese|postepay|personal|miei|mia carta|anticipat/i.test(m.note || '');
    var suEstratto = banca && (c === banca.id || idsCarte.indexOf(c) >= 0);
    var fineEstratti = [ultimaImport[banca && banca.id], ultimaImport[idTasca]].filter(Boolean).sort()[0];
    if (!personale && !(suEstratto && fineEstratti && m.dataDocumento <= fineEstratti)) return;
    var daBanca = catStd && /^(UTENZE|COMPENSI|IMPOSTE|TESS|ASSSPORT|AMMSPESE|COMMBANCA)$/.test(catStd.codice); // di solito pagate con bonifico
    // ricarica Tasca dalla BCC tra 5 giorni prima e 2 dopo, di importo >= spesa: spesa grossa fatta con la Tasca
    // (l'import dell'estratto carta l'ha scartata come doppione di quella inserita a mano)
    var coperto = estrDa && m.dataDocumento >= estrDa && m.dataDocumento <= estrA; // l'estratto Tasca copre la data: non e' Tasca
    var ricarica = !coperto && !personale && !daBanca && m.importoEur >= 300 && attivi.some(function (r) {
      if (r.tipoMovimento !== 'USCITA' || r.stato !== 'PAGATO' || !/ricarica carta prepagata|verso tasca/i.test(r.note || '')) return false;
      var g = (new Date(m.dataDocumento) - new Date(r.dataDocumento)) / 86400000;
      return g >= -2 && g <= 5 && r.importoEur + 0.01 >= Math.min(m.importoEur, 500);
    });
    var def = personale ? 'ESTERNO' : (!coperto && (/tasca/i.test(m.note || '') || ricarica)) ? 'TASCA' : daBanca ? 'LASCIA' : 'ESTERNO';
    nuovaProposta({ gruppo: 'ESTERNI', movId: m.id, mov: riassunto(m), cambi: {},
      testo: coperto ? 'Non c\'è né nell\'estratto BCC né in quello della Tasca: pagata da te (PostePay/contanti) o da annullare?' + (daBanca ? ' (di solito si paga con bonifico: se non è mai stata pagata o è un doppione, scegli Annulla)' : '') : ricarica ? 'Ricarica Tasca nello stesso periodo: probabilmente pagata con la Tasca (l\'import della carta l\'ha presa per doppione)' : personale ? 'La descrizione dice che l\'hai pagata tu: va nei rimborsi?' : 'Inserita a mano sul ' + (idsCarte.indexOf(c) >= 0 ? 'conto carta' : 'conto BCC') + ' ma non c\'è né nell\'estratto BCC né in quello della carta: con cosa l\'hai pagata?' + (daBanca ? ' (di solito si paga con bonifico: se è un doppione o non è mai stata pagata, scegli Annulla)' : ''),
      opzioni: ['ESTERNO', 'TASCA', 'ANNULLA', 'LASCIA'], sceltaDefault: def, certezza: personale ? 'media' : 'bassa' });
  });

  // ── 6b. spese registrate in CASSA: doppioni di spese gia' registrate altrove, oppure pagate con la PostePay
  // (acquisti online: Tapo, router, sensori, SIM...). Mai cambiate senza conferma.
  var giaProposti = {};
  out.proposte.forEach(function (p) { if (p.gruppo === 'ESTERNI' || p.gruppo === 'DOPPIONI') giaProposti[p.movId] = true; });
  var annullaCassa = {};
  if (cassa) attivi.forEach(function (m) {
    if (contoDopo(m) !== cassa.id || m.tipoMovimento !== 'USCITA' || m.stato !== 'PAGATO' || m.anticipatoDa || giaProposti[m.id] || erDaImport(m)) return;
    var cs = erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), 'USCITA');
    if (cs && cs.natura) return;
    var gemello = attivi.filter(function (x) {
      if (x.id === m.id || annullaCassa[x.id] || manDoppi[x.id] || x.tipoMovimento !== 'USCITA' || Math.abs(x.importoEur - m.importoEur) > 0.005) return false;
      if (erGiorni(x.dataDocumento, m.dataDocumento) > 10) return false;
      if (contoDopo(x) === cassa.id && !x.anticipatoDa) return String(x.numeroMovimento || x.id) < String(m.numeroMovimento || m.id); // tra due in cassa si tiene il primo
      return true;
    }).sort(function (a, b) { return (contoDopo(a) === cassa.id ? 1 : 0) - (contoDopo(b) === cassa.id ? 1 : 0); })[0];
    var online = /tapo|router|ripetitor|sensor|sim |iliad|amazon|online|postepay|rimbors|nota spese|dispositiv/i.test(m.note || '');
    var def = gemello ? 'ANNULLA' : 'ESTERNO'; // Alberto 01/12: acquisti non fatti con la Tasca = PostePay personale o contanti suoi, da rimborsare
    if (gemello) annullaCassa[m.id] = true;
    nuovaProposta({ gruppo: 'CASSA', movId: m.id, mov: riassunto(m), cambi: {},
      testo: gemello ? 'Sembra un doppione di ' + (gemello.numeroMovimento || '') + ' del ' + String(gemello.dataDocumento).split('-').reverse().join('/') + ' (' + (gemello.note || '').slice(0, 50) + '): annullare?' : online ? 'Registrata in cassa ma è un acquisto online: pagata con la PostePay (da rimborsare)' : 'Pagata con PostePay o contanti tuoi (da rimborsare)? Se è uscita davvero dalla cassa della società scegli Lascia com\'è',
      opzioni: ['ESTERNO', 'ANNULLA', 'LASCIA'], sceltaDefault: def, certezza: gemello ? 'media' : 'bassa' });
  });

  out.tascaSenzaEstratto = [];
  if (estrDa) attivi.forEach(function (m) {
    if (contoDopo(m) !== idTasca || inEstratto[m.id] || manDoppi[m.id] || m.dataDocumento < estrDa || m.dataDocumento > estrA) return;
    var cs = erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), m.tipoMovimento);
    if (cs && cs.natura) return;
    out.tascaSenzaEstratto.push(riassunto(m));
  });

  // ── 4. ricariche Tasca registrate da un solo lato
  var entrateTasca = attivi.filter(function (m) { return m.tipoMovimento === 'ENTRATA' && (contoDopo(m) === idTasca || idsCarte.indexOf(m.contoFinanziarioId) >= 0); });
  var usate4 = {};
  attivi.forEach(function (m) {
    if (!banca || m.contoFinanziarioId !== banca.id || m.tipoMovimento !== 'USCITA' || m.stato !== 'PAGATO') return;
    if (!/ricarica carta prepagata|ricarica.*tasca|tasca/i.test(m.note || '') && !(erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), 'USCITA') || {}).natura) return;
    var cs = erMappaCategoria(m.categoriaCodice, descrCat(m.categoriaCodice), 'USCITA');
    if (!(cs && cs.natura === 'GIROCONTO') && !/ricarica carta prepagata/i.test(m.note || '')) return;
    var gemella = entrateTasca.find(function (e) { return !usate4[e.id] && Math.abs(e.importoEur - m.importoEur) < 0.01 && erGiorni(e.dataDocumento, m.dataDocumento) <= 4; });
    if (gemella) { usate4[gemella.id] = true; return; }
    var nuovo = {
      tipoMovimento: 'ENTRATA', importoEur: m.importoEur, categoriaCodice: destinazione(erCategoriaStd('GIRO')), sottocategoriaCodice: null, centroCostoCodice: null,
      contoFinanziarioId: idTasca, dataDocumento: m.dataDocumento, dataScadenza: null, annoEsercizio: m.annoEsercizio, numeroDocumento: null,
      note: 'Ricarica carta Tasca dal conto BCC (contropartita di ' + m.numeroMovimento + ')', stato: 'PAGATO', dataPagamento: m.dataPagamento || m.dataDocumento,
      metodoPagamento: 'bonifico', mezzoPagamento: 'GIROCONTO', origine: 'SISTEMAZIONE', giroCollegato: m.id
    };
    nuovaProposta({ gruppo: 'GIROCONTI', movId: m.id, mov: riassunto(m), cambi: { categoriaCodice: destinazione(erCategoriaStd('GIRO')), centroCostoCodice: null }, nuovo: nuovo,
      testo: 'Ricarica Tasca registrata solo in uscita dalla BCC: aggiungo l\'entrata di ' + m.importoEur.toFixed(2) + ' € sulla Carta Tasca', certezza: 'alta' });
  });

  return out;
}

// Applica le scelte: ritorna { modificati:[mov], nuovi:[mov], cfg, conti, riepilogo }
function esApplicaScelte(calc, scelte, movimenti, cfg, conti, sessione, utente) {
  cfg = JSON.parse(JSON.stringify(cfg || { categorie: [], sottocategorie: [], centriCosto: [] }));
  conti = JSON.parse(JSON.stringify(conti || []));
  var adesso = new Date().toISOString();
  var rie = { classifica: 0, tasca: 0, doppioni: 0, giroconti: 0, esterni: 0, gestione: 0 };
  // config: centri
  cfg.centriCosto = cfg.centriCosto || [];
  calc.cfgCentri.forEach(function (a) {
    var c = cfg.centriCosto.find(function (x) { return x.codice === a.codice; });
    if (a.azione === 'crea' && !c) cfg.centriCosto.push({ codice: a.codice, descrizione: a.descrizione, attivo: true, creatoIl: adesso, creatoDa: 'sistemazione' });
    if (a.azione === 'riattiva' && c) c.attivo = true;
    if (a.azione === 'rinomina' && c) { c.descrizioneOriginale = c.descrizione; c.descrizione = a.descrizione; }
    if (a.azione === 'disattiva' && c) { c.attivo = false; c.confluitoIn = a.verso || null; }
  });
  cfg.categorie = cfg.categorie || [];
  calc.cfgCategorie.forEach(function (a) {
    var c = cfg.categorie.find(function (x) { return x.codice === a.codice; });
    if (a.azione === 'crea' && !c) cfg.categorie.push({ codice: a.codice, descrizione: a.descrizione, tipo: a.tipo, natura: a.natura, centroDefault: a.centroDefault, attivo: true, creatoIl: adesso, creatoDa: 'sistemazione' });
    if (a.azione === 'natura' && c) c.natura = a.natura;
  });
  // conti
  var idTasca = null;
  calc.conti.forEach(function (a) {
    if (a.azione === 'crea') { var n = { id: (typeof ecoNewId === 'function' ? ecoNewId('CONTO') : 'CONTO_' + Date.now()), nome: a.nome, tipo: a.tipo, attivo: true, saldoInizialeEsercizio: {} }; conti.push(n); idTasca = n.id; }
    if (a.azione === 'rinomina') { var c = conti.find(function (x) { return x.id === a.id; }); if (c) { c.nomeOriginale = c.nome; c.nome = a.nome; c.tipo = a.tipo; } }
    if (a.azione === 'unisci') { var u = conti.find(function (x) { return x.id === a.id; }); if (u) { u.attivo = false; u.confluitoIn = 'Carta Tasca'; } }
  });
  if (!idTasca) { var t = conti.find(function (c) { return c.tipo === 'CARTA' && c.attivo !== false; }); idTasca = t ? t.id : null; }
  var cassa = conti.find(function (c) { return c.tipo === 'CASSA'; });

  var mod = {}; // id -> {mov(copia), prima:{}, regole:[]}
  function prendi(id) {
    if (!mod[id]) { var o = movimenti.find(function (x) { return x.id === id; }); if (!o) return null; mod[id] = { mov: JSON.parse(JSON.stringify(o)), prima: {}, regole: [] }; }
    return mod[id];
  }
  function cambia(id, cambi, regola) {
    var r = prendi(id); if (!r) return;
    Object.keys(cambi).forEach(function (k) {
      var v = cambi[k] === '__NUOVA_TASCA__' ? idTasca : cambi[k];
      if (!(k in r.prima)) r.prima[k] = r.mov[k] === undefined ? null : r.mov[k];
      r.mov[k] = v;
    });
    if (r.regole.indexOf(regola) < 0) r.regole.push(regola);
  }
  var nuovi = [];
  calc.proposte.forEach(function (p) {
    var s = scelte[p.id];
    if (s === undefined) s = p.sceltaDefault;
    if (!s || s === 'LASCIA') return;
    if (p.gruppo === 'CLASSIFICA' || p.gruppo === 'UNIFORMA') { cambia(p.movId, p.cambi, 'classificazione'); rie.classifica++; }
    else if (p.gruppo === 'SENZA_GESTIONE') { if (['PALESTRA', 'SPORT', 'GENERALE'].indexOf(s) >= 0) { cambia(p.movId, { centroCostoCodice: s }, 'gestione scelta'); rie.gestione++; } }
    else if (p.gruppo === 'TASCA') { cambia(p.movId, p.cambi, 'conto Carta Tasca'); rie.tasca++; }
    else if (p.gruppo === 'DOPPIONI') {
      cambia(p.movId, p.cambi, 'doppione annullato');
      var r = prendi(p.movId); r.mov.dataAnnullamento = adesso.slice(0, 10); r.mov.annullatoDa = utente || 'sistemazione';
      if (p.coppia && Object.keys(p.coppia.cambi).length) cambia(p.coppia.movId, p.coppia.cambi, 'descrizione dal doppione');
      rie.doppioni++;
    }
    else if (p.gruppo === 'GIROCONTI') {
      cambia(p.movId, p.cambi, 'giroconto');
      var n = JSON.parse(JSON.stringify(p.nuovo)); n.contoFinanziarioId = n.contoFinanziarioId === '__NUOVA_TASCA__' ? idTasca : n.contoFinanziarioId;
      n.id = (typeof ecoNewId === 'function' ? ecoNewId('MOV') : 'MOV_' + Date.now() + '_' + nuovi.length);
      n.dataRegistrazione = adesso; n.createdAt = adesso; n.createdBy = utente || ''; n.updatedAt = adesso; n.updatedBy = utente || '';
      n.correzioni = [{ il: adesso, sessione: sessione, regole: ['creato dalla sistemazione: contropartita ricarica Tasca'], prima: null }];
      nuovi.push(n); rie.giroconti++;
    }
    else if (p.gruppo === 'ESTERNI' || p.gruppo === 'CASSA') {
      if (s === 'ESTERNO') { cambia(p.movId, { stato: 'DA_PAGARE', dataPagamento: null, contoFinanziarioId: null, metodoPagamento: null, anticipatoDa: 'Alberto', mezzoPagamento: /contant/i.test((prendi(p.movId).mov.note) || '') ? 'CONTANTI_PERSONALI' : 'CARTA_PERSONALE' }, 'pagamento esterno (da rimborsare)'); rie.esterni++; }
      if (s === 'TASCA' && idTasca) { cambia(p.movId, { contoFinanziarioId: idTasca, mezzoPagamento: 'CARTA_TASCA' }, 'conto Carta Tasca'); rie.tasca++; }
      if (s === 'ANNULLA') { cambia(p.movId, { stato: 'ANNULLATO', motivoAnnullamento: 'Senza riscontro negli estratti: annullato nella sistemazione economia' }, 'annullato (senza riscontro)'); prendi(p.movId).mov.dataAnnullamento = adesso.slice(0, 10); rie.doppioni++; }
    }
  });
  // numeri dei movimenti nuovi
  nuovi.forEach(function (n) {
    var stessoAnno = movimenti.concat(nuovi.filter(function (x) { return x.numeroMovimento; })).filter(function (x) { return x.annoEsercizio === n.annoEsercizio; });
    n.numeroMovimento = typeof ecoNextNumeroMovimento === 'function' ? ecoNextNumeroMovimento(stessoAnno, n.annoEsercizio) : 'MOV-' + n.annoEsercizio + '-N' + nuovi.indexOf(n);
  });
  var modificati = Object.keys(mod).map(function (id) {
    var r = mod[id];
    r.mov.correzioni = (r.mov.correzioni || []).concat([{ il: adesso, sessione: sessione, regole: r.regole, prima: r.prima }]);
    r.mov.updatedAt = adesso; r.mov.updatedBy = utente || '';
    return r.mov;
  });
  return { modificati: modificati, nuovi: nuovi, cfg: cfg, conti: conti, riepilogo: rie };
}

// Annulla una sessione: rimette i campi "prima" e annulla i movimenti creati
function esAnnullaSessione(movimenti, sessione, utente) {
  var adesso = new Date().toISOString(), out = [];
  movimenti.forEach(function (m) {
    var c = (m.correzioni || []).filter(function (x) { return x.sessione === sessione; });
    if (!c.length) return;
    var x = JSON.parse(JSON.stringify(m));
    if (c[0].prima === null) { x.stato = 'ANNULLATO'; x.motivoAnnullamento = 'Annullata la sistemazione ' + sessione; }
    else c.slice().reverse().forEach(function (k) { Object.keys(k.prima || {}).forEach(function (f) { x[f] = k.prima[f]; }); });
    x.correzioni = (x.correzioni || []).concat([{ il: adesso, sessione: sessione + '-ANNULLATA', regole: ['annullata sistemazione ' + sessione], prima: null }]);
    x.updatedAt = adesso; x.updatedBy = utente || '';
    out.push(x);
  });
  return out;
}

// ════════════════════════════════════════════════════════
// INTERFACCIA (admin › Economia › Sistemazione)
// ════════════════════════════════════════════════════════
var ES_GRUPPI = [
  { g: 'DOPPIONI', t: 'Doppioni', d: 'Stessa spesa inserita a mano e arrivata con l\'estratto. Si tiene quella dell\'estratto (con la tua descrizione), l\'altra viene annullata. Spuntate solo quelle a 4 giorni o meno.' },
  { g: 'ESTERNI', t: 'Spese senza riscontro negli estratti', d: 'Inserite a mano ma assenti negli estratti BCC e Tasca. Scegli: Pagamento esterno (l\'hai anticipata tu, va nei rimborsi), Carta Tasca, Annulla (non è mai stata pagata o è un doppione), Lascia com\'è.' },
  { g: 'CASSA', t: 'Spese registrate in cassa da controllare', d: 'Doppioni di spese già registrate (proposto Annulla); le altre sono proposte come Pagamento esterno (PostePay o contanti tuoi, da rimborsare). Se sono uscite davvero dalla cassa della società scegli Lascia com\'è.' },
  { g: 'SENZA_GESTIONE', t: 'Movimenti senza gestione', d: 'Scegli a quale gestione appartengono.' },
  { g: 'CLASSIFICA', t: 'Categoria / gestione da correggere', d: 'In giallo quelle incerte: controllale.' },
  { g: 'TASCA', t: 'Spese della carta Tasca registrate sulla BCC', d: 'Passano sul conto Carta Tasca: il saldo BCC torna uguale all\'estratto.' },
  { g: 'GIROCONTI', t: 'Ricariche Tasca registrate da un solo lato', d: 'Si aggiunge l\'entrata sulla Carta Tasca. I giroconti non entrano nel bilancio.' },
  { g: 'UNIFORMA', t: 'Codici da uniformare (stessa gestione, codice vecchio)', d: 'Solo cambio di codice, nessun effetto sui numeri.' }
];
var ES_OPZ = { ESTERNO: 'Pagamento esterno (da rimborsare)', TASCA: 'Carta Tasca', ANNULLA: 'Annulla', LASCIA: 'Lascia com\'è', PALESTRA: 'Palestra', SPORT: 'Attività sportiva', GENERALE: 'Generale ASD' };

function esEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function esEuro(n) { return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }
function esUtente() { return (window.firebase && firebase.auth().currentUser) ? firebase.auth().currentUser.email : ''; }
function esLog(msg, tipo) { if (typeof log === 'function') log('[sistemazione] ' + msg, tipo || 'info'); else console.log(msg); }

// Carica config, conti e TUTTI i movimenti (anno normalizzato a numero: niente where su tipo misto)
function esCaricaTutto(cb) {
  if (!window._db) { alert('Firestore non pronto: attendi il login.'); return; }
  var col = window._db.collection('basket052441');
  Promise.all([col.doc('economiaConfig').get(), col.doc('economiaConti').get(), col.doc('economia').collection('movimenti').get(), col.doc('economiaSistemazioni').get(), col.doc('economiaEstrattoTasca').get()]).then(function (r) {
    if (!(ES.estratto && ES.estratto.length) && r[4].exists && r[4].data().v) {
      try { ES.estratto = JSON.parse(r[4].data().v); var inf = document.getElementById('es-estratto-info'); if (inf) inf.textContent = 'Estratto Tasca già salvato: ' + ES.estratto.length + ' righe'; } catch (e) { esLog('estratto salvato illeggibile: ' + e.message, 'err'); }
    }
    var cfg = (r[0].exists && r[0].data().v) ? JSON.parse(r[0].data().v) : { categorie: [], sottocategorie: [], centriCosto: [] };
    var conti = (r[1].exists && r[1].data().v) ? JSON.parse(r[1].data().v) : [];
    var mov = []; r[2].forEach(function (d) { var m = d.data(); if (!m.id) m.id = d.id; m.annoEsercizio = parseInt(m.annoEsercizio, 10) || parseInt(String(m.dataDocumento || '').slice(0, 4), 10); mov.push(m); });
    var storia = (r[3].exists && r[3].data().v) ? JSON.parse(r[3].data().v) : [];
    cb(cfg, conti, mov, storia);
  }).catch(function (e) { esLog('errore lettura: ' + e.message, 'err'); alert('Errore lettura dati: ' + e.message); });
}

function esUIInit() {
  var el = document.getElementById('eco-sistema-out'); if (!el) return;
  var a = new Date().getFullYear(), opt = '';
  for (var y = a + 1; y >= a - 3; y--) opt += '<option value="' + y + '"' + (y === ES.anno ? ' selected' : '') + '>' + y + '</option>';
  document.getElementById('es-anno').innerHTML = opt;
  el.innerHTML = '<p class="es-p">Premi <b>Analizza</b>: ti mostro le correzioni proposte. Non cambia niente finché non premi <b>Applica</b>.</p>';
}

function esAnalizza() {
  ES.anno = parseInt(document.getElementById('es-anno').value, 10);
  var el = document.getElementById('eco-sistema-out'); el.innerHTML = '<p class="es-p">Analisi in corso…</p>';
  esCaricaTutto(function (cfg, conti, mov, storia) {
    ES.cfg = cfg; ES.conti = conti; ES.tutti = mov; ES.storia = storia;
    ES.calc = esCalcola(mov, cfg, conti, ES.anno, ES.estratto || null);
    ES.scelte = {}; ES.calc.proposte.forEach(function (p) { ES.scelte[p.id] = p.sceltaDefault; });
    ES.caricato = true; esRender();
  });
}

// Estratto carta Tasca in CSV: data;descrizione;importo (data AAAA-MM-GG o GG/MM/AAAA, importo con - per le spese)
function esCaricaEstratto(input) {
  var f = input.files && input.files[0]; if (!f) return;
  var rd = new FileReader();
  rd.onload = function () {
    var righe = [];
    String(rd.result).replace(/^\ufeff/, '').split(/\r?\n/).forEach(function (l) {
      var c = l.split(';'); if (c.length < 3) return;
      var d = c[0].trim(), mm = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(d); if (mm) d = mm[3] + '-' + mm[2] + '-' + mm[1];
      var imp = parseFloat(c[c.length - 1].trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || isNaN(imp)) return;
      righe.push({ data: d, descrizione: c.slice(1, c.length - 1).join(';').trim(), importo: imp });
    });
    ES.estratto = righe;
    document.getElementById('es-estratto-info').textContent = righe.length ? righe.length + ' righe caricate (' + righe[righe.length - 1].data + ' → ' + righe[0].data + ')' : 'Nessuna riga leggibile nel file';
    esLog('estratto Tasca: ' + righe.length + ' righe', righe.length ? 'ok' : 'err');
    if (righe.length && window._db) window._db.collection('basket052441').doc('economiaEstrattoTasca').set({ v: JSON.stringify(righe) })
      .then(function () { esLog('estratto Tasca salvato (resta per le prossime analisi)', 'ok'); })
      .catch(function (e) { esLog('errore salvataggio estratto: ' + e.message, 'err'); });
  };
  rd.readAsText(f, 'utf-8');
}

function esRender() {
  var c = ES.calc, h = '', el = document.getElementById('eco-sistema-out');
  var nAttivi = ES.tutti.filter(function (m) { return m.annoEsercizio === ES.anno && m.stato !== 'ANNULLATO'; }).length;
  h += '<p class="es-p"><b>' + ES.anno + '</b>: ' + nAttivi + ' movimenti attivi, <b>' + c.proposte.length + '</b> correzioni proposte.</p>';
  var cfgR = [];
  c.cfgCentri.forEach(function (a) { cfgR.push('Gestione ' + a.codice + ': ' + a.azione + (a.descrizione ? ' «' + a.descrizione + '»' : '') + (a.verso ? ' → ' + a.verso : '')); });
  c.cfgCategorie.forEach(function (a) { cfgR.push('Categoria ' + a.codice + ': ' + a.azione + (a.descrizione ? ' «' + a.descrizione + '»' : '') + (a.natura ? ' (' + a.natura + ')' : '')); });
  c.conti.forEach(function (a) { cfgR.push('Conto: ' + a.azione + ' ' + (a.nome || a.id) + (a.verso ? ' → ' + a.verso : '')); });
  if (cfgR.length) h += '<details class="es-g"><summary><b>Piano dei conti</b> — ' + cfgR.length + ' modifiche (sempre applicate)</summary><ul class="es-ul">' + cfgR.map(function (x) { return '<li>' + esEsc(x) + '</li>'; }).join('') + '</ul></details>';
  ES_GRUPPI.forEach(function (G) {
    var lista = c.proposte.filter(function (p) { return p.gruppo === G.g; }); if (!lista.length) return;
    var aperto = ['DOPPIONI', 'ESTERNI', 'CASSA', 'SENZA_GESTIONE'].indexOf(G.g) >= 0;
    var tot = lista.reduce(function (s, p) { return s + (Number(p.mov.importo) || 0); }, 0);
    h += '<details class="es-g"' + (aperto ? ' open' : '') + '><summary><b>' + G.t + '</b> — ' + lista.length + ' (' + esEuro(tot) + ')</summary><p class="es-p">' + G.d + '</p>';
    if (!lista[0].opzioni) h += '<p><button type="button" onclick="esTutti(\'' + G.g + '\',true)">Seleziona tutti</button> <button type="button" onclick="esTutti(\'' + G.g + '\',false)">Nessuno</button></p>';
    h += '<table class="es-t"><tbody>';
    lista.forEach(function (p) {
      var m = p.mov, s = ES.scelte[p.id], ctl;
      if (p.opzioni) ctl = '<select onchange="ES.scelte[\'' + p.id + '\']=this.value||false">' + (p.sceltaDefault ? '' : '<option value="">— scegli —</option>') + p.opzioni.map(function (o) { return '<option value="' + o + '"' + (s === o ? ' selected' : '') + '>' + ES_OPZ[o] + '</option>'; }).join('') + '</select>';
      else ctl = '<input type="checkbox" data-g="' + G.g + '" data-p="' + p.id + '"' + (s ? ' checked' : '') + ' onchange="ES.scelte[\'' + p.id + '\']=this.checked">';
      h += '<tr class="' + (p.certezza === 'bassa' ? 'es-inc' : '') + '"><td class="' + (p.opzioni ? 'es-cs' : 'es-c') + '">' + ctl + '</td><td><div><b>' + esEsc(m.data) + '</b> · ' + (m.tipo === 'ENTRATA' ? '+' : '−') + esEuro(m.importo) + ' · <span class="es-n">' + esEsc(m.numero) + '</span></div>' +
        '<div class="es-nota">' + esEsc(m.note).slice(0, 160) + '</div><div class="es-x">' + esEsc(p.testo) + '</div>' +
        (p.coppia ? '<div class="es-nota">↔ ' + esEsc(p.coppia.mov.data) + ' ' + esEsc(p.coppia.mov.numero) + ' · ' + esEsc(p.coppia.mov.note).slice(0, 120) + '</div>' : '') + '</td></tr>';
    });
    h += '</tbody></table></details>';
  });
  if (ES.estratto && ES.estratto.length) {
    var mn = c.estrattoMancanti || [], se = c.tascaSenzaEstratto || [];
    var netto = ES.estratto.filter(function (r) { return String(r.data).slice(0, 4) === String(ES.anno); }).reduce(function (t, r) { return t + r.importo; }, 0);
    h += '<details class="es-g" open><summary><b>Controllo con l\'estratto Tasca</b></summary><ul class="es-ul">';
    h += '<li>Movimenti dell\'estratto ' + ES.anno + ' (ricariche comprese): ' + esEuro(netto) + '. Saldo Tasca al 1/1 = saldo attuale − questo importo.</li>';
    h += '<li>' + (mn.length ? '⚠️ ' + mn.length + ' righe dell\'estratto non trovate nell\'app: ' + mn.map(function (r) { return esEsc(r.data + ' ' + r.descrizione + ' ' + esEuro(r.importo)); }).join('; ') : '✅ Tutte le righe dell\'estratto sono nell\'app') + '</li>';
    h += '<li>' + (se.length ? '⚠️ ' + se.length + ' movimenti sul conto Tasca che non sono nell\'estratto: ' + se.map(function (m) { return esEsc(m.data + ' ' + esEuro(m.importo) + ' ' + m.note.slice(0, 40)); }).join('; ') : '✅ Nessun movimento Tasca estraneo all\'estratto') + '</li>';
    h += '</ul></details>';
  }
  h += '<p style="margin-top:14px"><button type="button" class="es-btn" onclick="esApplica()">✅ Applica le correzioni selezionate</button></p>';
  var ult = (ES.storia || []).filter(function (x) { return !x.annullata; }).slice(-1)[0];
  if (ult) h += '<p class="es-p">Ultima sistemazione: ' + esEsc(ult.il.slice(0, 16).replace('T', ' ')) + ' (' + ult.nMod + ' modificati, ' + ult.nNuovi + ' nuovi). <button type="button" onclick="esAnnullaUltima()">↩️ Annulla questa sistemazione</button></p>';
  el.innerHTML = h;
}

function esTutti(g, v) {
  ES.calc.proposte.forEach(function (p) { if (p.gruppo === g) ES.scelte[p.id] = v; });
  document.querySelectorAll('input[data-g="' + g + '"]').forEach(function (i) { i.checked = v; });
}

// Scrittura a blocchi (limite Firestore 500 operazioni per batch)
function esScriviMovimenti(lista) {
  var col = window._db.collection('basket052441').doc('economia').collection('movimenti'), blocchi = [];
  for (var i = 0; i < lista.length; i += 400) blocchi.push(lista.slice(i, i + 400));
  return blocchi.reduce(function (pr, bl) {
    return pr.then(function () { var b = window._db.batch(); bl.forEach(function (m) { b.set(col.doc(m.id), JSON.parse(JSON.stringify(m))); }); return b.commit(); });
  }, Promise.resolve());
}

function esApplica() {
  if (!ES.caricato) return;
  var sessione = 'SIS-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  var r = esApplicaScelte(ES.calc, ES.scelte, ES.tutti, ES.cfg, ES.conti, sessione, esUtente());
  var q = r.riepilogo;
  if (!confirm('Applico:\n• ' + r.modificati.length + ' movimenti modificati\n• ' + r.nuovi.length + ' movimenti nuovi (ricariche Tasca)\n• classificazione ' + q.classifica + ', gestione ' + q.gestione + ', Tasca ' + q.tasca + ', annullati ' + q.doppioni + ', pagamenti esterni ' + q.esterni + '\n\nSi può annullare dopo con "Annulla questa sistemazione". Procedo?')) return;
  var col = window._db.collection('basket052441');
  var voce = { sessione: sessione, il: new Date().toISOString(), da: esUtente(), anno: ES.anno, nMod: r.modificati.length, nNuovi: r.nuovi.length, riepilogo: q, cfgPrima: JSON.stringify(ES.cfg), contiPrima: JSON.stringify(ES.conti) };
  var storia = (ES.storia || []).concat([voce]);
  document.getElementById('eco-sistema-out').innerHTML = '<p class="es-p">Salvataggio in corso… non chiudere la pagina.</p>';
  col.doc('economiaSistemazioni').set({ v: JSON.stringify(storia) })
    .then(function () { return col.doc('economiaConfig').set({ v: JSON.stringify(r.cfg) }); })
    .then(function () { return col.doc('economiaConti').set({ v: JSON.stringify(r.conti) }); })
    .then(function () { return esScriviMovimenti(r.modificati.concat(r.nuovi)); })
    .then(function () { esLog('sessione ' + sessione + ' applicata: ' + r.modificati.length + ' modificati, ' + r.nuovi.length + ' nuovi', 'ok'); alert('Fatto. Ora apri "Bilancio per gestione".'); esAnalizza(); })
    .catch(function (e) { esLog('errore scrittura: ' + e.message, 'err'); alert('ERRORE durante il salvataggio: ' + e.message + '\nUsa "Annulla questa sistemazione" per tornare indietro.'); esAnalizza(); });
}

function esAnnullaUltima() {
  var ult = (ES.storia || []).filter(function (x) { return !x.annullata; }).slice(-1)[0]; if (!ult) return;
  if (!confirm('Rimetto tutto com\'era prima della sistemazione del ' + ult.il.slice(0, 16).replace('T', ' ') + '?')) return;
  var lista = esAnnullaSessione(ES.tutti, ult.sessione, esUtente()), col = window._db.collection('basket052441');
  ult.annullata = new Date().toISOString();
  esScriviMovimenti(lista)
    .then(function () { return col.doc('economiaConfig').set({ v: ult.cfgPrima }); })
    .then(function () { return col.doc('economiaConti').set({ v: ult.contiPrima }); })
    .then(function () { return col.doc('economiaSistemazioni').set({ v: JSON.stringify(ES.storia) }); })
    .then(function () { esLog('sessione ' + ult.sessione + ' annullata (' + lista.length + ' movimenti)', 'ok'); alert('Sistemazione annullata.'); esAnalizza(); })
    .catch(function (e) { esLog('errore annullamento: ' + e.message, 'err'); alert('Errore: ' + e.message); });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { esCalcola: esCalcola, esApplicaScelte: esApplicaScelte, esAnnullaSessione: esAnnullaSessione };
