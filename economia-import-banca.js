// ────────────────────────────────────────────────────────────
// FILE: economia-import-banca.js — ASD Basket Campodarsego
// VERSIONE: v1.2 · 01/12/2026 12:45 · BK
// v1.2: ecoImportRilevaTipoPDF riconosce la "Lista Movimenti" della carta come CARTA.
// v1.1: (Alberto 25/11/2026: "non so cosa devo fare con questa schermata")
//   - riga POSSIBILE DUPLICATO: porta con se' il movimento gia' in Economia con cui
//     coincide (duplicatoDi: numero, data, importo, descrizione, categoria);
//   - pagamento atleta: oltre allo stesso giorno, cerca un pagamento con lo STESSO
//     importo entro 10 giorni (pagamentoSimile, es. inserito a mano con la data del
//     giorno in cui l'hai visto): non pre-selezionato, da decidere.
//   - stessa data + stesso importo + STESSA DESCRIZIONE dell'estratto gia' importato
//     (descrizioneEstratto) = GIA' PRESENTE, non proposto (Alberto: "se la descrizione
//     e' identica non me lo devi neanche proporre"). Ogni movimento esistente "assorbe"
//     una sola riga: due commissioni identiche nello stesso giorno, di cui una sola gia'
//     importata, lasciano proposta l'altra.
// v1.0: abbinamento con le spese gia' registrate da spese-rapide.html
//   (richiesta Alberto 12/11/2026). Una spesa pagata con bonifico o carta
//   Tasca registrata al momento (con foto) resta "daRiconciliare": quando
//   la stessa uscita arriva dall'estratto, NON va importata di nuovo ma
//   ABBINATA. Nuova ecoImportTrovaDaRiconciliare(): stesso importo, stesso
//   segno, stessa fonte (BANCA/CARTA), date entro ECO_IMPORT_GIORNI_ABBINA
//   giorni; per i rimborsi ad Alberto con bonifico confronta il TOTALE del
//   gruppo di rimborso (un solo bonifico per piu' spese). La riga abbinata
//   e' segnata "gia' registrata" e mai importata; alla conferma il
//   movimento esistente riceve riferimento e date dell'estratto.
//   ecoImportEDuplicato riconosce anche le righe gia' abbinate in passato
//   (dataContabileEstratto), cosi' reimportare lo stesso estratto non
//   duplica nulla.
// v0.9: CORRETTO blocco import segnalato da Alberto 10/10/2026: le righe
//   NUOVO senza categoria riconosciuta partivano GIA' SELEZIONATE (81 su 224
//   nell'estratto reale) — invisibili scorrendo l'elenco, ma alla conferma
//   bloccavano l'intero import ("righe senza categoria"). Ora una riga parte
//   selezionata solo se ha anche una categoria. Aggiunti suggerimenti per le
//   voci bancarie ricorrenti (applicati SOLO se la categoria esiste nella
//   tabella): commissioni/bollo/interessi -> SPESE_BANCARIE, F24 (Delega
//   Unificata) -> TASSE.
// v0.8: CORRETTO bug segnalato da Alberto 09/10/2026 (estratto Relax
//   Banking "estratto_al_09102026.pdf", 19 pagine): le descrizioni si
//   mescolavano tra movimenti vicini. Causa: nel PDF la descrizione di
//   ogni movimento e' centrata verticalmente sulla riga data/importo —
//   la PRIMA riga di descrizione sta ~3,2pt SOPRA la testata, le altre
//   sotto. Il parser attaccava al movimento solo le righe successive alla
//   testata, quindi la prima riga di ogni movimento finiva in coda al
//   movimento precedente (es. "-731,00 ARGOS" conteneva "Ricarica carta
//   TASCA", e il -300,00 restava con solo "da Home Banking"). Secondo
//   difetto trovato nello stesso controllo: intestazione di pagina (nome
//   banca, saldi, IBAN) e pie' di pagina "Stampa da Relax Banking" finivano
//   nella descrizione dell'ultimo movimento di ogni pagina (18 casi).
//   Fix: nuova ecoImportRiordinaRigheBanca(pagine) che lavora sulle righe
//   CON coordinata y (fornite da ecoImportEstraiTestoPDF v0.8): aggancia
//   alla testata la riga che le sta sopra entro ECO_IMPORT_SOGLIA_PRIMA_RIGA_PT
//   (misurato: 3,2pt per la prima riga, mai meno di 11,8pt tra un movimento
//   e il successivo) e scarta intestazione/pie' di pagina. ecoImportEstraiRighe
//   non cambia logica; la testata e' ora una costante condivisa.
// v0.7: CORRETTO bug segnalato da Alberto con screenshot reale: dopo
//   aver annullato un duplicato, il gruppo continuava a comparire nel
//   report. Causa: ecoImportTrovaDuplicatiInDB() non escludeva i
//   movimenti con stato ANNULLATO prima di formare i gruppi — un
//   movimento gia' risolto restava nel confronto e "trovava" ancora
//   l'altro. Ora i movimenti ANNULLATO sono esclusi PRIMA del confronto,
//   non solo in visualizzazione. Verificato: gruppo con 2 movimenti,
//   annullato il primo -> gruppo sparisce (0 gruppi rilevati), come atteso.
// v0.6: CORRETTO bug introdotto in v0.5 — il criterio di riserva
//   "stessa data e stesso importo" segnalava come duplicato CERTO
//   operazioni diverse ma legittimamente uguali per importo (piu'
//   commissioni da 0,30\u20ac lo stesso giorno, piu' quote da 170\u20ac di
//   atleti diversi) — rischiava di scartare soldi veri dall'import.
//   Ora quel criterio produce "possibileDuplicato" (mostrato, MAI
//   selezionato di default, ma non etichettato come certo) — solo il
//   match per riferimento bancario univoco resta "duplicato" certo.
//   Aggiunta anche ecoImportTrovaDuplicatiInDB() — stessa distinzione
//   certo/possibile applicata ai movimenti GIA' SALVATI nel database
//   (non solo ai nuovi import), per trovare doppioni creati in
//   passato. Solo segnalazione, nessuna cancellazione automatica.
// v0.5: ecoImportPreparaElenco() accetta ora un secondo parametro
//   opzionale (le righe gia' elaborate in questo stesso lotto) e lo usa
//   nel controllo duplicati insieme a ecoMovimenti — prima un duplicato
//   TRA due file caricati insieme nello stesso lotto (es. un estratto
//   annuale + uno trimestrale che si sovrappongono) non veniva
//   riconosciuto, solo i duplicati contro cio' che era gia' salvato.
//   Necessario per il caricamento misto multi-file (economia-import-banca-ui.js v0.5).
// v0.4: aggiunta ecoImportRilevaTipoPDF() — riconosce dagli indizi
//   testuali se un PDF e' un estratto banca o carta Tasca, per avvisare
//   subito se Alberto carica il file nel pulsante sbagliato invece di
//   lasciare che il parser trovi silenziosamente pochi/zero movimenti.
// v0.3: corretto bug reale in ecoImportEstraiRighe — la regex era ancorata
//   a inizio riga (^), quindi quando due movimenti finivano sulla stessa
//   riga logica del testo estratto dal PDF (capita con PDF multi-colonna),
//   il secondo veniva ingoiato come continuazione della descrizione del
//   primo — NON solo sporcava la descrizione, il movimento spariva del
//   tutto, mai importabile. Segnalato da Alberto con screenshot reale
//   dall'app in uso (12/11/2025 -0,30 conteneva al suo interno l'intero
//   movimento "STUDIO INFORMATICA -26,64" mai separato). Rimossa l'ancora,
//   ora cerca la testata ovunque nella riga e assegna il testo precedente
//   al movimento corrente invece di perderlo/fonderlo per errore.
//   Verificato: stesso identico risultato (216 righe, somma -7730.39) sul
//   dataset gia' validato prima della modifica — nessuna regressione.
// v0.2: aggiunto abbinamento atleta (ecoImportTrovaAtleta, stessa
//   cascata gia' in uso in parsaBancaPDFText/parsaBancaRowsPDF: CF
//   atleta -> CF tutore -> cognome+nome con disambiguazione) e dedup
//   pagamento (ecoImportPagamentoGiaPresente) — un solo import crea,
//   riga per riga, il movimento Economia E (se abbinato a un atleta)
//   anche il pagamento, con le due scritture indipendenti tra loro.
// v0.1: creazione — import estratto conto PDF BCC Roma nei movimenti
//   Economia generali (basket052441/economia/movimenti), DIVERSO dal
//   modulo "Import Banca" gia' esistente in basket052441.html
//   (parsaBancaPDF/bancaImporta), che abbina pagamenti ai singoli
//   atleti cercando il CF nella descrizione — questo file invece crea
//   movimenti di cassa/banca generali (bollette, compensi, stipendi,
//   erogazioni, ecc.), MAI legati a un singolo atleta.
//
// Riusa l'estrazione testo PDF gia' in basket052441.html (loadPdfJs +
// tecnica di raggruppamento per riga via coordinate Y) — questo file
// prende in input il TESTO gia' estratto, non il PDF grezzo, per non
// duplicare quella parte.
//
// DEDUP A CASCATA (nessuna scorciatoia su data+importo da sola):
//   1. riferimentoBancario (ID_BONIFICO/ID.BON, identificativo bolletta,
//      C.ATT) se presente nella riga — il piu' affidabile, univoco
//      per costruzione bancaria.
//   2. in assenza di riferimento: data + importo (tolleranza 1 centesimo)
//      + primi caratteri descrizione — usato SOLO per righe senza alcun
//      riferimento (commissioni, ricariche carta, interessi).
//
// CATEGORIA: mai assegnata alla cieca. ecoImportSuggerisciCategoria()
// propone un codice SOLO se esiste per davvero nella tabella categorie
// che l'app ha gia' caricato da Firestore (ecoConfigCache, letta da
// economia-movimenti-ui.js) — se il codice suggerito non esiste in
// quella tabella (es. Alberto ha rinominato/rimosso i codici seed),
// la proposta resta vuota e va scelta a mano. La UI mostra comunque
// SEMPRE un select modificabile per ogni riga, mai un valore bloccato.
//
// GIROCONTI E CASI AMBIGUI: "Ricarica carta prepagata" (trasferimento
// interno banca->carta, non una spesa reale) e i bonifici del Comune
// per "gestione/pulizia/custodia palestra" (possibile pertinenza al
// modulo separato operazioni-giornaliere.html/Hermagor, non a questa
// Economia) sono marcati con badge "VERIFICA" e NON preselezionati per
// l'import — Alberto decide riga per riga, mai un'assunzione silenziosa.
//
// Dipende da: basket-core.js (g(), esc(), diag()), economia-core-DRAFT.js
// (ECO_TIPO_MOVIMENTO, ECO_STATO_MOVIMENTO), economia-movimenti-ui.js
// (ecoConfigCache, ecoMovimenti, ecoConti, ecoSalvaDocMovimento,
// ecoNextNumeroMovimento, ecoRenderMovimenti/ecoRenderScadenzario/
// ecoRenderConti) — tutti devono essere gia' caricati.
// ────────────────────────────────────────────────────────────

// ── Estrazione righe movimento dal testo PDF gia' estratto ──
// Riconosce l'intestazione riga (data contabile [+ data valuta] +
// importo) e accumula le righe di descrizione successive fino alla
// prossima intestazione. Scarta esplicitamente le righe "Saldo
// iniziale"/"Saldo finale" (non sono movimenti).
// ── Testata di un movimento nell'estratto BCC/Relax Banking: data contabile,
// data valuta (facoltativa), importo, eventuale descrizione sulla stessa riga.
// Condivisa tra ecoImportEstraiRighe e ecoImportRiordinaRigheBanca (v0.8).
var ECO_IMPORT_RE_TESTATA_BANCA = /(\d{2}\/\d{2}\/\d{4})\s+(?:(\d{2}\/\d{2}\/\d{4})\s+)?(-?[\d.]+,\d{2})(?:\s+(.*))?$/;
// Distanza massima (pt) sopra la testata entro cui una riga e' la PRIMA riga
// della descrizione di quel movimento. Misurato sull'estratto reale 09/10/2026:
// prima riga a +3,2pt; la riga piu' vicina appartenente al movimento PRECEDENTE
// e' a +11,8pt. Soglia a meta' strada, con margine da entrambi i lati.
var ECO_IMPORT_SOGLIA_PRIMA_RIGA_PT = 6;
var ECO_IMPORT_RE_INTESTAZIONE_COLONNE = /^Data contabile\s+Data valuta\s+Importo\s+Descrizione/i;
var ECO_IMPORT_RE_PIE_PAGINA = /^Stampa da Relax Banking/i;

// ── Riordina le righe estratte dal PDF banca prima del parsing (v0.8).
// pagine = [ [ {y, txt}, ... ] , ... ]: per ogni pagina, righe dall'alto in
// basso con y = baseline in punti PDF (cresce verso l'alto), come prodotte da
// ecoImportEstraiTestoPDF. Ritorna il testo (righe separate da \n) pronto per
// ecoImportEstraiRighe, con:
//  - intestazione di pagina scartata (tutto fino alla riga intestazione colonne);
//  - pie' di pagina "Stampa da Relax Banking..." scartato;
//  - la riga che sta subito sopra una testata (entro soglia) spostata DENTRO
//    la testata come inizio della descrizione, cosi' non viene attaccata al
//    movimento precedente.
// Una pagina senza riga intestazione colonne viene tenuta intera e segnalata
// in diag (formato inatteso: meglio testo sporco visibile che righe perse).
function ecoImportRiordinaRigheBanca(pagine) {
  var out = [];
  var agganciate = 0, scartateIntest = 0, scartatePie = 0;
  (pagine || []).forEach(function (righe, iPag) {
    righe = righe || [];
    var inizio = -1;
    for (var i = 0; i < righe.length; i++) {
      if (ECO_IMPORT_RE_INTESTAZIONE_COLONNE.test((righe[i].txt || '').trim())) { inizio = i; break; }
    }
    if (inizio === -1) {
      diag('ecoImportRiordinaRigheBanca: pagina ' + (iPag + 1) + ' senza intestazione colonne — tenuta intera (formato inatteso)', 'warn');
    } else {
      scartateIntest += inizio + 1;
    }
    var corpo = righe.slice(inizio + 1).filter(function (r) {
      var t = (r.txt || '').trim();
      if (!t) return false;
      if (ECO_IMPORT_RE_PIE_PAGINA.test(t)) { scartatePie++; return false; }
      return true;
    });
    for (var k = 0; k < corpo.length; k++) {
      var riga = corpo[k], succ = corpo[k + 1];
      var eTestata = ECO_IMPORT_RE_TESTATA_BANCA.test(riga.txt);
      if (!eTestata && succ && ECO_IMPORT_RE_TESTATA_BANCA.test(succ.txt)) {
        var dist = riga.y - succ.y;
        if (dist > 0 && dist <= ECO_IMPORT_SOGLIA_PRIMA_RIGA_PT) {
          var m = ECO_IMPORT_RE_TESTATA_BANCA.exec(succ.txt);
          var inline = m[4] || '';
          var finoImporto = succ.txt.slice(0, m.index + m[0].length - (inline ? inline.length : 0)).replace(/\s+$/, '');
          succ = { y: succ.y, txt: finoImporto + ' ' + riga.txt.trim() + (inline ? ' ' + inline : '') };
          corpo[k + 1] = succ;
          agganciate++;
          continue; // la riga ora vive dentro la testata: non va emessa da sola
        }
      }
      out.push(riga.txt);
    }
  });
  diag('ecoImportRiordinaRigheBanca: ' + agganciate + ' prime righe agganciate alla testata, ' +
    scartateIntest + ' righe di intestazione e ' + scartatePie + ' pie\' di pagina scartati', 'info');
  return out.join('\n');
}

function ecoImportEstraiRighe(txt) {
  var righe = (txt || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  // NON ancorata a inizio riga (^) di proposito: quando due movimenti finiscono
  // sulla stessa riga logica del testo estratto dal PDF (capita spesso con
  // PDF a più colonne), il secondo comincia A META' della riga, non all'inizio.
  // Con l'ancora ^ quella seconda testata veniva ingoiata come continuazione
  // del movimento precedente — non solo la descrizione si sporcava, il
  // movimento SPARIVA del tutto dall'elenco (mai importabile). Vedi
  // VIO-BK-PARSER-RIGHE-CONCATENATE-20260916.
  var reHead = ECO_IMPORT_RE_TESTATA_BANCA;
  var movimenti = [];
  var corrente = null;
  righe.forEach(function (l) {
    var m = reHead.exec(l);
    if (m) {
      var pre = l.slice(0, m.index).trim(); // testo PRIMA della data su questa riga: appartiene al movimento precedente
      if (pre && corrente) {
        corrente.descrizione += ' ' + pre;
      }
      if (corrente) movimenti.push(corrente);
      var descrizioneInline = m[4] || '';
      if (/^Saldo (iniziale|finale)/i.test(descrizioneInline)) {
        corrente = null; // riga di saldo, non un movimento — scartata esplicitamente
        return;
      }
      corrente = {
        dataContabile: m[1],
        dataValuta: m[2] || m[1],
        importo: parseFloat(m[3].replace(/\./g, '').replace(',', '.')),
        descrizione: descrizioneInline
      };
    } else if (corrente) {
      corrente.descrizione += ' ' + l;
    }
  });
  if (corrente) movimenti.push(corrente);
  diag('ecoImportEstraiRighe: ' + movimenti.length + ' righe movimento trovate', 'info');
  return movimenti;
}

// ── Estrazione riferimento univoco bancario, quando presente ──
function ecoImportEstraiRiferimento(descrizione) {
  var m;
  m = /ID[._]?BON(?:IFICO)?[:.]?\s*([A-Z0-9]{10,})/i.exec(descrizione);
  if (m) return { tipo: 'BONIFICO', valore: m[1] };
  m = /Identificativo della bolletta:?\s*(\S+)/i.exec(descrizione);
  if (m) return { tipo: 'BOLLETTA', valore: m[1] };
  m = /C\.ATT:?\s*([\d\/]+)/i.exec(descrizione);
  if (m) return { tipo: 'DELEGA', valore: m[1] };
  return null;
}

// ── Suggerimento categoria — SOLO se il codice esiste davvero nella
// tabella categorie caricata da Firestore (mai un codice inventato) ──
function ecoImportSuggerisciCategoria(descrizione, importo, categorieDisponibili) {
  var d = (descrizione || '').toUpperCase();
  var candidato = null;
  var verifica = false;
  var nota = '';

  if (/RICARICA CARTA PREPAGATA/.test(d)) {
    verifica = true; nota = 'Possibile giroconto interno banca\u2192carta, non una spesa reale — verifica prima di importare.';
  } else if (/COMUNE DI CAMPODARSEGO/.test(d) && /(GESTIONE|PULIZIA|CUSTODIA).*PALESTRA|PALESTRA.*(GESTIONE|PULIZIA|CUSTODIA)/.test(d)) {
    verifica = true; nota = 'Bonifico Comune per gestione/pulizia/custodia palestra — verifica se pertinente a questo modulo Economia o al modulo separato custodia palestra (Hermagor/operazioni-giornaliere.html).';
  } else if (/FASTWEB|ENEL ENERGIA|\bARGOS\b.*(LUCE|GAS)|ETRA SPA|IDR_INT/.test(d)) {
    candidato = 'UTENZE';
  } else if (/COMPENSO LAVORO SPORTIVO|COMPENSI SPORTIVI/.test(d)) {
    candidato = 'COMPENSI';
  } else if (/EROGAZIONE LIBERALE|DONAZ/.test(d)) {
    candidato = 'DONAZ';
  } else if (/REALE MUTUA|POLIZZA RCT|ASSICURAZ/.test(d)) {
    candidato = 'ASSSPORT';
  } else if (importo > 0 && /BASKET|QUOTA|RATA|SALDO|ISCRIZIONE/.test(d)) {
    candidato = 'QUOTE';
  } else if (/COMUNE DI CAMPODARSEGO/.test(d) && /CONTRIBUTO/.test(d)) {
    candidato = 'CONTRIB';
  } else if (/^COMMISSIONI SU BONIFICO|^IMPOSTA DI BOLLO|^INTERESSI E COMPETENZE/.test(d)) {
    candidato = 'SPESE_BANCARIE'; // v0.9
  } else if (/DELEGA UNIFICATA|\bF24\b/.test(d)) {
    candidato = 'TASSE'; // v0.9
  }

  var esiste = candidato && (categorieDisponibili || []).some(function (c) { return c.codice === candidato; });
  return {
    categoriaCodice: esiste ? candidato : null,
    verifica: verifica,
    nota: nota || (candidato && !esiste ? 'Suggerita categoria "' + candidato + '" ma non esiste nella tua tabella categorie — scegline una tu.' : '')
  };
}

// ── Dedup a cascata contro i movimenti gia' presenti (ecoMovimenti) ──
// ── v1.0: abbinamento con spese registrate in anticipo (spese-rapide.html) ──
var ECO_IMPORT_GIORNI_ABBINA = 6;
function ecoImportGiorniTra(isoA, isoB) {
  if (!isoA || !isoB) return 9999;
  var a = isoA.split('-').map(Number), b = isoB.split('-').map(Number);
  return Math.abs(Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000));
}
// mov = { dataContabile, dataValuta (gg/mm/aaaa), importo (con segno) }
// fonte = 'BANCA' | 'CARTA'; giaAbbinati = { idMovimento: true } (riserve di questo lotto)
// Ritorna null oppure { movimenti: [..], tipo: 'SPESA'|'RIMBORSO', giorni }
function ecoImportTrovaDaRiconciliare(mov, movimentiEsistenti, fonte, giaAbbinati) {
  giaAbbinati = giaAbbinati || {};
  var date = [ecoImportISOData(mov.dataContabile), ecoImportISOData(mov.dataValuta)];
  var tipo = mov.importo < 0 ? 'USCITA' : 'ENTRATA';
  var imp = Math.abs(mov.importo);
  var aperti = (movimentiEsistenti || []).filter(function (m) {
    return m.daRiconciliare === true && m.stato !== 'ANNULLATO' && m.riconciliaSu === fonte && !giaAbbinati[m.id];
  });
  function dist(isoList) {
    var best = 9999;
    isoList.forEach(function (x) { date.forEach(function (d) { best = Math.min(best, ecoImportGiorniTra(x, d)); }); });
    return best;
  }
  // 1) singola spesa/giroconto
  var singoli = aperti.filter(function (m) {
    return !m.rimborso && m.tipoMovimento === tipo && Math.abs((+m.importoEur || 0) - imp) < 0.005;
  }).map(function (m) { return { m: m, g: dist([m.dataDocumento, m.dataPagamento]) }; })
    .filter(function (x) { return x.g <= ECO_IMPORT_GIORNI_ABBINA; })
    .sort(function (a, b) { return a.g - b.g; });
  if (singoli.length) return { movimenti: [singoli[0].m], tipo: 'SPESA', giorni: singoli[0].g, alternative: singoli.length - 1 };
  // 2) rimborso ad Alberto: un bonifico = totale del gruppo
  if (tipo === 'USCITA' && fonte === 'BANCA') {
    var gruppi = {};
    aperti.forEach(function (m) { if (m.rimborso && m.rimborso.gruppoId) (gruppi[m.rimborso.gruppoId] = gruppi[m.rimborso.gruppoId] || []).push(m); });
    var trovato = null;
    Object.keys(gruppi).forEach(function (gid) {
      var g = gruppi[gid];
      var tot = Math.round(g.reduce(function (s, m) { return s + (+m.importoEur || 0); }, 0) * 100) / 100;
      var giorni = dist([g[0].rimborso.data]);
      if (Math.abs(tot - imp) < 0.005 && giorni <= ECO_IMPORT_GIORNI_ABBINA + 4 && (!trovato || giorni < trovato.giorni)) trovato = { movimenti: g, tipo: 'RIMBORSO', giorni: giorni, alternative: 0 };
    });
    if (trovato) return trovato;
  }
  return null;
}

function _ecoImportNormDesc(x) { return String(x || '').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 200); } // v1.1
function ecoImportEDuplicato(mov, movimentiEsistenti, usati) {
  if (mov.riferimento) {
    var perRif = (movimentiEsistenti || []).find(function (m) {
      return m.riferimentoBancario && m.riferimentoBancario === mov.riferimento.valore;
    });
    // Match per riferimento univoco bancario: certezza ALTA, e' lo
    // stesso identico movimento per costruzione (l'ID_BONIFICO non si
    // ripete mai per due operazioni diverse).
    if (perRif) return { duplicato: true, criterio: 'riferimento', certezza: 'alta', esistente: perRif };
  }
  // v1.0: riga gia' abbinata in un import precedente a una spesa registrata in anticipo
  var dataEstratto = ecoImportISOData(mov.dataContabile);
  var abbinatiQuelGiorno = (movimentiEsistenti || []).filter(function (m) { return m.riconciliatoIl && m.dataContabileEstratto === dataEstratto; });
  var giaAbbinato = abbinatiQuelGiorno.find(function (m) {
    return !m.rimborso && Math.abs((+m.importoEur || 0) - Math.abs(mov.importo)) < 0.01;
  });
  if (giaAbbinato) return { duplicato: true, criterio: 'gia\' abbinato', certezza: 'alta', esistente: giaAbbinato };
  // rimborso ad Alberto gia' abbinato: un bonifico = totale del gruppo
  var gruppi = {};
  abbinatiQuelGiorno.forEach(function (m) { if (m.rimborso && m.rimborso.gruppoId) gruppi[m.rimborso.gruppoId] = (gruppi[m.rimborso.gruppoId] || 0) + (+m.importoEur || 0); });
  var gruppoUguale = Object.keys(gruppi).find(function (g) { return Math.abs(gruppi[g] - Math.abs(mov.importo)) < 0.01; });
  if (gruppoUguale) return { duplicato: true, criterio: 'rimborso gia\' abbinato', certezza: 'alta', esistente: null };
  var perDataImporto = (movimentiEsistenti || []).find(function (m) {
    var stessaData = m.dataDocumento === ecoImportISOData(mov.dataContabile) || m.dataDocumento === ecoImportISOData(mov.dataValuta);
    return stessaData && Math.abs((+m.importoEur || 0) - Math.abs(mov.importo)) < 0.01;
  });
  // Match SOLO per data+importo (nessun riferimento a disposizione):
  // certezza BASSA di proposito — importi tondi ricorrenti (170€ di
  // quota, 0,30€ di commissione) capitano DAVVERO piu' volte nello
  // stesso giorno per persone/operazioni diverse. Trattarlo come
  // duplicato certo rischierebbe di scartare soldi veri. Chi chiama
  // questa funzione decide come mostrarlo (mai auto-selezionato per
  // l'import, ma nemmeno etichettato come "gia' presente" con sicurezza).
  // v1.1: stessa data+importo+descrizione dell'estratto = gia' presente (un esistente per riga)
  var nd = _ecoImportNormDesc(mov.descrizione);
  if (nd) {
    var uguale = (movimentiEsistenti || []).find(function (m) {
      var k = m.id || m._k; if (usati && k && usati[k]) return false;
      var dm = _ecoImportNormDesc(m.descrizioneEstratto); if (!dm || dm !== nd) return false;
      var stessaData = m.dataDocumento === ecoImportISOData(mov.dataContabile) || m.dataDocumento === ecoImportISOData(mov.dataValuta) || m.dataContabileEstratto === ecoImportISOData(mov.dataContabile);
      return stessaData && Math.abs((+m.importoEur || 0) - Math.abs(mov.importo)) < 0.01;
    });
    if (uguale) { if (usati && (uguale.id || uguale._k)) usati[uguale.id || uguale._k] = true; return { duplicato: true, criterio: 'stessa descrizione', certezza: 'alta', esistente: uguale }; }
  }
  if (perDataImporto) return { duplicato: false, possibileDuplicato: true, criterio: 'data+importo', certezza: 'bassa', esistente: perDataImporto };
  return { duplicato: false, possibileDuplicato: false };
}

function ecoImportISOData(ddmmyyyy) {
  var p = (ddmmyyyy || '').split('/');
  if (p.length !== 3) return '';
  return p[2] + '-' + p[1] + '-' + p[0];
}

// ── Ricerca atleta nella descrizione (v0.2) — STESSA cascata gia' in
// uso in parsaBancaPDFText/parsaBancaRowsPDF (CF atleta -> CF tutore ->
// cognome+nome con disambiguazione), estratta qui come funzione
// riusabile invece di duplicarla con una logica leggermente diversa.
// Tentata SOLO su righe in entrata (importo>0): un pagamento atleta e'
// sempre denaro che entra, mai un'uscita. ──
function ecoImportTrovaAtleta(descUp) {
  if (typeof DB === 'undefined' || !DB.atleti) return { atleta: null, fonteTrovato: '', motivoFallback: 'DB atleti non disponibile' };
  var atleti = DB.atleti;
  var match = null, fonteTrovato = '', motivoFallback = '';
  var cfTrovatiTesto = (descUp.match(/[A-Z]{6}[0-9]{2}[A-Z][0-9]{2}[A-Z][0-9]{3}[A-Z]/g) || []);

  atleti.forEach(function (a) {
    if (!a.cf || match) return;
    if (descUp.indexOf(a.cf.toUpperCase()) > -1) { match = a; fonteTrovato = 'CF atleta'; }
  });
  if (!match) {
    atleti.forEach(function (a) {
      if (match) return;
      var tutCf = (a.tutCf || a.cfTut || '').toUpperCase();
      if (tutCf.length === 16 && descUp.indexOf(tutCf) > -1) { match = a; fonteTrovato = 'CF tutore'; }
    });
  }
  var candidatiNomeDiag = [];
  if (!match) {
    if (cfTrovatiTesto.length > 0) motivoFallback = 'CF ' + cfTrovatiTesto.join(', ') + ' non in anagrafica (n\u00e9 atleta n\u00e9 tutore)';
    var candidati = [];
    atleti.forEach(function (a) {
      var cog = (a.cog || '').toUpperCase();
      if (cog.length > 3 && descUp.indexOf(cog) > -1) candidati.push(a);
    });
    candidatiNomeDiag = candidati.map(function (a) { return a.cog + ' ' + a.nom; });
    if (candidati.length === 1) {
      var a1 = candidati[0];
      var nomTok = (a1.nom || '').toUpperCase().split(' ')[0];
      if (nomTok.length > 2 && descUp.indexOf(nomTok) > -1) { match = a1; fonteTrovato = 'cognome+nome'; }
      else motivoFallback = (motivoFallback ? motivoFallback + '; ' : '') + 'Cognome "' + a1.cog + '" trovato ma nome "' + a1.nom + '" non presente nel testo';
    } else if (candidati.length > 1) {
      var trovati = candidati.filter(function (a) {
        var tok = (a.nom || '').toUpperCase().split(' ').filter(function (t) { return t.length > 2; });
        return tok.some(function (t) { return descUp.indexOf(t) > -1; });
      });
      if (trovati.length === 1) { match = trovati[0]; fonteTrovato = 'cognome+nome (disambiguato)'; }
      else if (trovati.length > 1) motivoFallback = 'Cognome ambiguo: ' + trovati.length + ' atleti (' + trovati.map(function (a) { return a.cog + ' ' + a.nom; }).join(', ') + ') \u2014 scegli tu manualmente';
      else motivoFallback = (motivoFallback ? motivoFallback + '; ' : '') + 'Cognomi trovati (' + candidati.map(function (a) { return a.cog; }).join(', ') + ') ma nessun nome corrisponde';
    } else if (!motivoFallback) {
      motivoFallback = 'Nessun CF n\u00e9 cognome/nome trovato nel testo';
    }
  }
  return { atleta: match, fonteTrovato: fonteTrovato, motivoFallback: motivoFallback, cfTrovatiTesto: cfTrovatiTesto, candidatiNomeDiag: candidatiNomeDiag };
}

// ── Dedup pagamento — stessa regola gia' in uso in bancaImporta()
// (data ISO + importo, tolleranza 1 centesimo) ──
// v1.1: pagamento con lo stesso importo entro N giorni (non lo stesso giorno). Ritorna il pagamento o null.
function ecoImportPagamentoSimile(atletaId, dataISO, importo, giorni) {
  if (typeof DB === 'undefined' || !DB.pagamenti || !dataISO) return null;
  var t = Date.parse(dataISO), lim = (giorni || 10) * 86400000;
  return (DB.pagamenti[atletaId] || []).find(function (p) {
    if (!p.data || p.data === dataISO || Math.abs((+p.importo || 0) - importo) >= 0.01) return false;
    var d = Date.parse(p.data); return !isNaN(d) && Math.abs(d - t) <= lim;
  }) || null;
}
function ecoImportPagamentoGiaPresente(atletaId, dataISO, importo) {
  if (typeof DB === 'undefined' || !DB.pagamenti) return false;
  var pags = DB.pagamenti[atletaId] || [];
  return pags.some(function (p) { return p.data === dataISO && Math.abs((+p.importo || 0) - importo) < 0.01; });
}


// Non scrive nulla — restituisce solo l'elenco arricchito (dedup +
// suggerimento categoria) che la UI mostrera' per la conferma manuale.
// ── Riconoscimento del tipo di estratto (banca conto corrente vs carta
// Tasca) dagli indizi testuali del PDF — serve per avvisare subito se
// Alberto carica il file sbagliato nel pulsante sbagliato, invece di
// lasciare che il parser trovi silenziosamente pochi o zero movimenti
// e lasciarlo pensare che l'estratto sia vuoto/rotto. ──
function ecoImportRilevaTipoPDF(txt) {
  var t = (txt || '').toUpperCase();
  var puntiCarta = 0, puntiBanca = 0;
  if (/CARTA\s*N\.?\s*\d{4}/.test(t)) puntiCarta++;
  if (/RICARICA DA HB BANCA COLLOCATRICE/.test(t)) puntiCarta++;
  if (/DATA ACQUISTO\s+DATA REGISTR/.test(t)) puntiCarta += 2; // intestazione tabella, molto specifica
  if (/CARTABCC/.test(t)) puntiCarta++;
  if (/LISTA MOVIMENTI/.test(t) && /(PREPAID|NUMERO CARTA)/.test(t)) puntiCarta += 3; // v1.2: "Lista Movimenti" del sito della carta (01/12/2026)
  if (/IBAN\s*IT\d{2}/.test(t) || /IBAN\s*IT\s*\d{2}/.test(t)) puntiBanca++;
  if (/DETTAGLIO MOVIMENTI/.test(t)) puntiBanca++;
  if (/DATA CONTABILE\s+DATA VALUTA/.test(t)) puntiBanca += 2;
  if (/\bA VS FAVORE\b/.test(t) || /\bA FAVORE DI\b/.test(t)) puntiBanca++;
  if (/CONTO CORRENTE/.test(t)) puntiBanca++;
  if (puntiCarta > puntiBanca) return 'CARTA';
  if (puntiBanca > puntiCarta) return 'BANCA';
  return 'SCONOSCIUTO';
}

function ecoImportPreparaElenco(txt, giaInLavorazione) {
  if (!ecoConfigCache) {
    var msg = 'ecoImportPreparaElenco: ecoConfigCache non caricata — apri prima la pagina Economia almeno una volta in questa sessione';
    diag(msg, 'err');
    alert(msg);
    return [];
  }
  var righe = ecoImportEstraiRighe(txt);
  var categorie = ecoConfigCache.categorie || [];
  // Cresce man mano che processiamo le righe di QUESTO file — cosi' un
  // duplicato tra due file caricati insieme nello stesso lotto (es.
  // estratto annuale + uno trimestrale che si sovrappongono) viene
  // riconosciuto, non solo i duplicati contro cio' che e' gia' salvato.
  // giaInLavorazione arriva nella forma "riga di revisione" (stessa di
  // ecoImportElencoCorrente) — va convertita nella forma che
  // ecoImportEDuplicato si aspetta (dataDocumento/importoEur/
  // riferimentoBancario, la stessa di ecoMovimenti) PRIMA di usarla,
  // altrimenti il confronto non trova mai corrispondenza.
  // v1.0: spese gia' prenotate da righe di QUESTO lotto (una spesa si abbina a una riga sola)
  var riservati = {};
  (giaInLavorazione || []).forEach(function (e) { (e.riconcilia || []).forEach(function (id) { riservati[id] = true; }); });
  var usatiDesc = {}; // v1.1
  var accumulatore = (giaInLavorazione || []).map(function (e, k) {
    return { _k: 'L' + k, descrizioneEstratto: e.descrizione, dataDocumento: ecoImportISOData(e.dataContabile), importoEur: Math.abs(e.importo), riferimentoBancario: e.riferimento ? e.riferimento.valore : null };
  });
  var elenco = righe.map(function (r) {
    var riferimento = ecoImportEstraiRiferimento(r.descrizione);
    var dedup = ecoImportEDuplicato({ dataContabile: r.dataContabile, dataValuta: r.dataValuta, importo: r.importo, riferimento: riferimento, descrizione: r.descrizione }, ecoMovimenti.concat(accumulatore), usatiDesc);
    var abbina = dedup.duplicato ? null : ecoImportTrovaDaRiconciliare(r, ecoMovimenti, 'BANCA', riservati);
    if (abbina) {
      abbina.movimenti.forEach(function (m) { riservati[m.id] = true; });
      dedup = { duplicato: true, possibileDuplicato: false, criterio: abbina.tipo === 'RIMBORSO' ? 'rimborso ad Alberto gia\' registrato' : 'spesa gia\' registrata con foto' };
    }
    var suggerimento = ecoImportSuggerisciCategoria(r.descrizione, r.importo, categorie);

    // Abbinamento atleta — solo per righe in entrata (importo>0)
    var atletaInfo = { atleta: null, fonteTrovato: '', motivoFallback: '' };
    var pagamentoGiaPresente = false, pagamentoSimile = null; // v1.1
    var pagamentoDataISO = ecoImportISOData(r.dataContabile);
    if (r.importo > 0) {
      atletaInfo = ecoImportTrovaAtleta(r.descrizione.toUpperCase());
      if (atletaInfo.atleta) {
        pagamentoGiaPresente = ecoImportPagamentoGiaPresente(atletaInfo.atleta.id, pagamentoDataISO, r.importo);
        if (!pagamentoGiaPresente) pagamentoSimile = ecoImportPagamentoSimile(atletaInfo.atleta.id, pagamentoDataISO, r.importo, 10); // v1.1
        // Se c'e' un atleta abbinato, la categoria suggerita per il lato
        // Economia e' sempre QUOTE (se esiste nella tabella) — coerente
        // col fatto che questo movimento e' una quota, non altro.
        if (categorie.some(function (c) { return c.codice === 'QUOTE'; })) {
          suggerimento.categoriaCodice = 'QUOTE';
          suggerimento.verifica = false;
          suggerimento.nota = '';
        }
      }
    }

    var rigaFinale = {
      dataContabile: r.dataContabile,
      dataValuta: r.dataValuta,
      importo: r.importo,
      descrizione: r.descrizione,
      riferimento: riferimento,
      duplicato: dedup.duplicato,
      possibileDuplicato: !!dedup.possibileDuplicato,
      duplicatoDi: dedup.possibileDuplicato && dedup.esistente ? { numero: dedup.esistente.numeroMovimento || dedup.esistente.id, data: dedup.esistente.dataDocumento, importo: +dedup.esistente.importoEur || 0, descrizione: String(dedup.esistente.descrizione || dedup.esistente.fornitore || dedup.esistente.note || '').slice(0, 100), categoria: dedup.esistente.categoriaCodice || '', origine: dedup.esistente.origine || '' } : null, // v1.1
      criterioDedup: dedup.criterio,
      categoriaCodice: suggerimento.categoriaCodice,
      verifica: suggerimento.verifica,
      notaCategoria: suggerimento.nota,
      selezionato: !dedup.duplicato && !dedup.possibileDuplicato && !suggerimento.verifica && !!suggerimento.categoriaCodice, // v0.9: mai pre-selezionata senza categoria
      // campi lato pagamento atleta (v0.2)
      atleta: atletaInfo.atleta,
      atletaFonteTrovato: atletaInfo.fonteTrovato,
      atletaMotivoFallback: atletaInfo.motivoFallback,
      pagamentoGiaPresente: pagamentoGiaPresente,
      pagamentoSimile: pagamentoSimile ? { data: pagamentoSimile.data, tipo: pagamentoSimile.tipo || '', metodo: pagamentoSimile.metodo || '' } : null, // v1.1
      pagamentoSelezionato: !!atletaInfo.atleta && !pagamentoGiaPresente && !pagamentoSimile && !abbina,
      // v1.0: abbinamento a spese registrate in anticipo
      riconcilia: abbina ? abbina.movimenti.map(function (m) { return m.id; }) : null,
      riconciliaTipo: abbina ? abbina.tipo : null,
      riconciliaGiorni: abbina ? abbina.giorni : null,
      riconciliaSelezionato: !!abbina
    };
    // Aggiunta all'accumulatore SUBITO, prima della prossima riga —
    // cosi' un terzo/quarto duplicato della stessa operazione viene
    // riconosciuto anche se le prime due comparivano solo in questo lotto.
    accumulatore.push({ dataDocumento: ecoImportISOData(r.dataContabile), importoEur: Math.abs(r.importo), riferimentoBancario: riferimento ? riferimento.valore : null });
    return rigaFinale;
  });
  var conAtleta = elenco.filter(function (e) { return e.atleta; }).length;
  diag('ecoImportPreparaElenco: ' + elenco.length + ' righe, ' + elenco.filter(function (e) { return e.duplicato; }).length + ' gi\u00e0 presenti, ' + elenco.filter(function (e) { return e.verifica; }).length + ' da verificare, ' + conAtleta + ' abbinate ad atleta', 'ok');
  return elenco;
}

// ── Controllo duplicati GIA' PRESENTI nel database (non solo nei nuovi
// import) — utile per trovare doppioni creati in passato (import fatti
// due volte, inserimenti manuali ripetuti, ecc). SOLO segnalazione:
// non elimina nulla in automatico, la cancellazione la fa sempre
// Alberto dalla schermata Movimenti dopo aver controllato con i suoi
// occhi. Stessa distinzione certo/possibile del controllo sui nuovi
// import: riferimento bancario uguale = certo, solo data+importo = da
// verificare (i 0,30€ di commissione o le quote da 170€ ricorrono
// legittimamente piu' volte). ──
function ecoImportTrovaDuplicatiInDB(movimenti) {
  movimenti = movimenti || ecoMovimenti || [];
  // Un movimento gia' ANNULLATO e' un duplicato gia' risolto — se lo si
  // lascia nel confronto, il gruppo resta "duplicato" per sempre anche
  // dopo aver annullato il doppione (l'altro movimento del gruppo lo
  // trova ancora). Va escluso PRIMA di formare i gruppi, non filtrato
  // solo in visualizzazione.
  var attivi = movimenti.filter(function (m) { return m.stato !== 'ANNULLATO'; });
  var gruppiPerRiferimento = {};
  attivi.forEach(function (m) {
    if (m.riferimentoBancario) {
      if (!gruppiPerRiferimento[m.riferimentoBancario]) gruppiPerRiferimento[m.riferimentoBancario] = [];
      gruppiPerRiferimento[m.riferimentoBancario].push(m);
    }
  });
  var certi = [];
  Object.keys(gruppiPerRiferimento).forEach(function (k) {
    if (gruppiPerRiferimento[k].length > 1) certi.push({ criterio: 'stesso riferimento bancario', chiave: k, movimenti: gruppiPerRiferimento[k] });
  });

  var idInGruppoCerto = {};
  certi.forEach(function (g) { g.movimenti.forEach(function (m) { idInGruppoCerto[m.id] = true; }); });

  var gruppiPerDataImporto = {};
  attivi.forEach(function (m) {
    if (idInGruppoCerto[m.id]) return; // gia' segnalato come certo, non ripetere
    var k = (m.dataDocumento || '?') + '|' + Math.round((m.importoEur || 0) * 100) + '|' + (m.tipoMovimento || '?');
    if (!gruppiPerDataImporto[k]) gruppiPerDataImporto[k] = [];
    gruppiPerDataImporto[k].push(m);
  });
  var possibili = [];
  Object.keys(gruppiPerDataImporto).forEach(function (k) {
    if (gruppiPerDataImporto[k].length > 1) possibili.push({ criterio: 'stessa data e stesso importo, nessun riferimento', chiave: k, movimenti: gruppiPerDataImporto[k] });
  });

  var scartatiAnnullati = movimenti.length - attivi.length;
  diag('ecoImportTrovaDuplicatiInDB: ' + certi.length + ' gruppi certi, ' + possibili.length + ' gruppi da verificare, su ' + attivi.length + ' movimenti attivi (' + scartatiAnnullati + ' gi\u00e0 annullati esclusi), ' + movimenti.length + ' totali', certi.length ? 'warn' : 'ok');
  return { certi: certi, possibili: possibili };
}

window.addEventListener('error', function (e) {
  var msg = '[economia-import-banca] errore non gestito: ' + (e.error && e.error.message || e.message);
  console.error(msg);
  if (typeof diag === 'function') diag(msg, 'err');
});
window.addEventListener('unhandledrejection', function (e) {
  var msg = '[economia-import-banca] promise non gestita: ' + (e.reason && e.reason.message || e.reason);
  console.error(msg);
  if (typeof diag === 'function') diag(msg, 'err');
});
