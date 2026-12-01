// ════════════════════════════════════════════════════════
// FILE: economia-regole.js — ASD Basket Campodarsego
// VERSIONE: v0.2 · 01/12/2026 03:30 · BK
// v0.2: descrizioneUtente (scopo scritto da Alberto) usata insieme alla descrizione della banca; erCategoriaDaTesto().
// REGOLE CONTABILI COMUNI (funzioni pure, senza Firestore/DOM): usate da
// economia-sistemazione.js (correzione guidata dei movimenti) e da
// economia-bilancio.js (bilancio automatico per gestioni).
// Decisioni di Alberto (01/12/2026):
//  - 3 gestioni (centri di costo): PALESTRA, SPORT (attivita' sportiva), GENERALE (gestione ASD).
//  - strumenti della societa': conto BCC (BANCA), Carta Tasca (CARTA), Cassa ASD (CASSA).
//  - PAGAMENTO ESTERNO: spesa ASD pagata con soldi di una persona (PostePay, contanti
//    personali...) = costo + debito verso chi ha anticipato (campo anticipatoDa = pagante,
//    mezzoPagamento = modalita'); il rimborso estingue il debito e NON e' una nuova spesa.
//  - nel bilancio NON entrano: giroconti tra conti propri, depositi cauzionali, rimborsi,
//    movimenti annullati.
// ════════════════════════════════════════════════════════

var ER_CENTRI = [
  { codice: 'PALESTRA', descrizione: 'Gestione palestra comunale' },
  { codice: 'SPORT', descrizione: 'Attività sportiva' },
  { codice: 'GENERALE', descrizione: 'Gestione generale ASD' }
];

function erNorm(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Centro di costo esistente (codice + descrizione) -> uno dei 3 centri, o null se non riconosciuto.
function erMappaCentro(codice, descrizione) {
  var t = erNorm((codice || '') + ' ' + (descrizione || ''));
  if (!t) return null;
  if (/palestra|pal001|struttura/.test(t)) return 'PALESTRA';
  if (/sport|minibasket|attivit|agonist|evento|eventi|tornei|squadr|amatorial/.test(t)) return 'SPORT';
  if (/general|ammin|non attribuibil|personale|asd/.test(t)) return 'GENERALE';
  return null;
}

// Piano dei conti di riferimento: categoria standard, natura e centro.
// natura: ECONOMICA (entra nel bilancio), GIROCONTO, PATRIMONIALE (cauzioni), RIMBORSO.
// centroFisso: la categoria appartiene SEMPRE a quella gestione; centroDefault: solo se manca.
var ER_CATEGORIE = [
  { codice: 'CONTRIB', descrizione: 'Contributi comunali e pubblici', tipo: 'ENTRATA', centroDefault: 'PALESTRA', re: /contrib/ },
  { codice: 'USOPAL', descrizione: 'Condivisione costi/uso palestra con altri', tipo: 'ENTRATA', centroFisso: 'PALESTRA', re: /condivisione|uso palestra|affitt/ },
  { codice: 'QUOTE', descrizione: 'Quote associative e sportive', tipo: 'ENTRATA', centroFisso: 'SPORT', re: /quote|quota|iscrizion/ },
  { codice: 'DONAZ', descrizione: 'Donazioni ed erogazioni liberali', tipo: 'ENTRATA', centroDefault: 'GENERALE', re: /donazion|erogazioni liberali$|^erogazion/ },
  { codice: 'SPONSOR', descrizione: 'Sponsorizzazioni', tipo: 'ENTRATA', centroDefault: 'SPORT', re: /sponsor/ },
  { codice: 'STORNO', descrizione: 'Storni e rimborsi da fornitori', tipo: 'ENTRATA', centroDefault: 'SPORT', re: /storno acquist|storni e rimborsi/ },
  { codice: 'UTENZE', descrizione: 'Utenze palestra (luce, gas, acqua)', tipo: 'USCITA', centroFisso: 'PALESTRA', re: /utenz|bollett/ },
  { codice: 'PUL', descrizione: 'Pulizia palestra', tipo: 'USCITA', centroFisso: 'PALESTRA', re: /pulizi/ },
  { codice: 'ATTRPUL', descrizione: 'Attrezzature di pulizia (robot)', tipo: 'USCITA', centroFisso: 'PALESTRA', re: /attrezzature di pulizia|robot/ },
  { codice: 'MANUT', descrizione: 'Manutenzione palestra', tipo: 'USCITA', centroFisso: 'PALESTRA', re: /manutenz/ },
  { codice: 'MIGLIOR', descrizione: 'Migliorie e sicurezza (domotica)', tipo: 'USCITA', centroFisso: 'PALESTRA', re: /miglior|domotic|sicurezza/ },
  { codice: 'COMPENSI', descrizione: 'Compensi sportivi e collaboratori', tipo: 'USCITA', centroDefault: 'SPORT', re: /compens|collaborator|istruttor/ },
  { codice: 'MATSPORT', descrizione: 'Materiale, divise, palloni', tipo: 'USCITA', centroDefault: 'SPORT', re: /material|divis|pallon|abbigliament/ },
  { codice: 'TESS', descrizione: 'Tesseramenti e affiliazioni', tipo: 'USCITA', centroDefault: 'SPORT', re: /tesseram|affiliaz/ },
  { codice: 'ARBITRI', descrizione: 'Arbitri e campionati', tipo: 'USCITA', centroDefault: 'SPORT', re: /arbitr|campionat/ },
  { codice: 'CARB', descrizione: 'Carburante e trasferte', tipo: 'USCITA', centroDefault: 'SPORT', re: /carburant|benzin|trasfert/ },
  { codice: 'EVENTI', descrizione: 'Eventi e uscite di squadra', tipo: 'USCITA', centroDefault: 'SPORT', re: /event|uscite di squadra|torne/ },
  { codice: 'ALIMENTI', descrizione: 'Alimentari', tipo: 'USCITA', centroDefault: 'SPORT', re: /alimentar/ },
  { codice: 'FORMAZ', descrizione: 'Corsi e formazione', tipo: 'USCITA', centroDefault: 'SPORT', re: /cors|formazion/ },
  { codice: 'SOCIALI', descrizione: 'Pranzi, cene, pizze, bar sociali', tipo: 'USCITA', centroDefault: 'SPORT', re: /pranz|cen[ae]|pizz|bar social/ },
  { codice: 'ASSSPORT', descrizione: 'Assicurazioni sportive', tipo: 'USCITA', centroDefault: 'GENERALE', re: /assicuraz/ },
  { codice: 'IMPOSTE', descrizione: 'Imposte, tasse, bollo', tipo: null, centroFisso: 'GENERALE', re: /impost|tasse|bollo|f24/ },
  { codice: 'AMMSPESE', descrizione: 'Commercialista, consulenze, software', tipo: 'USCITA', centroFisso: 'GENERALE', re: /commercialist|consulenz|software/ },
  { codice: 'COMMBANCA', descrizione: 'Commissioni bancarie e interessi', tipo: null, centroFisso: 'GENERALE', re: /commission|interess|banca/ },
  { codice: 'EROGFATTE', descrizione: 'Erogazioni liberali fatte dalla società', tipo: 'USCITA', centroDefault: 'GENERALE', re: /erogazioni liberali fatte|fatte dalla/ },
  { codice: 'ALTRO', descrizione: 'Altre entrate/uscite', tipo: null, centroDefault: null, re: /^altr/ },
  { codice: 'GIRO', descrizione: 'Trasferimento tra conti propri', tipo: null, natura: 'GIROCONTO', re: /trasferiment|giroconto|ricaric/ },
  { codice: 'CAUZ', descrizione: 'Depositi cauzionali', tipo: null, natura: 'PATRIMONIALE', re: /cauzion/ },
  { codice: 'RIMBANT', descrizione: 'Rimborsi di anticipi', tipo: 'USCITA', natura: 'RIMBORSO', re: /rimborsi di anticip/ }
];

function erCategoriaStd(codice) { return ER_CATEGORIE.find(function (c) { return c.codice === codice; }) || null; }

// Categoria esistente (codice + descrizione, eventualmente MAIUSCOLA importata) -> categoria standard.
function erMappaCategoria(codice, descrizione, tipoMov) {
  var t = erNorm(descrizione || codice);
  var tc = erNorm(codice);
  // corrispondenze esatte di codice (seed e codici gia' standard)
  var es = ER_CATEGORIE.find(function (c) { return erNorm(c.codice) === tc; });
  if (es) return es;
  if (/^utenze pal/.test(tc)) return erCategoriaStd('UTENZE');
  // "Erogazioni liberali fatte dalla societa'" prima di "erogazioni" generiche
  if (/fatte dalla/.test(t)) return erCategoriaStd('EROGFATTE');
  for (var i = 0; i < ER_CATEGORIE.length; i++) {
    var c = ER_CATEGORIE[i];
    if (c.re && c.re.test(t)) {
      if (c.tipo && tipoMov && c.tipo !== tipoMov && !c.natura) continue;
      return c;
    }
  }
  return null;
}

// Testo completo del movimento: scopo scritto da Alberto (descrizioneUtente) + descrizione della banca (note)
function erTesto(m) { return ((m && m.descrizioneUtente) ? m.descrizioneUtente + ' — ' : '') + ((m && m.note) || ''); }

// Categoria proposta dallo SCOPO scritto a mano (tapo -> migliorie, robot -> attrezzature pulizia, ...)
var ER_PAROLE = [
  [/tapo|router|ripetitor|sensor|domotic|smart plug|videosorvegl|allarme|wifi|wi fi|hub/, 'MIGLIOR'],
  [/robot|ecovacs|winbot|deebot|lavavetri/, 'ATTRPUL'],
  [/benzin|carburant|gasolio|diesel|pieno|autostrad|pedagg|parchegg|trasfert/, 'CARB'],
  [/pallon|divis|maglie|canotte|pettorin|coni|cinesini|canestr|material sportiv|abbigliament/, 'MATSPORT'],
  [/detersiv|sacchi|carta igienic|pulizi|sapone|scop|mocio|igienizz/, 'PUL'],
  [/led|neon|lampad|vernic|ferrament|viti|silicon|riparaz|manutenz|idraulic|elettric|serratur|chiav/, 'MANUT'],
  [/tesser|affiliaz|csi|fip|federazion/, 'TESS'],
  [/arbitr|campionat/, 'ARBITRI'],
  [/pizz|pranz|cen[ae]|bar |aperitiv|festa/, 'SOCIALI'],
  [/acqua|bibit|merend|aliment|spesa/, 'ALIMENTI'],
  [/corso|formazion|clinic/, 'FORMAZ'],
  [/torneo|evento|gita|uscita/, 'EVENTI'],
  [/aruba|dominio|software|commercialist|consulen|pec/, 'AMMSPESE'],
  [/assicuraz|polizza/, 'ASSSPORT'],
  [/bollett|gas|luce|enel|argos/, 'UTENZE'],
  [/bollo|imposta|tassa|f24/, 'IMPOSTE'],
  [/storno|rimborso amazon|reso/, 'STORNO']
];
function erCategoriaDaTesto(testo, tipoMov) {
  var t = erNorm(testo);
  if (!t) return null;
  for (var i = 0; i < ER_PAROLE.length; i++) {
    if (ER_PAROLE[i][0].test(t)) { var c = erCategoriaStd(ER_PAROLE[i][1]); if (!c.tipo || !tipoMov || c.tipo === tipoMov) return c; }
  }
  return null;
}

// Natura di un movimento (per il bilancio)
function erNatura(m, catStd) {
  if (catStd && catStd.natura) return catStd.natura;
  var t = erNorm(m.note);
  if (/ricarica carta prepagata|ricarica tasca|giroconto/.test(t)) return 'GIROCONTO';
  return 'ECONOMICA';
}

// Movimento importato da estratto (banca o carta) e non inserito a mano
function erDaImport(m) {
  if (m.fonte === 'BANCA' || m.fonte === 'CARTA' || m.riferimentoBancario) return true;
  if (/IMPORT/.test(m.note || '')) return true;
  if (/^(SPESA_RAPIDA|CONTA_CASSA|GIROCONTO_RAPIDO|IMPORT_CSV_SPESE|SISTEMAZIONE)$/.test(m.origine || '')) return false;
  var n = String(m.note || '').trim();
  if (/^(Bonifico|SDD |Commissioni|Imposte e tasse|Imposta di bollo|Interessi|Pagamento utenze|Ricarica carta)/.test(n)) return true;
  return erRigaCarta(m);
}
// Riga dell'estratto della carta Tasca: descrizione esercente tutta in maiuscolo (es. "GEROTTO SRL CAMPODARSEGO ITA")
function erRigaCarta(m) {
  if (m.fonte === 'CARTA' || m.riconciliaSu === 'CARTA' || m.mezzoPagamento === 'CARTA_TASCA') return true;
  var n = String(m.note || '').trim();
  if (!n || /IMPORT|^Bonifico|^SDD|^Commissioni|^Imposte e tasse/.test(n)) return false;
  var lettere = n.replace(/[^A-Za-z]/g, '');
  return lettere.length >= 5 && lettere === lettere.toUpperCase();
}

// Centro finale proposto per un movimento
function erCentroProposto(m, catStd, centroAttuale) {
  if (catStd && catStd.centroFisso) return catStd.centroFisso;
  var t = erNorm(erTesto(m));
  if (catStd && catStd.codice === 'CONTRIB') return /attivit|sport/.test(t) ? 'SPORT' : 'PALESTRA';
  if (catStd && catStd.codice === 'ASSSPORT' && /rct|palestra|struttura/.test(t)) return 'PALESTRA';
  if (centroAttuale) return centroAttuale;
  return catStd ? (catStd.centroDefault || null) : null;
}

// Categoria piu' precisa dalla descrizione (robot, domotica, storno...)
function erAffinaCategoria(m, catStd) {
  var t = erNorm(erTesto(m));
  if (!catStd) return catStd;
  if ((catStd.codice === 'PUL' || catStd.codice === 'MANUT') && /robot|ecovacs|winbot|deebot|ricambi ecovacs|rulli ecovacs/.test(t)) return erCategoriaStd('ATTRPUL');
  if ((catStd.codice === 'MANUT' || catStd.codice === 'UTENZE') && /tapo|tp link|router|ripetitor|sensor|hub|smart plug|telecamer/.test(t) && !/sim iliad/.test(t)) return erCategoriaStd('MIGLIOR');
  if (catStd.codice === 'ALTRO' && m.tipoMovimento === 'ENTRATA' && /amazon/.test(t)) return erCategoriaStd('STORNO');
  if (catStd.codice === 'DONAZ' && m.tipoMovimento === 'ENTRATA') return erCategoriaStd('USOPAL'); // Alberto: le erogazioni delle associazioni sono uso palestra
  return catStd;
}

function erGiorni(a, b) { return Math.abs((new Date(a) - new Date(b)) / 86400000); }
function erParole(s) { return erNorm(s).split(' ').filter(function (w) { return w.length >= 4 && !/^(bonifico|favore|tramite|internet|banking|pagamento|quota|rata|contanti|euro|campodarsego)$/.test(w); }); }

if (typeof module !== 'undefined' && module.exports) module.exports = { erTesto: erTesto, erCategoriaDaTesto: erCategoriaDaTesto,
  ER_CENTRI: ER_CENTRI, ER_CATEGORIE: ER_CATEGORIE, erNorm: erNorm, erMappaCentro: erMappaCentro, erMappaCategoria: erMappaCategoria,
  erCategoriaStd: erCategoriaStd, erNatura: erNatura, erDaImport: erDaImport, erRigaCarta: erRigaCarta, erCentroProposto: erCentroProposto,
  erAffinaCategoria: erAffinaCategoria, erGiorni: erGiorni, erParole: erParole
};
