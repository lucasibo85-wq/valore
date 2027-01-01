/* Valore – app web. Legge data/app.json e data/results.json generati dal motore. */
'use strict';

// ------------------------------------------------------------------ mercati
const NBA_BASE = ['pts', 'reb', 'ast', 'stl', 'blk', 'fg3m', 'tov'];
const SOC_BASE = ['shots', 'sot', 'fc', 'fs', 'yc', 'rc', 'g', 'a'];
const MARKETS = {
  nba: [
    ['pts', 'Punti', ['pts']], ['reb', 'Rimbalzi', ['reb']], ['ast', 'Assist', ['ast']],
    ['fg3m', 'Triple', ['fg3m']], ['blk', 'Stoppate', ['blk']], ['stl', 'Rubate', ['stl']],
    ['pra', 'P+R+A', ['pts', 'reb', 'ast']], ['pr', 'P+R', ['pts', 'reb']], ['pa', 'P+A', ['pts', 'ast']],
    ['ra', 'R+A', ['reb', 'ast']],
    ['dd', 'Doppia doppia', ['pts', 'reb', 'ast', 'stl', 'blk']], ['tdd', 'Tripla doppia', ['pts', 'reb', 'ast', 'stl', 'blk']],
    ['q1p', '1Q Punti', ['q1p']], ['q1r', '1Q Rimbalzi', ['q1r']], ['q1a', '1Q Assist', ['q1a']],
  ],
  soccer: [
    ['shots', 'Tiri', ['shots']], ['sot', 'Tiri in porta', ['sot']], ['fc', 'Falli commessi', ['fc']],
    ['fs', 'Falli subiti', ['fs']], ['card', 'Cartellino', ['yc', 'rc']], ['g', 'Gol', ['g']],
    ['a', 'Assist', ['a']], ['goa', 'Gol o assist', ['g', 'a']], ['ga', 'Gol+Assist (somma)', ['g', 'a']],
  ],
};
MARKETS.nfl = [
  ['pass_yds', 'Yard passate', ['pass_yds']], ['pass_td', 'TD passati', ['pass_td']], ['pass_cmp', 'Passaggi completati', ['pass_cmp']],
  ['pass_att', 'Passaggi tentati', ['pass_att']], ['int', 'Intercetti', ['int']], ['rush_yds', 'Yard corse', ['rush_yds']],
  ['rush_att', 'Corse', ['rush_att']], ['rec', 'Ricezioni', ['rec']], ['rec_yds', 'Yard ricevute', ['rec_yds']],
  ['rr_yds', 'Yard corse+ricevute', ['rush_yds', 'rec_yds']], ['pr_yds', 'Yard passate+corse', ['pass_yds', 'rush_yds']],
  ['td', 'Touchdown (marcatore)', ['rush_td', 'rec_td']],
];
MARKETS.mlb = [
  ['h', 'Valide', ['h']], ['hrr', 'H+R+RBI', ['h', 'r', 'rbi']], ['r', 'Punti segnati', ['r']], ['rbi', 'RBI', ['rbi']],
  ['hr', 'Fuoricampo', ['hr']], ['bb', 'Basi su ball', ['bb']], ['so', 'Strikeout subiti', ['so']],
  ['p_k', 'Strikeout lanciatore', ['p_k']], ['outs', 'Eliminazioni', ['outs']], ['er', 'Punti concessi', ['er']],
  ['p_h', 'Valide concesse', ['p_h']], ['p_bb', 'Basi su ball concesse', ['p_bb']],
];
MARKETS.nhl = [
  ['pts', 'Punti (G+A)', ['g', 'a']], ['sog', 'Tiri in porta', ['sog']], ['gs', 'Marcatore', ['g']], ['a', 'Assist', ['a']],
  ['bs', 'Tiri bloccati', ['bs']], ['hit', 'Hit', ['hit']], ['sv', 'Parate portiere', ['sv']],
];
// Eurolega: stesso modello e stessi mercati dell'NBA, senza 1° quarto
// in Italia sull'Eurolega si giocano solo punti, rimbalzi, assist e triple
const EUL_MK = ['pts', 'reb', 'ast', 'fg3m'];
MARKETS.eul = MARKETS.nba.filter(x => EUL_MK.includes(x[0]));
/** Basket (NBA o Eurolega): minuti, DvP, filtro compagni, doppie doppie */
const isB = sp => sp === 'nba' || sp === 'eul';
const REL = { A: 'alta', B: 'media', C: 'bassa' };
const SPORT_LABEL = { nba: 'NBA', eul: 'Eurolega', soccer: 'Calcio', nfl: 'NFL', nhl: 'NHL', mlb: 'MLB', tennis: 'Tennis' };
const PROP_SPORTS = ['nba', 'eul', 'soccer', 'nfl', 'nhl', 'mlb'];
const DEFAULT_MK = { nba: 'pts', eul: 'pts', soccer: 'sot', nfl: 'rec_yds', nhl: 'sog', mlb: 'h' };
const BERNOULLI = new Set(['card', 'td', 'hr', 'goa', 'dd', 'tdd', 'gs']);
const DD_NEED = { dd: 2, tdd: 3 };
/** In Italia sui giocatori si gioca solo l'over (o il Si'): l'under c'e' solo per la NFL */
/* Giocate "reali": senza la quota del bookmaker si propongono solo i mercati che i siti italiani offrono davvero
   (niente palle perse), con linee che esistono (i punti del 1° quarto non partono da 0.5) e solo per chi gioca minuti veri. */
const REAL_MK = {
  nba: ['pts', 'reb', 'ast', 'fg3m', 'pra', 'pr', 'pa', 'ra', 'blk', 'stl', 'q1p', 'q1r', 'q1a'],
  eul: ['pts', 'reb', 'ast', 'fg3m'],
  soccer: ['sot', 'shots', 'card', 'g', 'goa', 'fc', 'fs'],
  nfl: ['pass_yds', 'pass_td', 'pass_cmp', 'rush_yds', 'rush_att', 'rec', 'rec_yds', 'rr_yds', 'td'],
  mlb: ['h', 'hrr', 'hr', 'rbi', 'p_k'],
};
const MIN_LINE = { q1p: 2.5, pts: 7.5, reb: 3.5, ast: 2.5, fg3m: 1.5, pra: 14.5, pr: 10.5, pa: 10.5, ra: 5.5, shots: 0.5, pass_yds: 150.5, rush_yds: 20.5, rec_yds: 15.5, rec: 1.5, pass_cmp: 12.5 };
function realMk(sp, p, m, line) {
  if (p.odds && p.odds[m]) return true;                       // linea vera del bookmaker
  if (!(REAL_MK[sp] || []).includes(m)) return false;
  if (line != null && !BERNOULLI.has(m) && line < (MIN_LINE[m] || 0)) return false;
  if (isB(sp) && (p.m || 0) < 18) return false;           // riserve: i siti non hanno le loro linee
  if (sp === 'soccer' && (p.ps || 1) < 0.7) return false;      // solo probabili titolari
  return true;
}
// under: in Italia solo NFL, e mai sui touchdown (marcatore e TD passati)
const noUnder = (sport, m) => sport !== 'nfl' || /td/.test(m || '');
const mkInfo = (sport, m) => MARKETS[sport].find(x => x[0] === m) || MARKETS[sport][0];
const mkLabel = (sport, m) => mkInfo(sport, m)[1];
// posizione delle statistiche base negli array "l" (ultime partite) e nei risultati
const L_OFF = { nba: 3, eul: 3, soccer: 4, nfl: 3, nhl: 3, mlb: 3 };
const BASE = {
  nba: NBA_BASE, eul: NBA_BASE, soccer: SOC_BASE,
  nfl: ['pass_yds', 'pass_td', 'pass_cmp', 'pass_att', 'int', 'rush_yds', 'rush_att', 'rush_td', 'rec', 'rec_yds', 'rec_td', 'tgt'],
  mlb: ['h', 'r', 'rbi', 'hr', 'bb', 'so', 'outs', 'p_k', 'er', 'p_h', 'p_bb'],
  nhl: ['g', 'a', 'sog', 'bs', 'hit', 'sv', 'ga', 'sa'],
};
/** Sport presenti nei dati; withTennis: includi il tennis (solo partite, niente giocatori) */
function availSports(withTennis) {
  const all = ['nba', 'eul', 'soccer', 'nfl', 'nhl', 'mlb'].concat(withTennis ? ['tennis'] : []);
  return all.filter(s => S.data && S.data[s] && ((S.data[s].players && S.data[s].players.length) || (S.data[s].matches && S.data[s].matches.length) || (S.data[s].games && S.data[s].games.length) || s === 'nba' || s === 'soccer'));
}
const mkOf = sport => { const m = S.market && S.market[sport]; return m && (m === 'trend' || (MARKETS[sport] || []).some(x => x[0] === m)) ? m : DEFAULT_MK[sport]; };
const mkList = (sport, p) => MARKETS[sport].filter(x => !p || (p.mk && p.mk[x[0]]));
const rawGames = sport => sport === 'soccer' ? ((S.data.soccer || {}).matches || []) : sport === 'tennis' ? ((S.data.tennis || {}).matches || []) : ((S.data[sport] || {}).games || []);
/* Partite finite: tolte da elenchi, menu e proposte (restano raggiungibili da scommesse e preferiti).
   Finita = ESPN la da' conclusa (live), oppure c'e' gia' il risultato, oppure e' passato troppo tempo dall'inizio. */
const OVER_AFTER = { soccer: 2.6, nba: 3.2, eul: 2.8, nfl: 4.2, nhl: 3.0, mlb: 4.5, tennis: 8 };
function isOver(sport, g) {
  const L = S.live && S.live[g.id];
  if (L && L.st === 'post') return true;
  if (L && L.st === 'in') return false;
  if (S.results && S.results[sport] && S.results[sport][g.id]) return true;
  const t = new Date(g.t).getTime();
  return isFinite(t) && Date.now() - t > (OVER_AFTER[sport] || 4) * 3600000;
}
/** Memoria per i calcoli pesanti: si azzera quando cambiano dati, quote, stile o stato live, e ogni minuto */
// ------------------------------------------------------------------ lista nera / in forma
/* Le liste "ufficiali" arrivano con i dati (S.data.liste): si cambiano scrivendo al bot Telegram e valgono su tutti
   i dispositivi e per gli avvisi. Un tocco nella scheda del giocatore le cambia subito su questo dispositivo
   (S.lsLoc) finche' il bot non le conferma. */
const nk = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ')
  .filter(w => w && !['jr', 'sr', 'ii', 'iii', 'iv'].includes(w)).join(' ');
function srvList(k) {
  const L = (typeof S !== 'undefined' && S.data && S.data.liste) || {};
  return (L.nera || []).some(x => nk(x) === k) ? 'nera' : (L.forma || []).some(x => nk(x) === k) ? 'forma' : '';
}
function listOf(name) {
  const k = nk(name);
  const loc = (S.lsLoc || {})[k];
  if (loc) return loc.w === 'none' ? '' : loc.w;
  return srvList(k);
}
const isBlack = p => !!p && listOf(p.n) === 'nera';
const isForm = p => !!p && listOf(p.n) === 'forma';
/** Toglie le modifiche locali che il bot ha gia' confermato */
function lsSync() {
  let ch = false;
  for (const [k, v] of Object.entries(S.lsLoc || {})) if (srvList(k) === (v.w === 'none' ? '' : v.w)) { delete S.lsLoc[k]; ch = true; }
  if (ch) LS.set('liste_loc', S.lsLoc);
}
const MEMO = { key: '', m: new Map() };
function memo(k, f) {
  const key = [S.data && S.data.generated, S.ver || 0, S.liveVer || 0, S.hist ? 1 : 0, Math.floor(Date.now() / 60000)].join('|');
  if (MEMO.key !== key) { MEMO.key = key; MEMO.m.clear(); }
  if (!MEMO.m.has(k)) MEMO.m.set(k, f());
  return MEMO.m.get(k);
}
// "I tuoi campionati": se l'utente ne ha scelti, il calcio mostra solo quelli (in tutta l'app; scelta salvata su questo telefono)
const myLg = () => (S.myLg && S.myLg.length ? S.myLg : null);
const gamesList = sport => memo('games|' + sport, () => rawGames(sport).filter(g => !isOver(sport, g) && (sport !== 'soccer' || !myLg() || myLg().includes(g.lg))));
/** Bandiera del campionato (dal codice ESPN) */
const LG_FLAG = { ita: '🇮🇹', eng: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', esp: '🇪🇸', ger: '🇩🇪', fra: '🇫🇷', por: '🇵🇹', ned: '🇳🇱', bel: '🇧🇪', tur: '🇹🇷', sco: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', usa: '🇺🇸', bra: '🇧🇷', arg: '🇦🇷', mex: '🇲🇽',
  den: '🇩🇰', nor: '🇳🇴', swe: '🇸🇪', fin: '🇫🇮', sui: '🇨🇭', aut: '🇦🇹', gre: '🇬🇷', irl: '🇮🇪', rus: '🇷🇺', ksa: '🇸🇦', uae: '🇦🇪', qat: '🇶🇦', jpn: '🇯🇵', kor: '🇰🇷', chn: '🇨🇳',
  ind: '🇮🇳', aus: '🇦🇺', col: '🇨🇴', chi: '🇨🇱', rsa: '🇿🇦', uefa: '🇪🇺', fifa: '🌍', conmebol: '🌎', concacaf: '🌎', afc: '🌏', caf: '🌍' };
const SPORT_IC = { nba: '🏀', eul: '🏀', soccer: '⚽', nfl: '🏈', nhl: '🏒', mlb: '⚾', tennis: '🎾' };
const lgFlag = lg => SPORT_IC[lg] && lg !== 'soccer' ? SPORT_IC[lg] : LG_FLAG[String(lg || '').split('.')[0]] || '⚽';
const sportCtx = (sport, p) => sport === 'soccer' ? ((S.data.leagues || {})[p.lg] || 'Calcio') : SPORT_LABEL[sport];
/** Esposizione attesa: minuti (NBA, calcio), turni in battuta / eliminazioni (MLB) */
function expInfo(sport, p) {
  if (isB(sport)) return ['Minuti attesi', p.m.toFixed(1)];
  if (sport === 'soccer') return ['Minuti attesi', p.m + "'"];
  if (sport === 'mlb') return String(p.id).endsWith('p') ? ['Eliminazioni attese', p.m.toFixed(1)] : ['Turni in battuta attesi', p.m.toFixed(1)];
  if (sport === 'nhl') return ['Minuti sul ghiaccio attesi', p.m.toFixed(1)];
  return null;
}

// statistiche del 1° quarto (NBA): in coda alle righe dello storico, dopo il flag casa/trasferta
const Q1F = { q1p: 1, q1r: 2, q1a: 3 };
const isQ1 = (sport, m) => sport === 'nba' && !!Q1F[m];
/** Solo le partite che hanno il dato richiesto (il 1° quarto manca nelle partite piu' vecchie) */
const withM = (sport, m, rows) => isQ1(sport, m) ? rows.filter(r => r[homeIdx(sport) + Q1F[m]] != null) : rows;
function marketValue(sport, m, arr, off) {
  if (isQ1(sport, m)) {
    if (off !== L_OFF[sport]) return null; // tabellino live: niente dati per quarto
    const x = arr[homeIdx(sport) + Q1F[m]];
    return x == null ? null : Number(x);
  }
  const comps = mkInfo(sport, m)[2];
  if (isB(sport) && DD_NEED[m]) {
    // doppia/tripla doppia: almeno 2 (o 3) statistiche tra punti, rimbalzi, assist, rubate, stoppate a quota 10
    const n = comps.filter(c => Number(arr[off + BASE[sport].indexOf(c)] || 0) >= 10).length;
    return n >= DD_NEED[m] ? 1 : 0;
  }
  let v = 0;
  for (const c of comps) v += Number(arr[off + BASE[sport].indexOf(c)] || 0);
  return BERNOULLI.has(m) ? Math.min(v, 1) : v;
}

// ------------------------------------------------------------------ probabilita'
function poissonCdf(k, mu) {
  if (k < 0) return 0;
  if (mu <= 0) return 1;
  let term = Math.exp(-mu), s = term;
  for (let i = 1; i <= k; i++) { term *= mu / i; s += term; }
  return Math.min(1, s);
}
function nbCdf(k, mu, r) {
  if (!r || r <= 0 || r > 1e6) return poissonCdf(k, mu);
  if (k < 0) return 0;
  const p = r / (r + mu);
  let term = Math.exp(r * Math.log(p)), s = term;
  for (let i = 1; i <= k; i++) { term *= (i - 1 + r) / i * (1 - p); s += term; }
  return Math.min(1, s);
}
function nbPmf(k, mu, r) { return nbCdf(k, mu, r) - nbCdf(k - 1, mu, r); }
/** Probabilita' di over, under e rimborso (linee intere) */
/** Mediana: il valore che il giocatore supera in meta' delle partite. Con statistiche "a coda lunga" (yard, punti di
    chi ogni tanto esplode) e' piu' bassa della media: per questo un Under puo' avere valore anche con la proiezione sopra la linea. */
function medianOf(mu, r) {
  if (!(mu > 0)) return 0;
  let k = 0;
  while (k < 400 && nbCdf(k, mu, r) < 0.5) k++;
  return k;
}
/** Media e mediana se sono diverse in modo visibile */
const projTxt = e => { const md = medianOf(e.mu, e.r); return Math.abs(md - e.mu) >= 0.8 ? `${e.mu.toFixed(1)}<small class="medn">mediana ${md}</small>` : e.mu.toFixed(1); };
function probs(line, mu, r) {
  const L = Number(line);
  if (Number.isInteger(L)) {
    const push = nbPmf(L, mu, r);
    const under = nbCdf(L - 1, mu, r);
    return { over: Math.max(0, 1 - under - push), under, push };
  }
  const under = nbCdf(Math.floor(L), mu, r);
  return { over: Math.max(0, 1 - under), under, push: 0 };
}
/* Stile di gioco: quanto fidarsi del modello rispetto alla quota del bookmaker e quali quote considerare giocabili.
   La quota stessa contiene un'informazione (il mercato e' spesso preciso): la probabilita' usata per EV e puntata
   e' una media tra modello e probabilita' implicita della quota (tolto un margine tipico del 6%). */
const STYLES = {
  prudente: { label: 'Prudente', w: 0.35, maxO: 3.0, minP: 0.35 },
  equilibrato: { label: 'Equilibrato', w: 0.5, maxO: 4.0, minP: 0.25 },
  aggressivo: { label: 'Aggressivo', w: 0.7, maxO: 8.0, minP: 0.12 },
};
const OVERROUND = 1.06;
const ST = () => STYLES[S.style] || STYLES.equilibrato;
const pMkt = odds => Math.min(0.99, 1 / (odds * OVERROUND));
/** Probabilita' finale: modello mescolato con il mercato */
function pAdj(p, odds) {
  if (!odds || odds <= 1 || p == null) return p;
  const w = ST().w;
  return w * p + (1 - w) * pMkt(odds);
}
/** Quota e probabilita' dentro i limiti dello stile scelto (niente colpi da quota 10) */
const playable = (p, odds) => !!odds && odds <= ST().maxO && pAdj(p, odds) >= ST().minP;
/** Etichetta EV per le righe dei mercati: verde se giocabile, grigia "rischiosa" se fuori dai limiti */
function evTag(p, q, e) {
  if (e === null || e === undefined) return '';
  if (e > 0 && !playable(p, q)) return ` · <b style="color:var(--muted)">EV ${sgn(e)} · rischiosa</b>`;
  return ` · <b style="color:${e > 0 ? 'var(--accent)' : 'var(--book)'}">EV ${sgn(e)}</b>`;
}
const isValue = (p, odds) => !!odds && ev(p, odds) > 0 && playable(p, odds);
function ev(p, odds, push = 0) { return Math.min(pAdj(p, odds), 1 - push) * odds + push - 1; }
function kelly(p, odds, push = 0) {
  p = Math.min(pAdj(p, odds), 1 - push);
  const b = odds - 1;
  if (b <= 0) return 0;
  const q = 1 - p - push;
  return Math.max(0, (b * p - q) / b);
}
const defaultLine = (m, mu) => (BERNOULLI.has(m) || m === 'g' || m === 'a' || m === 'ga') ? 0.5 : Math.max(0.5, Math.floor(mu) + 0.5);

// ------------------------------------------------------------------ stato e archivio
const LS = {
  get(k, d) { try { const v = localStorage.getItem('valore.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('valore.' + k, JSON.stringify(v)); } catch (e) { /* archivio non disponibile */ } if (!SB_SKIP.has(k)) sbDirty(); },
};
/* ---- Account (Supabase): le impostazioni e la bankroll uguali su telefono e PC ----
   Tabella userdata (una riga per utente, protetta da RLS). Senza account tutto resta solo sul dispositivo. */
const SB_URL = 'https://rnxysdgjfqxaheqhjpne.supabase.co';
const SB_KEY = 'sb_publishable_aqawXimWdQgjQc8M8z7lxw_3Ca--ZpB';
const SB_SKIP = new Set(['code', 'sb', 'sbT', 'sbDirty']);
const SB = { st: '', err: '', busy: false, t: null };
const sbSess = () => { try { return JSON.parse(localStorage.getItem('valore.sb') || 'null'); } catch (e) { return null; } };
const sbSetSess = x => { try { x ? localStorage.setItem('valore.sb', JSON.stringify(x)) : localStorage.removeItem('valore.sb'); } catch (e) { /* */ } };
async function sbAuth(path, body) {
  const r = await fetch(SB_URL + '/auth/v1/' + path, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.error_description || j.message || ('Errore ' + r.status));
  return j;
}
const sbKeep = j => { if (j && j.access_token) sbSetSess({ at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, id: j.user && j.user.id, email: j.user && j.user.email }); return sbSess(); };
async function sbToken() {
  let s = sbSess();
  if (!s) return null;
  if (Date.now() > s.exp - 60000) {
    try { s = sbKeep(await sbAuth('token?grant_type=refresh_token', { refresh_token: s.rt })); }
    catch (e) { if (/invalid|not found|expired/i.test(e.message)) { sbSetSess(null); SB.err = 'Sessione scaduta: accedi di nuovo.'; } return null; }
  }
  return s;
}
async function sbRest(method, q, body) {
  const s = await sbToken(); if (!s) throw new Error('non collegato');
  const r = await fetch(SB_URL + '/rest/v1/userdata' + q, { method, headers: { apikey: SB_KEY, Authorization: 'Bearer ' + s.at, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || ('Errore ' + r.status)); }
  return method === 'GET' ? r.json() : null;
}
function sbLocal() {
  const d = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith('valore.')) continue;
    const n = k.slice(7); if (SB_SKIP.has(n)) continue;
    d[n] = localStorage.getItem(k);
  }
  return d;
}
function sbDirty() {
  if (!sbSess()) return;
  try { localStorage.setItem('valore.sbDirty', '1'); } catch (e) { /* */ }
  clearTimeout(SB.t); SB.t = setTimeout(sbPush, 2500);
}
async function sbPush() {
  const s = sbSess(); if (!s) return;
  try {
    const now = new Date().toISOString();
    await sbRest('POST', '', { user_id: s.id, data: sbLocal(), updated_at: now });
    localStorage.setItem('valore.sbT', JSON.stringify(now)); localStorage.removeItem('valore.sbDirty');
    SB.st = 'Salvato ' + new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); SB.err = '';
  } catch (e) { SB.err = 'Sincronizzazione non riuscita: ' + e.message; }
}
/** Scarica dal cloud: se la copia online e' piu' recente la applica e ricarica l'app. first = primo accesso su questo dispositivo */
async function sbPull(first) {
  const s = sbSess(); if (!s) return;
  try {
    const rows = await sbRest('GET', '?select=data,updated_at&user_id=eq.' + s.id);
    const row = rows && rows[0];
    const myT = LS.get('sbT', '');
    if (!row) { await sbPush(); return; }
    const newer = Date.parse(row.updated_at) > (Date.parse(myT) || 0) + 1000;
    if (!first && !newer) { if (localStorage.getItem('valore.sbDirty')) await sbPush(); else { SB.st = 'Aggiornato'; SB.err = ''; } return; }
    const same = JSON.stringify(row.data || {}) === JSON.stringify(sbLocal());
    for (const [k, v] of Object.entries(row.data || {})) if (!SB_SKIP.has(k) && typeof v === 'string') localStorage.setItem('valore.' + k, v);
    localStorage.setItem('valore.sbT', JSON.stringify(row.updated_at)); localStorage.removeItem('valore.sbDirty');
    if (!same) { location.reload(); return; }
    SB.st = 'Aggiornato'; SB.err = '';
  } catch (e) { SB.err = 'Sincronizzazione non riuscita: ' + e.message; }
}
function accountCard() {
  const s = sbSess();
  if (s) return `<div class="card" style="gap:8px"><div class="row between"><h2 style="margin:0">Account</h2><span class="small muted">${esc(SB.st)}</span></div>
    <p class="note" style="margin:0">Collegato come <b>${esc(s.email || '')}</b>. Bankroll, 📌, bookmaker, filtri e impostazioni sono uguali su tutti i dispositivi dove accedi.</p>
    ${SB.err ? `<p class="note" style="margin:0;color:var(--live)">${esc(SB.err)}</p>` : ''}
    <div class="row"><button class="btn ghost small" data-act="sbNow">Sincronizza ora</button><button class="btn ghost small" data-act="sbOut">Esci dall'account</button></div></div>`;
  return `<div class="card" style="gap:8px"><h2 style="margin:0">Account</h2>
    <p class="note" style="margin:0">Accedi per avere bankroll, 📌, bookmaker e impostazioni uguali su telefono e PC. Senza account restano solo su questo dispositivo.</p>
    <input id="sbEmail" type="email" autocomplete="username" placeholder="Email" class="search">
    <input id="sbPw" type="password" autocomplete="current-password" placeholder="Password (almeno 6 caratteri)" class="search">
    ${SB.err ? `<p class="note" style="margin:0;color:var(--live)">${esc(SB.err)}</p>` : ''}
    <div class="row"><button class="btn small" data-act="sbIn"${SB.busy ? ' disabled' : ''}>Accedi</button><button class="btn ghost small" data-act="sbUp"${SB.busy ? ' disabled' : ''}>Crea account</button></div></div>`;
}
async function sbLogin(signup) {
  const em = (document.getElementById('sbEmail') || {}).value || '', pw = (document.getElementById('sbPw') || {}).value || '';
  if (!em.trim() || pw.length < 6) { SB.err = 'Scrivi email e una password di almeno 6 caratteri.'; render(); return; }
  SB.busy = true; SB.err = ''; render();
  try {
    if (signup) {
      const j = await sbAuth('signup', { email: em.trim(), password: pw });
      if (!j.access_token) { SB.busy = false; SB.err = ''; toast('Account creato: conferma dal link che ti arriva per email, poi accedi'); render(); return; }
      sbKeep(j);
    } else sbKeep(await sbAuth('token?grant_type=password', { email: em.trim(), password: pw }));
    SB.busy = false; toast('Accesso fatto');
    await sbPull(true);
  } catch (e) {
    SB.busy = false;
    SB.err = /invalid login/i.test(e.message) ? 'Email o password sbagliate.' : /not confirmed/i.test(e.message) ? 'Conferma prima l\'email dal link che ti è arrivato.' : /already registered/i.test(e.message) ? 'Questa email ha già un account: usa Accedi.' : e.message;
  }
  render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && sbSess()) sbPull(false); });
setTimeout(() => { if (sbSess()) sbPull(false); }, 1500);
const S = {
  data: null, results: null, error: null, lsLoc: LS.get('liste_loc', {}), onlyForm: false, onlyUp: false, trOff: LS.get('trOff', false), pinG: LS.get('pinG', {}), gDaySel: '', onlyPin: false,
  books: (LS.get('books', ['bet365', 'Betwin360', 'Sisal']) || []).map(b => /^(bet360win|betwin369)$/i.test(b) ? 'Betwin360' : b), bookLast: (b => /^betwin369$/i.test(b) ? 'Betwin360' : b)(LS.get('bookLast', 'bet365')), focus: LS.get('focus', true),
  sport: LS.get('sport', 'nba'),
  myLg: LS.get('myLg', []),
  compact: LS.get('compact', false),
  market: LS.get('market', { nba: 'pts', eul: 'pts', soccer: 'sot', nfl: 'rec_yds', nhl: 'sog', mlb: 'h' }),
  slipMode: LS.get('slipMode', 'single'), multiStake: null, chTab: 'giorno',
  onlyValue: false, search: '', game: '', sort: 'valore',
  bankroll: LS.get('bankroll', 1000),
  kellyFrac: LS.get('kellyFrac', 0.25),
  style: LS.get('style', 'equilibrato'),
  slip: LS.get('slip', []),
  bets: LS.get('bets', []),
  manual: LS.get('manual', {}),
  favs: LS.get('favs', []),
  roiPeriod: 'all', plan: LS.get('plan', null), bkTab: 'piano',
  gView: LS.get('gView', 'partite'), mrKey: LS.get('mrKey', {}), mrSort: LS.get('mrSort', 'prob'),
  plView: LS.get('plView', 'schede'), rankDay: 'oggi', rankSort: LS.get('rankSort', 'proj'), rankT: LS.get('rankT', {}),
};
const save = () => {
  // quote o stile cambiati: i calcoli memorizzati vanno rifatti
  const sig = S.style + '|' + JSON.stringify(S.manual);
  if (sig !== S._sig) { S._sig = sig; S.ver = (S.ver || 0) + 1; }
  LS.set('sport', S.sport); LS.set('market', S.market); LS.set('bankroll', S.bankroll);
  LS.set('kellyFrac', S.kellyFrac); LS.set('style', S.style);
  LS.set('plView', S.plView); LS.set('gView', S.gView); LS.set('mrKey', S.mrKey); LS.set('mrSort', S.mrSort); LS.set('rankSort', S.rankSort); LS.set('rankT', S.rankT); LS.set('slipMode', S.slipMode); LS.set('slip', S.slip); LS.set('bets', S.bets); LS.set('manual', S.manual);
  LS.set('favs', S.favs); LS.set('plan', S.plan);
};

// ------------------------------------------------------------------ utilita'
const $ = sel => document.querySelector(sel);
const ICON_FILTER = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';
const SCR = {};
try { if (JSON.parse(localStorage.getItem('valore.compact') || 'false')) document.addEventListener('DOMContentLoaded', () => document.body.classList.add('compact')); } catch (e) { /* niente */ }
// tema: 'dark' (predefinito), 'light' o 'auto' (segue il telefono); scelta salvata su questo telefono
const applyTheme = t => { document.documentElement.dataset.theme = t || 'dark'; const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = ({ light: '#F2F4F7', sand: '#F3EEE6', navy: '#0F1623', graphite: '#1B1C1E', lavender: '#16141D' })[t] || '#0E1217'; };
try { applyTheme(localStorage.getItem('valore.theme') ? JSON.parse(localStorage.getItem('valore.theme')) : 'dark'); } catch (e) { applyTheme('dark'); } // posizione di scorrimento di ogni pagina (vedi hashchange)
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (p, d = 0) => (p * 100).toFixed(d) + '%';
const sgn = (x, d = 1) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(d) + '%';
const eur = v => '€ ' + Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : null; };
const initials = n => n.split(' ').map(w => w[0]).slice(0, 2).join('');
/** Stemma: iniziali della squadra su un colore fisso ricavato dal nome */
function teamBadge(name, logo) {
  const n = String(name || '?');
  let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const ini = n.replace(/^(FC|AC|AS|SS|US|SC|CF|CD|RC|SL|SV|VfB|VfL|1\.)\s+/i, '').split(/[\s-]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3).toUpperCase();
  // logo ESPN sopra le iniziali; se l'immagine non c'e' restano le iniziali colorate
  return `<span class="tb ${logo ? 'haslogo' : ''}" style="--c:hsl(${h},48%,38%)">${esc(ini || '?')}${logo ? `<img loading="lazy" alt="" src="${logo}" onerror="this.parentNode.classList.remove('haslogo');this.remove()">` : ''}</span>`;
}
/** Indirizzo del logo della squadra (ESPN): calcio per id, sport americani per sigla o id */
function teamLogo(sport, id, abbr) {
  if (sport === 'eul') { const t = ((S.data || {}).eulTeams || {})[id || abbr]; return t || ''; }
  const path = sport === 'soccer' ? 'soccer/500/' + id : (id ? `${sport}/500/${id}` : `${sport}/500/${String(abbr || '').toLowerCase()}`);
  if (!id && !abbr) return '';
  return `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${path}.png&w=64&h=64`;
}
/** Riquadro orario: ora grande, giorno piccolo (o il punteggio se e' in corso) */
function kickBox(iso, id) {
  const L = id && S.live && S.live[id];
  if (L && L.st === 'in') return `<div class="kick" style="border-color:rgba(255,90,90,.5)"><b style="color:var(--live)">${esc(L.ten ? 'LIVE' : (L.clock || 'LIVE'))}</b><span>${L.ten ? esc(L.sc || '') : esc(L.hs) + '–' + esc(L.as)}</span></div>`;
  const f = fmtTime(iso);
  const hm = (f.match(/\d\d:\d\d$/) || [''])[0];
  const d = new Date(iso), rest = f.replace(/ ?\d\d:\d\d$/, '');
  const dd = /^(Oggi|Domani)$/.test(rest) || isNaN(d) ? rest : d.toLocaleDateString('it-IT', { weekday: 'short' }).replace('.', '') + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  return `<div class="kick"><b>${esc(hm)}</b><span>${esc(dd)}</span></div>`;
}
/** Divisore del giorno negli elenchi: "Oggi · mercoledì 18 novembre" */
function dayHdr(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const f = fmtTime(iso);
  const pre = /^Oggi/.test(f) ? 'Oggi · ' : /^Domani/.test(f) ? 'Domani · ' : '';
  return `<div class="dayhdr">${esc(pre + d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>`;
}
/** Giornata di gioco: dalle 8 del mattino alle 8 del mattino dopo (le partite NBA della notte stanno con la sera
 *  prima). Chiave = data del giorno in cui la giornata comincia. */
const gDay = iso => { const d = new Date(new Date(iso).getTime() - 8 * 3600000); return isNaN(d) ? '' : d.toDateString(); };
function gDayLabel(key) {
  const d = new Date(key), t = new Date(new Date().getTime() - 8 * 3600000); t.setHours(0, 0, 0, 0);
  const diff = Math.round((d - t) / 86400000);
  const w = d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return (diff === 0 ? 'Oggi · stasera e stanotte' : diff === 1 ? 'Domani · ' + w : diff === -1 ? 'Ieri' : w);
}
const gDayShort = key => { const d = new Date(key), t = new Date(new Date().getTime() - 8 * 3600000); t.setHours(0, 0, 0, 0);
  const diff = Math.round((d - t) / 86400000); return diff === 0 ? 'Oggi' : diff === 1 ? 'Domani' : d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' }); };
const gDayHdr = key => `<div class="dayhdr">${esc(gDayLabel(key))}</div>`;
/** Partite scelte (📌): le statistiche dei giocatori si possono guardare solo per queste. Restano salvate fino a 6 ore dopo l'inizio */
function pinned() {
  const now = Date.now(), P = S.pinG || {};
  for (const [k, t] of Object.entries(P)) if (now - new Date(t).getTime() > 6 * 3600000) delete P[k];
  return P;
}
/** Selettore delle giornate (chip) sopra l'elenco: tutte, oppure una giornata alla volta */
function gDayChips(list) {
  const cnt = {};
  for (const g of list) { const k = gDay(g.t); if (k) cnt[k] = (cnt[k] || 0) + 1; }
  const keys = Object.keys(cnt).sort((a, b) => new Date(a) - new Date(b));
  if (S.gDaySel && S.gDaySel !== 'pin' && !cnt[S.gDaySel]) S.gDaySel = '';
  const np = Object.keys(pinned()).length;
  return keys.length > 1 || np ? `<div class="chips"><button class="chip ${!S.gDaySel ? 'on' : ''}" data-act="gDaySel" data-v="">Tutte (${list.length})</button>${keys.map(k =>
    `<button class="chip ${S.gDaySel === k ? 'on' : ''}" data-act="gDaySel" data-v="${esc(k)}">${esc(gDayShort(k))} (${cnt[k]})</button>`).join('')}${np ? `<button class="chip ${S.gDaySel === 'pin' ? 'on' : ''}" data-act="gDaySel" data-v="pin">📌 Scelte (${np})</button>` : ''}</div>` : '';
}
const gDayOk = g => !S.gDaySel || (S.gDaySel === 'pin' ? !!pinned()[g.id] : gDay(g.t) === S.gDaySel);
const fmtTime = iso => {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const today = new Date(); const tom = new Date(); tom.setDate(today.getDate() + 1);
  const hm = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return 'Oggi ' + hm;
  if (d.toDateString() === tom.toDateString()) return 'Domani ' + hm;
  return d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + hm;
};
const fmtDateY = s => { const d = new Date(s); return isNaN(d) ? s : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' }); };
const fmtDate = s => { const d = new Date(s); return isNaN(d) ? s : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800);
}
const ICON_BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"></path></svg>';
const ICON_X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';

// ------------------------------------------------------------------ dati
// ------------------------------------------------------------------ codice d'accesso (dati cifrati)
const b64 = t => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
async function deriveKey(code, saltB64, iter) {
  const ck = (S.keys = S.keys || {});
  const id = saltB64 + '|' + iter;
  if (ck[id]) return ck[id];
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  ck[id] = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(saltB64), iterations: iter, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return ck[id];
}
async function decryptEnv(env) {
  const key = await deriveKey(S.code, env.salt, env.iter);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct));
  if (env.z === 'gzip') {
    // dati compressi (file molto piu' piccoli): si scompattano nel browser
    const txt = await new Response(new Blob([pt]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(txt);
  }
  return JSON.parse(new TextDecoder().decode(pt));
}
const bustQ = () => '?t=' + (S.fresh ? Date.now() : Math.floor(Date.now() / 300000));
/** Legge un file di dati (cifrato se e' attivo il codice d'accesso) */
async function fetchData(name) {
  if (S.locked) {
    const env = await fetch('data/' + name + '.enc' + bustQ()).then(r => r.ok ? r.json() : null).catch(() => null);
    return env ? decryptEnv(env) : null;
  }
  return fetch('data/' + name + '.json' + bustQ()).then(r => r.ok ? r.json() : null).catch(() => null);
}
/** Infortuni in tempo reale (NBA): all'apertura il telefono legge da ESPN la lista aggiornata delle partite
    delle prossime ore, senza aspettare il giro del server. Lo stato del giocatore (Out, Day-To-Day...) si aggiorna. */
/** Formazioni ufficiali (calcio): per le partite che iniziano entro 2 ore il telefono legge da ESPN chi e' titolare.
    Le prop di chi va in panchina spariscono dalle proposte; nelle schede compare "Titolare ✓" o "In panchina". */
async function liveLineups() {
  const now = Date.now();
  const ms = ((S.data.soccer || {}).matches || []).filter(m => { const t = new Date(m.t).getTime(); return t - now < 2 * 3600000 && t - now > -1 * 3600000; });
  if (!ms.length) return;
  const byId = {};
  for (const p of (S.data.soccer.players || [])) (byId[p.id] = byId[p.id] || []).push(p);
  let changed = 0;
  await Promise.all(ms.slice(0, 15).map(async m => {
    try {
      const j = await fetch(ESPN + 'soccer/' + m.lg + '/summary?event=' + m.id).then(r => r.json());
      for (const tm of j.rosters || []) {
        const ro = tm.roster || [];
        if (!ro.some(x => x.starter)) continue;
        for (const x of ro) {
          const id = String((x.athlete || {}).id || '');
          for (const p of byId[id] || []) if (p.g === m.id) { p.lu = 1; p.ps = x.starter ? 1 : 0.05; changed++; }
        }
      }
    } catch (e) { /* rete assente */ }
  }));
  if (changed) { S.ver = (S.ver || 0) + 1; render(); }
}
async function liveInjuries() {
  const now = Date.now();
  const games = ((S.data.nba || {}).games || []).filter(g => { const t = new Date(g.t).getTime(); return t - now < 16 * 3600000 && t - now > -3 * 3600000; });
  if (!games.length) return;
  const byId = {};
  for (const p of (S.data.nba.players || [])) (byId[p.id] = byId[p.id] || []).push(p);
  let changed = 0;
  await Promise.all(games.slice(0, 15).map(async g => {
    try {
      const j = await fetch(ESPN + 'basketball/nba/summary?event=' + g.id).then(r => r.json());
      for (const tm of j.injuries || []) for (const it of tm.injuries || []) {
        const id = String((it.athlete || {}).id || ''), st = it.status || ((it.type || {}).description) || '';
        for (const p of byId[id] || []) if (p.g === g.id && st && p.st !== st) { p.st = st; changed++; }
      }
    } catch (e) { /* rete assente: restano i dati del server */ }
  }));
  if (changed) { S.ver = (S.ver || 0) + 1; render(); }
}
async function load() {
  try {
    const lock = await fetch('data/lock.json' + bustQ()).then(x => x.ok ? x.json() : null).catch(() => null);
    S.locked = !!(lock && lock.locked);
    if (S.locked && !S.code) {
      S.code = LS.get('code', null);
      if (!S.code) { S.needCode = true; render(); return; }
    }
    let a;
    try { a = await fetchData('app'); } catch (e) {
      // codice sbagliato o cambiato
      S.code = null; LS.set('code', null); S.needCode = true; S.codeErr = 'Codice non valido.'; render(); return;
    }
    if (!a) throw new Error('no data');
    const r = await fetchData('results').catch(() => null);
    S.needCode = false; S.codeErr = '';
    S.data = a; S.results = r || { nba: {}, soccer: {} };
    prepUnrel(a);
    lsSync();
    settleBets();
    try { bkSettle(); } catch (e) { /* il Bankroll resta da chiudere a mano */ }
    pruneFavs();
    startLive();
    liveInjuries();
    liveLineups();
  } catch (e) {
    S.error = 'Dati non ancora disponibili. Il primo aggiornamento automatico crea i dati dell\'app: controlla la scheda Actions su GitHub.';
  }
  render();
}
function viewLock() {
  return `<header class="top"><div class="row"><div style="display:flex;flex-direction:column;gap:2px"><span class="kicker">Accesso riservato</span><h1>Valore</h1></div></div></header>
    <main><div class="card">
      <label class="small muted" for="codeIn">Inserisci il codice d'accesso</label>
      <input id="codeIn" class="search" type="password" autocomplete="current-password" data-act="codeIn">
      <label class="row small" style="gap:8px"><input type="checkbox" id="codeRem" checked style="width:20px;height:20px"> Ricorda su questo dispositivo</label>
      ${S.codeErr ? `<span class="badge warn" style="align-self:flex-start">${esc(S.codeErr)}</span>` : ''}
      <button class="btn" data-act="unlock">Entra</button>
      <p class="note">I dati sono cifrati: senza il codice non si possono leggere.</p></div></main>`;
}

const rawPlayers = sport => (S.data && S.data[sport] && S.data[sport].players) || [];
/** Giocatori delle partite non ancora finite */
const players = sport => memo('players|' + sport, () => { const ok = new Set(gamesList(sport).map(g => g.id)); return rawPlayers(sport).filter(p => ok.has(p.g)); });
const findPlayer = (sport, id, g) => rawPlayers(sport).find(p => p.id === id && (!g || p.g === g));
const oddsKey = (sport, p, m) => sport + '|' + p.id + '|' + p.g + '|' + m;
/** I miei bookmaker: confronto dei nomi senza maiuscole, spazi e punteggiatura ("Betwin360" = "betwin 360") */
const bn = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sameBook = (a, b) => { const x = bn(a), y = bn(b); return !!x && !!y && (x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))); };
const mineBook = name => (S.books || []).some(b => sameBook(b, name));
/** La quota piu' alta solo tra i miei bookmaker presenti nei dati. per = {nome: [quote]}, i = posizione (over 0 / under 1, oppure 1 X 2) */
function bestMine(per, i) {
  let best = null;
  for (const [n, v] of Object.entries(per || {})) { const q = v && +v[i]; if (q > 1 && mineBook(n) && (!best || q > best.q)) best = { q, n }; }
  return best;
}
/** I miei bookmaker che il fornitore delle quote manda davvero (S.data.books: nome -> [italiano, fornitori]) */
const bookInData = b => Object.keys(S.data.books || {}).find(n => sameBook(b, n)) || null;
const ALL_BOOKS = ['bet365', 'Betwin360', 'Sisal', 'Snai', 'Eurobet', 'Goldbet', 'Lottomatica', 'William Hill', 'Betflag', 'Planetwin365', 'Better', 'StarCasinò'];
/** Impostazioni: i miei bookmaker, con quali arrivano davvero dal fornitore delle quote */
function booksCard() {
  const data = S.data.books || {};
  const opts = ALL_BOOKS.filter(b => !S.books.some(x => sameBook(x, b))).concat(S.books);
  const extra = Object.entries(data).filter(([n, v]) => v[0] && !opts.some(b => sameBook(b, n))).map(([n]) => n);
  const rows = S.books.map(b => { const n = bookInData(b); const src = n ? (data[n][1] || []).map(x => x.split(' (')[1] ? x.split(' (')[1].replace(')', '') : x).join(', ') : '';
    return `<div class="list-row"><span>${esc(b)}</span>${n ? `<span class="small" style="color:var(--good)">✓ nei dati${src ? ' · ' + esc(src) : ''}</span>` : '<span class="small muted">✗ non arriva: scrivi tu la quota</span>'}</div>`; }).join('');
  return `<div class="card" style="gap:8px"><h2 style="margin:0">I miei bookmaker</h2>
    <div class="chips" style="flex-wrap:wrap">${opts.concat(extra).map(b => `<button class="chip ${S.books.includes(b) ? 'on' : ''}" data-act="book" data-v="${esc(b)}">${esc(b)}</button>`).join('')}</div>
    ${rows ? `<div>${rows}</div>` : ''}
    ${Object.keys(data).length ? '' : '<p class="small muted" style="margin:0">L\'elenco dei bookmaker nei dati arriva dal prossimo aggiornamento.</p>'}
    <p class="note" style="margin:0">Il valore si calcola sempre sulla quota mediana dei bookmaker. In più l'app mostra «Migliore per te»: la quota più alta solo tra i tuoi bookmaker che arrivano nei dati. Per quelli che non arrivano, scrivi la tua quota nel campo «tua» (scheda del giocatore) o nel campo quota (pagina della partita): l'app ricalcola subito l'EV e ti dice se è sopra o sotto la mediana. Il sito della quota scritta a mano è quello scelto qui sotto.</p>
    <div class="chips" style="flex-wrap:wrap"><span class="small muted" style="align-self:center">Quote scritte a mano su</span>${S.books.map(b => `<button class="chip ${S.bookLast === b ? 'on' : ''}" data-act="bookLast" data-v="${esc(b)}">${esc(b)}</button>`).join('')}</div></div>`;
}
/** Riga sotto l'EV: la tua quota contro la mediana, oppure la migliore tra i tuoi bookmaker */
function mineLine(q, med, per, i, evOf, book) {
  if (book !== undefined) {
    if (!q || !med) return '';
    const d = q / med - 1;
    return `<span class="tiny" style="color:${d >= 0 ? 'var(--good)' : 'var(--bad2)'}">La tua ${(+q).toFixed(2)}${book ? ' ' + esc(book) : ''}: ${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}% ${d >= 0 ? 'sopra' : 'sotto'} la mediana (${(+med).toFixed(2)})</span>`;
  }
  const b = bestMine(per, i);
  if (!b) return '';
  const e = evOf(b.q);
  return `<span class="tiny"><b>Migliore per te: ${b.q.toFixed(2)} ${esc(b.n)}</b> · <b style="color:${e > 0 ? 'var(--accent)' : 'var(--text2)'}">EV ${sgn(e)}</b></span>`;
}

/** Linea e quote per giocatore/mercato: manuali, poi automatiche, poi linea di default */
function lineFor(sport, p, m) {
  const man = S.manual[oddsKey(sport, p, m)];
  const auto = p.odds && p.odds[m];
  // quota scritta da te (la tua, del tuo sito): la probabilita' giusta del mercato resta se la linea e' la stessa
  if (man) {
    const same = auto && Number(auto[0]) === Number(man.line);
    return { line: man.line, over: man.over, under: man.under, src: man.book ? 'tua · ' + man.book : 'manuale', mine: true, book: man.book || '',
      fair: same && auto[4] != null ? +auto[4] : null, med: same ? (auto[6] || auto[1]) : null, medU: same ? (auto[8] || auto[2]) : null, per: same ? auto[10] : null };
  }
  if (auto) {
    // automatiche: il valore si calcola sempre sulla quota MEDIANA dei bookmaker (non la migliore, che di solito e' di un
    // sito dove non giochi); "Migliore per te" a parte, tra i tuoi bookmaker che arrivano nei dati
    return { line: auto[0], over: auto[6] || auto[1], under: auto[8] || auto[2], src: 'mediana mercato', mine: false,
      fair: auto[4] != null ? +auto[4] : null, med: auto[6] || auto[1], medU: auto[8] || auto[2], per: auto[10] || null };
  }
  const [mu] = p.mk[m] || [0];
  return { line: defaultLine(m, mu), over: null, under: null, src: null };
}

/** Probabilita' finale delle prop: peso del modello (stimato per sport sulle linee vere) + probabilita' giusta dei
    bookmaker senza margine. null se manca la stima o la probabilita' giusta: allora vale lo stile di gioco (pAdj). */
/** Elenco completo in testo semplice (tutti i giocatori con quota e le partite di squadra), da leggere o copiare tutto in
 *  una volta: niente schede disegnate solo scorrendo. Rispetta sport, giornata e partite scelte (📌). */
function viewText() {
  const L = [];
  const pins = pinned();
  const okG = (sp, g) => !g ? false : (Object.keys(pins).length && gamesList(sp).some(x => pins[x.id]) ? !!pins[g.id] : (!S.gDaySel || S.gDaySel === 'pin' || gDay(g.t) === S.gDaySel));
  for (const sp of ['nba', 'eul', 'nfl', 'soccer']) {
    const games = gamesList(sp).filter(g => okG(sp, g)).sort((a, b) => a.t.localeCompare(b.t));
    if (!games.length) continue;
    L.push('=== ' + SPORT_LABEL[sp] + ' ===');
    for (const g of games) {
      const title = sp === 'soccer' ? `${g.h} – ${g.a}` : `${g.an} @ ${g.hn}`;
      L.push('', `## ${title} · ${fmtTime(g.t)}`);
      const od = sp === 'soccer' ? tmOdds(g) : tmOddsG(sp, g);
      for (const [k, gr, lab, p] of g.mk || []) {
        const q = od[k];
        if (!q) continue;
        const e = tmE(g, k, p, q), ok = tmVal(g, k, p, q) || (sp === 'soccer' && matchValue(g).side === lab);
        L.push(`  squadra · ${lab}: quota ${(+q).toFixed(2)} · modello ${pct(p)} · EV ${sgn(e)}${chk12(g, k, q, p) ? ' (da verificare)' : ok && e > 0 ? ' VALORE' : ''}`);
      }
      for (const p of players(sp).filter(x => x.g === g.id)) {
        const out = [];
        for (const [m, lab] of mkList(sp, p)) {
          if (!(p.odds || {})[m]) continue;
          const e = evaluate(sp, p, m);
          out.push(`${lab} ${e.line}: proiez. ${(+e.mu).toFixed(1)} · ${e.side === 'under' ? 'Under' : 'Over'} @ ${e.odds ? (+e.odds).toFixed(2) : '—'} · EV ${e.ev == null ? '—' : sgn(e.ev)}${e.ok && e.ev > 0 ? ' VALORE' : e.fo ? ' (fuori focus)' : e.mo ? ' (quota sopra la media)' : ''}`);
        }
        if (out.length) L.push(`  ${p.n} (${p.t} vs ${p.o})${p.st ? ' [' + p.st + ']' : ''}${p.m ? ' · ' + Math.round(p.m) + ' min' : ''}${p.up ? ' · in crescita' : ''}`, ...out.map(x => '    - ' + x));
      }
    }
    L.push('');
  }
  const txt = L.join('\n') || 'Nessuna partita con quote per questa scelta.';
  return header('Elenco in testo', 'Tutti i giocatori con quota', 'javascript:history.back()') + `</header><main>
    <p class="small muted" style="margin:0">Tutte le partite e i giocatori con quota, in testo semplice (giornata e partite scelte 📌 come in Giocatori). Valore calcolato sulla quota mediana.</p>
    <pre class="txtlist">${esc(txt)}</pre></main>`;
}
/** Stato: allarmi Swift a parte, linea di chiusura di tutte le giocate consigliate, correzione del modello NBA */
function statoVerifica() {
  const bt = S.data.bt || {};
  const sg = x => x == null ? '—' : (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%';
  const col = x => x == null ? 'var(--text2)' : x >= 0 ? 'var(--good)' : 'var(--bad2)';
  const clvRow = d => { const t = d.pro + d.contro + d.fermo; return t ? `<div class="list-row"><span>Linea di chiusura (${t})</span><span class="mono small">a favore <b style="color:var(--good)">${Math.round(d.pro / t * 100)}%</b> · contro <b style="color:var(--bad2)">${Math.round(d.contro / t * 100)}%</b> · ferma ${Math.round(d.fermo / t * 100)}%</span></div>` : ''; };
  const roiRows = d => `<div class="list-row"><span>Giocate chiuse</span><b class="mono">${d.n} · ${d.w}V ${d.l}P</b></div>
    <div class="list-row"><span>Rendimento alla quota del consiglio</span><b class="mono" style="color:${col(d.roi)}">${sg(d.roi)}</b></div>
    ${d.nc ? `<div class="list-row"><span>Rendimento alla quota di chiusura (${d.nc})</span><span class="mono" style="color:${col(d.roi_cl)}">${sg(d.roi_cl)}</span></div>` : ''}`;
  let out = '';
  const sw = bt.swift;
  out += `<div class="card" style="gap:4px"><h2 style="margin:0">⚡ Allarmi Swift</h2>${sw ? roiRows(sw) + clvRow(sw) + `<div class="list-row"><span>Proposte con linea ferma all'allarme</span><span class="mono">${sw.ferme}</span></div>${sw.aperte ? `<div class="small muted">${sw.aperte} ancora da giocare</div>` : ''}`
    : '<p class="small muted" style="margin:0">Ancora nessuna giocata proposta da un allarme: i conti partono dal prossimo.</p>'}
    <p class="note" style="margin:0">Le giocate proposte dagli allarmi, alla quota mediana del momento dell'allarme, separate dal resto. Linea di chiusura «a favore» = dopo l'allarme la linea è salita (o la probabilità giusta dell'Over è cresciuta): il mercato ha dato ragione all'allarme.</p></div>`;
  const sk = bt.swift_k;
  if (sk) out += `<div class="card" style="gap:4px"><h2 style="margin:0">⚡ Swift: spostamento previsto contro mercato</h2>
    <div class="list-row"><span>Casi (linea prima → chiusura, modello mosso di 4+ punti)</span><b class="mono">${sk.n}</b></div>
    <div class="list-row"><span>Spostamento medio: modello → mercato</span><span class="mono small">${Math.round(sk.mod * 1000) / 10} → <b>${Math.round(sk.mkt * 1000) / 10}</b> punti di probabilità</span></div>
    <div class="list-row"><span>Quota dello spostamento che si vede nel mercato</span><b class="mono">${Math.round(sk.k * 100)}%</b></div>
    ${sk.k_train != null ? `<div class="small muted">Fino al ${esc(fmtDate(sk.dal))}: ${Math.round(sk.k_train * 100)}% · dopo: ${Math.round(sk.k_test * 100)}%</div>` : ''}
    <p class="note" style="margin:0">Per ogni linea vera: di quanto la proiezione del modello si è spostata tra la prima linea vista e la chiusura (di solito per assenze e notizie) e di quanto si è spostato il mercato, alla stessa linea. Il modello prevede spostamenti più grandi di quelli reali, e sui risultati il mercato aveva ragione (dove il modello si spostava di più, l'Over è uscito come diceva la chiusura). Per questo negli allarmi Swift lo spostamento «assenza +X punti» è ridotto a questa quota.</p></div>`;
  const ca = bt.clv_all;
  if (ca && ca.sport) {
    const SPN = { nba: 'NBA', eul: 'Eurolega', nfl: 'NFL', soccer: 'Calcio', mlb: 'MLB' };
    out += `<div class="card" style="gap:4px"><h2 style="margin:0">📈 Tutte le giocate consigliate</h2><div class="small muted">dal ${esc(fmtDate(ca.dal))}: prima quota consigliata e linea di chiusura</div>
      ${Object.entries(ca.sport).map(([sp, d]) => `<div class="kicker" style="margin-top:8px">${SPN[sp] || sp}</div>${d.n ? roiRows(d) : ''}${clvRow(d)}${d.x ? `<div class="small muted">${d.x} senza più valore prima del via (contate lo stesso)</div>` : ''}`).join('')}
      <p class="note" style="margin:0">Ogni giocata è fissata la prima volta che l'app la consiglia (linea e quota mediana), poi fino al via si registra solo la linea di chiusura. Se la linea va spesso a favore, il valore è vero anche quando i risultati oscillano.</p></div>`;
  }
  const ct = (((bt.real || {}).nba) || {}).calib;
  if (ct) {
    const band = b => b.map(([n, p, y]) => `<span class="mono">${Math.round(p * 100)}→${Math.round(y * 100)}%</span>`).join(' · ');
    out += `<div class="card" style="gap:4px"><h2 style="margin:0">🎯 Correzione del modello NBA</h2>
      <div class="list-row"><span>Stimata su</span><span class="mono small">${ct.n_train} linee fino al ${esc(fmtDate(ct.dal))}</span></div>
      <div class="list-row"><span>Provata su</span><span class="mono small">${ct.n_test} linee dopo</span></div>
      <div class="list-row"><span>Errore (log-loss) senza → con</span><b class="mono" style="color:${ct.ll_cal < ct.ll_raw ? 'var(--good)' : 'var(--bad2)'}">${ct.ll_raw.toFixed(4)} → ${ct.ll_cal.toFixed(4)}</b></div>
      ${ct.ll_pm != null ? `<div class="list-row"><span>Correzione unica / per mercato</span><span class="mono small">${ct.ll_glob.toFixed(4)} / ${ct.ll_pm.toFixed(4)} → <b>${ct.pm ? 'per mercato' : 'unica'}</b></span></div>
      ${ct.pm ? `<div class="small muted">Quanto conta il modello per mercato (1 = tutto, 0 = niente): ${Object.entries(ct.pm).filter(([k]) => k !== '_').sort((x, y) => y[1][1] - x[1][1]).map(([k, v]) => `${esc(mkLabel('nba', k))} ${v[1].toFixed(2)}`).join(' · ')}</div>` : ''}` : ''}
      <div class="small muted">Previsto → uscito, senza: ${band(ct.b_raw)}</div><div class="small muted">con: ${band(ct.b_cal)}</div>
      <div class="list-row"><span>Peso del modello sul mercato (con la correzione, sul periodo di prova)</span><b class="mono">${Math.round(Math.min(ct.w_cal, ct.w_test_cal) * 100)}%</b></div>
      ${ct.wm && Object.keys(ct.wm).length ? `<div class="kicker" style="margin-top:8px">Peso per tipo di prop</div>
        ${Object.entries(ct.wm).sort((x, y) => y[1].ok - x[1].ok || y[1].w - x[1].w).map(([k, v]) => `<div class="list-row"><span>${esc(mkLabel('nba', k))} <small class="muted">${v.n_train}+${v.n_test} linee</small></span><span class="mono small">${Math.round(v.w * 100)}% · errore mercato ${v.ll_mkt.toFixed(4)} → ${v.ll_w.toFixed(4)} <b style="color:${v.ok ? 'var(--good)' : 'var(--text2)'}">${v.ok ? '✓ valore' : v.b != null && v.b < 0.3 && v.w >= MIN_W ? '· non distingue' : '·'}</b></span></div>`).join('')}
        <p class="note" style="margin:0">Per ogni tipo di prop il peso è stimato sul periodo vecchio e provato su quello nuovo: «✓ valore» = lì batte il mercato, pesa almeno il 15% e distingue davvero (dopo la correzione le sue probabilità non sono tutte vicine al 50%: altrimenti il «valore» verrebbe solo dalle quote alte); «non distingue» = sul periodo di prova sbaglia un po' meno del mercato, ma dopo la correzione dà a quasi tutte le giocate circa il 50%: non separa le buone dalle cattive, e il «valore» verrebbe solo dalle quote alte (sopra 2.00), non dal modello. Per questo resta spento, quindi l'app torna a segnare valore (e a mandare avvisi Telegram) solo su quel tipo. Gli altri restano spenti.</p>` : ''}
      <div class="list-row"><span>Stato</span><b>${ct.ok ? 'attiva' + (Math.min(ct.w_cal, ct.w_test_cal) < MIN_W ? ' · peso sotto il 15%: niente giocate NBA' : '') : 'non attiva: non migliora'}</b></div>
      <p class="note" style="margin:0">Il modello era troppo sicuro (le probabilità estreme uscivano meno del previsto). La correzione si stima sulle linee vere più vecchie e si prova su quelle dopo; se migliora si usa, e il peso rispetto al mercato si ricalcola con le probabilità corrette. Si rifà a ogni aggiornamento.</p></div>`;
  }
  const mi = bt.minuti;
  if (mi && mi.casi) {
    const CN = { spread: 'Partita a senso unico (handicap ±8 o più)', b2b: 'Back-to-back', rientri: 'Rientri dopo 3+ partite saltate' };
    const TN = { titolari: 'Titolari (28+ min)', riserve: 'Riserve', p1: '1ª partita', p2: '2ª partita', p3: '3ª partita' };
    out += `<div class="card" style="gap:4px"><h2 style="margin:0">⏱️ Minuti NBA: tre casi</h2>
      <div class="small muted">Stimati su ${mi.n_train} partite-giocatore fino al ${esc(fmtDate(mi.dal))}, provati su ${mi.n_test} dopo</div>
      ${Object.entries(mi.casi).map(([c, T]) => `<div class="kicker" style="margin-top:8px">${CN[c] || c}</div>${Object.entries(T).map(([t, x]) => `<div class="list-row"><span>${TN[t] || t} <small class="muted">×${x.cur} → ×${x.k}</small></span><span class="mono small">errore ${x.e_cur.toFixed(2)} → <b style="color:${x.ok ? 'var(--good)' : 'var(--text2)'}">${x.e_fit.toFixed(2)}</b> ${x.ok ? '✓' : '·'}</span></div>`).join('') || '<div class="small muted">Troppo pochi casi</div>'}`).join('')}
      <p class="note" style="margin:0">Per ogni caso: minuti giocati rispetto alla media recente del giocatore, stimati sul periodo vecchio («×prima → ×stimato») e provati sul periodo nuovo (errore medio in minuti con la regola di prima → con quella stimata). ✓ = sbaglia meno, si usa; · = non migliora, resta com'era. Per le partite a senso unico nello storico si usa il margine atteso dalle differenze punti delle due squadre (nell'app l'handicap del bookmaker).</p></div>`;
  }
  const us = bt.ustm || {};
  const USN = { nba: 'NBA', nfl: 'NFL', eul: 'Eurolega', nhl: 'NHL', mlb: 'MLB' };
  out += `<div class="card" style="gap:4px"><h2 style="margin:0">🏟️ Squadre USA: vincente, handicap, totali</h2>
    ${Object.keys(us).length ? Object.entries(us).map(([sp, d]) => `<div class="kicker" style="margin-top:8px">${USN[sp] || sp}</div>
      <div class="list-row"><span>Partite chiuse</span><b class="mono">${d.g} <small class="muted">(${d.n} mercati)</small></b></div>
      <div class="list-row"><span>Peso del modello sul mercato</span><b class="mono">${Math.round(d.w * 100)}%</b></div>
      ${d.dal ? `<div class="list-row"><span>Prova dal ${esc(fmtDate(d.dal))}: errore mercato → miscela</span><span class="mono small">${d.ll_test_mkt.toFixed(4)} → ${d.ll_test_w.toFixed(4)}</span></div>` : ''}
      ${d.picks ? `<div class="list-row"><span>Con valore alla chiusura (${d.picks.n})</span><span class="mono" style="color:${col(d.picks.roi)}">${sg(d.picks.roi)}</span></div>` : ''}
      <div class="list-row"><span>Stato</span><b>${d.g < 150 ? `in verifica (${d.g}/150): niente VALORE` : d.w < MIN_W ? 'il modello non batte il mercato: niente VALORE' : 'attivo'}</b></div>`).join('')
      : '<p class="small muted" style="margin:0">Conteggio appena partito: le quote di chiusura si registrano da ora.</p>'}
    <p class="note" style="margin:0">Il modello di squadra non era mai stato misurato: il «peso 0» della NFL riguardava solo i giocatori. Ora per ogni sport si registrano le quote di chiusura e si confrontano con i risultati; finché non ci sono 150 partite le giocate di squadra restano senza VALORE (solo informazione).</p></div>`;
  return out;
}
/** Correzione della sicurezza del modello (stimata dal motore sulle linee vere): p' = sigmoide(a + b * logit(p)) */
function pCal(sport, p, m) {
  let ab = (S.data.pcal || {})[sport];
  if (ab && !Array.isArray(ab)) ab = ab[m] || ab._;
  if (!ab || p == null || p <= 0 || p >= 1) return p;
  const z = ab[0] + ab[1] * Math.log(p / (1 - p));
  return 1 / (1 + Math.exp(-z));
}
/** Probabilita' del lato con la correzione (stimata sull'Over, per mercato se c'e') e la miscela con il mercato */
/** Peso del modello sul mercato: per tipo di prop dove e' stato misurato a parte (triple, stoppate...), altrimenti dello sport */
function mwOf(sport, m) {
  const x = ((S.data.mwm || {})[sport] || {})[m];
  return x != null ? +x : (S.data.mw || {})[sport];
}
function calP(sport, pp, fairSide, m, side) {
  const W = mwOf(sport, m);
  if (W == null || fairSide == null || !isFinite(fairSide) || fairSide <= 0 || fairSide >= 1) return null;
  const pc = side === 'under' ? 1 - pCal(sport, 1 - pp, m) : pCal(sport, pp, m);
  return W * pc + (1 - W) * fairSide;
}
const evC = (pc, odds, push = 0) => Math.min(pc, 1 - push) * odds + push - 1;
/** Sport in cui, sulle linee vere, il modello non aggiunge niente al mercato (peso < 15%): nessuna giocata consigliata.
    L'EV positivo resta solo come informazione: quota sopra la media dei bookmaker. */
const MIN_W = 0.15;
// modalita' focus: valore, giocate e avvisi solo sugli sport dove il modello e' seguito da vicino (NBA, Eurolega, NFL;
// la NFL comunque solo quando il modello pesa almeno il 15% sul mercato). Gli altri sport restano consultabili.
const FOCUS = ['nba', 'eul', 'nfl'];
const offFocus = sport => S.focus && !FOCUS.includes(sport);
/** Tipo di prop misurato a parte sulle linee vere (peso proprio, anche se spento) */
const mMeasured = (sport, m) => !!((((((S.data || {}).bt || {}).real || {})[sport] || {}).calib || {}).wm || {})[m];
/** Perche' non ci sono giocate con valore: spiegazione per gli elenchi vuoti (quote presenti ma modello spento) */
function noValueWhy(sport) {
  const SPN = { nba: 'NBA', eul: 'Eurolega', nfl: 'NFL' };
  const sps = sport ? [sport] : FOCUS;
  const parts = [];
  for (const sp of sps) {
    const W = (S.data.mw || {})[sp];
    const offM = Object.values((S.data.mwm || {})[sp] || {}).some(w => w < MIN_W);
    if (W == null || (W >= MIN_W && !offM)) continue;
    const on = Object.entries((S.data.mwm || {})[sp] || {}).filter(([, w]) => w >= MIN_W).map(([k]) => k);
    parts.push(on.length ? `${SPN[sp] || sp}: valore attivo solo su ${on.map(k => mkLabel(sp === 'eul' ? 'nba' : sp, k)).join(' e ')} (sugli altri mercati il modello non batte il mercato)` : `${SPN[sp] || sp}: il modello non batte il mercato, niente valore per ora`);
  }
  return parts.length ? parts.join('. ') + '. Le linee e le quote ci sono: le vedi scegliendo un mercato (Punti, Rimbalzi…) o aprendo la partita.' : 'Servono le quote dei bookmaker (arrivano fino a 48 ore prima delle partite).';
}
/** In verifica: il peso del modello nello sport e' misurato, ma per questa giocata non si puo' applicare
    (manca la quota giusta del mercato: solo un lato, es. marcatore TD) oppure e' un mercato a un solo lato
    (marcatore, doppia doppia...) non ancora misurato per conto suo. Niente VALORE finche' non viene misurato. */
const inVerifica = (sport, m, pc) => (S.data.mw || {})[sport] != null && (pc == null || (BERNOULLI.has(m) && !mMeasured(sport, m))
  || (Object.keys((S.data.mwm || {})[sport] || {}).length > 0 && ((S.data.mwm || {})[sport] || {})[m] == null));
/** Probabilita' (corretta) oltre questa soglia: da verificare, mai valore (sulle linee vere la fascia alta esce molto meno) */
const HI_P = 0.70;
const mktOnly = (sport, m) => { const W = m ? mwOf(sport, m) : (S.data.mw || {})[sport]; return W != null && W < MIN_W; };
function kellyC(pc, odds, push = 0) {
  const p = Math.min(pc, 1 - push), b = odds - 1;
  return b <= 0 ? 0 : Math.max(0, (b * p - (1 - p - push)) / b);
}
/** Valutazione: probabilita' modello, EV del lato migliore */
const evaluate = (sport, p, m) => memo('ev|' + sport + '|' + p.id + '|' + p.g + '|' + m, () => evaluateRaw(sport, p, m));
function evaluateRaw(sport, p, m) {
  const [mu, r] = p.mk[m] || [0, null];
  const L = lineFor(sport, p, m);
  const pr = probs(L.line, mu, r);
  const res = { mu, r, ...L, pOver: pr.over, pUnder: pr.under, push: pr.push, side: null, ev: null, odds: null, p: null };
  const cands = [];
  if (L.over) cands.push(['over', pr.over, L.over]);
  if (L.under && !noUnder(sport, m)) cands.push(['under', pr.under, L.under]);
  const fS = side => L.fair == null ? null : side === 'over' ? L.fair : 1 - L.fair;
  for (const [side, pp, o] of cands) {
    const pc = calP(sport, pp, fS(side), m, side);
    const e = pc != null ? evC(pc, o, pr.push) : ev(pp, o, pr.push);
    // Under NFL: sulle linee vere il modello era troppo sicuro sugli Under -> valore solo da +8%
    const ulow = sport === 'nfl' && side === 'under' && e > 0 && e < 0.08;
    const ver = inVerifica(sport, m, pc);
    const mo = mktOnly(sport, m) && pc != null && !ver;
    const hi = pc != null && pc > HI_P;
    const ok = playable(pp, o) && !ulow && !mo && !ver && !hi;
    // prima il lato giocabile con EV positivo, poi l'EV piu' alto
    const rank = x => (x.ev > 0 && x.ok ? 2 : x.ev > 0 ? 1 : 0);
    const cand = { side, ev: e, odds: o, p: pp, ok, ulow, pc, mo, ver, hi };
    if (res.ev === null || rank(cand) > rank(res) || (rank(cand) === rank(res) && e > res.ev)) Object.assign(res, cand);
  }
  if (p.unrel && res.ev !== null) { res.ok = false; res.unrel = true; } // calcio tra campionati diversi: mai valore
  if (isBlack(p) && res.ev !== null) { res.ok = false; res.black = true; } // lista nera: mai tra le giocate
  if (offFocus(sport) && res.ev !== null) { res.ok = false; res.fo = true; } // fuori dalla modalita' focus
  res.risky = res.ev !== null && res.ev > 0 && !res.ok && !res.unrel && !res.ulow && !res.mo && !res.ver && !res.hi && !res.black && !res.fo;
  res.pFin = res.pc != null ? res.pc : res.odds ? pAdj(res.p, res.odds) : null;
  if (!cands.length) Object.assign(res, { side: 'over', p: pr.over });
  return res;
}

function hitRate(sport, p, m, line, side) {
  const off = L_OFF[sport];
  return withM(sport, m, p.l).map(g => {
    const v = marketValue(sport, m, g, off);
    return side === 'under' ? v < line : v > line;
  });
}

// ------------------------------------------------------------------ schedina e scommesse
function addToSlip(sel) {
  const id = [sel.sport, sel.g, sel.pid || 'match', sel.m, sel.side, sel.line].join('|');
  if (S.slip.some(s => s.id === id)) { toast('Già nella schedina'); return; }
  if (sel.m !== 'tm' && S.slip.some(s => s.g === sel.g && s.m === sel.m && (s.pid || null) === (sel.pid || null))) { toast('C\'è già un esito di questo mercato in schedina'); return; }
  S.slip.push({ ...sel, id, stake: null });
  save(); updateBadge(); toast('Aggiunta alla schedina');
}
function suggestedStake(sel) {
  if (planOn()) return spotStake(sel.spot || 'normale');
  const f = kelly(sel.p, sel.odds, sel.push || 0) * S.kellyFrac;
  // EV sopra il 15%: quasi sempre un dato mancante (infortunio, minuti, linea sbagliata) -> massimo 1%
  const cap = !playable(sel.p, sel.odds) ? 0.005 : ev(sel.p, sel.odds, sel.push || 0) > 0.15 ? 0.01 : 0.05;
  return Math.min(S.bankroll * f, S.bankroll * cap);
}
/** Multipla: quota totale, probabilita' combinata (esiti considerati indipendenti), EV */
function multiInfo(legs) {
  const odds = legs.reduce((a, l) => a * l.odds, 1);
  const p = legs.reduce((a, l) => a * pAdj(l.p, l.odds), 1);
  const games = {};
  for (const l of legs) games[l.g] = (games[l.g] || 0) + 1;
  const sameGame = Object.values(games).some(n => n > 1);
  return { odds, p, ev: p * odds - 1, sameGame };
}

/** Mercati di squadra del calcio: true/false, 'void' o null (dato mancante). s = [gc, go, gc1T, go1T, angoli c, angoli o, cart. c, cart. o] */
function evalSoccerKey(k, s) {
  if (!s || s[0] == null || s[1] == null) return null;
  const h = +s[0], a = +s[1];
  const hasHT = s.length > 3 && s[2] != null && s[3] != null;
  const h1 = hasHT ? +s[2] : null, a1 = hasHT ? +s[3] : null;
  const line = c => parseInt(c, 10) / 10;
  const simple = { '1': h > a, 'X': h === a, '2': h < a, '1X': h >= a, 'X2': h <= a, '12': h !== a, gg: h > 0 && a > 0, ng: !(h > 0 && a > 0),
    '1+o15': h > a && h + a > 1.5, '1+o25': h > a && h + a > 2.5, '2+o15': h < a && h + a > 1.5, '2+o25': h < a && h + a > 2.5,
    '1+gg': h > a && a > 0, '2+gg': h < a && h > 0, 'x+u25': h === a && h + a < 2.5, '1x+o15': h >= a && h + a > 1.5,
    'x2+o15': h <= a && h + a > 1.5, '1x+u35': h >= a && h + a < 3.5, 'x2+u35': h <= a && h + a < 3.5,
    'gg+o25': h > 0 && a > 0 && h + a > 2.5, 'ng+u25': (h === 0 || a === 0) && h + a < 2.5 };
  if (k in simple) return simple[k];
  if (k === 'dnb1' || k === 'dnb2') return h === a ? 'void' : ((h > a) === (k === 'dnb1'));
  if (/^[ou]\d+$/.test(k)) return (h + a > line(k.slice(1))) === (k[0] === 'o');
  if (k.startsWith('mg')) { const [lo, hi] = k.slice(2).split('-').map(Number); return h + a >= lo && h + a <= hi; }
  if (/^[ha][ou]\d+$/.test(k)) { const v = k[0] === 'h' ? h : a; return (v > line(k.slice(2))) === (k[1] === 'o'); }
  if (k.startsWith('cs')) { const [x, y] = k.slice(2).split('-').map(Number); return h === x && a === y; }
  if (/^(1t|2t|tpg|bt)/.test(k)) {
    if (!hasHT) return null;
    const h2 = h - h1, a2 = a - a1;
    if (k.startsWith('bt')) {
      const t1 = h1 + a1, t2 = h2 + a2;
      return { btgg: h1 > 0 && a1 > 0 && h2 > 0 && a2 > 0, btgo: (h1 > 0 && a1 > 0) || (h2 > 0 && a2 > 0), bto05: t1 > 0 && t2 > 0,
        bto15: t1 > 1 && t2 > 1, btu15: t1 < 2 && t2 < 2, 'bt1o05+2o15': t1 > 0 && t2 > 1, bth: h1 > 0 && h2 > 0, bta: a1 > 0 && a2 > 0 }[k] ?? null;
    }
    if (k.startsWith('tpg')) { const g1 = h1 + a1, g2 = h2 + a2; return { tpg1: g1 > g2, tpg2: g2 > g1, tpgx: g1 === g2 }[k]; }
    const [x, y] = k.startsWith('1t') ? [h1, a1] : [h2, a2];
    const r = k.slice(2);
    if (r === '1') return x > y; if (r === 'x') return x === y; if (r === '2') return x < y; if (r === 'gg') return x > 0 && y > 0;
    if (r === 'ng') return !(x > 0 && y > 0); if (r === '1x') return x >= y; if (r === 'x2') return x <= y; if (r === '12') return x !== y;
    if (/^[ha][ou]\d+$/.test(r)) { const v = r[0] === 'h' ? x : y; return (v > line(r.slice(2))) === (r[1] === 'o'); }
    if (/^[ou]\d+$/.test(r)) return (x + y > line(r.slice(1))) === (r[0] === 'o');
    return null;
  }
  if (/^[ck][ou]\d+$/.test(k)) {
    const i = k[0] === 'c' ? 4 : 6;
    if (s.length <= i + 1 || s[i] == null || s[i + 1] == null) return null;
    return (+s[i] + +s[i + 1] > line(k.slice(2))) === (k[1] === 'o');
  }
  return null;
}
/** Esito di una singola selezione: 'won' | 'lost' | 'void' | null (non ancora disponibile) */
function legOutcome(b) {
  const R = ((S.results || {})[b.sport] || {})[b.g];
  if (!R) return null;
  if (b.sport === 'tennis' && b.m !== 'tm') return R.w ? (R.w === b.win ? 'won' : 'lost') : null;
  if (b.m === 'tm') {
    const r = b.sport === 'soccer' ? evalSoccerKey(b.side, R.s) : b.sport === 'tennis' ? evalTennisKey(b, R) : evalUSKey(b.side, R.s);
    return r === null || r === undefined ? null : r === 'void' ? 'void' : (r ? 'won' : 'lost');
  }
  if (!b.pid) {
    const [hs, as] = R.s;
    const res = hs > as ? '1' : hs < as ? '2' : 'X';
    return res === b.side ? 'won' : 'lost';
  }
  if (!R.b) return null;
  const row = R.p[b.pid];
  if (!row) return 'void';
  const v = marketValue(b.sport, b.m, row, 1);
  if (v == null) return null; // 1° quarto: da chiudere a mano
  b.actual = v;
  if (v === b.line) return 'void';
  return ((v > b.line) === (b.side === 'over')) ? 'won' : 'lost';
}
function settleBets() {
  if (!S.results) return;
  let changed = false;
  for (const b of S.bets) {
    if (b.status !== 'pending' || b.type === 'manual') continue;
    if (b.type === 'multi') {
      for (const l of b.legs) if (!l.status || l.status === 'pending') l.status = legOutcome(l) || 'pending';
      if (b.legs.some(l => l.status === 'lost')) { setOutcome(b, 'lost'); changed = true; }
      else if (b.legs.every(l => l.status !== 'pending')) {
        const won = b.legs.filter(l => l.status === 'won');
        b.oddsEff = won.reduce((a, l) => a * l.odds, 1);
        setOutcome(b, won.length ? 'won' : 'void'); changed = true;
      }
      continue;
    }
    const outcome = legOutcome(b);
    if (outcome) { setOutcome(b, outcome); changed = true; }
  }
  if (changed) save();
}
function setOutcome(b, outcome, cash) {
  b.status = outcome;
  const o = b.oddsEff || b.odds;
  if (outcome === 'cashout') b.cash = Math.round(cash * 100) / 100;
  b.profit = outcome === 'won' ? b.stake * (o - 1) : outcome === 'lost' ? -b.stake : outcome === 'cashout' ? b.cash - b.stake : 0;
  b.settled = new Date().toISOString();
}
function updateBadge() {
  const c = $('#slipCount');
  if (c) { c.hidden = !S.slip.length; c.textContent = S.slip.length; }
  const f = $('#favCount');
  if (f) { f.hidden = !S.favs.length; f.textContent = S.favs.length; }
}

// ------------------------------------------------------------------ PRECEDENTI (H2H)
/** Il giocatore contro l'avversario di oggi: frequenza sopra la linea e ultime sfide */
function vsBlock(sport, p, m, line) {
  const rows = withM(sport, m, gamesOf(sport, p)).filter(g => g[1] === oppKey(p)).slice(0, 10);
  if (!rows.length) return `<p class="note">Nessuna sfida contro ${esc(p.o)} nello storico disponibile.</p>`;
  const off = L_OFF[sport];
  const vals = rows.map(g => marketValue(sport, m, g, off));
  const over = vals.filter(v => v > line).length;
  const bern = BERNOULLI.has(m);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return `<div style="display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:10px">
    <div class="row between"><span class="b" style="font-size:13px">Contro ${esc(p.o)} (H2H)</span><span class="row" style="gap:8px">${fracCell([over, rows.length])}<span class="tiny muted">${bern ? 'frequenza ' + pct(avg) : 'media ' + avg.toFixed(1)}</span></span></div>
    <div class="row wrap" style="gap:6px">${rows.map((g, i) => `<span class="mono tiny" style="padding:3px 7px;border-radius:8px;border:1px solid ${vals[i] > line ? 'var(--model)' : 'var(--line)'};color:${vals[i] > line ? 'var(--model)' : 'var(--text2)'}">${esc(fmtDate(g[0]))} · ${bern ? (vals[i] ? 'Sì' : 'No') : vals[i]}</span>`).join('')}</div></div>`;
}
const avgOf = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
/** Scontri diretti tra le due squadre (calcio, NBA, NFL, MLB) */
function h2hCard(sport, m) {
  const rows = m.hh || [];
  const hn = sport === 'soccer' ? m.h : m.hn, an = sport === 'soccer' ? m.a : m.an;
  if (!rows.length) return `<div class="card" style="gap:6px"><h2>Precedenti</h2><p class="note">Nessuno scontro diretto nello storico disponibile.</p></div>`;
  const n = rows.length;
  const w = rows.filter(r => r[2] > r[3]).length, l = rows.filter(r => r[2] < r[3]).length, d = n - w - l;
  const tot = rows.map(r => r[2] + r[3]);
  let stats;
  if (sport === 'soccer') {
    const c = rows.filter(r => r[6] != null).map(r => r[6] + r[7]);
    const k = rows.filter(r => r[8] != null).map(r => r[8] + r[9]);
    const ht = rows.filter(r => r[4] != null);
    stats = [['Gol medi', avgOf(tot).toFixed(1)], ['Over 2.5', `${tot.filter(x => x > 2.5).length}/${n}`], ['Goal', `${rows.filter(r => r[2] > 0 && r[3] > 0).length}/${n}`],
      ['Gol 1° tempo', ht.length ? `${ht.filter(r => r[4] + r[5] > 0).length}/${ht.length}` : '—'], ['Angoli medi', c.length ? avgOf(c).toFixed(1) : '—'], ['Cartellini medi', k.length ? avgOf(k).toFixed(1) : '—']];
  } else {
    const mg = rows.map(r => r[2] - r[3]);
    stats = [[sport === 'mlb' ? 'Run medi' : sport === 'nhl' ? 'Gol medi' : 'Punti medi', avgOf(tot).toFixed(1)], ['Margine medio ' + (sport === 'soccer' ? m.ha : m.h), (avgOf(mg) >= 0 ? '+' : '') + avgOf(mg).toFixed(1)],
      ['Totale max/min', Math.max(...tot) + ' / ' + Math.min(...tot)]];
  }
  const lgs = S.data.leagues || {};
  const list = rows.map(r => {
    const [home, away, hs, as] = r[1] === 'h' ? [hn, an, r[2], r[3]] : [an, hn, r[3], r[2]];
    const win = r[2] > r[3] ? 'var(--model)' : r[2] < r[3] ? 'var(--book)' : 'var(--text2)';
    const extra = sport === 'soccer' ? [r[4] != null ? `1T ${r[1] === 'h' ? r[4] + '–' + r[5] : r[5] + '–' + r[4]}` : '', r[6] != null ? `angoli ${r[6] + r[7]}` : '', r[8] != null ? `cart. ${r[8] + r[9]}` : '', lgs[r[10]] || r[10] || ''].filter(Boolean).join(' · ') : '';
    return `<div style="display:flex;flex-direction:column;gap:2px;padding:8px 0;border-top:1px solid var(--line)">
      <div class="row between" style="gap:8px"><span class="small" style="min-width:0">${esc(home)} <b class="mono" style="color:${win}">${hs}–${as}</b> ${esc(away)}</span><span class="tiny muted" style="white-space:nowrap">${esc(fmtDateY(r[0]))}</span></div>
      ${extra ? `<span class="tiny muted">${esc(extra)}</span>` : ''}</div>`;
  }).join('');
  return `<div class="card" style="gap:10px"><div class="row between"><h2>Precedenti (H2H)</h2><span class="tiny muted">ultime ${n}</span></div>
    <div class="grid3">${[[hn, w], [sport === 'soccer' ? 'Pareggi' : '', d], [an, l]].filter(x => x[0] !== '' || x[1]).map(([k, v]) => `<div class="kv"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(k || 'Pareggi')}</span><span>${v}</span></div>`).join('')}</div>
    <div class="grid3">${stats.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}</div>
    <details class="how"><summary>Tutte le partite</summary><div>${list}</div></details></div>`;
}
/** Precedenti nel tennis */
function h2hTennis(m) {
  const rows = m.hhl || [];
  if (!rows.length) return '';
  return `<div class="card" style="gap:0"><div class="row between" style="padding-bottom:8px"><h2>Precedenti (H2H)</h2><span class="mono b">${m.h2h ? m.h2h[0] + '–' + m.h2h[1] : ''}</span></div>${rows.map(r =>
    `<div class="row between" style="padding:8px 0;border-top:1px solid var(--line);gap:8px"><span class="small"><b style="color:${r[1] ? 'var(--model)' : 'var(--book)'}">${esc(r[1] ? m.p1 : m.p2)}</b>${r[2] != null && r[2] + r[3] > 0 ? ` <span class="mono">${r[1] ? r[2] + '–' + r[3] : r[3] + '–' + r[2]}</span>` : ''}</span><span class="tiny muted" style="text-align:right">${esc(fmtDateY(r[0]))}${r[4] ? ' · ' + esc(r[4]) : ''}</span></div>`).join('')}</div>`;
}

// ------------------------------------------------------------------ PREFERITI (giocate che ispirano, da rivedere con calma)
const ICON_HEART = on => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-9.2-8.6C1.3 8.4 3 5 6.3 5c2 0 3.2 1 3.9 2.1h3.6C14.5 6 15.7 5 17.7 5 21 5 22.7 8.4 21.2 11.4 19 15.6 12 20 12 20z"></path></svg>`;
const favKey = sel => sel.pid ? [sel.sport, sel.g, sel.pid, sel.m, sel.side, sel.line].join('|') : [sel.sport, sel.g, 'tm', sel.m, sel.side].join('|');
const isFav = sel => S.favs.some(f => f.key === favKey(sel));
function favBtn(sel, extra) {
  const on = isFav(sel);
  const enc = esc(JSON.stringify({ sport: sel.sport, g: sel.g, pid: sel.pid || null, m: sel.m, side: sel.side, line: sel.line == null ? null : sel.line, label: sel.label, ctx: sel.ctx, win: sel.win, id1: sel.id1, id2: sel.id2, bo: sel.bo }));
  return `<button class="favbtn ${on ? 'on' : ''}" data-act="fav" data-sel="${enc}" aria-pressed="${on}" aria-label="${on ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}: ${esc(sel.label)}" style="${extra || ''}">${ICON_HEART(on)}</button>`;
}
function toggleFav(sel) {
  const k = favKey(sel);
  const i = S.favs.findIndex(f => f.key === k);
  if (i >= 0) { S.favs.splice(i, 1); toast('Tolta dai preferiti'); }
  else {
    const g = S.data ? findGame(sel.sport, sel.g) : null;
    S.favs.push({ ...sel, key: k, t: g ? g.t : null, ts: new Date().toISOString() });
    toast('Aggiunta ai preferiti');
  }
  updateBadge();
}
/** Toglie le giocate delle partite finite (risultato arrivato, fine partita live, o 12 ore dopo l'inizio) */
function pruneFavs() {
  const now = Date.now();
  const before = S.favs.length;
  S.favs = S.favs.filter(f => {
    const R = ((S.results || {})[f.sport] || {})[f.g];
    if (R && (f.pid ? R.b : true)) return false;
    if (S.live[f.g] && S.live[f.g].st === 'post') return false;
    const t = f.t ? new Date(f.t).getTime() : NaN;
    if (isFinite(t) && now - t > 12 * 3600000) return false;
    return true;
  });
  if (S.favs.length !== before) save();
}
/** Probabilita' e quota aggiornate di una giocata salvata */
function favNow(f) {
  if (f.pid) {
    const p = findPlayer(f.sport, f.pid, f.g);
    if (!p || !p.mk[f.m]) return { href: null };
    const [mu, r] = p.mk[f.m];
    const pr = probs(f.line, mu, r);
    const L = lineFor(f.sport, p, f.m);
    const odds = Number(L.line) === Number(f.line) ? L[f.side] : null;
    const pp = f.side === 'over' ? pr.over : pr.under;
    return { p: pp, push: pr.push, odds, mu, bern: BERNOULLI.has(f.m), href: `#/g/${f.sport}/${f.pid}/${f.g}?m=${f.m}`, st: p.st };
  }
  const m = findGame(f.sport, f.g);
  if (!m) return { href: null };
  const row = f.m === 'tm' ? (m.mk || []).find(x => x[0] === f.side) : null;
  const odds = f.m === 'tm' ? tmOddsG(f.sport, m)[f.side] : null;
  const href = f.sport === 'soccer' ? `#/partita/${m.id}` : f.sport === 'tennis' ? `#/tennis/${m.id}` : `#/gara/${f.sport}/${m.id}`;
  return { p: row ? row[3] : null, push: 0, odds, href };
}
function viewFavs() {
  ensureHist(); // storico completo (H2H, U20, stagione) anche negli elenchi
  pruneFavs();
  const favs = S.favs.slice().sort((a, b) => String(a.t || '').localeCompare(String(b.t || '')) || a.ts.localeCompare(b.ts));
  const groups = [];
  for (const f of favs) {
    let g = groups.find(x => x.sport === f.sport && x.g === f.g);
    if (!g) groups.push(g = { sport: f.sport, g: f.g, t: f.t, items: [] });
    g.items.push(f);
  }
  const body = groups.map(G => {
    const m = findGame(G.sport, G.g);
    const title = m ? (G.sport === 'soccer' ? `${m.h} – ${m.a}` : G.sport === 'tennis' ? `${m.p1} – ${m.p2}` : `${m.an} @ ${m.hn}`) : (G.items[0].ctx || '');
    const rows = G.items.map(f => {
      const n = favNow(f);
      const e = n.p != null && n.odds ? ev(n.p, n.odds, n.push) : null;
      const i = S.favs.indexOf(f);
      return `<div style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
        <div class="row between" style="align-items:flex-start">
          ${n.href ? `<a href="${n.href}" style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1">` : '<div style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1">'}
            <span class="b" style="font-size:14px">${esc(f.label)}</span>
            <span class="tiny muted">${n.p != null ? `Modello <b class="model">${pct(n.p, 1)}</b> · giusta ${n.p > 0.001 ? (1 / n.p).toFixed(2) : '—'}` : 'Dato non più disponibile'}${n.mu != null && !n.bern ? ' · proiezione ' + n.mu.toFixed(1) : ''}${n.odds ? ' · quota ' + n.odds.toFixed(2) : ''}${n.st ? ' · ' + esc(n.st) : ''}</span>
          ${n.href ? '</a>' : '</div>'}
          ${e !== null ? `<span class="badge ${e > 0.15 ? 'warn' : e > 0 ? 'val' : 'no'}">EV ${sgn(e)}</span>` : ''}
          <button class="favbtn on" data-act="favDel" data-i="${i}" aria-label="Togli dai preferiti: ${esc(f.label)}">${ICON_HEART(true)}</button></div>
        ${liveProgress(f)}
        ${n.odds && n.p != null ? `` : ''}
      </div>`;
    }).join('');
    return `<div class="card" style="gap:0"><div class="row between" style="padding-bottom:8px;gap:8px"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <span class="b" style="font-size:15px">${esc(title)}</span><span class="tiny muted">${esc(SPORT_LABEL[G.sport] || '')}${G.t ? ' · ' + esc(fmtTime(G.t)) : ''}</span></div>${liveTag(G.g)}</div>${rows}</div>`;
  }).join('');
  return header('Preferiti', favs.length ? favs.length + (favs.length === 1 ? ' giocata salvata' : ' giocate salvate') : 'Le giocate che ti ispirano',
    null, favs.length ? `<button class="chip" data-act="favClear" style="flex-shrink:0">Svuota</button>` : '') + `</header><main>
    ${favs.length ? body : `<div class="empty">Nessuna giocata salvata.<br>Tocca il cuore accanto a un mercato (giocatore o partita) per ritrovarlo qui. Quando la partita finisce, la giocata sparisce da sola.</div>`}
    ${favs.length ? `<p class="small muted" style="margin:0 4px">${sbSess() ? '🔔 Se linea o quota mediana si muovono prima della partita ti arriva un messaggio su Telegram.' : '🔔 Accedi con l\'account (Stato → Account) per ricevere su Telegram un messaggio quando la linea di queste giocate si muove.'}</p>` : ''}
    ${favs.length ? '<p class="note">Probabilità e quote si aggiornano a ogni aggiornamento dei dati. Le giocate spariscono da sole quando la partita finisce.</p>' : ''}
    ${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ LIVE (dati ESPN letti direttamente dal telefono)
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';
const LIVE_EVERY = 40000;
S.live = {};     // gid -> { st, clock, period, hs, as, detail }
S.liveBox = {};  // gid -> { R, stats, events, players, t }
function espnPath(sport, lg) {
  if (sport === 'tennis') return 'tennis/' + lg;
  return sport === 'soccer' ? 'soccer/' + lg : ({ nba: 'basketball/nba', nfl: 'football/nfl', nhl: 'hockey/nhl', mlb: 'baseball/mlb' })[sport];
}
function allGames() {
  const out = [];
  if (!S.data) return out;
  for (const m of (S.data.soccer || {}).matches || []) out.push({ sport: 'soccer', lg: m.lg, g: m });
  for (const sp of ['nba', 'eul', 'nfl', 'nhl', 'mlb']) for (const g of (S.data[sp] || {}).games || []) out.push({ sport: sp, lg: sp, g });
  for (const g of (S.data.tennis || {}).matches || []) out.push({ sport: 'tennis', lg: String(g.tour || 'atp').toLowerCase(), g });
  return out;
}
const gameKey = (sport, gid) => sport + '|' + gid;
function liveCandidates() {
  const now = Date.now();
  return allGames().filter(({ sport, g }) => { const t = new Date(g.t).getTime(); return sport !== 'eul' && t - now < 15 * 60000 && now - t < (sport === 'tennis' ? 10 : 6) * 3600000; });
}
const num0 = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(x) ? x : 0; };
async function pollScores() {
  const paths = new Set(liveCandidates().map(x => espnPath(x.sport, x.lg)));
  let changed = false;
  for (const path of paths) {
    try {
      const j = await fetch(ESPN + path + '/scoreboard').then(r => r.json());
      if (path.startsWith('tennis/')) { if (pollTennis(j)) changed = true; continue; }
      for (const ev of j.events || []) {
        const c = (ev.competitions || [{}])[0];
        const st = (ev.status || c.status || {});
        const h = (c.competitors || []).find(x => x.homeAway === 'home') || {};
        const a = (c.competitors || []).find(x => x.homeAway === 'away') || {};
        const v = { st: (st.type || {}).state, clock: st.displayClock, period: st.period, detail: (st.type || {}).shortDetail, hs: h.score, as: a.score };
        const old = S.live[ev.id];
        if (!old || old.hs !== v.hs || old.as !== v.as || old.clock !== v.clock || old.st !== v.st) changed = true;
        if (changed) S.liveVer = (S.liveVer || 0) + 1;
        S.live[ev.id] = v;
      }
    } catch (e) { /* rete assente: riprova al prossimo giro */ }
  }
  return changed;
}
/** Tennis: punteggio in set e game di ogni partita del tabellone, dal punto di vista del giocatore 1 */
function pollTennis(j) {
  const byId = {};
  for (const m of (S.data.tennis || {}).matches || []) byId[m.id] = m;
  let changed = false;
  for (const ev of j.events || []) {
    for (const g of ev.groupings || [{ competitions: ev.competitions || [] }]) {
      for (const c of g.competitions || []) {
        const m = byId[String(c.id)];
        if (!m) continue;
        const cs = c.competitors || [];
        const aid = x => String((x.athlete || {}).id || x.id || '');
        const c1 = cs.find(x => aid(x) === String(m.id1)) || cs[0] || {}, c2 = cs.find(x => x !== c1) || {};
        const ls1 = c1.linescores || [], ls2 = c2.linescores || [];
        const st = (c.status || {}).type || {};
        const sets = ls1.map((x, i) => {
          const y = ls2[i] || {};
          const tb = x.tiebreak != null && y.tiebreak != null ? `(${Math.min(x.tiebreak, y.tiebreak)})` : '';
          return `${num0(x.value)}-${num0(y.value)}${tb}`;
        });
        const v = { st: st.state, clock: '', detail: st.shortDetail || st.detail || '', ten: 1,
          hs: ls1.filter(x => x.winner).length, as: ls2.filter(x => x.winner).length, sc: sets.join(' '),
          w: st.completed ? (c1.winner ? String(m.id1) : c2.winner ? String(m.id2) : '') : '' };
        const old = S.live[m.id];
        if (!old || old.sc !== v.sc || old.st !== v.st) changed = true;
        if (changed) S.liveVer = (S.liveVer || 0) + 1;
        S.live[m.id] = v;
        if (v.st === 'post' && v.w) {
          // partita finita: chiude subito le scommesse
          S.results = S.results || {};
          S.results.tennis = S.results.tennis || {};
          if (!S.results.tennis[m.id]) { S.results.tennis[m.id] = { w: v.w, s: [v.hs, v.as], p: {}, b: 0 }; settleBets(); }
        }
      }
    }
  }
  return changed;
}
const NBA_LIVE = { MIN: 0, PTS: 1, REB: 2, AST: 3, STL: 4, BLK: 5, '3PT': 6, TO: 7 };
function parseLiveBox(sport, summ) {
  const hdr = ((summ.header || {}).competitions || [{}])[0];
  const comps = hdr.competitors || [];
  const H = comps.find(x => x.homeAway === 'home') || comps[0] || {}, A = comps.find(x => x.homeAway === 'away') || comps[1] || {};
  const hid = String(H.id || (H.team || {}).id), aid = String(A.id || (A.team || {}).id);
  const st = (hdr.status || {}).type || {};
  const out = { done: !!st.completed, p: {}, players: [], stats: null, events: [] };
  const s = [num0(H.score), num0(A.score)];
  if (sport === 'nba') {
    for (const tb of (summ.boxscore || {}).players || []) {
      const tid = String((tb.team || {}).id);
      for (const stt of tb.statistics || []) {
        const lab = (stt.labels || []).map(String);
        for (const ath of stt.athletes || []) {
          if (ath.didNotPlay || !(ath.stats || []).length) continue;
          const row = [0, 0, 0, 0, 0, 0, 0, 0];
          for (const [k, i] of Object.entries(NBA_LIVE)) { const j = lab.indexOf(k); if (j >= 0) row[i] = num0(String(ath.stats[j]).split('-')[0].split(':')[0]); }
          const id = String((ath.athlete || {}).id);
          out.p[id] = row;
          out.players.push({ id, n: (ath.athlete || {}).displayName, team: tid === hid ? 'h' : 'a', row });
        }
      }
    }
  } else if (sport === 'soccer') {
    const ls = c => (c.linescores || [])[0];
    const h1 = ls(H) ? num0(ls(H).displayValue) : null, a1 = ls(A) ? num0(ls(A).displayValue) : null;
    const ts = {};
    for (const t of (summ.boxscore || {}).teams || []) {
      const m = {}; for (const x of t.statistics || []) m[x.name] = x.displayValue;
      ts[String((t.team || {}).id)] = m;
    }
    const th = ts[hid] || {}, ta = ts[aid] || {};
    const has = th.wonCorners != null;
    s.push(h1, a1, has ? num0(th.wonCorners) : null, has ? num0(ta.wonCorners) : null,
      has ? num0(th.yellowCards) + num0(th.redCards) : null, has ? num0(ta.yellowCards) + num0(ta.redCards) : null);
    out.stats = has ? [['Tiri', th.totalShots, ta.totalShots], ['Tiri in porta', th.shotsOnTarget, ta.shotsOnTarget], ['Angoli', th.wonCorners, ta.wonCorners],
      ['Gialli', th.yellowCards, ta.yellowCards], ['Rossi', th.redCards, ta.redCards], ['Falli', th.foulsCommitted, ta.foulsCommitted], ['Possesso %', th.possessionPct, ta.possessionPct]] : null;
    for (const r of summ.rosters || []) {
      const tid = String((r.team || {}).id);
      for (const pl of r.roster || []) {
        const m = {}; for (const x of pl.stats || []) m[x.name] = x.value;
        if (!pl.starter && !pl.subbedIn) continue;
        const id = String((pl.athlete || {}).id);
        out.p[id] = [0, num0(m.totalShots), num0(m.shotsOnTarget), num0(m.foulsCommitted), num0(m.foulsSuffered), num0(m.yellowCards), num0(m.redCards), num0(m.totalGoals), num0(m.goalAssists)];
      }
    }
    for (const e of summ.keyEvents || []) {
      const t = String(((e.type || {}).text) || '');
      if (!/goal|card|penalty - scored/i.test(t) || /disallowed|missed|saved/i.test(t)) continue;
      out.events.push({ min: (e.clock || {}).displayValue || '', t: /own goal/i.test(t) ? 'Autogol' : /penalty/i.test(t) ? 'Gol su rigore' : /goal/i.test(t) ? 'Gol' : /red/i.test(t) ? 'Rosso' : /yellow/i.test(t) ? 'Giallo' : t, who: ((e.participants || [])[0] || {}).athlete ? e.participants[0].athlete.displayName : '', side: String((e.team || {}).id) === hid ? 'h' : 'a' });
    }
  }
  out.R = { s, p: out.p, b: 1 };
  return out;
}
async function pollBox(sport, lg, gid) {
  try {
    const summ = await fetch(ESPN + espnPath(sport, lg) + '/summary?event=' + gid).then(r => r.json());
    const box = parseLiveBox(sport, summ);
    S.liveBox[gid] = { ...box, t: Date.now() };
    if (box.done) {
      // partita finita: chiude subito le scommesse senza aspettare l'aggiornamento orario
      S.results = S.results || {};
      S.results[sport] = S.results[sport] || {};
      if (!S.results[sport][gid] || !S.results[sport][gid].b) S.results[sport][gid] = box.R;
      settleBets();
    }
    return true;
  } catch (e) { return false; }
}
function liveBoxTargets() {
  const t = new Set();
  const { parts } = route();
  const cur = parts[0] === 'partita' ? ['soccer', parts[1]] : parts[0] === 'gara' ? [parts[1], parts[2]] : (parts[0] === 'g' || parts[0] === 'p') ? [parts[1], parts[3]] : null;
  if (cur) t.add(cur.join('|'));
  for (const b of S.bets) {
    if (b.status !== 'pending') continue;
    for (const l of (b.type === 'multi' ? b.legs : [b])) if (l.sport !== 'tennis') t.add(l.sport + '|' + l.g);
  }
  const byId = {};
  for (const x of allGames()) byId[x.sport + '|' + x.g.id] = x;
  return [...t].map(k => byId[k]).filter(x => x && S.live[x.g.id] && S.live[x.g.id].st !== 'pre').slice(0, 8);
}
async function liveTick() {
  if (document.hidden || !S.data) return;
  let changed = await pollScores();
  for (const x of liveBoxTargets()) {
    const lb = S.liveBox[x.g.id];
    if (lb && lb.done) continue;
    if (await pollBox(x.sport, x.lg, x.g.id)) changed = true;
  }
  const busy = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (changed) pruneFavs();
  if (changed && !busy) liveRender();
}
/* Aggiornamento live senza scatti: se stai scorrendo la pagina aspetta che ti fermi */
let lastScroll = 0;
window.addEventListener('scroll', () => { lastScroll = Date.now(); }, { passive: true });
function liveRender() {
  if (Date.now() - lastScroll < 1500) { clearTimeout(liveRender._t); liveRender._t = setTimeout(liveRender, 1600); return; }
  const y = window.scrollY;
  render({ keepHeader: true });
  if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
}
function startLive() {
  if (S.liveTimer) return;
  liveTick();
  S.liveTimer = setInterval(liveTick, LIVE_EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) liveTick(); });
}
/** Etichetta live per le card: "LIVE 67' 1–0" o "FINALE 2–1" */
function liveTag(id) {
  const L = S.live[id];
  if (!L || L.st === 'pre' || L.st == null) return '';
  if (L.ten) return L.st === 'post' ? `<span class="badge no">FINALE ${esc(L.sc)}</span>` : `<span class="badge live">LIVE ${esc(L.sc || 'iniziata')}</span>`;
  if (L.st === 'post') return `<span class="badge no">FINALE ${esc(L.hs)}–${esc(L.as)}</span>`;
  return `<span class="badge live">LIVE ${esc(L.clock || '')} · ${esc(L.hs)}–${esc(L.as)}</span>`;
}
/** Riquadro live nella pagina della partita */
function liveCard(sport, m) {
  const L = S.live[m.id];
  if (!L || L.st === 'pre') return '';
  if (sport === 'tennis') {
    return `<div class="card live-card" style="gap:8px"><div class="row between"><span class="badge ${L.st === 'post' ? 'no' : 'live'}">${L.st === 'post' ? 'FINALE' : 'LIVE'}</span><span class="tiny muted">${esc(L.detail || '')}</span></div>
      <div class="row between"><span class="b">${esc(m.p1)}</span><span class="mono b big">${esc(L.hs)}</span></div>
      <div class="row between"><span class="b">${esc(m.p2)}</span><span class="mono b big">${esc(L.as)}</span></div>
      ${L.sc ? `<span class="mono small" style="color:var(--text2)">Set: ${esc(L.sc)}</span>` : ''}</div>`;
  }
  const box = S.liveBox[m.id];
  const hn = sport === 'soccer' ? m.h : m.hn, an = sport === 'soccer' ? m.a : m.an;
  const head = sport === 'soccer' ? `${esc(hn)} <b>${esc(L.hs)} – ${esc(L.as)}</b> ${esc(an)}` : `${esc(an)} <b>${esc(L.as)} – ${esc(L.hs)}</b> ${esc(hn)}`;
  const fL = sport === 'soccer' ? [m.fh, m.fa] : [m.fa, m.fh];
  const formLive = fL[0] || fL[1] ? `<div class="formrow" style="margin-top:-2px">${formDotsR(fL[0]) || '<span></span>'}${formDotsR(fL[1]) || '<span></span>'}</div>` : '';
  let body = '';
  if (box && box.stats) body += `<div style="display:flex;flex-direction:column;gap:6px">${box.stats.map(([k, h, a]) => `<div style="display:grid;grid-template-columns:44px 1fr 44px;gap:8px;align-items:center;font-size:13px"><span class="mono b">${esc(h == null ? '–' : h)}</span><span class="muted" style="text-align:center">${esc(k)}</span><span class="mono b" style="text-align:right">${esc(a == null ? '–' : a)}</span></div>`).join('')}</div>`;
  if (box && box.events && box.events.length) body += `<div style="display:flex;flex-direction:column;gap:4px">${box.events.slice(-8).map(e => `<span class="small" style="color:var(--text2)">${esc(e.min)} · ${esc(e.t)}${e.who ? ' · ' + esc(e.who) : ''}</span>`).join('')}</div>`;
  if (box && sport === 'nba' && box.players.length) {
    const top = box.players.slice().sort((x, y) => y.row[1] - x.row[1]).slice(0, 10);
    body += `<div style="display:grid;grid-template-columns:minmax(0,1.6fr) repeat(5,minmax(0,0.5fr));gap:4px;font-size:11px" class="muted"><span>Giocatore</span><span>MIN</span><span>PTS</span><span>REB</span><span>AST</span><span>3PT</span></div>` +
      top.map(pl => `<div style="display:grid;grid-template-columns:minmax(0,1.6fr) repeat(5,minmax(0,0.5fr));gap:4px;font-size:12px;padding:4px 0;border-top:1px solid var(--line)"><span class="b">${esc(pl.n)}</span>${[0, 1, 2, 3, 6].map(i => `<span class="mono">${pl.row[i]}</span>`).join('')}</div>`).join('');
  }
  return `<div class="card live-card" style="gap:10px"><div class="row between"><span class="badge ${L.st === 'post' ? 'no' : 'live'}">${L.st === 'post' ? 'FINALE' : 'LIVE ' + esc(L.clock || '')}</span><span class="tiny muted">${esc(L.detail || '')}</span></div>
    <div style="font-size:18px;text-align:center">${head}</div>${formLive}${body || (L.st === 'in' ? '<p class="note">Statistiche live in arrivo…</p>' : '')}</div>`;
}
/** Avanzamento live di una scommessa (giocatore: valore attuale vs linea; squadra: punteggio) */
function liveProgress(b) {
  const box = S.liveBox[b.g], L = S.live[b.g];
  if (!L || L.st === 'pre') return '';
  if (b.pid && box && box.p[b.pid]) {
    const v = marketValue(b.sport, b.m, box.p[b.pid], 1);
    if (v == null) return '';
    const line = b.line;
    const ok = b.side === 'over' ? v > line : v < line;
    const pctv = line ? Math.min(100, v / (line + 0.5) * 100) : 0;
    return `<div class="row" style="gap:8px"><span class="badge ${L.st === 'post' ? 'no' : 'live'}">${L.st === 'post' ? 'FINALE' : 'LIVE ' + esc(L.clock || '')}</span><span class="mono small b" style="color:${ok ? 'var(--accent)' : 'var(--text2)'}">${v} / ${line}</span><div class="bar" style="flex:1"><div style="width:${pctv.toFixed(0)}%;background:${ok ? 'var(--accent)' : 'var(--model)'}"></div></div></div>`;
  }
  return `<div class="row" style="gap:8px"><span class="badge ${L.st === 'post' ? 'no' : 'live'}">${L.st === 'post' ? 'FINALE' : 'LIVE ' + esc(L.clock || '')}</span><span class="mono small b">${esc(L.hs)}–${esc(L.as)}</span></div>`;
}

// ------------------------------------------------------------------ router
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { parts, q };
}
function render(opts) {
  const { parts, q } = route();
  const tab = ['giocatori', 'g', 'p', 'cerca', 'incolla'].includes(parts[0]) ? 'giocatori' : ['chicche', 'preferiti'].includes(parts[0]) ? parts[0]
    : ['bankroll', 'schedina', 'roi'].includes(parts[0]) ? 'bankroll' : !parts[0] ? 'oggi' : 'partite';
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  document.body.dataset.page = parts[0] || 'oggi'; // per l'impaginazione larga sul computer
  updateBadge();
  const v = $('#view');
  let html;
  if (['bankroll', 'schedina', 'roi'].includes(parts[0])) html = viewBank();
  else if (S.needCode) html = viewLock();
  else if (S.error) html = header('Valore', 'Statistiche → probabilità') + `</header><main><div class="empty">${esc(S.error)}</div></main>`;
  else if (!S.data) html = `<main style="padding-top:24px">${'<div class="skel"><i></i><i></i><i></i></div>'.repeat(7)}</main>`;
  else if (parts[0] === 'giocatori') html = viewPlayers(q);
  else if (parts[0] === 'g') html = viewPlayer(parts[1], parts[2], parts[3], q.m);
  else if (parts[0] === 'p') html = viewCard(parts[1], parts[2], parts[3]);
  else if (parts[0] === 'cerca') html = viewSearch();
  else if (parts[0] === 'incolla') html = viewPaste();
  else if (parts[0] === 'partita') html = viewMatch(parts[1]);
  else if (parts[0] === 'tennis') html = viewTennis(parts[1]);
  else if (parts[0] === 'gara') html = viewGara(parts[1], parts[2]);
  else if (parts[0] === 'chicche') html = viewChicche();
  else if (parts[0] === 'preferiti') html = viewFavs();
  else if (parts[0] === 'stato') html = viewStato();
  else if (parts[0] === 'testo') html = viewText();
  else if (parts[0] === 'squadra') html = viewTeam(parts[1], parts[2]);
  else if (parts[0] === 'box') html = viewBox(parts[1], parts[2], parts[3], q.pid);
  else if (parts[0] === 'partite') html = viewGames();
  else html = viewHome();
  // mentre si scrive in un campo di ricerca si aggiorna solo l'elenco: il campo (e la tastiera) restano dove sono
  if (opts && opts.keepHeader) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const nm = tmp.querySelector('main'), om = v.querySelector('main');
    if (nm && om) { om.replaceWith(nm); tidy(nm); bind(nm); return; }
  }
  // le strisce orizzontali (mercati, partite, filtri) restano dove erano quando la pagina si ridisegna
  const sameRoute = render._h === location.hash;
  const hx = sameRoute ? [...v.querySelectorAll('.chips')].map(e => e.scrollLeft) : (SCR[location.hash] || {}).x;
  render._h = location.hash;
  v.innerHTML = html;
  tidy(v);
  bind(v);
  if (hx) v.querySelectorAll('.chips').forEach((e, i) => { if (hx[i]) e.scrollLeft = hx[i]; });
  v.querySelectorAll('.chips').forEach(e => {
    const on = e.querySelector('.chip.on');
    if (on && (on.offsetLeft < e.scrollLeft || on.offsetLeft + on.offsetWidth > e.scrollLeft + e.clientWidth)) e.scrollLeft = on.offsetLeft - 16;
  });
  if (parts[0] === 'cerca' && !(opts && opts.keepHeader) && !S.searchFocused) {
    S.searchFocused = true;
    const i = document.querySelector('[data-act=gsearch]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
}
/* Posizione di ogni pagina (scorrimento verticale, strisce orizzontali, "mostra altri"): aprendo una partita o un
   giocatore e tornando indietro si riparte esattamente da dove si era. */
let curHash = location.hash;
/* Trascina giu' dall'alto per aggiornare i dati (come nelle app) */
(() => {
  let y0 = null, dy = 0;
  const ind = document.createElement('div');
  ind.className = 'ptr'; ind.textContent = '↓ Trascina per aggiornare';
  document.body.appendChild(ind);
  addEventListener('touchstart', e => { y0 = window.scrollY <= 0 && !S.ptrBusy ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { ind.style.transform = ''; return; }
    const d = Math.min(dy, 110);
    ind.style.transform = `translate(-50%, ${d * 0.6}px)`; ind.style.opacity = Math.min(1, d / 70);
    ind.textContent = dy > 80 ? '↻ Rilascia per aggiornare' : '↓ Trascina per aggiornare';
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 === null) return;
    const go = dy > 80; y0 = null;
    if (!go) { ind.style.transform = ''; ind.style.opacity = 0; return; }
    S.ptrBusy = true; ind.textContent = 'Aggiorno…';
    S.fresh = true; S.hist = null; await load(); S.fresh = false; S.ptrBusy = false;
    ind.textContent = '✓ Aggiornato'; setTimeout(() => { ind.style.transform = ''; ind.style.opacity = 0; }, 700);
  });
})();
window.addEventListener('hashchange', () => {
  SCR[curHash] = { y: window.scrollY, x: [...document.querySelectorAll('#view .chips')].map(e => e.scrollLeft), limit: S.limit };
  curHash = location.hash;
  const back = SCR[curHash];
  S.searchFocused = false;
  S.limit = back ? back.limit : 0;
  render();
  if (back) {
    window.scrollTo(0, back.y);
    // la pagina puo' allungarsi subito dopo (immagini, dati live): si riposiziona se nel frattempo non si e' scrollato
    let last = window.scrollY;
    [60, 250, 600].forEach(ms => setTimeout(() => { if (curHash === location.hash && Math.abs(window.scrollY - last) < 3) { window.scrollTo(0, back.y); last = window.scrollY; } }, ms));
  } else window.scrollTo(0, 0);
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const ICON_SEARCH = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>';
const ICON_PASTE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"></rect><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"></path><path d="M9 13h6M9 17h4"></path></svg>';
const BK_LINK = '<a class="chip" style="display:flex;align-items:center;flex-shrink:0" href="#/roi">Bankroll</a>';
const searchBtn = () => `<a class="iconbtn" href="#/cerca" aria-label="Cerca giocatore">${ICON_SEARCH}</a>`;
function header(title, kicker, back, right, cls) {
  return `<header class="top ${cls || ''}"><div class="row">${back ? `<a class="iconbtn" href="${back}" aria-label="Indietro">${ICON_BACK}</a>` : ''}
    <div style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1"><span class="kicker">${esc(kicker)}</span><h1>${esc(title)}</h1></div>${right || ''}</div>`;
}
function sportSeg(withTennis) {
  const list = availSports(withTennis);
  if (!list.includes(S.sport)) S.sport = list[0] || 'nba';
  const ic = SPORT_IC;
  return `<div class="seg sports" role="tablist" aria-label="Sport">${list.map(k =>
    `<button role="tab" aria-selected="${S.sport === k}" class="${S.sport === k ? 'on' : ''}" data-act="sport" data-v="${k}">${ic[k] || ''} ${SPORT_LABEL[k]}</button>`).join('')}</div>`;
}
/** Avviso se i dati sono vecchi (aggiornamento automatico fermo) o se una parte dell'aggiornamento si e' rotta */
function staleBanner() {
  if (!S.data || !S.data.generated) return '';
  const h = (Date.now() - new Date(S.data.generated).getTime()) / 3600000;
  const errs = S.data.errors || [];
  if (h < 3 && !errs.length) return '';
  return `<div class="card" style="border-color:rgba(245,165,36,.6);background:rgba(245,165,36,.08);gap:4px">
    ${h >= 3 ? `<b style="color:#F5A524">⚠ Dati di ${h < 48 ? Math.round(h) + ' ore' : Math.round(h / 24) + ' giorni'} fa</b><span class="small">L'aggiornamento automatico non è andato a buon fine: le partite più recenti possono mancare. Controlla la scheda Actions su GitHub.</span>` : ''}
    ${errs.length ? `<b style="color:#F5A524">⚠ Una parte dell'ultimo aggiornamento ha dato errore</b><span class="small mono" style="word-break:break-word">${errs.slice(0, 3).map(esc).join('<br>')}</span>` : ''}</div>`;
}
function updatedLine() {
  if (!S.data) return '';
  return `<p class="note">Dati aggiornati: ${esc(new Date(S.data.generated).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}. Le probabilità sono stime, non certezze. Il gioco è vietato ai minori di 18 anni e può causare dipendenza.</p>`;
}

// ------------------------------------------------------------------ vista: partite
/** La partita contiene tutte le parole cercate (squadre, giocatori del tennis, campionato)? */
function matchHit(sport, g) {
  const term = normTxt(S.msearch || '').trim();
  if (!term) return true;
  const hay = normTxt(sport === 'soccer' ? `${g.h} ${g.a} ${(S.data.leagues || {})[g.lg] || ''}` : sport === 'tennis' ? `${g.p1} ${g.p2} ${g.tn} ${g.tour}` : `${g.hn} ${g.an} ${g.h} ${g.a}`);
  return term.split(/\s+/).every(t => hay.includes(t));
}
// ------------------------------------------------------------------ CLASSIFICA MERCATI (partite)
/* Un mercato (es. Over 2.5) su tutte le partite, in ordine di probabilita', con i consigli su cosa giocare. */
const MR_SOCCER = [['o25', 'Over 2.5'], ['o15', 'Over 1.5'], ['o35', 'Over 3.5'], ['u25', 'Under 2.5'], ['u35', 'Under 3.5'],
  ['gg', 'Goal'], ['ng', 'No goal'], ['gg+o25', 'Goal + Over 2.5'], ['1', '1'], ['X', 'X'], ['2', '2'], ['1X', '1X'], ['X2', 'X2'], ['12', '12'],
  ['1+o15', '1 + Over 1.5'], ['2+o15', '2 + Over 1.5'], ['1to05', '1° tempo Over 0.5'], ['1to15', '1° tempo Over 1.5'], ['1tgg', '1° tempo Goal'],
  ['2to05', '2° tempo Over 0.5'], ['2to15', '2° tempo Over 1.5'], ['bto05', 'Gol in entrambi i tempi'], ['btgg', 'Goal 1° + Goal 2° tempo'],
  ['ho05', 'Segna la casa'], ['ao05', "Segna l'ospite"], ['ho15', 'Casa Over 1.5'], ['ao15', 'Ospite Over 1.5'],
  ['co085', 'Angoli Over 8.5'], ['co095', 'Angoli Over 9.5'], ['co105', 'Angoli Over 10.5'], ['ko35', 'Cartellini Over 3.5'], ['ko45', 'Cartellini Over 4.5']];
const MR_US = [['fav', 'Vince la favorita'], ['ml1', 'Vince la casa'], ['ml2', "Vince l'ospite"], ['ov', 'Over totale'], ['un', 'Under totale']];
/** Chiave reale del mercato in una partita (NBA/NFL/MLB: la linea cambia da partita a partita) */
function mrRow(sport, m, key) {
  const mk = m.mk || [];
  if (sport === 'soccer') return mk.find(x => x[0] === key) || null;
  if (key === 'fav') { const a = mk.find(x => x[0] === 'ml1'), b = mk.find(x => x[0] === 'ml2'); return a && b ? (a[3] >= b[3] ? a : b) : null; }
  if (key === 'ml1' || key === 'ml2') return mk.find(x => x[0] === key) || null;
  const pre = key === 'ov' ? 'o:' : 'u:';
  const cand = mk.filter(x => x[0].startsWith(pre));
  if (!cand.length) return null;
  const ou = m.odds && m.odds.ou;
  return cand.find(x => Number(x[0].slice(2)) === Number(ou)) || cand.slice().sort((a, b) => Math.abs(a[3] - 0.5) - Math.abs(b[3] - 0.5))[0];
}
function mrH2H(m, k) {
  const hh = m.hh || [];
  let n = 0, tot = 0;
  for (const r of hh) {
    const y = evalSoccerKey(k, [r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9]]);
    if (y === null || y === undefined || y === 'void') continue;
    tot++; if (y) n++;
  }
  return tot >= 3 ? [n, tot] : null;
}
function viewMarketRank(sport) {
  const list = sport === 'soccer' ? MR_SOCCER : MR_US;
  S.mrKey = S.mrKey || {};
  const key = list.some(x => x[0] === S.mrKey[sport]) ? S.mrKey[sport] : list[0][0];
  const label = list.find(x => x[0] === key)[1];
  const day = S.mrDay || 'oggi';
  const [t0, t1] = dgWindow();
  const d2 = t1 + 24 * 3600000;
  let games = gamesList(sport).filter(m => m.mk && matchHit(sport, m));
  games = games.filter(m => { const x = new Date(m.t).getTime(); return day === 'tutte' || (day === 'oggi' ? x <= t1 : x > t1 && x <= d2); });
  const lgs = S.data.leagues || {};
  // media del mercato nella stessa lega (calcio) o sport: per vedere le partite "fuori dal normale"
  const med = {};
  for (const m of gamesList(sport)) {
    const r = mrRow(sport, m, key); if (!r) continue;
    (med[sport === 'soccer' ? m.lg : sport] = med[sport === 'soccer' ? m.lg : sport] || []).push(r[3]);
  }
  const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length >= 4 ? b[Math.floor(b.length / 2)] : null; };
  const lgCount = {};
  for (const m of games) lgCount[m.lg] = (lgCount[m.lg] || 0) + 1;
  if (S.mrLg && !lgCount[S.mrLg]) S.mrLg = '';
  if (sport === 'soccer' && S.mrLg) games = games.filter(m => m.lg === S.mrLg);
  let rows = [];
  for (const m of games) {
    const r = mrRow(sport, m, key); if (!r) continue;
    const odds = tmOddsG(sport, m);
    const q = odds[r[0]] || null;
    const base = median(med[sport === 'soccer' ? m.lg : sport] || []);
    const h2h = sport === 'soccer' ? mrH2H(m, r[0]) : null;
    const e = q ? tmE(m, r[0], r[3], q) : null;
    const diff = base !== null ? r[3] - base : 0;
    const okH = !h2h || h2h[0] / h2h[1] >= 0.4;
    const good = r[3] >= 0.55 && okH && !xlBlock(m, r[0]) && (q ? tmVal(m, r[0], r[3], q) : diff >= 0.06 && qMin(r[3]) !== null);
    rows.push({ m, r, q, e, base, h2h, diff, good, score: diff + (e !== null ? e : 0) + (h2h ? 0.05 * (h2h[0] / h2h[1] - 0.5) : 0) });
  }
  const sk = S.mrSort || 'prob';
  rows.sort((a, b) => sk === 'diff' ? b.diff - a.diff : sk === 'ev' ? ((b.e ?? -9) - (a.e ?? -9)) || b.r[3] - a.r[3] : b.r[3] - a.r[3]);
  const tips = rows.filter(x => x.good).sort((a, b) => b.score - a.score).slice(0, 3);
  const title = m => sport === 'soccer' ? `${m.h} – ${m.a}` : `${m.an} @ ${m.hn}`;
  const ctx = m => `${sport === 'soccer' ? (lgs[m.lg] || m.lg) : SPORT_LABEL[sport]} · ${fmtTime(m.t)}`;
  const href = m => sport === 'soccer' ? `#/partita/${m.id}` : `#/gara/${sport}/${m.id}`;
  const pickLbl = x => sport === 'soccer' ? label : x.r[2] + (x.r[1] ? '' : '');
  const why = x => [x.base !== null ? `media ${sport === 'soccer' ? 'lega' : SPORT_LABEL[sport]} ${pct(x.base)}` : '', x.h2h ? `H2H ${x.h2h[0]}/${x.h2h[1]}` : '',
    x.q ? `quota ${x.q.toFixed(2)} · EV ${sgn(x.e)}` : (qMin(x.r[3]) ? `conviene da ${qMin(x.r[3]).toFixed(2)}` : '')].filter(Boolean).join(' · ');
  const tipsHtml = tips.length ? `<div class="card tips" style="gap:8px"><div class="row between"><h2>Consigli · ${esc(label)}</h2><span class="badge val">${tips.length}</span></div>
    ${tips.map(x => `<a href="${href(x.m)}" style="display:flex;flex-direction:column;gap:2px;padding:8px 0;border-top:1px solid var(--line)">
      <span class="row between"><span class="b" style="font-size:14px">${esc(title(x.m))}</span><span class="mono b acc">${pct(x.r[3])}</span></span>
      <span class="tiny muted">${esc(pickLbl(x))} · ${esc(why(x))}</span></a>`).join('')}
    <p class="note">Più probabili della media${sport === 'soccer' ? ' del loro campionato' : ''}, senza precedenti contrari${tips.some(x => x.q) ? ' e con quota di valore' : ''}. Scrivi la quota del tuo bookmaker nella riga: se è sopra «conviene da», ha valore.</p></div>` : '';
  const rowsHtml = rows.slice(0, 80).map((x, i) => {
    const p = x.r[3];
    const fs = { sport, g: x.m.id, pid: null, m: 'tm', side: x.r[0], line: null, label: sport === 'soccer' ? x.r[2] : `${x.r[2]} (${x.m.a} @ ${x.m.h})`, ctx: title(x.m) };
    return `<div class="mr-row ${x.good ? 'good' : ''}">
      <a href="${href(x.m)}" class="mr-main"><span class="mr-rank">${i + 1}</span>
        <span class="mr-txt"><span class="b mr-title">${esc(title(x.m))}</span><span class="tiny muted mr-sub">${esc(ctx(x.m))}${sport === 'soccer' ? '' : ' · ' + esc(x.r[2])}</span>
          <span class="tiny" style="color:var(--text2)">${esc(why(x))}</span></span>
        <span class="mr-prob"><b class="mono">${pct(p)}</b><span class="bar"><span style="width:${(p * 100).toFixed(0)}%"></span></span><span class="tiny muted">giusta ${(1 / p).toFixed(2)}</span></span></a>
      <div class="mr-act">${x.good ? '<span class="badge val">Consigliata</span>' : '<span></span>'}
        <input inputmode="decimal" placeholder="quota" aria-label="Quota ${esc(label)} ${esc(title(x.m))}" data-act="tmOdds" data-sp="${sport}" data-id="${esc(x.m.id)}" data-k="${esc(x.r[0])}" value="${x.q || ''}">
        ${favBtn(fs, 'width:38px;height:38px')}
        </div></div>`;
  }).join('');
  const controls = `<div class="chips">${list.map(([k, l]) => `<button class="chip ${k === key ? 'on' : ''}" data-act="mrKey" data-v="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="chips">${[['oggi', 'Oggi'], ['domani', 'Domani'], ['tutte', 'Tutte']].map(([k, l]) => `<button class="chip ${day === k ? 'on' : ''}" data-act="mrDay" data-v="${k}">${l}</button>`).join('')}
      <span class="chip-sep"></span>${[['prob', 'Probabilità'], ['diff', 'Sopra la media'], ['ev', 'Valore']].map(([k, l]) => `<button class="chip ${sk === k ? 'on' : ''}" data-act="mrSort" data-v="${k}">${l}</button>`).join('')}</div>
    ${sport === 'soccer' && Object.keys(lgCount).length > 1 ? `<div class="chips"><button class="chip ${!S.mrLg ? 'on' : ''}" data-act="mrLg" data-v="">Tutti i campionati</button>${Object.keys(lgCount).map(k => `<button class="chip ${S.mrLg === k ? 'on' : ''}" data-act="mrLg" data-v="${esc(k)}">${esc(lgs[k] || k)} (${lgCount[k]})</button>`).join('')}</div>` : ''}`;
  const body = rows.length ? `${tipsHtml}<div class="card" style="gap:0;padding:6px 14px">${rowsHtml}</div>${rows.length > 80 ? `<p class="note">Mostrate le prime 80 di ${rows.length}.</p>` : ''}`
    : `<div class="empty">Nessuna partita ${day === 'oggi' ? 'oggi' : day === 'domani' ? 'domani' : ''} per questo mercato.${day !== 'tutte' ? ' Prova «Tutte».' : ''}</div>`;
  return { controls, body };
}

function viewGames() {
  let body = '';
  let lgChips = '';
  const segHtml = sportSeg(true);
  const gvSeg = S.sport === 'tennis' ? '' : `<div class="seg small">${[['partite', 'Partite'], ['mercati', 'Classifica mercati']].map(([k, l]) => `<button class="${(S.gView || 'partite') === k ? 'on' : ''}" data-act="gView" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (S.sport !== 'tennis' && S.gView === 'mercati') {
    const R = viewMarketRank(S.sport);
    return header('Partite', 'Classifica mercati', null, `<div class="row">${searchBtn()}</div>`) + `<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">${segHtml}${gvSeg}
      <input class="search" type="search" placeholder="Cerca una partita o una squadra" aria-label="Cerca una partita o una squadra" data-act="msearch" value="${esc(S.msearch || '')}">
      ${R.controls}</div></header><main>${R.body}${updatedLine()}</main>`;
  }
  if (S.sport === 'tennis') {
    // niente partite gia' finite: tolte quando ESPN le da' concluse, o 8 ore dopo l'orario se non risultano in corso
    const nowT = Date.now();
    const ms = ((S.data.tennis || {}).matches || []).filter(m => {
      const L = S.live[m.id];
      if (L && L.st === 'post') return false;
      if (!(L && L.st === 'in') && nowT - new Date(m.t).getTime() > 8 * 3600000) return false;
      return matchHit('tennis', m);
    }).sort((a, b) => a.t.localeCompare(b.t) || (S.live[b.id] && S.live[b.id].st === 'in' ? 1 : 0) - (S.live[a.id] && S.live[a.id].st === 'in' ? 1 : 0));
    if (!ms.length) body = '<div class="empty">Nessuna partita di tennis in programma.</div>';
    // tutte le partite in ordine di orario, divise per giorno; il torneo e' scritto su ogni partita
    const tn = m => m.tour + ' · ' + m.tn;
    const counts = {};
    for (const m of ms) counts[tn(m)] = (counts[tn(m)] || 0) + 1;
    if (S.tnFilter && !counts[S.tnFilter]) S.tnFilter = '';
    lgChips = Object.keys(counts).length > 1 ? `<div class="chips"><button class="chip ${!S.tnFilter ? 'on' : ''}" data-act="tnFilter" data-v="">Tutti (${ms.length})</button>${Object.keys(counts).map(k =>
      `<button class="chip ${S.tnFilter === k ? 'on' : ''}" data-act="tnFilter" data-v="${esc(k)}">${esc(k)} (${counts[k]})</button>`).join('')}</div>` : '';
    const l2 = ms.filter(m => (!S.tnFilter || tn(m) === S.tnFilter) && (!S.onlyValue || tennisValue(m).best > 0));
    if (ms.length && !l2.length) body = '<div class="empty">Nessuna partita per questo filtro.</div>';
    let lastDay = '';
    for (const m of l2) {
      const d = new Date(m.t);
      const day = isNaN(d) ? '' : d.toDateString();
      if (day !== lastDay) { lastDay = day; body += dayHdr(m.t); }
      body += tennisCard(m);
    }
  } else if (S.sport !== 'soccer') {
    const sp = S.sport;
    const games0 = gamesList(sp).filter(g => matchHit(sp, g)).sort((a, b) => a.t.localeCompare(b.t));
    lgChips = gDayChips(games0);
    const games = games0.filter(gDayOk);
    if (!games0.length) body = `<div class="empty">Nessuna partita ${SPORT_LABEL[sp]} nei prossimi giorni${sp === 'mlb' ? ' (la stagione MLB riparte ad aprile)' : ''}.</div>`;
    else if (!games.length) body = '<div class="empty">Nessuna partita per questa scelta.</div>';
    let lastDayG = '';
    for (const g of games) {
      const dayG = gDay(g.t);
      if (dayG !== lastDayG) { lastDayG = dayG; body += gDayHdr(dayG); }
      body += usRow(sp, g);
    }
  } else {
    const all = gamesList('soccer').slice().sort((a, b) => a.t.localeCompare(b.t));
    const leagues = S.data.leagues || {};
    const counts = {};
    for (const m of all) counts[m.lg] = (counts[m.lg] || 0) + 1;
    const lgList = Object.keys(leagues).filter(k => counts[k]).concat(Object.keys(counts).filter(k => !(k in leagues)));
    if (S.lgFilter && !counts[S.lgFilter]) S.lgFilter = '';
    lgChips = `<div class="chips"><button class="chip ${S.onlyValue ? 'on' : ''}" data-act="onlyValue" data-v="${S.onlyValue ? 0 : 1}">Solo valore</button><button class="chip ${!S.lgFilter ? 'on' : ''}" data-act="lgFilter" data-v="">Tutti (${all.length})</button>${lgList.map(k =>
      `<button class="chip ${S.lgFilter === k ? 'on' : ''}" data-act="lgFilter" data-v="${esc(k)}">${lgFlag(k)} ${esc(leagues[k] || k)} (${counts[k]})</button>`).join('')}</div>
      <div class="row" style="gap:8px"><button class="chip ${myLg() ? 'on' : ''}" data-act="lgPanel">⚙ I miei campionati${myLg() ? ' (' + myLg().length + ')' : ''}</button></div>
      ${S.lgPanel ? lgPanel() : ''}`;
    lgChips = gDayChips(all) + lgChips;
    const ms = all.filter(m => (!S.lgFilter || m.lg === S.lgFilter) && (!S.onlyValue || matchValue(m).best > 0) && matchHit('soccer', m) && gDayOk(m));
    if (!all.length) body = '<div class="empty">Nessuna partita di calcio nei prossimi giorni per i campionati scelti.</div>';
    else if (!ms.length) body = '<div class="empty">Nessuna partita per questo filtro.</div>';
    // in ordine di orario, divise per giorno; su ogni partita il nome del campionato
    let lastDay = '';
    const lim = S.limit || 40;
    for (const m of ms.slice(0, lim)) {
      const day = gDay(m.t);
      if (day !== lastDay) {
        lastDay = day;
        body += gDayHdr(day);
      }
      body += matchRow(m, leagues[m.lg] || m.lg);
    }
    if (ms.length > lim) body += `<button class="btn ghost" data-act="more">Mostra altre partite (${ms.length - lim})</button>`;
  }
  return header('Partite', 'Prossimi giorni', null, `<div class="row"><a class="iconbtn" href="#/stato" aria-label="Stato dati e affidabilità"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6M12 7.5h.01"></path></svg></a>${searchBtn()}</div>`) + `<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">${segHtml}${gvSeg}
    <input class="search" type="search" placeholder="Cerca una partita o una squadra" aria-label="Cerca una partita o una squadra" data-act="msearch" value="${esc(S.msearch || '')}">
    ${S.sport !== 'tennis' ? lgChips : ''}
    ${S.sport === 'tennis' ? `<div class="chips"><button class="chip ${S.onlyValue ? 'on' : ''}" data-act="onlyValue" data-v="${S.onlyValue ? 0 : 1}">Solo valore</button></div>${lgChips}` : ''}</div></header>
    <main>${staleBanner()}${body}${updatedLine()}</main>`;
}
/** Calcio, squadre di campionati diversi con stima grezza (categoria non seguita o pochi confronti tra i due
    campionati): le quote del bookmaker restano solo da leggere, niente valore (EV) automatico su partita e giocatori. */
function prepUnrel(a) {
  const sc = (a && a.soccer) || {};
  for (const m of sc.matches || []) if (m.unrel) {
    if (m.odds) { m.oddsX = m.odds; delete m.odds; }
    if (m.eo) { m.eoX = m.eo; delete m.eo; }
  }
  for (const p of sc.players || []) if (p.unrel && p.odds) { p.oddsX = p.odds; delete p.odds; }
}
const LG_LOW = { eng: 'categoria inferiore inglese', esp: 'categoria inferiore spagnola', ita: 'categoria inferiore italiana', ger: 'categoria inferiore tedesca', fra: 'categoria inferiore francese' };
const lgNameX = lg => /\.low$/.test(lg) ? (LG_LOW[lg.split('.')[0]] || 'categoria inferiore') : lg === 'unk' ? 'campionato non seguito' : ((S.data.leagues || {})[lg] || lg);
/** Avviso per le partite tra campionati diversi */
function xlNote(m, compact) {
  if (!m || !m.xl) return '';
  const [lh, la, d] = m.xl;
  const txt = `${esc(lgNameX(lh))} contro ${esc(lgNameX(la))}`;
  if (m.unrel) return compact ? '<span class="badge warn">Modello non affidabile</span>'
    : `<div class="warnbox"><span><b>Modello non affidabile.</b> Squadre di campionati diversi (${txt}): ${/\.low$|^unk$/.test(lh + ' ' + la) ? 'almeno una gioca in una categoria che l\'app non segue, quindi la sua forza è stimata in modo grezzo' : 'ci sono ancora pochi confronti diretti tra i due campionati'}. Probabilità solo indicative: valore (EV) nascosto e niente avvisi Telegram, anche per le prop dei giocatori.${m.oddsX ? ` Quote bookmaker: 1 ${(+m.oddsX[0]).toFixed(2)} · X ${(+m.oddsX[1]).toFixed(2)} · 2 ${(+m.oddsX[2]).toFixed(2)}.` : ''}</span></div>`;
  return compact ? '' : `<p class="note">Campionati diversi (${txt}): la differenza di livello tra i due campionati, stimata dai risultati tra squadre dei due campionati, sposta i gol attesi a favore ${d >= 0 ? 'della squadra di casa' : 'della squadra ospite'} (rapporto tra i gol attesi ×${Math.exp(2 * Math.abs(d)).toFixed(1)} rispetto a due squadre dello stesso livello). Il controllo è in Stato.</p>`;
}
function matchOdds(m) {
  const man = S.manual['soccer|match|' + m.id];
  if (man) return man;
  if (m.odds) {
    const o = m.odds;
    // o1/ox/o2 = quota MEDIANA dei bookmaker (quella su cui si calcola il valore, come per le prop);
    // la migliore resta solo come informazione (best1...), bet365 a parte (k1...)
    const md = i => o[12 + i] || o[i];
    return { o1: md(0), ox: md(1), o2: md(2), book: o[12] ? 'mediana' : o[3], f1: o[4], fx: o[5], f2: o[6], b1: o[7] || o[3], bx: o[8] || o[3], b2: o[9] || o[3],
      ref: o[10], nb: o[11], best1: o[0], bestx: o[1], best2: o[2], k1: o[15] || null, kx: o[16] || null, k2: o[17] || null, med: !!o[12], per: o[18] || null };
  }
  return null;
}
/** Campionati diversi: il totale dei gol e' ancora in verifica -> pareggio, Under e simili senza valore (EV in grigio) */
const LOWTOT = /^(x|u\d+|ng|x\+u25|ng\+u25|1x\+u35|x2\+u35|mg0-2|mg1-2|[12]t(x|ng|u\d+|hu\d+|au\d+)|hu\d+|au\d+)$/i;
const xlBlock = (m, k) => !!(m && m.xl && LOWTOT.test(k));
/** Calcio 1X2: il modello mescolato con il mercato (probabilita' giuste di Pinnacle/mediana, o le tre quote senza margine),
 * peso stimato sulle quote di chiusura e i risultati (S.data.mw.s1x2, da 300 partite). Finche' non e' stimato: 50% e
 * tetto all'EV del 12% (sopra: "da verificare", quasi sempre un errore del modello). */
const X12I = { '1': 0, 'X': 1, '2': 2 };
const is12 = (m, k) => k in X12I && !!m && 'px' in m;
const w12 = () => { const w = (S.data.mw || {}).s1x2; return w == null ? 0.5 : w; };
const cap12 = () => ((S.data.mw || {}).s1x2 == null ? 0.12 : 0.15);
function fair12(m) {
  const o = matchOdds(m);
  if (o && o.f1 && o.fx && o.f2 && !S.manual['soccer|match|' + m.id]) { const t = o.f1 + o.fx + o.f2; return [o.f1 / t, o.fx / t, o.f2 / t]; }
  const q = [o && o.o1, o && o.ox, o && o.o2];
  if (!q.every(x => x > 1)) return null;
  const inv = q.map(x => 1 / x), t = inv[0] + inv[1] + inv[2];
  return inv.map(x => x / t);
}
/** Riga informativa 1X2: quota migliore (solo informazione) e valore alla quota bet365, se c'e' */
function info12(m, k, p) {
  if (!is12(m, k) || S.manual['soccer|match|' + m.id]) return '';
  const o = matchOdds(m);
  if (!o) return '';
  const sf = { '1': '1', 'X': 'x', '2': '2' }[k];
  const best = o['best' + sf], bk = o['b' + sf], med = o['o' + sf];
  let s = '';
  if (o.med && best) s += ` · migliore ${(+best).toFixed(2)}${bk ? ' ' + esc(bk) : ''}`;
  const man = (S.manual['soccer|mk|' + m.id] || {})[k];
  const ln = man ? mineLine(man, med, null, 0, null, S.bookLast) : mineLine(null, null, o.per, X12I[k], x => tmE(m, k, p, x));
  return s + (ln ? '<br>' + ln : '');
}
/** EV di un mercato di squadra: per l'1X2 del calcio con la miscela modello/mercato, per il resto come prima */
/* Basket / NFL / NHL / MLB: vincente, handicap e totali di squadra. Come per l'1X2 del calcio: modello mescolato 50/50
 * con il mercato (le due quote dello stesso mercato senza margine, o la quota con il margine tipico) e tetto all'EV del
 * 12%: sopra e' quasi sempre il modello troppo sicuro (es. sfavorita data vincente con +20%). */
const US_SP = ['nba', 'eul', 'nfl', 'nhl', 'mlb'];
const isUSk = (m, k) => !!m && !('px' in m) && /^(ml[12]|[ha]sp:|[ha]?[ou]:)/.test(k);
function usPartner(k) {
  if (k === 'ml1') return 'ml2';
  if (k === 'ml2') return 'ml1';
  let x = k.match(/^([ha])sp:(.+)$/);
  if (x) return (x[1] === 'h' ? 'asp:' : 'hsp:') + String(-Number(x[2]));
  x = k.match(/^([ha]?)([ou]):(.+)$/);
  return x ? x[1] + (x[2] === 'o' ? 'u' : 'o') + ':' + x[3] : null;
}
function usSport(m) {
  if (m._sp === undefined) m._sp = US_SP.find(sp => gamesList(sp).some(g => g.id === m.id)) || null;
  return m._sp;
}
function usFair(m, k, q) {
  const sp = usSport(m);
  const od = sp ? tmOddsG(sp, m) : {};
  const q2 = od[usPartner(k)];
  if (q2 > 1) { const a = 1 / q, b = 1 / q2; return a / (a + b); }
  return pMkt(q);
}
const US_CAP = 0.12;
/** Peso del modello di squadra USA rispetto al mercato: misurato dal motore (alle chiusure); null = ancora in verifica */
const usW = m => { const sp = usSport(m), w = sp ? ((S.data || {}).mw || {})['tm_' + sp] : null; return w == null ? null : +w; };
const usP = (m, k, p, q) => { const w = usW(m) ?? 0.5; return w * p + (1 - w) * usFair(m, k, q); };
/** Perche' una giocata di squadra USA non e' VALORE (o '' se puo' esserlo) */
function usWhy(m, k, p, q) {
  if (!isUSk(m, k) || !q) return '';
  const w = usW(m);
  if (w == null) return 'modello di squadra in verifica';
  if (w < MIN_W) return 'il modello non batte il mercato';
  return tmE(m, k, p, q) > US_CAP ? 'da verificare: troppo lontano dal mercato' : '';
}
function tmE(m, k, p, q) {
  if (!q) return null;
  if (isUSk(m, k)) return usP(m, k, p, q) * q - 1;
  if (!is12(m, k)) return ev(p, q);
  const f = fair12(m);
  if (!f) return ev(p, q);
  const w = w12();
  return (w * p + (1 - w) * f[X12I[k]]) * q - 1;
}
/** 1X2 da verificare: EV oltre il tetto, oppure peso del modello sotto il 15% (il mercato sa gia' tutto) */
/** 1X2 in verifica: il peso del modello rispetto al mercato non e' ancora misurato (servono 300 partite chiuse) */
const ver12 = () => (S.data.mw || {}).s1x2 == null;
const why12 = () => { const x = (S.data.bt || {}).x12; return `1X2 in verifica${x && x.n ? ` (${x.n}/300 partite)` : ''}`; };
const soccerOther = (m, k) => !!m && 'px' in m && !(k in X12I); // calcio: Over/Under, Gol/No gol, ... (mai misurati)
const chk12 = (m, k, q, p) => (soccerOther(m, k) && !!q) || (is12(m, k) && !!q && (ver12() || tmE(m, k, p, q) > cap12() || w12() < MIN_W)) || (isUSk(m, k) && !!usWhy(m, k, p, q));
const tmVal = (m, k, p, q) => !!q && !xlBlock(m, k) && !chk12(m, k, q, p) && tmE(m, k, p, q) > 0 && playable(p, q);
function matchValue(m) {
  if (m.unrel) return { best: null, side: null }; // stima non affidabile: nessun valore, nemmeno con quote scritte a mano
  if (m.mk) {
    const od = tmOdds(m);
    const out = { best: null, side: null };
    for (const [k, g, l, p] of m.mk) {
      const q = od[k];
      if (!q || !playable(p, q) || xlBlock(m, k) || chk12(m, k, q, p)) continue;
      const e = tmE(m, k, p, q);
      if (out.best === null || e > out.best) Object.assign(out, { best: e, side: l });
    }
    return out;
  }
  const o = matchOdds(m);
  const out = { best: null, side: null };
  if (!o || m.p1 == null) return out;
  for (const [side, p, q] of [['1', m.p1, o.o1], ['X', m.px, o.ox], ['2', m.p2, o.o2]]) {
    if (!q || !playable(p, q) || xlBlock(m, side) || chk12(m, side, q, p)) continue;
    const e = tmE(m, side, p, q);
    if (out.best === null || e > out.best) Object.assign(out, { best: e, side });
  }
  return out;
}
/** Riga compatta di una partita: orario (o live) · squadre · quote con la probabilita' del modello sotto.
    La casella con valore e' evidenziata; il dettaglio (gol attesi, altri mercati) e' nella pagina della partita. */
function gameRow(o) {
  const L = S.live[o.id];
  const live = L && L.st === 'in';
  return `<a class="grow ${live ? 'is-live' : ''} ${o.badge ? 'has-val' : ''}" href="${o.href}">
    <div class="gk">${live ? `<b class="lv">${esc(L.ten ? 'LIVE' : (L.clock || 'LIVE'))}</b><span>${L.ten ? esc(L.sc || '') : esc(L.hs) + '–' + esc(L.as)}</span>`
      : `<b>${esc((fmtTime(o.t).match(/\d\d:\d\d$/) || [''])[0])}</b>${o.top ? `<span>${esc(o.top)}</span>` : ''}`}${o.badge ? `<span class="vb">${esc(o.badge)}</span>` : ''}${o.warn ? `<span class="vb vw">⚠ ${esc(o.warn)}</span>` : ''}</div>
    <div class="gt">${o.teams.map((n, i) => `<div class="team">${teamBadge(n, (o.logos || [])[i])}<span class="tn"><span class="nm">${esc(n)}</span>${formDotsR((o.forms || [])[i])}</span></div>`).join('')}</div>
    ${o.id && !live ? `<button class="pinb ${pinned()[o.id] ? 'on' : ''}" data-act="pinG" data-v="${esc(o.id)}" data-t="${esc(o.t)}" aria-label="Scegli la partita" onclick="event.preventDefault();event.stopPropagation()">📌</button>` : ''}
    <div class="go">${o.cells.map(c => { const val = c.v !== undefined ? c.v : c.q && !c.blk && isValue(c.p, c.q); return `<span class="oc ${val ? 'val' : ''}">${c.lab ? `<i>${c.lab}</i>` : ''}<b>${c.q ? c.q.toFixed(2) : pct(c.p)}${moveArrow(c.q, c.o)}</b><small>${c.q ? pct(c.p) : 'modello'}</small></span>`; }).join('')}</div>
</a>`;
}
/** Forma recente come su bet365: pallini verdi (vittoria), grigi (pareggio), rossi (sconfitta); l'ultima partita a destra, sottolineata */
/** Freccia del movimento della quota rispetto alla prima vista: ▼ scesa (ci puntano), ▲ salita */
/** Linea mossa da quando l'app l'ha vista la prima volta (p.oo[m] = [linea, quota Over]) */
function lineMove(p, m, e) {
  const o0 = (p.oo || {})[m];
  if (!o0 || o0[0] == null || !e.src || e.src === 'manuale') return '';
  const L0 = Number(o0[0]), L = Number(e.line);
  if (!isFinite(L0) || !isFinite(L) || L0 === L) return '';
  return `<span class="lmv ${L > L0 ? 'up' : 'dn'}" title="Prima linea vista ${L0}">${L > L0 ? '▲' : '▼'}<small>da ${L0}</small></span>`;
}
/** Voto matchup A-F (basket): difesa avversaria contro il ruolo (DvP), ritmo della partita e punti attesi della
    squadra (dalle quote). Punteggio = scostamento % dalla media: A >= +7%, B >= +3%, C tra -3% e +3%, D fino a -7%, F sotto. */
const MX_W = { pts: 0.5, reb: 0.4, ast: 0.6, fg3m: 0.6, blk: 0.3, stl: 0.4 };
function mxGrade(sport, p, m) {
  if (!isB(sport)) return null;
  const mm = ({ q1p: 'pts', q1r: 'reb', q1a: 'ast', dd: 'pts', tdd: 'pts' })[m] || m;
  const comps = (mkInfo('nba', mm) || [])[2];
  if (!comps || !comps.length) return null;
  const X = p.mx || {};
  const parts = [];
  let sc = 0, nd = 0;
  for (const c of comps) {
    const dv = dvpRank(sport, p.o, c, p.pos);
    if (!dv) continue;
    let t = dv.f - 1;
    parts.push([`Difesa ${p.o} contro ${dv.by ? POS_LBL[dv.by] : 'tutti'} · ${mkLabel('nba', c).toLowerCase()}`, `${dv.r}° su ${dv.n} (${sgn(dv.f - 1, 0)})`]);
    if (c === 'pts' && X.pt && X.pa) t += 0.5 * (X.pt / X.pa - 1);
    else if (X.pace) t += (MX_W[c] || 0.5) * (X.pace - 1);
    sc += t; nd++;
  }
  if (!nd) return null;
  sc /= nd;
  if (X.pace) parts.push(['Ritmo partita (totale del bookmaker vs medie delle due squadre)', sgn(X.pace - 1, 0)]);
  if (X.pt && X.pa) parts.push([`Punti attesi ${p.t}`, `${X.pt.toFixed(0)} (media ${X.pa.toFixed(0)})`]);
  const g = sc >= 0.07 ? 'A' : sc >= 0.03 ? 'B' : sc > -0.03 ? 'C' : sc > -0.07 ? 'D' : 'F';
  return { g, s: sc, parts };
}
const mxBadge = x => x ? `<span class="mxg mx${x.g}">${x.g}</span>` : '';
function moveArrow(q, open) {
  if (!q || !open) return '';
  const r = q / open;
  if (r <= 0.95) return `<span class="mv dn" title="Apertura ${(+open).toFixed(2)}">▼</span>`;
  if (r >= 1.05) return `<span class="mv up" title="Apertura ${(+open).toFixed(2)}">▲</span>`;
  return '';
}
function formDotsR(f) {
  if (!f) return '';
  return `<span class="fdots" title="Ultime partite (la piu' recente a destra)">${[...String(f)].map((r, i, a) => `<i class="${r === 'W' ? 'w' : r === 'L' ? 'l' : 'd'}${i === a.length - 1 ? ' last' : ''}"></i>`).join('')}</span>`;
}
/** Il mercato di squadra con piu' valore di una partita: { k, lab, p, q, e } o null */
function bestTm(sp, g) {
  if (!g.mk) return null;
  const od = tmOddsG(sp, g);
  let best = null;
  for (const [k, grp, lab, p] of g.mk) {
    const q = od[k];
    if (!tmVal(g, k, p, q)) continue;
    const e = tmE(g, k, p, q);
    if (!best || e > best.e) best = { k, lab, p, q, e };
  }
  return best;
}
// ------------------------------------------------------------------ HOME: "Oggi"
/** Le giocate con valore delle partite di oggi (fino alle 8 di domani), squadre e giocatori, le migliori prima */
function todayPicks() {
  const [t0, t1] = dgWindow();
  const inWin = t => { const x = new Date(t).getTime(); return x > t0 - 15 * 60000 && x <= t1; };
  const out = [];
  const leagues = S.data.leagues || {};
  for (const sp of ['soccer', 'nba', 'eul', 'nfl', 'mlb']) {
    if (offFocus(sp)) continue;
    for (const g of gamesList(sp)) {
      if (!inWin(g.t) || (S.live[g.id] && S.live[g.id].st === 'in')) continue;
      const b = bestTm(sp, g);
      if (!b) continue;
      out.push({ sel: { sport: sp, g: g.id, pid: null, m: 'tm', side: b.k, line: null, odds: b.q, p: b.p, push: 0, label: b.lab, ctx: sp === 'soccer' ? `${g.h} – ${g.a}` : `${g.an} @ ${g.hn}` },
        g: g.id, e: b.e, q: b.q, p: b.p, pick: b.lab, t: g.t, title: sp === 'soccer' ? `${g.h} – ${g.a}` : `${g.an} @ ${g.hn}`,
        ctx: (sp === 'soccer' ? (leagues[g.lg] || 'Calcio') : SPORT_LABEL[sp]), href: sp === 'soccer' ? `#/partita/${esc(g.id)}` : `#/gara/${sp}/${esc(g.id)}` });
    }
  }
  for (const sp of PROP_SPORTS) {
    const gT = {};
    for (const g of gamesList(sp)) gT[g.id] = g.t;
    for (const p of players(sp)) {
      if (!p.odds || !inWin(gT[p.g]) || (p.st && /out|assente|dubbio|questionable|doubtful/i.test(p.st))) continue;
      for (const m of Object.keys(p.odds)) {
        if (!p.mk || !p.mk[m]) continue;
        const e = evaluate(sp, p, m);
        if (!(e.ev !== null && e.ev > 0 && e.ok)) continue;
        if (!realMk(sp, p, m, e.line)) continue;
        out.push({ sel: { sport: sp, g: p.g, pid: p.id, m, side: e.side, line: e.line, odds: e.odds, p: e.p, push: e.push || 0, label: `${p.n} ${e.side === 'under' ? 'Under' : 'Over'} ${e.line} ${mkLabel(sp, m).toLowerCase()}`, ctx: `${SPORT_LABEL[sp]} · ${p.t} vs ${p.o}` },
          g: p.g, e: e.ev, q: e.odds, p: e.p, pick: `${e.side === 'under' ? 'Under' : 'Over'} ${e.line} ${mkLabel(sp, m)}`, t: gT[p.g], title: p.n,
          ctx: `${sp === 'soccer' ? ((leagues[p.lg]) || 'Calcio') : SPORT_LABEL[sp]} · ${p.t} vs ${p.o}`, href: `#/g/${sp}/${esc(p.id)}/${esc(p.g)}?m=${m}`, ph: { sp, p } });
      }
    }
  }
  // le piu' belle: al massimo 2 per partita, e una sola per giocatore
  out.sort((a, b) => b.e - a.e);
  const perG = {}, seenP = new Set();
  return out.filter(x => {
    const pk = x.title + '|' + x.g;
    if (x.e > 0.15) return false; // valore troppo alto = quasi sempre un dato che manca (infortunio, linea sbagliata)
    if ((perG[x.g] || 0) >= 2 || (x.ph && seenP.has(pk))) return false;
    perG[x.g] = (perG[x.g] || 0) + 1; seenP.add(pk); return true;
  });
}
/** Multipla automatica: dalle giocate con valore di oggi, una per partita, le piu' probabili fino alla quota scelta */
function autoMulti(picks, target) {
  const pool = picks.filter(x => x.sel && x.q >= 1.25 && x.p >= 0.5).slice().sort((a, b) => b.p - a.p);
  const used = new Set(), legs = [];
  let q = 1;
  const maxLegs = Math.min(10, Math.max(6, Math.ceil(Math.log(target) / Math.log(1.6)) + 2));
  for (const x of pool) {
    if (used.has(x.g)) continue;
    // ultima giocata: se sfora troppo la quota scelta, meglio una con quota piu' bassa (piu' probabile)
    if (q * x.q > target * 1.35 && q * 1.25 < target) {
      const alt = pool.find(y => !used.has(y.g) && y !== x && q * y.q >= target * 0.95 && q * y.q <= target * 1.35);
      if (alt) { legs.push(alt); used.add(alt.g); q *= alt.q; break; }
    }
    legs.push(x); used.add(x.g); q *= x.q;
    if (q >= target * 0.97 || legs.length >= maxLegs) break;
  }
  return q >= target * 0.9 && legs.length >= 2 ? { legs, q, p: legs.reduce((a, x) => a * x.p, 1) } : null;
}
function autoMultiCard(picks) {
  const T = S.multiT || 3;
  const M = autoMulti(picks, T);
  S.autoMulti = M;
  return `<div class="row between" style="margin-top:6px"><h2>🎯 Multipla automatica</h2></div>
    <div class="card" style="gap:8px"><div class="frow"><span class="small muted">Quota</span>${[2, 3, 5, 8].map(t => `<button class="chip ${T === t ? 'on' : ''}" data-act="multiT" data-v="${t}">~${t.toFixed(2)}</button>`).join('')}
      <input class="inp mtq ${[2, 3, 5, 8].includes(T) ? '' : 'on'}" data-act="multiTc" inputmode="decimal" placeholder="altra" value="${[2, 3, 5, 8].includes(T) ? '' : T}" aria-label="Quota a scelta"></div>
    ${M ? `${M.legs.map(x => `<a class="row between" href="${x.href}" style="gap:8px;padding:6px 0;border-top:1px solid var(--line)"><span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(x.title)}</b> · <span style="color:var(--accent)">${esc(x.pick)}</span></span><span class="mono small b">${x.q.toFixed(2)}</span></a>`).join('')}
      <div class="row between"><span class="small">Quota totale <b class="mono">${M.q.toFixed(2)}</b> · probabilità <b>${pct(M.p)}</b></span></div>
      <p class="note" style="margin:0">Una giocata per partita (niente esiti collegati), le più probabili tra quelle con valore.</p>`
      : '<p class="note" style="margin:0">Non ci sono abbastanza giocate con valore oggi per arrivare a questa quota.</p>'}</div>`;
}
/* ---------- Calcio: statistiche di squadra partita per partita (grafico come per i giocatori) ----------
 * T.gl = [data, avversaria, casa, gol fatti, gol subiti, tiri, in porta, angoli, cartellini, falli,
 *         tiri subiti, in porta subiti, angoli subiti, cartellini subiti, falli subiti, campionato, id avversaria] */
const TM_STATS = [['gf', 'Gol fatti', 3], ['ga', 'Gol subiti', 4], ['tg', 'Gol totali', [3, 4]], ['sh', 'Tiri', 5], ['sot', 'Tiri in porta', 6],
  ['co', 'Angoli', 7], ['cot', 'Angoli totali', [7, 12]], ['ca', 'Cartellini', 8], ['cat', 'Cartellini totali', [8, 13]], ['fo', 'Falli', 9],
  ['sha', 'Tiri subiti', 10], ['sota', 'In porta subiti', 11], ['coa', 'Angoli subiti', 12]];
const tsVal = (r, k) => { const d = TM_STATS.find(x => x[0] === k); if (!d) return null; const ix = d[2]; if (Array.isArray(ix)) { const a = r[ix[0]], b = r[ix[1]]; return a == null || b == null ? null : a + b; } return r[ix]; };
const socSeason = () => { const d = new Date(); return (d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1) + '-07-01'; };
/** Prossima partita della squadra (per H2H e per il confronto con l'avversaria) */
function nextOpp(tid) {
  const m = gamesList('soccer').slice().sort((a, b) => a.t.localeCompare(b.t)).find(g => String(g.hi) === String(tid) || String(g.ai) === String(tid));
  if (!m) return null;
  const home = String(m.hi) === String(tid);
  return { m, home, oid: String(home ? m.ai : m.hi), on: home ? m.a : m.h };
}
function teamStatsCard(tid, T) {
  const gl = T.gl || [];
  if (!gl.length) return '';
  const k = S.tmStat || 'sot', win = S.tmWin || 'l10', ha = S.tmHA || '';
  const nx = nextOpp(tid);
  let rows = gl.filter(r => tsVal(r, k) != null);
  if (ha) rows = rows.filter(r => r[2] === (ha === 'casa' ? 1 : 0));
  if (win === 'sea') rows = rows.filter(r => r[0] >= socSeason());
  else if (win === 'h2h') rows = nx ? rows.filter(r => String(r[16]) === nx.oid) : [];
  else rows = rows.slice(0, win === 'l5' ? 5 : win === 'l20' ? 20 : 10);
  const vals = rows.map(r => tsVal(r, k));
  const sorted = vals.slice().sort((a, b) => a - b);
  const med = sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : 0;
  const line = S.tmLine != null && S.tmLineK === k ? S.tmLine : Math.floor(med) + 0.5;
  const lab = (TM_STATS.find(x => x[0] === k) || [])[1];
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const over = vals.filter(v => v > line).length;
  // grafico: dalla piu' vecchia alla piu' recente
  const chart = rows.slice(0, 20).slice().reverse();
  const mx = Math.max(line * 1.3, ...chart.map(r => tsVal(r, k)), 1), H = 150;
  const bars = chart.length ? `<div class="tbars" style="height:${H + 24}px"><div class="tline" style="bottom:${(line / mx * H + 20).toFixed(0)}px"><span>${line}</span></div>
    ${chart.map(r => { const v = tsVal(r, k); return `<div class="tcol"><div class="tbar ${v > line ? 'up' : 'dn'}" style="height:${Math.max(14, v / mx * H).toFixed(0)}px"><b>${v}</b></div><i>${r[2] ? 'vs' : '@'} ${esc(shortTeam(r[1]))}</i></div>`; }).join('')}</div>` : '<p class="note">Nessuna partita per questo filtro.</p>';
  // l'avversaria della prossima partita: quanto concede in questa statistica (media delle sue ultime 10)
  let oppTxt = '';
  if (nx) {
    const OT = ((S.data.teams || {}).soccer || {})[nx.oid];
    const mirror = { gf: 'ga', ga: 'gf', sh: 'sha', sot: 'sota', co: 'coa', sha: 'sh', sota: 'sot', coa: 'co' }[k];
    if (OT && OT.gl && mirror) {
      const ov = OT.gl.slice(0, 10).map(r => tsVal(r, mirror)).filter(v => v != null);
      if (ov.length >= 4) oppTxt = `<div class="small muted">${esc(nx.on)} ${['ga', 'sha', 'sota', 'coa'].includes(k) ? 'fa' : 'concede'} in media <b style="color:var(--text)">${(ov.reduce((a, b) => a + b, 0) / ov.length).toFixed(1)}</b> (${esc(lab.toLowerCase())}, ultime ${ov.length})</div>`;
    }
  }
  const chip = (act, v, cur, l) => `<button class="chip ${cur === v ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`;
  const tbl = rows.slice(0, 12).map(r => `<tr><td>${esc(fmtDate(r[0]))} ${r[2] ? 'vs' : '@'} ${esc(shortTeam(r[1]))}</td><td>${r[3]}-${r[4]}</td><td>${r[5] ?? '—'}</td><td>${r[6] ?? '—'}</td><td>${r[7] ?? '—'}</td><td>${r[8] ?? '—'}</td></tr>`).join('');
  return `<div class="card" style="gap:10px"><div class="row between"><b>📊 Statistiche partita per partita</b></div>
    <div class="chips" style="flex-wrap:wrap">${TM_STATS.map(([kk, l]) => chip('tmStat', kk, k, l)).join('')}</div>
    <div class="chips" style="flex-wrap:wrap">${chip('tmWin', 'l5', win, 'Ultime 5')}${chip('tmWin', 'l10', win, 'Ultime 10')}${chip('tmWin', 'l20', win, 'Ultime 20')}${chip('tmWin', 'sea', win, 'Stagione')}${nx ? chip('tmWin', 'h2h', win, 'H2H vs ' + esc(shortTeam(nx.on))) : ''}</div>
    <div class="chips">${chip('tmHA', '', ha, 'Tutte')}${chip('tmHA', 'casa', ha, 'In casa')}${chip('tmHA', 'fuori', ha, 'Fuori')}
      <span class="row" style="gap:6px;margin-left:auto;align-items:center"><button class="chip" data-act="tmLine" data-v="-1">−</button><span class="mono small">linea ${line}</span><button class="chip" data-act="tmLine" data-v="1">+</button></span></div>
    ${bars}
    <div class="kv4t"><div><span>Media</span><b>${avg == null ? '—' : avg.toFixed(1)}</b></div><div><span>Over ${line}</span><b>${over}/${vals.length}</b></div>
      <div><span>Mediana</span><b>${vals.length ? med : '—'}</b></div><div><span>Partite</span><b>${vals.length}</b></div></div>
    ${oppTxt}
    ${tbl ? `<table class="ttab"><tr><th>Partita</th><th>Ris.</th><th>Tiri</th><th>Porta</th><th>Ang.</th><th>Cart.</th></tr>${tbl}</table>` : ''}
    <p class="note" style="margin:0">Tiri, tiri in porta, cartellini e falli sono la somma dei tabellini dei giocatori; angoli e cartellini quando ci sono dal referto della partita. La linea parte dalla mediana delle partite scelte: cambiala con − e +.</p></div>`;
}
/** Pagina partita (calcio): medie delle ultime 10 delle due squadre a confronto; tocca per il grafico della squadra */
function teamCmp(m) {
  const TS = (S.data.teams || {}).soccer || {};
  const A = TS[String(m.hi)], B = TS[String(m.ai)];
  if (!A || !B || !(A.gl || []).length || !(B.gl || []).length) return '';
  const av = (T, k) => { const v = T.gl.slice(0, 10).map(r => tsVal(r, k)).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const f = x => x == null ? '—' : x.toFixed(1);
  const ks = [['gf', 'Gol fatti'], ['ga', 'Gol subiti'], ['sh', 'Tiri'], ['sot', 'Tiri in porta'], ['co', 'Angoli'], ['ca', 'Cartellini'], ['fo', 'Falli']];
  return `<div class="card" style="gap:4px"><div class="row between"><b>📊 Statistiche squadre</b><span class="small muted">media ultime 10</span></div>
    <table class="ttab"><tr><th></th><th>${esc(shortTeam(m.h))}</th><th>${esc(shortTeam(m.a))}</th><th>Totale</th></tr>
    ${ks.map(([k, l]) => { const a = av(A, k), b = av(B, k); return `<tr><td>${l}</td><td><b>${f(a)}</b></td><td><b>${f(b)}</b></td><td class="muted">${a != null && b != null && !['ga'].includes(k) ? (a + b).toFixed(1) : ''}</td></tr>`; }).join('')}</table>
    <div class="row" style="gap:8px;margin-top:6px"><a class="btn ghost small" style="flex:1" href="#/squadra/soccer/${esc(m.hi)}">Grafici ${esc(shortTeam(m.h))} ›</a><a class="btn ghost small" style="flex:1" href="#/squadra/soccer/${esc(m.ai)}">Grafici ${esc(shortTeam(m.a))} ›</a></div></div>`;
}
const shortTeam = n => { const w = String(n || '').replace(/^(FC|AC|AS|SS|SSC|US|ACF|Real|Atletico|Club)\s+/i, ''); return w.length > 11 ? w.slice(0, 10) + '.' : w; };
/** Pagina squadra: medie in casa e in trasferta (ultime 10) e ultime partite */
function viewTeam(sport, tid) {
  const T = ((S.data.teams || {})[sport] || {})[tid];
  if (!T) return header('Squadra', SPORT_LABEL[sport] || '', 'javascript:history.back()') + '</header><main><div class="empty">Statistiche non disponibili per questa squadra.</div></main>';
  const soc = sport === 'soccer';
  const lg = soc ? teamLogo('soccer', tid) : '';
  const f = x => x == null ? '—' : (+x).toFixed(soc ? 2 : 1);
  const blk = (lab, d) => !d ? '' : `<div class="card" style="gap:8px"><div class="row between"><b>${lab}</b><span class="small muted">ultime ${d.n} · ${d.w}V ${soc ? d.d + 'N ' : ''}${d.n - d.w - d.d}P</span></div>
    <div class="grid3"><div class="kv"><span>${soc ? 'Gol fatti' : 'Punti fatti'}</span><span>${f(d.gf)}</span></div><div class="kv"><span>${soc ? 'Gol subiti' : 'Punti subiti'}</span><span>${f(d.ga)}</span></div>
      ${soc ? `<div class="kv"><span>Over 2.5</span><span>${d.o25}/${d.n}</span></div><div class="kv"><span>Goal</span><span>${d.gg}/${d.n}</span></div>
      <div class="kv"><span>Angoli fatti / subiti</span><span>${f(d.cf)} / ${f(d.ca)}</span></div><div class="kv"><span>Cartellini fatti / subiti</span><span>${f(d.kf)} / ${f(d.ka)}</span></div>` : `<div class="kv"><span>Totale medio</span><span>${d.gf != null && d.ga != null ? (d.gf + d.ga).toFixed(1) : '—'}</span></div>`}</div></div>`;
  const last = (T.last || []).map(([d, o, h, gf, ga]) => { const r = gf > ga ? 'w' : gf < ga ? 'l' : 'd'; return `<div class="row between" style="padding:7px 0;border-top:1px solid var(--line);gap:8px">
    <span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span class="muted">${esc(fmtDate(d))}</span> · ${h ? 'vs' : '@'} ${esc(o)}</span>
    <span class="row" style="gap:8px"><b class="mono">${gf}–${ga}</b><span class="fdots"><i class="${r}"></i></span></span></div>`; }).join('');
  return header(T.n, SPORT_LABEL[sport] || '', 'javascript:history.back()', '', 'slim') + `</header><main>
    <div class="card mhero" style="grid-template-columns:1fr"><div class="mh-t"><span class="mh-logo">${teamBadge(T.n, lg)}</span><b style="font-size:17px">${esc(T.n)}</b></div></div>
    ${soc ? teamStatsCard(tid, T) : ''}
    ${blk('🏠 In casa', T.home)}${blk('✈️ In trasferta', T.away)}
    ${last ? `<div class="card" style="gap:0"><div class="kicker" style="padding-bottom:4px">Ultime partite</div>${last}</div>` : ''}${updatedLine()}</main>`;
}
function viewHome() {
  ensureHist();
  const picks = todayPicks();
  const top = picks.slice(0, S.homeMore ? 15 : 5);
  // partite in corso
  let live = '';
  for (const sp of ['soccer', 'nba', 'eul', 'nfl', 'mlb']) for (const g of gamesList(sp)) {
    if (!(S.live[g.id] && S.live[g.id].st === 'in')) continue;
    live += sp === 'soccer' ? matchRow(g, (S.data.leagues || {})[g.lg] || g.lg) : usRow(sp, g, SPORT_LABEL[sp]);
  }
  const D = buildDaily();
  const ch = (D.picks || []).slice(0, 3);
  const R = recapPicks();
  const done = R.filter(x => x.out === 'won' || x.out === 'lost');
  const won = done.filter(x => x.out === 'won').length;
  const pl = done.reduce((a, x) => a + (x.out === 'won' ? x.q - 1 : -1), 0);
  const sec = (t, extra) => `<div class="row between" style="margin-top:6px"><h2>${t}</h2>${extra || ''}</div>`;
  const pickRow = x => `<a class="prow" href="${x.href}">
      ${x.ph ? headshot(x.ph.sp, x.ph.p, 40) : `<span class="prow-ic">${x.pick.length <= 3 ? esc(x.pick) : SPORT_IC[(x.sel || {}).sport] || '⚽'}</span>`}
      <span class="prow-tx"><span class="tiny muted">${esc(x.ctx)} · ${esc((fmtTime(x.t).match(/\d\d:\d\d$/) || [''])[0])}</span>
        <span class="b">${esc(x.title)}</span><span class="small" style="color:var(--accent);font-weight:700">${esc(x.pick)}</span></span>
      <span class="prow-q"><b class="mono">${x.q.toFixed(2)}</b><small>${pct(x.p)}</small><span class="badge val">${sgn(x.e)}</span></span></a>`;
  const d = new Date();
  return header('Oggi', d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }), null,
    `<div class="row"><a class="iconbtn" href="#/stato" aria-label="Stato dati"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6M12 7.5h.01"></path></svg></a>${searchBtn()}</div>`) + `</header>
    <main>${staleBanner()}
      ${sec('🔥 Migliori giocate di oggi', picks.length ? `<span class="small muted">${picks.length} con valore</span>` : '')}
      ${top.length ? top.map(pickRow).join('') + (picks.length > 5 ? `<button class="btn ghost small" data-act="homeMore">${S.homeMore ? 'Mostra meno' : 'Mostra altre ' + Math.min(10, picks.length - 5)}</button>` : '')
        : `<div class="empty">Nessuna giocata con valore per oggi con lo stile «${ST().label}». ${esc(noValueWhy())}</div>`}
      ${(() => { const O = occasions(); return O.length ? sec('💡 Occasioni di stasera', '<a class="small acc" href="#/chicche" data-act="chTab" data-v="occ">Tutte ›</a>') + O.slice(0, 4).map(occCard).join('') : ''; })()}
      ${autoMultiCard(picks)}
      ${live ? sec('<span style="color:var(--live)">●</span> In corso') + live : ''}
      ${ch.length ? sec('⭐ Chicche del giorno', '<a class="small acc" href="#/chicche">Tutte ›</a>') + ch.map(c => `<a class="prow" href="${c.href}"><span class="prow-ic">★</span>
        <span class="prow-tx"><span class="tiny muted">${esc(c.ctx)}</span><span class="b">${esc(c.title)}</span><span class="small" style="color:var(--accent);font-weight:700">${esc(c.pick)}</span></span>
        <span class="prow-q"><b class="mono">${pct(c.p)}</b><small>${c.qm ? 'da ' + c.qm.toFixed(2) : ''}</small></span></a>`).join('') : ''}
      ${R.length ? sec('Ieri', '<a class="small acc" href="#/chicche" data-act="chTab" data-v="ieri">Dettaglio ›</a>') + `<div class="card" style="gap:4px"><div class="grid3">
        <div class="kv"><span>Giocate chiuse</span><span>${done.length}</span></div>
        <div class="kv"><span>Vinte</span><span style="color:var(--good)">${won}</span></div>
        <div class="kv"><span>Bilancio (1 €)</span><span style="color:${pl >= 0 ? 'var(--good)' : 'var(--bad2)'}">${pl >= 0 ? '+' : ''}${pl.toFixed(2)} €</span></div></div></div>` : ''}
      <a class="btn ghost" href="#/partite">Tutte le partite ›</a>
      ${updatedLine()}</main>`;
}
function usRow(sp, g, top) {
  const ps = players(sp).filter(p => p.g === g.id);
  const vals = ps.flatMap(p => mkList(sp, p).map(m => evaluate(sp, p, m[0]))).filter(e => e.ev !== null && e.ev > 0 && e.ok);
  const d = g.mk ? Object.fromEntries(g.mk.map(x => [x[0], x[3]])) : null;
  const tv = tmValue(sp, g);
  const od = tmOddsG(sp, g);
  return gameRow({ href: `#/gara/${sp}/${esc(g.id)}`, t: g.t, id: g.id, live: g.live, top: top || '',
    ...(sp === 'eul' // Eurolega: all'europea, prima la squadra di casa
      ? { teams: [g.hn, g.an], forms: [g.fh, g.fa], logos: [teamLogo(sp, null, g.h), teamLogo(sp, null, g.a)], cells: d ? [['1', d.ml1, od.ml1], ['2', d.ml2, od.ml2]].map(([k, p, q]) => ({ lab: '', p, q })) : [] }
      : { teams: [g.an, g.hn], forms: [g.fa, g.fh], logos: [teamLogo(sp, null, g.a), teamLogo(sp, null, g.h)], cells: d ? [['2', d.ml2, od.ml2], ['1', d.ml1, od.ml1]].map(([k, p, q]) => ({ lab: '', p, q })) : [] }),
    badge: tv.best !== null && tv.best > 0 ? sgn(tv.best) : vals.length ? `${vals.length} prop` : '' });
}
function lgPanel() {
  const leagues = S.data.leagues || {};
  const raw = {};
  for (const m of rawGames('soccer')) if (!isOver('soccer', m)) raw[m.lg] = (raw[m.lg] || 0) + 1;
  const sel = new Set(S.myLg || []);
  return `<div class="fpanel"><span class="small muted">Scegli i campionati da vedere (in tutta l'app, solo su questo telefono). Nessuno scelto = tutti.</span>
    <div class="mates">${Object.keys(leagues).map(k => `<button class="chip ${sel.has(k) ? 'on' : ''}" data-act="lgToggle" data-v="${esc(k)}">${lgFlag(k)} ${esc(leagues[k])}${raw[k] ? `<small class="muted" style="margin-left:5px">${raw[k]}</small>` : ''}</button>`).join('')}</div>
    <div class="row" style="gap:8px"><button class="btn ghost small" style="flex:1" data-act="lgAll" data-v="">Tutti</button><button class="btn ghost small" style="flex:1" data-act="lgAll" data-v="top">Solo i principali</button><button class="btn small" style="flex:1" data-act="lgPanel">Fatto</button></div></div>`;
}
/** Intestazione grande della partita: stemmi, nomi, forma; al centro orario o punteggio live */
/** Andamento delle quote 1X2 da quando sono uscite (una linea per esito) */
function oddsChart(m) {
  const H = m.oh;
  if (!H || H.length < 2) return '';
  const W = 320, Ht = 110, pad = 6;
  const vals = H.flatMap(r => r.slice(1));
  const lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(0.05, hi - lo);
  const x = i => pad + i * (W - 2 * pad - 60) / (H.length - 1);
  const y = v => pad + (hi - v) / span * (Ht - 2 * pad);
  const cols = ['var(--model)', 'var(--muted)', 'var(--book)'];
  const lines = [0, 1, 2].map(j => `<polyline fill="none" stroke="${cols[j]}" stroke-width="2" stroke-linejoin="round" points="${H.map((r, i) => x(i).toFixed(1) + ',' + y(r[j + 1]).toFixed(1)).join(' ')}"/>
    <text x="${W - 56}" y="${(y(H[H.length - 1][j + 1]) + 4).toFixed(1)}" fill="${cols[j]}" font-size="11" font-weight="700" font-family="JetBrains Mono,monospace">${['1', 'X', '2'][j]} ${H[H.length - 1][j + 1].toFixed(2)}</text>`).join('');
  const t0 = H[0][0], t1 = H[H.length - 1][0];
  const lab = t => t.slice(3, 5) + '/' + t.slice(0, 2) + ' ' + t.slice(6);
  return `<div class="card" style="gap:6px"><div class="row between"><span class="kicker">Andamento quote 1X2</span><span class="tiny muted">${H.length} variazioni</span></div>
    <svg viewBox="0 0 ${W} ${Ht}" width="100%" height="${Ht}" role="img" aria-label="Andamento delle quote">${lines}</svg>
    <div class="row between tiny muted"><span>${esc(lab(t0))}</span><span>${esc(lab(t1))} (UTC)</span></div></div>`;
}
function matchHero(sport, m) {
  const L = S.live[m.id];
  const soc = sport === 'soccer';
  const H = soc ? { n: m.h, lg: teamLogo('soccer', m.hi), f: m.fh } : { n: m.hn, lg: teamLogo(sport, null, m.h), f: m.fh };
  const A = soc ? { n: m.a, lg: teamLogo('soccer', m.ai), f: m.fa } : { n: m.an, lg: teamLogo(sport, null, m.a), f: m.fa };
  const eu = soc || sport === 'eul';
  const [left, right] = eu ? [H, A] : [A, H];
  const live = L && (L.st === 'in' || L.st === 'post');
  const sc = live ? (eu ? `${L.hs} – ${L.as}` : `${L.as} – ${L.hs}`) : '';
  const tidOf = t => t === H ? m.hi : m.ai;
  const side = t => `<a class="mh-t" href="#/squadra/${sport}/${esc(tidOf(t) || '')}"><span class="mh-logo">${teamBadge(t.n, t.lg)}</span><b>${esc(t.n)}</b>${formDotsR(t.f)}<span class="tiny muted">Statistiche ›</span></a>`;
  const d = new Date(m.t);
  return `<div class="card mhero">${side(left)}<div class="mh-c">${live ? `<b class="mh-sc">${esc(sc)}</b><span class="${L.st === 'in' ? 'lv' : 'muted'}">${L.st === 'in' ? esc(L.clock || 'LIVE') : 'Finale'}</span>`
    : `<span class="muted small">${esc(fmtTime(m.t).replace(/ ?\d\d:\d\d$/, ''))}</span><b class="mh-sc">${isNaN(d) ? '' : esc((fmtTime(m.t).match(/\d\d:\d\d$/) || [''])[0])}</b>`}</div>${side(right)}</div>`;
}
function matchRow(m, lgName) {
  const o = matchOdds(m);
  const v = matchValue(m);
  return gameRow({ href: `#/partita/${esc(m.id)}`, t: m.t, id: m.id, top: lgName && lgName.length <= 14 ? lgName : (lgName || '').split(' ').map(w => w[0]).join('').slice(0, 4),
    teams: [m.h, m.a], forms: [m.fh, m.fa], logos: m.hi ? [teamLogo('soccer', m.hi), teamLogo('soccer', m.ai)] : [], cells: m.p1 == null ? [] : [['1', m.p1, o && o.o1, 0], ['X', m.px, o && o.ox, 1], ['2', m.p2, o && o.o2, 2]].map(([lab, p, q, i]) => ({ lab, p, q, blk: xlBlock(m, lab), v: tmVal(m, lab, p, q), o: m.oo && !S.manual['soccer|match|' + m.id] ? m.oo[i] : null })),
    badge: v.best !== null && v.best > 0 ? sgn(v.best) : '', warn: m.unrel ? 'non affid.' : '' });
}
function matchCard(m, lgName) {
  const o = matchOdds(m);
  const v = matchValue(m);
  const cells = m.p1 == null ? '<div class="small muted">Storico insufficiente per il modello squadre.</div>' :
    `<div class="grid3">${[['1', m.p1, o && o.o1], ['X', m.px, o && o.ox], ['2', m.p2, o && o.o2]].map(([s, p, q]) => {
      const val = tmVal(m, s, p, q);
      return `<div class="cell ${val ? 'value' : ''}"><div class="row between tiny muted"><span>${s}</span><span>${q ? pct(1 / q) : ''}</span></div>
        <span class="mono b" style="font-size:18px">${q ? q.toFixed(2) : '—'}</span>
        <div class="bar"><div style="width:${(p * 100).toFixed(0)}%;background:${val ? 'var(--accent)' : 'var(--model)'}"></div></div>
        <span class="tiny model b">Modello ${pct(p)}</span></div>`;
    }).join('')}</div>`;
  return `<a class="card" href="#/partita/${esc(m.id)}">
    <div class="row between small muted"><span>${lgName ? esc(lgName) : ''}${!liveTag(m.id) && m.live ? ' · <b style="color:var(--book)">IN CORSO</b>' : ''}</span>${liveTag(m.id)}${xlNote(m, 1)}${v.best !== null ? (v.best > 0 ? `<span class="badge val">VALORE ${sgn(v.best)}</span>` : '<span class="badge no">Nessun valore</span>') : ''}</div>
    <div class="row" style="gap:12px">${kickBox(m.t, m.id)}<div class="teams" style="flex:1;min-width:0">
      <div class="team">${teamBadge(m.h)}<span class="nm">${esc(m.h)}</span></div><div class="team">${teamBadge(m.a)}<span class="nm">${esc(m.a)}</span></div></div>
      ${m.lh ? `<div class="mono small muted" style="text-align:right;line-height:1.9" title="Gol attesi">${m.lh.toFixed(2)}<br>${m.la.toFixed(2)}</div>` : ''}</div>
    ${cells}
    ${m.mk ? (() => { const d = Object.fromEntries(m.mk.map(x => [x[0], x[3]])); return `<div class="small muted">Over 2.5 <b class="model">${pct(d.o25)}</b> · Goal <b class="model">${pct(d.gg)}</b> · 1T over 0.5 <b class="model">${pct(d['1to05'])}</b>${m.mk_c ? ` · angoli ${m.mk_c.toFixed(1)}` : ''}</div>`; })() : ''}
    ${v.best !== null && v.side ? `<div class="small" style="color:var(--text2)">Miglior valore: ${esc(v.side)}</div>` : ''}</a>`;
}

// ------------------------------------------------------------------ vista: partita (calcio)
/** Quote dei mercati di squadra: inserite a mano, oppure 1X2 automatiche */
function tmOdds(m) {
  const man = S.manual['soccer|mk|' + m.id] || {};
  const out = {};
  const o = matchOdds(m);
  Object.assign(out, m.eo || {});
  if (o) { if (o.o1) out['1'] = o.o1; if (o.ox) out['X'] = o.ox; if (o.o2) out['2'] = o.o2; }
  for (const [k, v] of Object.entries(man)) if (v) out[k] = v; else delete out[k];
  return out;
}
const TM_GROUPS = ['Principali', 'Multigol', 'Squadre', 'Combo', '1° tempo', '2° tempo', 'Entrambi i tempi', "Calci d'angolo", 'Cartellini', 'Risultato esatto'];
const tmGroupOf = g => (['Esito finale', 'Gol / No gol', 'Under / Over'].includes(g) ? 'Principali' : g.startsWith('Gol ') ? 'Squadre' : g);
function viewMatch(id) {
  ensureHist(); // storico completo (H2H, U20, stagione) anche negli elenchi
  const m = (S.data.soccer.matches || []).find(x => x.id === id);
  if (!m) return header('Partita', 'Calcio', '#/partite') + '</header><main><div class="empty">Partita non trovata.</div></main>';
  const lg = (S.data.leagues || {})[m.lg] || m.lg;
  const ps = players('soccer').filter(p => p.g === m.id);
  if (!m.mk) {
    return header(`${m.h} – ${m.a}`, `${lg} · ${fmtTime(m.t)}`, '#/partite') + `</header><main>${liveCard('soccer', m)}
      <div class="card"><p class="note">Storico insufficiente per stimare il risultato (squadre con poche partite nell'archivio): restano disponibili le statistiche dei giocatori.</p></div>
      ${h2hCard('soccer', m)}
      <a class="btn ghost" href="#/giocatori?g=${esc(m.id)}">Statistiche giocatori (${ps.length})</a></main>`;
  }
  const odds = tmOdds(m);
  const fsOf = (k, label) => ({ sport: 'soccer', g: m.id, pid: null, m: 'tm', side: k, line: null, label, ctx: `${m.h} – ${m.a}` });
  const rowHtml = ([k, g, label, p]) => {
    const q = odds[k];
    const e = q ? tmE(m, k, p, q) : null;
    if (m.unrel || xlBlock(m, k) || chk12(m, k, q, p)) {
      // partita non affidabile, o pareggio/Under tra campionati diversi: EV in grigio, niente evidenziazione
      return `<div class="mkrow">${favBtn(fsOf(k, label), 'width:30px;height:30px')}
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="b" style="font-size:14px">${esc(label)}</span>
        <span class="tiny muted">${pct(p, 1)} · giusta ${p > 0.001 ? (1 / p).toFixed(2) : '—'}${e !== null ? ` · <b style="color:var(--muted)">EV ${sgn(e)} · ${m.unrel ? 'non affidabile' : xlBlock(m, k) ? 'gol tra campionati in verifica' : soccerOther(m, k) ? 'mercato in verifica: il modello non è ancora misurato qui' : ver12() ? why12() : w12() < MIN_W ? 'il modello non batte il mercato' : 'da verificare: troppo lontano dal mercato'}</b>` : ''}${info12(m, k, p)}</span></div>
      <div class="bar" style="height:8px"><div style="width:${(p * 100).toFixed(0)}%;background:var(--muted)"></div></div>
      <input inputmode="decimal" aria-label="Quota ${esc(label)}" placeholder="quota" data-act="tmOdds" data-id="${esc(m.id)}" data-k="${esc(k)}" value="${q || ''}" class="qin">
      </div>`;
    }
    return `<div class="mkrow">${favBtn(fsOf(k, label), 'width:30px;height:30px')}
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="b" style="font-size:14px">${esc(label)}</span>
        <span class="tiny muted">${pct(p, 1)}${(() => { if (!is12(m, k)) return ''; const f = fair12(m); return f ? ` · con il mercato ${pct(w12() * p + (1 - w12()) * f[X12I[k]], 1)}` : ''; })()} · giusta ${p > 0.001 ? (1 / p).toFixed(2) : '—'}${evTag(p, q, e)}${info12(m, k, p)}${(() => { const ix = ['1', 'X', '2'].indexOf(k); const o0 = ix >= 0 && m.oo ? m.oo[ix] : null; return o0 && q && Math.abs(q / o0 - 1) >= 0.03 ? ` · apertura ${(+o0).toFixed(2)} ${q < o0 ? '▼' : '▲'}` : ''; })()}</span></div>
      <div class="bar" style="height:8px"><div style="width:${(p * 100).toFixed(0)}%;background:${tmVal(m, k, p, q) ? 'var(--accent)' : 'var(--model)'}"></div></div>
      <input inputmode="decimal" aria-label="Quota ${esc(label)}" placeholder="quota" data-act="tmOdds" data-id="${esc(m.id)}" data-k="${esc(k)}" value="${q || ''}" class="qin">
      </div>`;
  };
  // in primo piano solo i mercati principali; tutto il resto in tendine che si aprono a richiesta
  const MAIN = ['1', 'X', '2', 'o25', 'u25', 'gg', 'ng'];
  const mainRows = MAIN.map(k => m.mk.find(x => x[0] === k)).filter(Boolean);
  const groups = TM_GROUPS.filter(g => m.mk.some(x => tmGroupOf(x[1]) === g && !MAIN.includes(x[0])));
  const open = S.mOpen || (S.mOpen = {});
  const acc = groups.map(g => {
    const rs = m.mk.filter(x => tmGroupOf(x[1]) === g && !MAIN.includes(x[0]));
    const best = m.unrel ? -1 : rs.reduce((b, x) => { const q = odds[x[0]]; return q && !xlBlock(m, x[0]) && isValue(x[3], q) ? Math.max(b, ev(x[3], q)) : b; }, -1);
    const isOpen = !!open[g];
    return `<div class="accd ${isOpen ? 'open' : ''}"><button class="acch" data-act="mAcc" data-v="${esc(g)}"><span>${esc(g === 'Principali' ? 'Altre linee (doppia chance, under/over…)' : g)}</span>
      <span class="row" style="gap:6px">${best > 0 ? `<span class="badge val">${sgn(best)}</span>` : ''}<small class="muted">${rs.length}</small><b class="chev">›</b></span></button>
      ${isOpen ? `<div class="accb">${rs.map(rowHtml).join('')}</div>` : ''}</div>`;
  }).join('');
  const list = `${oddsChart(m)}<div class="card" style="gap:0"><div class="kicker" style="padding-bottom:4px">Mercati principali</div>${mainRows.map(rowHtml).join('')}</div>${acc}`;
  const info = `<div class="grid3">
      <div class="kv"><span>Gol attesi</span><span class="model">${m.lh.toFixed(2)} – ${m.la.toFixed(2)}</span></div>
      <div class="kv"><span>Angoli attesi</span><span class="model">${m.mk_c ? m.mk_c.toFixed(1) : '—'}</span></div>
      <div class="kv"><span>Cartellini attesi</span><span class="model">${m.mk_k ? m.mk_k.toFixed(1) : '—'}</span></div></div>`;
  return header(`${lgFlag(m.lg)} ${lg}`, fmtTime(m.t), '#/partite', '', 'slim') + `</header><main>
    ${matchHero('soccer', m)}${liveCard('soccer', m)}${teamCmp(m)}<div class="card" style="gap:10px">${xlNote(m)}${info}
      <p class="note">Scrivi la quota del tuo bookmaker accanto al mercato: l'app calcola il valore (EV).${m.odds && m.odds[3] ? ' Quote 1X2 automatiche: ' + esc(m.odds[3]) + '.' : ''}</p></div>
    ${list}
    ${h2hCard('soccer', m)}
    ${standCard(m)}
    <div class="card"><p class="note">Gol: modello di Poisson con correzione Dixon-Coles su attacco e difesa delle squadre${/^(uefa|afc|conmebol|caf|concacaf|fifa)\./.test(m.lg) ? ' (per le coppe internazionali un modello unico su tutti i campionati)' : ''}, più peso alle partite recenti. Primo tempo: ${pct(m.f1 || 0.445)} dei gol della lega. Angoli e cartellini: stesso metodo sulle statistiche di squadra${m.ref ? ', con l\'arbitro ' + esc(m.ref) : ''}.</p></div>
    <a class="btn ghost" href="#/giocatori?g=${esc(m.id)}">Statistiche giocatori (${ps.length})</a>
    ${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ classifica del campionato (ESPN, letta dal telefono quando si apre)
S.stand = {};
async function loadStand(lg) {
  if (!lg || S.stand[lg]) return;
  S.stand[lg] = { loading: 1 };
  try {
    const j = await fetch('https://site.api.espn.com/apis/v2/sports/soccer/' + lg + '/standings').then(r => r.json());
    const groups = (j.children && j.children.length ? j.children : [j]).map(c => ({ name: c.name || c.abbreviation || '', entries: ((c.standings || {}).entries || []) }))
      .filter(g => g.entries.length);
    const stat = (e, n) => { const x = (e.stats || []).find(s => s.name === n || s.type === n); return x ? (x.displayValue != null ? x.displayValue : x.value) : ''; };
    S.stand[lg] = { groups: groups.map(g => ({ name: g.name, rows: g.entries.map(e => ({ n: (e.team || {}).displayName || (e.team || {}).name || '?', ab: (e.team || {}).abbreviation || '',
      r: Number(stat(e, 'rank')) || 0, gp: stat(e, 'gamesPlayed'), w: stat(e, 'wins'), d: stat(e, 'ties'), l: stat(e, 'losses'), gd: stat(e, 'pointDifferential'), pts: stat(e, 'points') }))
      .sort((a, b) => (a.r || 99) - (b.r || 99)) })) };
  } catch (e) { S.stand[lg] = { err: 1 }; }
  S.ver = (S.ver || 0) + 1; render();
}
function standCard(m) {
  if (/^(uefa|afc|conmebol|caf|concacaf|fifa)\./.test(m.lg) || /cup|coppa|pokal|copa|coupe|fa\./i.test(m.lg)) return '';
  const isOpen = !!(S.mOpen || {}).__stand;
  const st = S.stand[m.lg];
  const nk = t => normTxt(t).replace(/[^a-z0-9]/g, '');
  const mine = r => [m.h, m.a].some(t => nk(t) && (nk(r.n).includes(nk(t)) || nk(t).includes(nk(r.n))));
  let body = '';
  if (isOpen) {
    if (!st || st.loading) body = '<p class="note">Carico la classifica…</p>';
    else if (st.err || !st.groups.length) body = '<p class="note">Classifica non disponibile per questo campionato.</p>';
    else body = st.groups.map(g => `${st.groups.length > 1 ? `<div class="kicker" style="margin-top:8px">${esc(g.name)}</div>` : ''}
      <div class="strow head"><span>#</span><span>Squadra</span><span>G</span><span>V</span><span>N</span><span>P</span><span>DR</span><span>Pt</span></div>
      ${g.rows.map(r => `<div class="strow ${mine(r) ? 'me' : ''}"><span>${r.r || ''}</span><span class="nm">${esc(r.n)}</span><span>${esc(r.gp)}</span><span>${esc(r.w)}</span><span>${esc(r.d)}</span><span>${esc(r.l)}</span><span>${esc(r.gd)}</span><b>${esc(r.pts)}</b></div>`).join('')}`).join('');
  }
  return `<div class="accd ${isOpen ? 'open' : ''}"><button class="acch" data-act="mAcc" data-v="__stand" data-lg="${esc(m.lg)}"><span>Classifica ${esc((S.data.leagues || {})[m.lg] || '')}</span><b class="chev">›</b></button>
    ${isOpen ? `<div class="accb">${body}</div>` : ''}</div>`;
}

// ------------------------------------------------------------------ tennis
function tennisOdds(m) { const o = tmOddsG('tennis', m); return o.w1 || o.w2 ? { o1: o.w1, o2: o.w2 } : null; }
function tennisValue(m) {
  const o = tennisOdds(m);
  const out = { best: null, side: null };
  if (!o) return out;
  for (const [side, p, q] of [['1', m.pr1, o.o1], ['2', 1 - m.pr1, o.o2]]) {
    if (!q || !playable(p, q)) continue;
    const e = ev(p, q);
    if (out.best === null || e > out.best) Object.assign(out, { best: e, side });
  }
  return out;
}
const formDots = f => (f || []).map(x => `<span style="width:10px;height:10px;border-radius:50%;display:inline-block;background:${x ? 'var(--model)' : 'var(--line2)'}"></span>`).join('');
function tennisCard(m) {
  const o = tennisOdds(m) || {};
  const v = tennisValue(m);
  const cell = (name, p, q, f) => {
    const val = isValue(p, q);
    return `<div class="cell ${val ? 'value' : ''}"><div class="row between"><span class="b" style="font-size:14px">${esc(name)}</span><span class="mono b">${q ? q.toFixed(2) : '—'}</span></div>
      <div class="bar"><div style="width:${(p * 100).toFixed(0)}%;background:${val ? 'var(--accent)' : 'var(--model)'}"></div></div>
      <div class="row between"><span class="tiny model b">Elo ${pct(p)}</span><span style="display:flex;gap:2px">${formDots((f || []).slice(0, 5))}</span></div></div>`;
  };
  return `<a class="card" href="#/tennis/${esc(m.id)}">
    <div class="row between small muted" style="gap:8px"><span style="min-width:0"><b style="color:var(--text2)">${esc((fmtTime(m.t).match(/\d\d:\d\d$/) || [fmtTime(m.t)])[0])}</b> · ${esc(m.tour)} · ${esc(m.tn)}</span>${liveTag(m.id) || (v.best !== null ? (v.best > 0 ? `<span class="badge val">VALORE ${sgn(v.best)}</span>` : '<span class="badge no">Nessun valore</span>') : '')}</div>
    <div class="grid2">${cell(m.p1, m.pr1, o.o1, m.f1)}${cell(m.p2, 1 - m.pr1, o.o2, m.f2)}</div></a>`;
}
function viewTennis(id) {
  const m = ((S.data.tennis || {}).matches || []).find(x => x.id === id);
  if (!m) return header('Partita', 'Tennis', '#/partite') + '</header><main><div class="empty">Partita non trovata.</div></main>';
  const few = m.n1 < 15 || m.n2 < 15;
  const odds = tmOddsG('tennis', m);
  const groups = [...new Set((m.mk || []).map(x => x[1]))];
  const grp = groups.includes(S.mGroup) ? S.mGroup : groups[0];
  const rows = (m.mk || []).filter(x => x[1] === grp);
  const SF = { hard: 'cemento', clay: 'terra', grass: 'erba' };
  const pl = (name, elo, n, f) => `<div class="list-row"><div style="display:flex;flex-direction:column;gap:4px;min-width:0"><span class="b">${esc(name)}</span>
      <span class="tiny muted">Elo ${elo} · ${n} partite nello storico</span><span style="display:flex;gap:3px">${formDots(f)}</span></div></div>`;
  return header(`${m.p1} – ${m.p2}`, `${m.tour} · ${m.tn} · ${fmtTime(m.t)}`, '#/partite') + (groups.length ? `<div style="padding:0 16px">${groupChips(groups, grp)}</div>` : '') + `</header><main>
    ${liveCard('tennis', m)}<div class="card" style="gap:6px">
      <div class="grid3"><div class="kv"><span>Superficie</span><span style="font-size:14px">${SF[m.sf] || '—'}</span></div>
        <div class="kv"><span>Formato</span><span style="font-size:14px">al meglio di ${m.bo || 3}</span></div>
        <div class="kv"><span>Precedenti</span><span style="font-size:14px">${m.h2h ? m.h2h[0] + '–' + m.h2h[1] : '—'}</span></div></div>
      ${pl(m.p1, m.e1, m.n1, m.f1)}${pl(m.p2, m.e2, m.n2, m.f2)}
      ${few ? '<div class="warnbox"><span>Uno dei due giocatori ha poche partite nello storico: la stima è meno affidabile.</span></div>' : ''}</div>
    ${rows.length ? `<div class="card" style="gap:0">${marketRows('tennis', m, rows, odds)}</div>` : ''}
    ${h2hTennis(m)}
    <div class="card"><p class="note">Elo sui risultati ATP/WTA degli ultimi 12 mesi, combinato con l'Elo sulla superficie del torneo (riconosciuta dal nome). I mercati sui set derivano dalla probabilità di vincere un set coerente con quella della partita. In caso di ritiro le scommesse sui set vengono annullate. I pallini sono le ultime 10 partite (azzurro = vinta).</p></div>
    ${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ stato dati e affidabilita'
const THEMES = [['dark', 'Classico', '#0B0F14', '#C8F25A'], ['navy', 'Notte blu', '#0F1623', '#6FD6C4'], ['graphite', 'Grafite', '#1B1C1E', '#9CC79A'],
  ['lavender', 'Lavanda', '#16141D', '#B9A3F5'], ['sand', 'Sabbia (chiaro)', '#F3EEE6', '#5E7F2D'], ['light', 'Chiaro', '#F2F4F7', '#3E7F00'], ['auto', 'Automatico', '#888', '#C8F25A']];
const themeCard = () => `<div class="card" style="gap:8px"><b>Aspetto</b><span class="small muted">Colori dell'app, salvati su questo dispositivo.</span>
  <div class="themes">${THEMES.map(([k, l, bg, ac]) => `<button class="thm ${(LS.get('theme', 'dark')) === k ? 'on' : ''}" data-act="theme" data-v="${k}">
    <span class="sw" style="background:${bg}"><i style="background:${ac}"></i></span><span>${l}</span></button>`).join('')}</div></div>`;
function viewStato() {
  if (!S.diag && !S.diagLoading) {
    S.diagLoading = true;
    fetchData('diag').catch(() => null).then(d => { S.diag = d || { missing: true }; S.diagLoading = false; render(); });
  }
  const D = S.diag;
  if (!D) return header('Stato dati', 'Copertura e affidabilità', '#/partite') + `</header><main>${themeCard()}<div class="empty">Caricamento…</div></main>`;
  if (D.missing) return header('Stato dati', 'Copertura e affidabilità', '#/partite') + '</header><main>' + themeCard() + '<div class="empty">Il report arriva con il prossimo aggiornamento automatico.</div></main>';
  const pc = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const col = (a, b) => !b ? 'var(--muted)' : a / b >= 0.8 ? 'var(--model)' : a / b >= 0.4 ? 'var(--text2)' : 'var(--book)';
  const lgRows = Object.values(D.soccer || {}).map(l => `<div style="display:grid;grid-template-columns:minmax(0,1.4fr) repeat(5,minmax(0,0.7fr));gap:4px;padding:8px 0;border-top:1px solid var(--line);font-size:12px;align-items:center">
      <span style="display:flex;flex-direction:column"><span class="b">${esc(l.name)}</span>${l.espn ? `<span class="tiny muted">ESPN oggi: ${(l.espn.oggi_pre || 0)} da giocare, ${(l.espn.oggi_in || 0)} in corso, ${(l.espn.oggi_post || 0)} finite</span>` : ''}</span>
      <span class="mono">${l.recenti}</span>
      <span class="mono" style="color:${col(l.con_giocatori, l.recenti)}">${pc(l.con_giocatori, l.recenti)}</span>
      <span class="mono" style="color:${col(l.con_angoli, l.recenti)}">${pc(l.con_angoli, l.recenti)}</span>
      <span class="mono">${l.prossime}${l.prossime ? ' (' + l.con_modello + ')' : ''}</span>
      <span class="mono">${l.giocatori}</span></div>`).join('');
  const C = D.calib || {};
  const F = C.factors || {};
  const nK = n => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1).replace('.', ',') + 'k' : String(n);
  const calHdr = `<div class="calg calh"><span>Mercato</span><span>N</span><span>Errore</span><span>Prev → Reale</span><span>Corr.</span></div>`;
  const calRows = (sport) => Object.entries(C[sport] || {}).filter(([m]) => m !== 'tov' && (sport !== 'eul' || EUL_MK.includes(m) || m === 'min')).sort((a, b) => (a[0] === 'min') - (b[0] === 'min') || b[1].n - a[1].n).map(([m, r]) => m === 'min' ? `<div class="calg">
      <span class="b calm">Minuti</span><span class="mono">${nK(r.n)}</span>
      <span class="mono" style="color:${Math.abs(r.bias || 0) <= 0.03 ? 'var(--model)' : 'var(--book)'}">${r.bias == null ? '—' : sgn(r.bias)}</span>
      <span class="mono">errore ±${r.mae} min</span><span class="mono">—</span></div>` : `<div class="calg">
      <span class="b calm">${esc(mkLabel(sport, m))}</span><span class="mono">${nK(r.n)}</span>
      <span class="mono" style="color:${Math.abs(r.bias || 0) <= 0.04 ? 'var(--model)' : 'var(--book)'}">${r.bias == null ? '—' : sgn(r.bias)}</span>
      <span class="mono">${pct(r.p)} → <span style="color:${Math.abs(r.p - r.y) <= 0.03 ? 'var(--text)' : 'var(--book)'}">${pct(r.y)}</span></span><span class="mono">${F[sport] && F[sport][m] ? '×' + F[sport][m].toFixed(2) : '—'}</span></div>`).join('');
  const tmLabel = k => ({ '1': '1', X: 'X', '2': '2', o15: 'Over 1.5', o25: 'Over 2.5', o35: 'Over 3.5', gg: 'Goal', '1to05': '1T over 0.5', '1to15': '1T over 1.5', co095: 'Angoli over 9.5', ko45: 'Cartellini over 4.5' }[k] || k);
  const tmRows = Object.entries(C.soccer_tm || {}).map(([k, r]) => `<div style="display:grid;grid-template-columns:minmax(0,1.3fr) repeat(3,minmax(0,0.8fr));gap:4px;padding:8px 0;border-top:1px solid var(--line);font-size:12px">
      <span class="b">${esc(tmLabel(k))}</span><span class="mono">${r.n}</span><span class="mono">${pct(r.p)}</span>
      <span class="mono" style="color:${Math.abs(r.p - r.y) <= 0.04 ? 'var(--model)' : 'var(--book)'}">${pct(r.y)}</span></div>`).join('');
  const nb = D.nba || {};
  // controlli del modello in cima alla pagina, sempre visibili (solo le spiegazioni lunghe restano sotto «Come funziona»)
  const controls = `      ${(() => { const B = (S.data.bt || {}).nfl; if (!B || !B.nuovo) return '';
        const row = (k) => { const x = B[k]; if (!x) return ''; return `<div class="calg"><span class="b calm">${k === 'nuovo' ? 'Nuovo' : 'Vecchio'}</span><span class="mono">${x.n}</span><span class="mono">${pct(x.p)}</span><span class="mono">${pct(x.p)} → ${pct(x.y)}</span><span class="mono">${pct(x.over55)}</span></div>`; };
        const fasce = B.nuovo.b.map(([c, n, pp, y]) => `<div class="calg ${n < 50 ? 'few' : ''}"><span class="calm">prev. ~${pct(pp)}</span><span class="mono">${n}</span><span></span><span class="mono">${pct(pp)} → <span style="color:${n < 50 ? 'inherit' : Math.abs(pp - y) <= 0.05 ? 'var(--text)' : 'var(--book)'}">${pct(y)}</span></span><span class="tiny">${n < 50 ? 'pochi dati' : ''}</span></div>`).join('');
        return `<div class="league">NFL · prova sulle ultime ${B.giorni} giornate</div>
          <div class="calg calh"><span>Metodo</span><span>N</span><span>Prev.</span><span>Prev → Reale</span><span>Over≥55%</span></div>${row('vecchio')}${row('nuovo')}
          <div class="calg calh"><span>Fasce (nuovo)</span><span>N</span><span></span><span>Prev → Reale</span><span></span></div>${fasce}
          <p class="note" style="margin-top:6px">Il modello rifatto come se fosse il giorno della partita, con la linea alla mediana delle sue 8 partite precedenti (dove di solito la mette il bookmaker). Le fasce con meno di 50 prove sono in grigio: lì un risultato diverso può essere solo caso. Se è tarato bene, le giocate previste al 60% escono circa il 60% delle volte. «Over≥55%» = quante volte il modello vedeva l'Over probabile: se schizza in alto è troppo ottimista.</p>`; })()}
      ${['nba', 'eul'].map(sp => { const B = (S.data.bt || {})[sp]; if (!B || !B.nuovo) return '';
        const lab = { vecchio: 'Vecchio', nuovo: 'Nuovo', recente: 'Recente' };
        const row = (k, g) => { const x = (B[k] || {})[g]; if (!x) return ''; return `<div class="calg"><span class="b calm">${lab[k]}</span><span class="mono">${x.n}</span><span class="mono">${x.bias >= 0 ? '+' : ''}${Math.round(x.bias * 100)}%</span><span class="mono">${pct(x.p)} → ${pct(x.y)}</span><span class="mono">${x.p55 == null ? '–' : pct(x.p55) + '→' + pct(x.y55)}</span></div>`; };
        const grp = g => `<div class="calg calh"><span>${g === 'contorno' ? 'Contorno' : 'Titolari'}</span><span>N</span><span>Scarto</span><span>Prev → Reale</span><span>≥55%</span></div>${row('vecchio', g)}${row('nuovo', g)}${row('recente', g)}`;
        const M = B.minuti || {};
        const mins = Object.keys(M).length ? `<div class="calg calh"><span>Minuti</span><span>N</span><span>Scarto</span><span>Att. → gioc.</span><span>Err.</span></div>${[['stelle', 'Stelle'], ['titolari', 'Titolari'], ['contorno', 'Contorno']].map(([k, l]) => { const x = M[k]; return x ? `<div class="calg"><span class="b calm">${l}</span><span class="mono">${x.n}</span><span class="mono" style="color:${Math.abs(x.bias) <= 0.02 ? 'var(--model)' : 'var(--book)'}">${x.bias >= 0 ? '+' : ''}${Math.round(x.bias * 100)}%</span><span class="mono">${x.exp} → ${x.real}</span><span class="mono">±${x.mae}</span></div>` : ''; }).join('')}` : '';
        const dv = (B.dvp_sq || B.dvp_ruolo) ? `<div class="calg calh"><span>DvP (tutti)</span><span>N</span><span>Errore</span><span>Prev → Reale</span><span>Brier</span></div>${[['nuovo', 'Senza DvP'], ['dvp_sq', 'DvP squadra'], ['dvp_ruolo', 'DvP ruolo']].map(([k, l]) => { const x = (B[k] || {}).tutti; return x ? `<div class="calg"><span class="b calm">${l}</span><span class="mono">${x.n}</span><span class="mono">${x.mae != null ? x.mae.toFixed(2) : '—'}</span><span class="mono">${pct(x.p)} → ${pct(x.y)}</span><span class="mono">${x.brier.toFixed(4)}</span></div>` : ''; }).join('')}` : '';
        return `<div class="league">${sp === 'nba' ? 'NBA' : 'Eurolega'} · prova sugli ultimi ${B.giorni} giorni</div>${grp('contorno')}${grp('titolari')}${mins}${dv}
          <p class="note" style="margin-top:6px">Punti, rimbalzi, assist e triple rifatti come se fosse il giorno della partita, linea alla mediana delle 10 precedenti. Contorno = meno di 28 minuti attesi. Scarto = risultati veri rispetto alle proiezioni (negativo: il modello era troppo alto). ≥55% = quando il modello vedeva l'Over probabile, quanto prevedeva → quanto è uscito. Vecchio = partenza dalla media del ruolo; Nuovo = dalla media recente del giocatore (in uso ora). Minuti (stelle ≥32 attesi, titolari ≥28): media pesata delle ultime 10 prima della partita contro i minuti giocati (positivo = ha giocato più del previsto).</p>`; }).join('')}
      ${(() => { const X = (S.data.soccer || {}).xcheck; if (!X) return '';
        const lab = k => k === 'none' ? 'Nessuna' : k === 's50' ? '50/50' : `Sfav. ${k.slice(1)}%`;
        const pc = x => Math.round(x * 100);
        const few = X.n_test < 50;
        const g6 = 'display:grid;grid-template-columns:minmax(0,1.15fr) repeat(4,minmax(0,1fr));gap:4px;padding:8px 0;border-top:1px solid var(--line);font-size:12px;align-items:center';
        const rows = Object.entries(X.v).map(([k, v]) => `<div style="${g6};${few ? 'opacity:.55' : ''}"><span class="b">${lab(k)}${k === X.best ? ' ★' : ''}${v.share === X.used && k !== 'none' ? ' ✓' : ''}</span>
          <span class="mono">${v.tot[0].toFixed(1)}→${v.tot[1].toFixed(1)}</span><span class="mono">${pc(v.o25[0])}→${pc(v.o25[1])}</span>
          <span class="mono">${pc(v.fav[0])}→${pc(v.fav[1])}</span><span class="mono">${v.dog[0].toFixed(1)}→${v.dog[1].toFixed(1)}</span></div>`).join('');
        return `<div class="league">Calcio · coppe tra campionati diversi (partite non viste)</div>
          <div class="small muted" style="padding-bottom:4px">Verifica su <b style="color:var(--text)">${X.n_test}</b> partite recenti (stima su ${X.n_train} più vecchie)${S.data.soccer.xgf ? ` · fattore gol coppe in uso <b style="color:var(--text)">×${S.data.soccer.xgf.toFixed(2)}</b>` : ''}</div>
          <div style="${g6};border-top:0" class="tiny muted"><span>Correzione</span><span>Gol tot.</span><span>Over 2.5 %</span><span>Vince fav. %</span><span>Gol sfav.</span></div>${rows}
          <p class="note" style="margin-top:6px">Coefficienti dei campionati calcolati solo sulle ${X.n_train} partite tra campionati diversi giocate prima del ${esc(X.cut.slice(8, 10) + '/' + X.cut.slice(5, 7) + '/' + X.cut.slice(0, 4))}, verificati sulle ${X.n_test} giocate dopo (il modello non le ha viste). Ogni casella: previsto → reale. «50/50» = la differenza di livello alza i gol della favorita e abbassa quelli della sfavorita in egual misura; «Sfav. 80%» = quasi tutta sui gol della sfavorita (totali più bassi). ★ = prevede meglio i gol delle partite non viste; ✓ = quella in uso${X.n_test < 60 ? ' (servono almeno 60 partite recenti per cambiarla: per ora 50/50)' : ''}.${few ? ' Meno di 50 partite: risultati poco indicativi.' : ''}</p>`; })()}
      ${(() => { const R = (S.data.bt || {}).real; if (!R) return `<div class="league">Linee vere dei bookmaker</div><p class="note">L'app salva da adesso le linee vere (l'ultima prima della partita) con la proiezione di quel momento. Dopo qualche settimana qui vedrai se le probabilità e il valore dell'app reggono sulle linee reali.</p>`;
        return `<div class="league">Linee vere dei bookmaker (ultimi 75 giorni)</div>` + Object.entries(R).map(([sp, x]) => `
          <div class="calg calh"><span>${esc(SPORT_LABEL[sp] || sp)}</span><span>N</span><span></span><span>Prev → Reale</span><span></span></div>
          ${(x.b || []).map(([n, pp, y]) => `<div class="calg ${n < 50 ? 'few' : ''}"><span class="calm">prev. ~${pct(pp)}</span><span class="mono">${n}</span><span></span><span class="mono">${pct(pp)} → <span style="color:${n < 50 ? 'inherit' : Math.abs(pp - y) <= 0.05 ? 'var(--text)' : 'var(--book)'}">${pct(y)}</span></span><span class="tiny">${n < 50 ? 'pochi dati' : ''}</span></div>`).join('')}
          ${x.wfit ? `<div class="calg calh"><span>Con il mercato</span><span>N</span><span></span><span>Prev → Reale</span><span></span></div>
            <div class="calg"><span class="b calm">Peso modello</span><span class="mono">${x.wfit.n}</span><span></span><span class="mono b">${Math.round(x.wfit.w * 100)}%</span><span class="tiny">${x.wfit.n < 300 ? 'servono 300' : x.wfit.w < 0.15 ? 'nessuna giocata' : 'in uso'}</span></div>
            ${x.wfit.b1.map(([n, pp, y]) => `<div class="calg ${n < 50 ? 'few' : ''}"><span class="calm">prev. ~${pct(pp)}</span><span class="mono">${n}</span><span></span><span class="mono">${pct(pp)} → <span style="color:${n < 50 ? 'inherit' : Math.abs(pp - y) <= 0.05 ? 'var(--text)' : 'var(--book)'}">${pct(y)}</span></span><span class="tiny">${n < 50 ? 'pochi dati' : ''}</span></div>`).join('')}` : ''}
          ${x.picks ? (() => { const P = x.picks; const rr = (lab, v, n) => v == null ? '' : `<div class="calg"><span class="calm">${lab}</span><span class="mono">${n}</span><span></span><span></span><b class="mono" style="color:${v >= 0 ? 'var(--good)' : 'var(--bad2)'}">${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%</b></div>`;
            return `<div class="calg calh"><span>Con valore ≥5%</span><span>N</span><span></span><span>Vinte / attese</span><span>Rend.</span></div>
            <div class="calg"><span class="b calm">Giocate${P.under ? ` <small class="muted">(${P.under} Under)</small>` : ''}</span><span class="mono">${P.n}</span><span></span><span class="mono">${P.w} / ${Math.round(P.exp)}</span><span></span></div>
            ${rr('Q. mediana', P.roi_med, P.n)}${rr('Q. migliore', P.roi, P.n)}${rr('bet365', P.roi_b365, P.n_b365)}`; })() : ''}
          ${x.clv ? `<div class="calg calh"><span>CLV</span><span>N</span><span></span><span>Pro / contro</span><span></span></div>
            <div class="calg"><span class="calm">Linea mossa${x.clv.under ? ` <small class="muted">(${x.clv.under} U)</small>` : ''}</span><span class="mono">${x.clv.n}</span><span></span><span class="mono"><span style="color:var(--good)">${pct(x.clv.pro)}</span> / <span style="color:var(--bad2)">${pct(x.clv.contro)}</span></span><span></span></div>` : ''}`).join('') +
          `<p class="note" style="margin-top:6px">Linea e quota vere (l'ultima prima del via) e proiezione di quel momento, confrontate con il risultato. «Con valore» = le giocate che l'app avrebbe segnalato (valore ≥ 5% con la quota mediana): rendimento puntando 1 € su ognuna, con la quota mediana dei bookmaker (la più vicina a quella che prendi), con la migliore e con bet365 se c'è. Se resta positivo con la mediana è un buon segno; servono almeno 100-200 giocate. «CLV»: per le giocate con valore alla prima linea vista, quante volte prima del via la linea si è mossa dalla parte del modello (salita per un Over, scesa per un Under, oppure stessa linea ma probabilità di quel lato aumentata): se il mercato si muove spesso verso il modello, il valore è vero. Bastano poche decine di giocate.</p>`; })()}`;
  return header('Stato dati', 'Copertura e affidabilità', '#/partite') + `</header><main>${accountCard()}${themeCard()}
    ${booksCard()}
    <div class="card" style="gap:8px"><div class="row between"><h2 style="margin:0">Modalità focus</h2><button class="chip ${S.focus ? 'on' : ''}" data-act="focus">${S.focus ? 'Attiva' : 'Spenta'}</button></div>
      <p class="note" style="margin:0">${S.focus ? 'Valore, Oggi e Chicche solo per <b>NBA, Eurolega e NFL</b> (NFL solo quando il modello pesa almeno il 15% sul mercato: adesso ' + (mktOnly('nfl') ? 'no' : 'sì') + '). Gli altri sport si consultano ma senza giocate consigliate. Gli avvisi Telegram seguono la stessa regola.' : 'Valore su tutti gli sport (gli avvisi Telegram restano solo su NBA, Eurolega e NFL).'}</p></div>
    ${(() => { const x = (S.data.bt || {}).x12; const w = (S.data.mw || {}).s1x2; return `<div class="card" style="gap:6px"><h2 style="margin:0">Calcio 1X2 con il mercato</h2>
      <div class="list-row" style="border-top:0"><span>Partite chiuse con quote di chiusura</span><b class="mono">${x ? x.n : 0}</b></div>
      <div class="list-row"><span>Peso del modello</span><b class="mono">${w != null ? Math.round(w * 100) + '%' : '50% (provvisorio)'}</b></div>
      ${x && x.n >= 30 ? `<div class="list-row"><span>Errore (log-loss): modello / mercato / miscela</span><span class="mono">${x.ll_mod.toFixed(3)} / ${x.ll_mkt.toFixed(3)} / ${x.ll_w.toFixed(3)}</span></div>` : ''}
      <p class="note" style="margin:0">Sull'1X2 la probabilità è il modello mescolato con quella giusta del mercato. Il peso si stima da solo sulle quote di chiusura e sui risultati: si usa da 300 partite${x && x.n < 300 ? ` (mancano ${300 - x.n})` : ''}. Fino ad allora: 50% e valore oltre il +12% in grigio, «da verificare». Più basso è l'errore, meglio è.</p></div>`; })()}
    ${statoVerifica()}
    ${(() => { const x = (S.data.bt || {}).assenze; if (!x || !x.vecchio) return '';
      const row = (lab, k, sub) => { const o = (x[sub ? 'vecchio_diversi' : 'vecchio'] || {})[k], n = (x[sub ? 'nuovo_diversi' : 'nuovo'] || {})[k], d = (x[sub ? 'nuovo_dvp_diversi' : 'nuovo_dvp'] || {})[k];
        if (o == null || n == null) return '';
        const better = n < o - 0.005;
        return `<div class="list-row"><span>${lab}</span><span class="mono">${o.toFixed(2)} → <b style="color:${better ? 'var(--good)' : n > o + 0.005 ? 'var(--bad2)' : 'var(--text2)'}">${n.toFixed(2)}</b>${d != null ? ` <small class="muted">(+ruolo ${d.toFixed(2)})</small>` : ''}</span></div>`; };
      const ok = x.nuovo.min < x.vecchio.min && x.nuovo.pra < x.vecchio.pra;
      return `<div class="card" style="gap:4px"><h2 style="margin:0">Assenze: metodo nuovo (prova)</h2>
        <p class="small muted" style="margin:0">${x.partite} partite dell'ultimo anno con un titolare out appena fermato · ${(x.vecchio.n || x.giocatori)} compagni · ${x.con_storico} con lo storico «senza di lui». Errore medio: attuale → nuovo (più basso = meglio).</p>
        ${row('Minuti', 'min')}${row('Punti', 'pts')}${row('Rimbalzi', 'reb')}${row('Assist', 'ast')}${row('P+R+A', 'pra')}
        ${x.vecchio_diversi && x.vecchio_diversi.n ? `<div class="small muted" style="margin-top:6px">Solo dove i due metodi differiscono di almeno 2 minuti (${x.vecchio_diversi.n} casi)</div>${row('Minuti', 'min', 1)}${row('P+R+A', 'pra', 1)}` : ''}
        <div class="list-row"><span>Stato</span><b>${x.attivo ? 'attivo nelle proiezioni' : ok ? 'migliore: si può attivare' : 'non attivo: non sbaglia meno'}</b></div>
        <p class="note" style="margin:0">Metodo nuovo: minuti dell'assente per ruolo, storico delle partite senza di lui (solo con tutti gli altri titolari e senza finali con le riserve), tiri/assist/rimbalzi a chi usa già la palla. «+ruolo» = in più la difesa avversaria per ruolo (solo prova). La prova si rifà ogni giorno.</p></div>`; })()}
    <div class="card" style="gap:0"><h2 style="padding-bottom:4px">Controlli del modello</h2><p class="small muted" style="margin:0 0 6px">Prove su partite già giocate e sulle linee vere dei bookmaker.</p>${controls}</div>
    ${D.odds ? `<div class="card" style="gap:8px"><h2>Quote automatiche (The Odds API)</h2>
      ${D.odds.key ? `<div class="grid3"><div class="kv"><span>Crediti usati oggi</span><span>${D.odds.used} / ${D.odds.budget}</span></div>
        <div class="kv"><span>Rimasti nel mese</span><span style="color:${D.odds.remaining != null && D.odds.remaining < 30 ? 'var(--book)' : 'var(--text)'}">${D.odds.remaining ?? '—'}</span></div>
        <div class="kv"><span>Partite NBA con quote</span><span>${D.odds.nba_with_odds} / ${D.odds.nba_games}</span></div></div>
        ${D.odds.propline ? `<span class="small" style="color:var(--text2)">PropLine attivo${D.odds.propline_used != null ? ' · ' + D.odds.propline_used + ' richieste oggi su 1.000' : ''}. Partite con quote dei giocatori: ${Object.entries(D.odds.props_games || {}).filter(([, v]) => v[1]).map(([k, v]) => SPORT_LABEL[k] + ' ' + v[0] + '/' + v[1]).join(' · ') || '—'}</span>` : ''}
        <p class="note">Le prop NBA si scaricano quando mancano meno di 14 ore alla partita (prima i bookmaker non le pubblicano). Se i crediti del mese finiscono, le quote tornano al rinnovo del piano.</p>`
        : '<p class="note">Nessuna chiave ODDS_API_KEY su GitHub: le quote dei giocatori si inseriscono a mano.</p>'}</div>` : ''}
    <div class="card"><h2>Aggiornamento</h2>
      <div class="list-row"><span>Ultimo aggiornamento</span><span class="mono">${esc(new Date(D.generated).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span></div>
      <div class="list-row"><span>Tabellini ancora da scaricare</span><span class="mono">${D.queue}</span></div>
      <p class="note">Se il numero è alto lo storico si sta ancora completando: le proiezioni miglioreranno nei prossimi aggiornamenti.</p></div>
    <div class="card" style="gap:0"><h2 style="padding-bottom:8px">Calcio: copertura ultimi 60 giorni</h2>
      <div style="display:grid;grid-template-columns:minmax(0,1.4fr) repeat(5,minmax(0,0.7fr));gap:4px;font-size:11px" class="muted"><span>Lega</span><span>Part.</span><span>Gioc.</span><span>Angoli</span><span>Pross.</span><span>Anal.</span></div>
      ${lgRows}
      <p class="note" style="margin-top:8px">Part. = partite giocate; Gioc. = di queste, quante hanno le statistiche dei giocatori; Angoli = quante hanno angoli, cartellini e primo tempo; Pross. = partite in programma (tra parentesi quelle con il modello completo); Anal. = giocatori analizzati. Percentuali basse indicano che ESPN non pubblica quei dati per quella lega o che l'archivio è ancora incompleto.</p></div>
    <div class="card"><h2>NBA</h2>
      <div class="list-row"><span>Partite in archivio (ultimi 60 giorni)</span><span class="mono">${nb.partite || 0} (${nb.recenti || 0})</span></div>
      <div class="list-row"><span>Prossime partite / con totale e handicap ESPN</span><span class="mono">${nb.prossime || 0} / ${nb.con_quote_espn || 0}</span></div>
      <div class="list-row"><span>Giocatori analizzati</span><span class="mono">${nb.giocatori || 0}</span></div></div>
    <div class="card" style="gap:0"><h2 style="padding-bottom:8px">Affidabilità del modello (ultimi 30 giorni)</h2>
      <p class="note" style="padding-bottom:8px">Confronto tra le proiezioni fatte prima delle partite e i risultati veri. Errore = di quanto il modello ha sbagliato in media (positivo: risultati più alti delle proiezioni). Prev → Reale = probabilità media prevista di superare la linea → quante volte è successo davvero (in arancione se la differenza supera 3 punti): più sono vicine, più il modello è affidabile. Corr. = correzione applicata in automatico alle nuove proiezioni.</p>
      ${calRows('nba') ? `<div class="league">NBA</div>${calHdr}${calRows('nba')}` : '<p class="note">NBA: servono alcuni giorni di partite per misurare l\'affidabilità.</p>'}
      ${calRows('eul') ? `<div class="league">Eurolega</div>${calHdr}${calRows('eul')}` : ''}
      ${calRows('soccer') ? `<div class="league">Calcio · giocatori</div>${calHdr}${calRows('soccer')}` : ''}
      ${tmRows ? `<div class="league">Calcio · mercati di squadra</div><div style="display:grid;grid-template-columns:minmax(0,1.3fr) repeat(3,minmax(0,0.8fr));gap:4px;font-size:11px" class="muted"><span>Mercato</span><span>N</span><span>Previsto</span><span>Reale</span></div>${tmRows}` : ''}
    </div>
    ${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ mercati di squadra NBA / NFL / MLB / tennis
/** Quote dei mercati: inserite a mano; vincente automatico dalle quote ESPN (NBA/NFL/MLB) */
function tmOddsG(sport, m) {
  if (sport === 'soccer') return tmOdds(m);
  const out = {};
  if (m.odds && m.odds.h && m.odds.a) { out.ml1 = m.odds.h; out.ml2 = m.odds.a; }
  Object.assign(out, m.eo || {});
  if (sport === 'tennis') { const old = S.manual['tennis|match|' + m.id]; if (old) { if (old.o1) out.w1 = old.o1; if (old.o2) out.w2 = old.o2; } }
  for (const [k, v] of Object.entries(S.manual[sport + '|mk|' + m.id] || {})) if (v) out[k] = v; else delete out[k];
  return out;
}
function tmValue(sport, m) {
  const out = { best: null, side: null };
  if (!m.mk) return out;
  const od = tmOddsG(sport, m);
  for (const [k, g, l, p] of m.mk) {
    const q = od[k];
    if (!tmVal(m, k, p, q)) continue;
    const e = tmE(m, k, p, q);
    if (out.best === null || e > out.best) Object.assign(out, { best: e, side: l });
  }
  return out;
}
function findGame(sport, id) {
  if (sport === 'soccer') return (S.data.soccer.matches || []).find(x => x.id === id);
  if (sport === 'tennis') return ((S.data.tennis || {}).matches || []).find(x => x.id === id);
  return rawGames(sport).find(x => x.id === id);
}
function marketRows(sport, m, rows, odds) {
  return rows.map(([k, g, label, p]) => {
    const q = odds[k];
    const e = q ? tmE(m, k, p, q) : null;
    const chk = q && chk12(m, k, q, p);
    const fs = { sport, g: m.id, pid: null, m: 'tm', side: k, line: null, id1: m.id1, id2: m.id2, bo: m.bo,
      label: sport === 'tennis' ? label : `${label} (${m.a} @ ${m.h})`, ctx: sport === 'tennis' ? `${m.tour} · ${m.p1} – ${m.p2}` : `${SPORT_LABEL[sport]} · ${m.an} @ ${m.hn}` };
    return `<div style="display:grid;grid-template-columns:30px minmax(0,1.6fr) 0.7fr 0.9fr 44px;gap:6px;align-items:center;padding:8px 0;border-top:1px solid var(--line)">${favBtn(fs, 'width:30px;height:30px')}
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="b" style="font-size:14px">${esc(label)}</span>
        <span class="tiny muted">${pct(p, 1)}${isUSk(m, k) && q ? ` · con il mercato ${pct(usP(m, k, p, q), 1)}` : ''} · giusta ${p > 0.001 ? (1 / p).toFixed(2) : '—'}${chk ? ` · <b style="color:var(--muted)">EV ${sgn(e)} · ${usWhy(m, k, p, q) || 'da verificare: troppo lontano dal mercato'}</b>` : evTag(p, q, e)}</span></div>
      <div class="bar" style="height:8px"><div style="width:${(p * 100).toFixed(0)}%;background:${q && tmVal(m, k, p, q) ? 'var(--accent)' : 'var(--model)'}"></div></div>
      <input inputmode="decimal" aria-label="Quota ${esc(label)}" placeholder="quota" data-act="tmOdds" data-sp="${sport}" data-id="${esc(m.id)}" data-k="${esc(k)}" value="${q || ''}"
        style="height:38px;border-radius:9px;border:1px solid var(--line);background:var(--bg);padding:0 8px;font:700 14px var(--mono);width:100%;color:var(--text)">
      </div>`;
  }).join('');
}
function groupChips(groups, grp) {
  return `<div class="chips">${groups.map(g => `<button class="chip ${g === grp ? 'on' : ''}" data-act="mGroup" data-v="${esc(g)}">${esc(g)}</button>`).join('')}</div>`;
}
function viewGara(sport, id) {
  ensureHist(); // storico completo (H2H, U20, stagione) anche negli elenchi
  const m = findGame(sport, id);
  if (!m) return header('Partita', SPORT_LABEL[sport] || '', '#/partite') + '</header><main><div class="empty">Partita non trovata.</div></main>';
  const ps = players(sport).filter(p => p.g === m.id);
  const odds = tmOddsG(sport, m);
  const groups = [...new Set((m.mk || []).map(x => x[1]))];
  const grp = groups.includes(S.mGroup) ? S.mGroup : groups[0];
  const rows = (m.mk || []).filter(x => x[1] === grp);
  const unit = sport === 'mlb' ? 'Run' : sport === 'nhl' ? 'Gol' : 'Punti';
  if (sport === 'eul' && m.odds && m.odds.spread != null && !m.odds.details) m.odds.details = `${m.h} ${m.odds.spread > 0 ? '+' : ''}${m.odds.spread}`;
  const esp = m.odds && m.odds.ou ? `${m.odds.details || ''}${m.odds.details ? ' · ' : ''}totale ${m.odds.ou}${m.odds.book ? ' (' + esc(m.odds.book) + ')' : ''}` : '';
  const info = m.mk ? `<div class="card" style="gap:8px"><div class="grid2">
      <div class="kv"><span>${unit} attesi (modello)</span><span class="model">${sport === 'eul' ? `${esc(m.h)} ${m.mh.toFixed(1)} – ${esc(m.a)} ${m.ma.toFixed(1)}` : `${esc(m.a)} ${m.ma.toFixed(1)} – ${esc(m.h)} ${m.mh.toFixed(1)}`}</span></div>
      <div class="kv"><span>${sport === 'eul' ? 'Linee bookmaker' : 'Linee ESPN'}</span><span style="font-size:13px">${esp || '—'}</span></div></div>
      ${(m.notes || []).map(n => `<span class="small" style="color:var(--text2)">${esc(n)}</span>`).join('')}
      <p class="note">Scrivi la quota del tuo bookmaker accanto al mercato per vedere il valore.${m.odds && m.odds.h ? ' Le quote del vincente sono quelle pubblicate da ESPN.' : ''} Il modello usa attacco e difesa delle squadre (più peso alle partite recenti)${sport === 'mlb' ? ' e il lanciatore partente' : ''}: confrontalo sempre con le linee del mercato, che in questi sport sono molto precise.</p></div>`
    : '<div class="card"><p class="note">Storico insufficiente per il modello di squadra.</p></div>';
  return header(`${SPORT_LABEL[sport]}`, fmtTime(m.t), '#/partite', '', 'slim') + (groups.length ? `<div style="padding:0 16px">${groupChips(groups, grp)}</div>` : '') + `</header><main>${matchHero(sport, m)}
    ${liveCard(sport, m)}${info}
    ${rows.length ? `<div class="card" style="gap:0">${marketRows(sport, m, rows, odds)}</div>` : ''}
    ${h2hCard(sport, m)}
    <a class="btn ghost" href="#/giocatori?g=${esc(m.id)}">Prop giocatori (${ps.length})</a>
    ${updatedLine()}</main>`;
}
/** Esiti NBA/NFL/MLB: chiavi ml1/ml2, hsp:L, asp:L, o:L, u:L, ho:L ... */
function evalUSKey(k, s) {
  if (!s || s[0] == null || s[1] == null) return null;
  const h = +s[0], a = +s[1];
  const cmp = (x, y) => x === y ? 'void' : x > y;
  if (k === 'ml1') return cmp(h, a);
  if (k === 'ml2') return cmp(a, h);
  const [pre, Ls] = k.split(':');
  const L = parseFloat(Ls);
  if (pre === 'hsp') return cmp(h + L, a);
  if (pre === 'asp') return cmp(a + L, h);
  if (pre === 'o') return cmp(h + a, L);
  if (pre === 'u') return cmp(L, h + a);
  if (pre === 'ho') return cmp(h, L);
  if (pre === 'hu') return cmp(L, h);
  if (pre === 'ao') return cmp(a, L);
  if (pre === 'au') return cmp(L, a);
  return null;
}
/** Esiti tennis: w1/w2, sX-Y (risultato in set), ts:o2.5, hs1:-1.5 ... */
function evalTennisKey(b, R) {
  if (!R || !R.w) return null;
  const k = b.side;
  if (k === 'w1') return R.w === b.id1;
  if (k === 'w2') return R.w === b.id2;
  const s = R.s || [];
  if (s[0] == null || s[1] == null) return null;
  const s1 = +s[0], s2 = +s[1];
  const need = b.bo === 5 ? 3 : 2;
  if (Math.max(s1, s2) < need) return 'void'; // ritiro: mercati sui set annullati
  if (k.startsWith('s') && k.includes('-') && !k.includes(':')) { const [x, y] = k.slice(1).split('-').map(Number); return s1 === x && s2 === y; }
  const [pre, Ls] = k.split(':');
  const L = parseFloat(Ls);
  if (pre === 'ts') return Ls.startsWith('o') ? s1 + s2 > parseFloat(Ls.slice(1)) : s1 + s2 < parseFloat(Ls.slice(1));
  if (pre === 'hs1') return s1 + L > s2;
  if (pre === 'hs2') return s2 + L > s1;
  return null;
}

// ------------------------------------------------------------------ chicche
const sideTxt = (m, side, line) => (BERNOULLI.has(m) ? (side === 'over' ? 'Sì' : 'No') : (side === 'over' ? 'Over ' : 'Under ') + line);
const buildChicche = () => memo('chicche', buildChiccheRaw);
function buildChiccheRaw() {
  const val = [], err = [], chk = [];
  for (const sp of PROP_SPORTS) {
    if (offFocus(sp)) continue;
    for (const p of players(sp)) {
      const out = p.st && /^(out|assente)/i.test(p.st);
      for (const [m, label] of mkList(sp, p)) {
        const e = evaluate(sp, p, m);
        const ctx = `${sportCtx(sp, p)} · ${p.t} vs ${p.o}`;
        const href = `#/g/${sp}/${p.id}/${p.g}?m=${m}`;
        const mkSel = (side, odds, pp) => ({ sport: sp, g: p.g, pid: p.id, m, side, line: e.line, odds, p: pp, push: e.push,
          label: `${p.n} ${sideTxt(m, side, e.line)} ${label.toLowerCase()}`, ctx });
        if (!out && e.ev !== null && e.ev >= 0.02 && e.ok && e.p <= 0.92) {
          val.push({ score: e.ev, title: p.n, sub: `${label} · ${sideTxt(m, e.side, e.line)} @${e.odds.toFixed(2)} · modello ${pct(e.p)}`, ctx, href,
            badge: e.ev > 0.15 ? `<span class="badge warn">Da verificare ${sgn(e.ev, 0)}</span>` : `<span class="badge val">EV ${sgn(e.ev)}</span>`,
            sel: mkSel(e.side, e.odds, e.p) });
        }
        const auto = p.odds && p.odds[m];
        if (auto && auto[4] != null && !out) {
          const fair = auto[4];
          for (const [side, q, fp] of [['over', auto[1], fair], ['under', auto[2], 1 - fair]]) {
            if (!q || (side === 'under' && noUnder(sp, m))) continue;
            const edge = q * fp - 1;
            if (edge >= 0.03 && q <= ST().maxO) err.push({ score: edge, title: p.n, sub: `${label} · ${sideTxt(m, side, auto[0])} @${q.toFixed(2)} (${esc(auto[3] || '')}) · giusta ${(1 / fp).toFixed(2)}`, ctx, href,
              badge: `<span class="badge val">${sgn(edge)} sul mercato</span>`, sel: mkSel(side, q, side === 'over' ? e.pOver : e.pUnder) });
          }
        }
        const a = Number((p.a30 || {})[m]);
        if (!out && !BERNOULLI.has(m) && a >= 2 && e.mu > 0) {
          const d = e.mu / a - 1;
          if (Math.abs(d) >= 0.15 && !(d < 0 && noUnder(sp, m)) && realMk(sp, p, m, e.line)) {
            const of = (p.of || {})[m] || 1;
            chk.push({ score: Math.abs(d), title: p.n, sub: `${label} · proiezione ${e.mu.toFixed(1)} vs media ${a.toFixed(1)} (${d > 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(0)}%) · avversario ${of >= 1 ? '+' : '−'}${Math.abs((of - 1) * 100).toFixed(0)}%`,
              ctx, href, badge: `<span class="badge ${d > 0 ? 'val' : 'warn'}">${d > 0 ? 'Più alta' : 'Più bassa'}</span>`, sel: null, fsel: mkSel(d > 0 ? 'over' : 'under', null, null) });
          }
        }
      }
    }
  }
  for (const m of offFocus('soccer') ? [] : gamesList('soccer')) {
    const ctx = `${(S.data.leagues || {})[m.lg] || 'Calcio'} · ${fmtTime(m.t)}`;
    const title = `${m.h} – ${m.a}`;
    const od = tmOdds(m);
    for (const [k, g, label, pm] of m.mk || []) {
      const q = od[k];
      if (!q) continue;
      const e = tmE(m, k, pm, q);
      if (e >= 0.02 && tmVal(m, k, pm, q)) val.push({ score: e, title, sub: `${label} @${q.toFixed(2)} · modello ${pct(pm)}`, ctx, href: `#/partita/${m.id}`,
        badge: e > 0.15 ? `<span class="badge warn">Da verificare ${sgn(e, 0)}</span>` : `<span class="badge val">EV ${sgn(e)}</span>`,
        sel: { sport: 'soccer', g: m.id, pid: null, m: 'tm', side: k, line: null, odds: q, p: pm, push: 0, label, ctx: title } });
    }
    const o = matchOdds(m);
    if (!o) continue;
    const names = { '1': m.h, 'X': 'Pareggio', '2': m.a };
    for (const [side, pm, q, fair, bk] of [['1', m.p1, o.o1, o.f1, o.b1], ['X', m.px, o.ox, o.fx, o.bx], ['2', m.p2, o.o2, o.f2, o.b2]]) {
      if (!q || !fair) continue;
      const edge = q * fair - 1;
      const row = (m.mk || []).find(x => x[0] === side);
      if (edge >= 0.03 && q <= ST().maxO) err.push({ score: edge, title, sub: `1X2 · ${side} ${names[side]} @${q.toFixed(2)} (${bk || ''}) · giusta ${(1 / fair).toFixed(2)} (${o.ref || 'mercato'})`, ctx, href: `#/partita/${m.id}`,
        badge: `<span class="badge val">${sgn(edge)} sul mercato</span>`,
        sel: row ? { sport: 'soccer', g: m.id, pid: null, m: 'tm', side, line: null, odds: q, p: row[3], push: 0, label: row[2], ctx: title } : null });
    }
  }
  for (const sp of ['nba', 'eul', 'nfl', 'nhl', 'mlb', 'tennis']) {
    if (offFocus(sp)) continue;
    const lst = gamesList(sp);
    for (const m of lst) {
      if (!m.mk) continue;
      const od = tmOddsG(sp, m);
      const title = sp === 'tennis' ? `${m.p1} – ${m.p2}` : `${m.an} @ ${m.hn}`;
      const ctx = `${sp === 'tennis' ? m.tour : SPORT_LABEL[sp]} · ${fmtTime(m.t)}`;
      for (const [k, g, label, pm] of m.mk) {
        const q = od[k];
        if (!q) continue;
        const e = tmE(m, k, pm, q);
        if (e < 0.02 || !tmVal(m, k, pm, q)) continue;
        val.push({ score: e, title, sub: `${g} · ${label} @${q.toFixed(2)} · modello ${pct(pm)}`, ctx, href: sp === 'tennis' ? `#/tennis/${m.id}` : `#/gara/${sp}/${m.id}`,
          badge: e > 0.15 ? `<span class="badge warn">Da verificare ${sgn(e, 0)}</span>` : `<span class="badge val">EV ${sgn(e)}</span>`,
          sel: { sport: sp, g: m.id, pid: null, m: 'tm', side: k, line: null, odds: q, p: pm, push: 0,
            label: sp === 'tennis' ? label : `${label} (${m.a} @ ${m.h})`, ctx: title, id1: m.id1, id2: m.id2, bo: m.bo } });
      }
    }
  }
  const by = (a, b) => b.score - a.score;
  return { valore: val.sort(by).slice(0, 40), errori: err.sort(by).slice(0, 40), controllo: chk.sort(by).slice(0, 30) };
}
// ------------------------------------------------------------------ GIOCATE DEL GIORNO
/* Le giocate piu' solide delle partite di oggi (fino alle 8 di domattina), anche senza quote.
   Giocatori: linea probabile del bookmaker = media recente (o la tua linea / quella automatica); la giocata
   deve avere probabilita' del modello alta E trovare conferma nelle ultime 10 partite (e negli H2H, se ci sono).
   Squadre: mercati principali in cui la partita si scosta molto dalle altre partite della stessa lega/sport;
   se c'e' la quota, conta solo se ha valore. Per ogni giocata: la quota minima da cui conviene (stile di gioco). */
const DG_TEAM_KEYS = ['1X', 'X2', 'dnb1', 'dnb2', 'gg', 'ng', 'o15', 'o25', 'u25', 'u35', '1to05', '1tu15', 'ho05', 'ao05', 'ho15', 'ao15', 'bto05', 'co095', 'cu095', 'ko45', 'ku45'];
const DG_US_KEYS = /^(ml1|ml2|hsp:|asp:|o:|u:)/;
/** Quota minima da cui la giocata ha EV positivo con lo stile scelto */
function qMin(p) {
  const st = ST();
  if (!p || p < st.minP) return null;
  const q = (1 - (1 - st.w) / OVERROUND) / (st.w * p);
  return q > st.maxO ? null : Math.max(1.01, q);
}
function dgWindow() {
  const now = new Date();
  const end = new Date(now); end.setDate(end.getDate() + 1); end.setHours(8, 0, 0, 0);
  return [now.getTime(), end.getTime()];
}
const buildDaily = () => memo('daily', buildDailyRaw);
function buildDailyRaw() {
  const [t0, t1] = dgWindow();
  const inWin = t => { const x = new Date(t).getTime(); return x > t0 && x <= t1; };
  const out = [];
  ensureHist();
  // ---------------- giocatori
  for (const sp of PROP_SPORTS) {
    if (offFocus(sp)) continue;
    const games = {};
    for (const g of gamesList(sp)) if (inWin(g.t)) games[g.id] = g;
    for (const p of players(sp)) {
      const g = games[p.g];
      if (!g || isBlack(p) || (p.st && /out|assente|dubbio|questionable|doubtful/i.test(p.st))) continue;
      if (sp === 'soccer' && (p.ps || 0) < 0.8) continue;
      if (isB(sp) && p.rel === 'C') continue;
      let best = null;
      for (const [m, label] of mkList(sp, p)) {
        if (BERNOULLI.has(m)) continue;
        if (/^q1/.test(m) && !mMeasured(sp, m)) continue; // primo quarto: non ancora misurato sulle linee vere
        const rows = withM(sp, m, gamesOf(sp, p));
        if (rows.length < 8) continue;
        const off = L_OFF[sp];
        const v10 = rows.slice(0, 10).map(r => marketValue(sp, m, r, off));
        const a10 = v10.reduce((a, b) => a + b, 0) / v10.length;
        const a30 = Number((p.a30 || {})[m]) || a10;
        const avg = 0.6 * a10 + 0.4 * a30;
        if (avg < 1) continue;
        const L0 = lineFor(sp, p, m);
        // linea: la tua o quella automatica; altrimenti la linea "a meta'" dello storico (come la fissano i bookmaker)
        const v20 = rows.slice(0, 20).map(r => marketValue(sp, m, r, off));
        let line = L0.src ? Number(L0.line) : null;
        if (line === null) {
          let bestD = 9;
          for (let k = 0; k <= Math.ceil(Math.max(...v20)); k++) {
            const fr = v20.filter(v => v > k + 0.5).length / v20.length;
            if (Math.abs(fr - 0.5) < bestD) { bestD = Math.abs(fr - 0.5); line = k + 0.5; }
          }
        }
        if (!realMk(sp, p, m, line)) continue;
        const [mu, r] = p.mk[m];
        const pr = probs(line, mu, r);
        for (const side of noUnder(sp, m) ? ['over'] : ['over', 'under']) {
          const ps = side === 'over' ? pr.over : pr.under;
          if (ps < 0.55) continue;
          // fascia alta: anche corrette, le probabilita' oltre il 70% finora sono uscite molto meno (78% -> 50%)
          const pcs = side === 'over' ? pCal(sp, ps, m) : 1 - pCal(sp, 1 - ps, m);
          if (pcs > HI_P) continue;
          const ht = hitTable(sp, p, m, line, side);
          const h10 = ht.l10 ? ht.l10[0] / ht.l10[1] : 0;
          const hs = ht.sea && ht.sea[1] >= 5 ? ht.sea[0] / ht.sea[1] : null;
          const hv = ht.vs && ht.vs[1] >= 2 ? ht.vs[0] / ht.vs[1] : null;
          // frequenza storica (ultime 20) = quanto la giocata "vale" per il bookmaker: serve un vantaggio vero
          const k20 = v20.filter(v => side === 'over' ? v > line : v < line).length;
          const base = (k20 + 1) / (v20.length + 2);
          const d = ps - base;
          if (d < 0.07 || h10 < base - 0.05 || (hs !== null && hs < 0.45) || (hv !== null && hv < 0.4)) continue;
          const q = side === 'over' ? L0.over : L0.under;
          const has = L0.src && q;
          if (has && L0.src !== 'manuale' && !isValue(ps, q)) continue; // quota automatica senza valore: scartata
          const qm = qMin(ps);
          if (!qm && !has) continue;
          const score = Math.min(d, 0.3) - (d > 0.3 ? 0.08 : 0) + 0.15 * (h10 - base) + (hv !== null ? 0.08 * (hv - 0.5) : 0) + (isB(sp) && p.rel === 'A' ? 0.03 : 0) + (has && L0.src !== 'manuale' ? 0.5 * ev(ps, q) : 0);
          const why = [`Modello ${pct(ps)}`, `Ultime 20: ${k20}/${v20.length}`, `Ultime 10: ${ht.l10[0]}/${ht.l10[1]}`];
          if (ht.sea) why.push(`Stagione ${ht.sea[0]}/${ht.sea[1]}`);
          if (ht.vs) why.push(`vs ${oppKey(p)}: ${ht.vs[0]}/${ht.vs[1]}`);
          why.push(`Proiezione ${mu.toFixed(1)} · media ${avg.toFixed(1)}`);
          if (isB(sp) && p.rel) why.push('Affidabilità ' + REL[p.rel]);
          if (!L0.src) why.push('Linea stimata: controlla quella del tuo bookmaker');
          if (d > 0.3) why.push('Molto diversa dallo storico: verifica minuti e infortuni');
          const cand = { kind: 'p', sport: sp, score, p: ps, g: p.g, t: g.t, pl: p, m, side, line, q: has ? q : null, qm, why,
            title: p.n, pick: `${sideTxt(m, side, line)} ${label.toLowerCase()}`, ctx: `${sportCtx(sp, p)} · ${p.t} vs ${p.o} · ${fmtTime(g.t)}`,
            href: `#/g/${sp}/${p.id}/${p.g}?m=${m}` };
          if (!best || cand.score > best.score) best = cand;
        }
      }
      if (best) out.push(best);
    }
  }
  // ---------------- squadre
  const teamSports = [['soccer', gamesList('soccer')], ['nba', gamesList('nba')], ['eul', gamesList('eul')], ['nfl', gamesList('nfl')], ['nhl', gamesList('nhl')], ['mlb', gamesList('mlb')]];
  for (const [sp, all] of teamSports) {
    if (offFocus(sp)) continue; // modalita' focus: niente calcio (e altri sport fuori focus) nelle Chicche e nella multipla
    // mediana di ogni mercato nella stessa lega (calcio) o sport: per capire quando una partita e' "diversa"
    const med = {};
    for (const m of all) {
      if (!m.mk) continue;
      const grp = sp === 'soccer' ? m.lg : sp;
      for (const [k, , , p] of m.mk) ((med[grp] = med[grp] || {})[k] = med[grp][k] || []).push(p);
    }
    const median = a => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
    for (const m of all) {
      if (!m.mk || !inWin(m.t)) continue;
      const od = sp === 'soccer' ? tmOdds(m) : tmOddsG(sp, m);
      const grp = sp === 'soccer' ? m.lg : sp;
      let best = null;
      for (const [k, gname, label, p] of m.mk) {
        if (sp === 'soccer' ? !DG_TEAM_KEYS.includes(k) || xlBlock(m, k) : !DG_US_KEYS.test(k)) continue;
        const q = od[k];
        const arr = (med[grp] || {})[k] || [];
        const base = arr.length >= 4 ? median(arr) : null;
        let score;
        const manualQ = !!((S.manual[sp + '|mk|' + m.id] || {})[k]);
        if (q && !manualQ) {
          if (!(sp === 'soccer' ? isValue(p, q) && !chk12(m, k, q, p) : tmVal(m, k, p, q))) continue;
          score = 0.08 + tmE(m, k, p, q);
        } else if (q) {
          // quota scritta da te su una giocata gia' proposta: resta in elenco con il suo EV
          if (sp !== 'soccer' || base === null || p < 0.6 || p > 0.88 || p - base < 0.08) continue;
          score = (p - base) * 0.9;
        } else {
          if (sp !== 'soccer' || base === null || p < 0.6 || p > 0.88) continue;
          const d = p - base;
          if (d < 0.08) continue;
          if (!qMin(p)) continue;
          score = d * 0.9;
        }
        const why = [`Modello ${pct(p)}`];
        if (base !== null) why.push(`Media ${sp === 'soccer' ? ((S.data.leagues || {})[m.lg] || 'lega') : SPORT_LABEL[sp]}: ${pct(base)}`);
        if (sp === 'soccer' && m.lh) why.push(`Gol attesi ${m.lh.toFixed(2)}–${m.la.toFixed(2)}`);
        const hh = m.hh || [];
        if (sp === 'soccer' && hh.length >= 3 && ['gg', 'ng', 'o15', 'o25', 'u25', 'u35'].includes(k)) {
          const n = hh.filter(r => evalSoccerKey(k, [r[2], r[3]]) === true).length;
          why.push(`H2H: ${n}/${hh.length}`);
          if (n / hh.length < 0.35) continue;
          score += 0.05 * (n / hh.length - 0.5);
        }
        if (q) why.push(`Quota ${q.toFixed(2)} · EV ${sgn(tmE(m, k, p, q))}`);
        const title = sp === 'soccer' ? `${m.h} – ${m.a}` : `${m.an} @ ${m.hn}`;
        const cand = { kind: 't', sport: sp, score, p, g: m.id, t: m.t, k, q: q || null, qm: qMin(p), why, title,
          pick: sp === 'soccer' ? label : `${label} (${gname})`, ctx: `${sp === 'soccer' ? ((S.data.leagues || {})[m.lg] || 'Calcio') : SPORT_LABEL[sp]} · ${fmtTime(m.t)}`,
          href: sp === 'soccer' ? `#/partita/${m.id}` : `#/gara/${sp}/${m.id}`, mm: m };
        if (!best || cand.score > best.score) best = cand;
      }
      if (best) out.push(best);
    }
  }
  // al massimo 2 giocate per partita, le 15 migliori
  out.sort((a, b) => b.score - a.score);
  const perGame = {};
  const picks = [];
  const perSport = {}, perKind = {};
  for (const c of out) {
    // giocatori: max 6 per sport e 10 in tutto; squadre: max 6
    if ((perGame[c.g] || 0) >= 2 || (perKind[c.kind] || 0) >= (c.kind === 'p' ? 10 : 6) || (c.kind === 'p' && (perSport[c.sport] || 0) >= 6)) continue;
    perGame[c.g] = (perGame[c.g] || 0) + 1;
    perKind[c.kind] = (perKind[c.kind] || 0) + 1;
    if (c.kind === 'p') perSport[c.sport] = (perSport[c.sport] || 0) + 1;
    picks.push(c);
  }
  picks.sort((a, b) => a.t.localeCompare(b.t) || b.score - a.score);
  // multipla del giorno: le 3 giocate piu' probabili di partite diverse
  const multi = [];
  const used = new Set();
  for (const c of picks.slice().sort((a, b) => b.p - a.p)) {
    if (used.has(c.g) || c.p < 0.62) continue;
    used.add(c.g); multi.push(c);
    if (multi.length === 3) break;
  }
  return { picks, multi: multi.length >= 2 ? multi : [] };
}
function dgSel(c, q) {
  if (c.kind === 'p') {
    const p = c.pl;
    return { sport: c.sport, g: p.g, pid: p.id, m: c.m, side: c.side, line: c.line, odds: q, p: c.p, push: 0,
      label: `${p.n} ${c.pick}`, ctx: `${SPORT_LABEL[c.sport]} · ${p.t} vs ${p.o}` };
  }
  const m = c.mm;
  return { sport: c.sport, g: m.id, pid: null, m: 'tm', side: c.k, line: null, odds: q, p: c.p, push: 0,
    label: c.sport === 'soccer' ? c.pick : `${c.pick} (${m.a} @ ${m.h})`, ctx: c.title };
}
function dgCard(c, i) {
  const e = c.q ? ev(c.p, c.q) : null;
  const fs = dgSel(c, null);
  return `<div class="card" style="gap:8px">
    <div class="row between" style="align-items:flex-start;gap:8px"><a href="${c.href}" style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <span class="tiny muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.ctx)}</span><span class="b" style="font-size:14px">${esc(c.title)} · <span style="color:var(--accent)">${esc(c.pick)}</span></span></a>
      <span class="badge ${e !== null && e > 0 ? 'val' : 'no'}" style="flex-shrink:0">${pct(c.p)}</span></div>
    <div class="tiny" style="color:var(--text2);line-height:1.5">${c.why.map(esc).join(' <span class="muted">·</span> ')}</div>
    <div class="row" style="gap:8px;align-items:center">
      <span class="small" style="flex:1;color:var(--text2)">${c.qm ? `Conviene da quota <b class="mono" style="color:var(--text)">${c.qm.toFixed(2)}</b>` : 'Fuori dai limiti dello stile'}${e !== null ? ` · EV <b style="color:${e > 0 ? 'var(--accent)' : 'var(--book)'}">${sgn(e)}</b>` : ''}</span>
      <input inputmode="decimal" placeholder="quota" aria-label="Quota del tuo bookmaker per ${esc(c.title)} ${esc(c.pick)}" data-act="dgOdds" data-i="${i}" value="${c.q || ''}"
        style="height:40px;width:76px;border-radius:9px;border:1px solid var(--line);background:var(--bg);padding:0 8px;font:700 14px var(--mono);color:var(--text)">
      ${favBtn(fs, 'width:40px;height:40px')}
      </div></div>`;
}
function viewDaily(D) {
  S.daily = D.picks;
  if (!D.picks.length) return `<div class="empty">Nessuna giocata convincente per oggi con lo stile «${ST().label}». Riprova più tardi: formazioni e infortuni cambiano le stime.</div>`;
  let html = '';
  if (D.multi.length) {
    const pTot = D.multi.reduce((a, c) => a * c.p, 1);
    html += `<div class="card" style="gap:8px;border-color:var(--accent)"><div class="row between"><h2>Multipla del giorno</h2><span class="badge val">${pct(pTot)}</span></div>
      ${D.multi.map(c => `<a href="${c.href}" class="row between" style="padding:6px 0;border-top:1px solid var(--line);gap:8px"><span class="small" style="min-width:0"><b>${esc(c.title)}</b> · ${esc(c.pick)}</span><span class="mono small model b">${pct(c.p)}</span></a>`).join('')}
      <span class="small" style="color:var(--text2)">Quota giusta totale ${(1 / pTot).toFixed(2)}: conviene se il bookmaker paga almeno <b class="mono">${(1.1 / pTot).toFixed(2)}</b>.</span>
      </div>`;
  }
  html += D.picks.map(dgCard).join('');
  return html;
}

/* ------------------------------------------------------------------ ULTIME 24 ORE
   Le partite iniziate nelle ultime 36 ore, come erano prima del via (fotografia salvata dal server): le giocate
   che avevano valore (miglior mercato di squadra e prop con quota) e come sono finite. Serve a capire come
   ragiona il modello, non a giudicarlo su un solo giorno. */
function recapPicks() {
  const out = [];
  for (const snap of (S.data.recap || [])) {
    const sp = snap.s, g = snap.g;
    const title = sp === 'soccer' ? `${g.h} – ${g.a}` : `${g.an || g.a} @ ${g.hn || g.h}`;
    const ctx = (sp === 'soccer' ? ((S.data.leagues || {})[g.lg] || 'Calcio') : SPORT_LABEL[sp]) + ' · ' + fmtTime(snap.t);
    // squadra: il mercato con il valore piu' alto
    if (g.mk) {
      const od = tmOddsG(sp, g);
      let best = null;
      for (const [k, grp, lab, p] of g.mk) {
        const q = od[k];
        if (!tmVal(g, k, p, q)) continue;
        const e = tmE(g, k, p, q);
        if (!best || e > best.e) best = { k, lab, p, q, e };
      }
      if (best) out.push({ sport: sp, g: g.id, t: snap.t, title, ctx, pick: best.lab, q: best.q, p: best.p, e: best.e,
        out: legOutcome({ sport: sp, g: g.id, m: 'tm', side: best.k }), team: 1 });
    }
    // prop dei giocatori con quota del bookmaker e valore
    for (const p of snap.pl || []) {
      for (const m of Object.keys(p.odds || {})) {
        if (!p.mk || !p.mk[m]) continue;
        const e = evaluateRaw(sp, p, m);
        if (!(e.ev !== null && e.ev > 0 && e.ok)) continue;
        const leg = { sport: sp, g: g.id, pid: p.id, m, side: e.side, line: e.line };
        const o = legOutcome(leg);
        out.push({ sport: sp, g: g.id, t: snap.t, title: p.n, ctx: title + ' · ' + fmtTime(snap.t), pick: `${e.side === 'under' ? 'Under' : 'Over'} ${e.line} ${mkLabel(sp, m)}`,
          q: e.odds, p: e.p, e: e.ev, out: o, actual: leg.actual, unit: mkLabel(sp, m).toLowerCase(), line: e.line });
      }
    }
  }
  return out.sort((a, b) => b.t.localeCompare(a.t) || b.e - a.e);
}
/** Storico dei consigli negli ultimi 30 giorni, chiusi dal server con i risultati veri: bilancio per sport e mercato */
function viewTrack() {
  const T = (S.data.track || []).filter(x => x[6] === 'W' || x[6] === 'L');
  if (!T.length) return '<div class="empty">Lo storico si riempie da adesso: ogni giocata con valore viene registrata prima del via e chiusa con il risultato. Torna tra qualche giorno.</div>';
  const agg = list => { const n = list.length, w = list.filter(x => x[6] === 'W').length, pr = list.reduce((a, x) => a + (x[6] === 'W' ? x[3] - 1 : -1), 0), ex = list.reduce((a, x) => a + x[4], 0); return { n, w, pr, ex, roi: n ? pr / n : 0 }; };
  const by = key => { const g = {}; for (const x of T) (g[key(x)] = g[key(x)] || []).push(x); return Object.entries(g).map(([k, l]) => [k, agg(l)]).sort((a, b) => b[1].n - a[1].n); };
  const A = agg(T);
  const col = r => r >= 0.03 ? 'var(--good)' : r <= -0.03 ? 'var(--bad2)' : 'var(--text)';
  const table = (rows, h) => `<div class="trow head"><span>${h || 'Mercato'}</span><span>Giocate</span><span>Vinte</span><span>Rendim.</span></div>${rows.map(([k, a]) =>
    `<div class="trow"><span class="nm">${esc(k)}</span><span>${a.n}</span><span>${a.w} <small class="muted">/${a.ex.toFixed(0)}</small></span><b style="color:${col(a.roi)}">${a.roi >= 0 ? '+' : ''}${(a.roi * 100).toFixed(0)}%</b></div>`).join('')}`;
  return `<div class="card" style="gap:6px"><div class="grid3">
      <div class="kv"><span>Giocate (30 gg)</span><span>${A.n}</span></div>
      <div class="kv"><span>Vinte</span><span>${A.w} <small class="muted" style="font-size:11px">attese ${A.ex.toFixed(0)}</small></span></div>
      <div class="kv"><span>Rendimento</span><span style="color:${col(A.roi)}">${A.roi >= 0 ? '+' : ''}${(A.roi * 100).toFixed(1)}%</span></div></div>
      <p class="note" style="margin:0">Rendimento = guadagno medio per euro giocato (1 € su ogni giocata). «Attese» = quante ne avrebbe vinte il modello se fosse perfetto. Servono almeno 50-100 giocate per un mercato prima di fidarsi del numero.</p></div>
    <div class="card" style="gap:0"><div class="kicker" style="padding-bottom:6px">Per sport</div>${table(by(x => SPORT_LABEL[x[1]] || x[1]), 'Sport')}</div>
    <div class="card" style="gap:0"><div class="kicker" style="padding-bottom:6px">Per mercato</div>${table(by(x => x[2]))}</div>
    <div class="card" style="gap:0"><div class="kicker" style="padding-bottom:6px">Per quota</div>${table(by(x => x[3] < 1.7 ? 'Sotto 1.70' : x[3] < 2.2 ? '1.70 – 2.20' : 'Sopra 2.20'), 'Quota')}</div>
    ${trackList(T)}`;
}
/** Le singole giocate dello storico: cosa si era consigliato e com'e' finita */
function trackList(T) {
  const F = S.trF || 'all';
  const rows = T.filter(x => F === 'all' || x[6] === F);
  const lim = S.trLim || 40;
  const w = T.filter(x => x[6] === 'W').length;
  return `<div class="card" style="gap:0"><div class="kicker" style="padding-bottom:4px">Giocata per giocata</div>
    ${resFilter('trF', F, { all: T.length, W: w, L: T.length - w })}
    ${rows.slice(0, lim).map(x => { const ok = x[6] === 'W'; const d = String(x[9] || x[0]);
      return `<div class="trl"><span class="tiny muted">${esc(d.slice(8, 10) + '/' + d.slice(5, 7))}</span>
        <span class="trl-tx"><b>${esc(x[7] || x[2])}</b><small>${esc(x[2])} · quota ${(+x[3]).toFixed(2)}${x[8] !== '' && x[8] != null ? ` · <b style="color:${ok ? 'var(--good)' : 'var(--bad2)'}">${/-/.test(String(x[8])) ? 'finale ' : 'fatto '}${esc(x[8])}</b>` : ''}</small></span>
        <span class="trl-o ${ok ? 'w' : 'l'}">${ok ? '✓' : '✗'}</span></div>`; }).join('') || '<p class="note">Nessuna giocata con questo filtro.</p>'}
    ${rows.length > lim ? `<button class="btn ghost small" data-act="trMore">Mostra altre (${rows.length - lim})</button>` : ''}
    ${T.some(x => !x[7]) ? '<p class="note" style="margin:6px 0 0">Le giocate più vecchie non hanno il dettaglio: compare per quelle registrate da ora in poi.</p>' : ''}</div>`;
}
/** Filtro Tutte / Vinte / Perse (ultime 24 ore e 30 giorni) */
const resFilter = (act, cur, n) => `<div class="chips" style="margin:2px 0 4px">${[['all', 'Tutte'], ['W', 'Vinte ✓'], ['L', 'Perse ✗']].map(([k, l]) =>
  `<button class="chip ${cur === k ? 'on' : ''}" data-act="${act}" data-v="${k}">${l}${n && n[k] != null ? ' (' + n[k] + ')' : ''}</button>`).join('')}</div>`;
function viewRecap() {
  const L0 = recapPicks();
  const F = S.rcF || 'all';
  const L = F === 'all' ? L0 : L0.filter(x => (F === 'W' ? x.out === 'won' : x.out === 'lost'));
  if (!L.length) return '<div class="empty">Nessuna giocata con valore nelle partite delle ultime 24 ore (oppure i dati non sono ancora stati salvati: la sezione si riempie dal prossimo aggiornamento).</div>';
  const done = L0.filter(x => x.out === 'won' || x.out === 'lost');
  const won = done.filter(x => x.out === 'won').length;
  const pl = done.reduce((a, x) => a + (x.out === 'won' ? x.q - 1 : -1), 0);
  const expW = done.reduce((a, x) => a + x.p, 0);
  const res = x => x.actual != null ? ` · <b style="color:${x.out === 'won' ? 'var(--good)' : x.out === 'lost' ? 'var(--bad2)' : 'var(--text)'}">fatto ${x.actual} ${esc(x.unit || '')}</b> (linea ${x.line})` : '';
  const badge = o => o === 'won' ? '<span class="badge val">✓ Vinta</span>' : o === 'lost' ? '<span class="badge" style="background:rgba(255,90,90,.15);color:#FF8A8A">✗ Persa</span>'
    : o === 'void' ? '<span class="badge no">Annullata</span>' : '<span class="badge no">In attesa</span>';
  const score = x => { const R = ((S.results || {})[x.sport] || {})[x.g]; return R && R.s ? ` · finale ${x.sport === 'soccer' ? R.s[0] + '–' + R.s[1] : R.s[1] + '–' + R.s[0]}` : ''; };
  return `<div class="card" style="gap:6px"><div class="grid3">
      <div class="kv"><span>Giocate chiuse</span><span>${done.length}</span></div>
      <div class="kv"><span>Vinte</span><span style="color:var(--good)">${won} <small class="muted" style="font-size:11px">attese ${expW.toFixed(1)}</small></span></div>
      <div class="kv"><span>Bilancio (1 € l'una)</span><span style="color:${pl >= 0 ? 'var(--good)' : 'var(--bad2)'}">${pl >= 0 ? '+' : ''}${pl.toFixed(2)} €</span></div></div>
      <p class="note" style="margin:0">«Attese» = quante ne avrebbe dovute vincere il modello. Su un giorno solo conta molto la fortuna: guardale per capire il ragionamento, non per giudicarlo.</p></div>
    ${resFilter('rcF', F, { all: L0.length, W: won, L: done.length - won })}
    ${L.length ? '' : '<div class="empty">Nessuna giocata con questo filtro.</div>'}
    ${L.map(x => `<div class="card" style="gap:4px;padding:10px 12px"><div class="row between" style="gap:8px;align-items:flex-start">
      <span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="tiny muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.ctx)}${score(x)}</span>
        <span class="b" style="font-size:14px">${esc(x.title)} · <span style="color:var(--accent)">${esc(x.pick)}</span></span>
        <span class="tiny" style="color:var(--text2)">Quota <b class="mono">${x.q.toFixed(2)}</b> · modello ${pct(x.p)} · valore ${sgn(x.e)}${res(x)}</span></span>${badge(x.out)}</div></div>`).join('')}`;
}
function chSeg(tab, C) {
  return `<div class="chips">${[['giorno', 'Oggi'], ['occ', 'Occasioni'], ['ieri', 'Ieri'], ['storico', '30 giorni']].map(([k, l]) =>
    `<button class="chip ${tab === k ? 'on' : ''}" data-act="chTab" data-v="${k}">${l}</button>`).join('')}</div>`;
}
function viewChicche() {
  // schede rimaste: Oggi, Occasioni, Ieri, 30 giorni (Valore ed Errori tolte)
  if (!['giorno', 'occ', 'ieri', 'storico'].includes(S.chTab)) S.chTab = 'giorno';
  const C = {};
  const tab = S.chTab;
  const D = tab === 'giorno' ? buildDaily() : null;
  if (tab === 'storico') {
    return header('Chicche', 'Le occasioni del giorno') + `<div style="padding:0 16px">${chSeg(tab, C)}</div></header>
      <main>${viewTrack()}${updatedLine()}</main>`;
  }
  if (tab === 'occ' || tab === 'controllo') {
    const O = occasions();
    return header('Chicche', 'Le occasioni del giorno') + `<div style="padding:0 16px">${chSeg('occ', C)}</div></header>
      <main><p class="note">Giocatori di basket che stasera possono fare più del solito in un mercato, con i motivi: difesa avversaria debole per il loro ruolo, più minuti per le assenze, forma, precedenti. «Over» è la linea vicina alla loro media (quella che di solito mette il bookmaker) o quella vera se c'è la quota. Controlla sempre le formazioni.</p>
      ${O.length ? O.slice(0, 30).map(occCard).join('') : '<div class="empty">Nessuna occasione chiara per le partite di oggi.</div>'}${updatedLine()}</main>`;
  }
  if (tab === 'ieri') {
    return header('Chicche', 'Le occasioni del giorno') + `<div style="padding:0 16px">${chSeg(tab, C)}</div></header>
      <main>${viewRecap()}${updatedLine()}</main>`;
  }
  const list = C[tab] || [];
  S.chicche = list.map(x => x);
  const intro = {
    giorno: `Le giocate più solide delle partite di oggi, anche senza quote: probabilità alta del modello confermata dalle ultime partite e dai precedenti. Per i giocatori la linea è quella probabile del bookmaker (la media recente), se non hai scritto la tua. Scrivi la quota che trovi: se è sopra «conviene da quota» la giocata ha valore (stile «${ST().label}»).`,
    valore: `Le occasioni in cui la stima (modello + quota del bookmaker) supera la probabilità della quota. Stile «${ST().label}»: solo quote fino a ${ST().maxO.toFixed(2)} e probabilità da ${pct(ST().minP)} in su (lo cambi nella Schedina). Le voci «Da verificare» hanno un valore così alto che quasi sempre manca un dato: controlla prima di giocare.`,
    errori: 'Quote di un bookmaker più alte della quota «giusta» del mercato (Pinnacle senza margine, o la media dei bookmaker). Non dipende dal modello: è il segnale più affidabile. Richiede le quote automatiche (chiave ODDS_API_KEY).',
    controllo: 'Nessuna quota necessaria: giocatori la cui proiezione per stasera è molto diversa dalla media recente, per l\'avversario, i minuti o il contesto. Le linee dei bookmaker spesso seguono la media: confrontale con queste proiezioni.',
  }[tab];
  const rows = list.map((c, i) => `<div class="card" style="gap:8px">
      <div class="row between" style="align-items:flex-start"><a href="${c.href}" style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="b" style="font-size:15px">${esc(c.title)}</span>
        <span class="small" style="color:var(--text2)">${c.sub}</span><span class="tiny muted">${esc(c.ctx)}</span></a>${c.badge}</div>
      <div class="row" style="gap:8px">${c.sel && c.sel.odds ? `` : '<span style="flex:1"></span>'}${c.sel || c.fsel ? favBtn(c.sel || c.fsel, 'width:40px;height:40px') : ''}</div></div>`).join('');
  const empty = {
    valore: 'Nessuna occasione al momento. Inserisci le quote del tuo bookmaker (anche con «Incolla quote») e torna qui.',
    errori: 'Nessun errore di quota trovato. Servono le quote automatiche: aggiungi la chiave ODDS_API_KEY su GitHub (vedi README).',
    controllo: 'Nessuna differenza rilevante nelle prossime partite.',
  }[tab];
  return header('Chicche', 'Le occasioni del giorno') + `<div style="padding:0 16px">${chSeg(tab, C)}</div></header>
    <main><p class="note">${intro}</p>${D ? viewDaily(D) : rows || `<div class="empty">${empty}</div>`}${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ vista: giocatori
// ------------------------------------------------------------------ CLASSIFICA per categoria
/* "Chi fa piu' rimbalzi stasera?": giocatori ordinati per proiezione, per probabilita' di arrivare a una soglia
   (es. 10+ rimbalzi), per frequenza nelle ultime 10 o per media stagionale. */
const RANK_T = {
  nba: { pts: [10, 15, 20, 25, 30, 35], reb: [4, 6, 8, 10, 12, 15], ast: [3, 5, 7, 9, 11], fg3m: [1, 2, 3, 4, 5], blk: [1, 2, 3], stl: [1, 2, 3],
    tov: [1, 2, 3, 4], pra: [20, 25, 30, 35, 40, 45], pr: [15, 20, 25, 30, 35], pa: [15, 20, 25, 30, 35], ra: [6, 8, 10, 12, 15] },
  soccer: { shots: [1, 2, 3, 4], sot: [1, 2, 3], fc: [1, 2, 3], fs: [1, 2, 3], ga: [1, 2] },
};
RANK_T.eul = Object.fromEntries(Object.entries(RANK_T.nba).filter(([k]) => EUL_MK.includes(k)));
/* ------------------------------------------------------------------ FILTRI (cerca giocate)
   Combina le condizioni come si vuole: in forma (ultime 5/10), contro quell'avversario (H2H), stagione, difesa
   avversaria (DvP), solo con la quota del bookmaker. La linea e' quella del bookmaker se c'e', altrimenti quella stimata. */
const SCR_OPTS = {
  l5: ['U5', [0, 0.6, 0.8, 1]], l10: ['U10', [0, 0.6, 0.7, 0.8]], vs: ['H2H', [0, 0.5, 0.67, 0.8]], sea: ['Stagione', [0, 0.55, 0.65, 0.75]],
};
const SCR_SORT = [['l10', 'U10'], ['l5', 'U5'], ['vs', 'H2H'], ['vsAvg', 'Media H2H'], ['edge', 'Proiez. − linea'], ['sea', 'Stagione'], ['mx', 'Matchup']];
function screenView(sport, m, plist) {
  const F = S.scr || (S.scr = LS.get('scr', { l5: 0, l10: 0.6, vs: 0, sea: 0, dvp: 0, odds: 0, sort: 'l10' }));
  const off = L_OFF[sport];
  const fr = x => x ? x[0] / x[1] : null;
  const rows = [];
  for (const p of plist) {
    if (!p.mk[m] || (p.st && /^(out|assente)/i.test(p.st))) continue;
    const L = lineFor(sport, p, m);
    if (F.odds && !(L.src && L.src !== 'manuale' && L.over)) continue;
    const ht = hitTable(sport, p, m, L.line, 'over');
    const v = { l5: fr(ht.l5), l10: fr(ht.l10), vs: ht.vs && ht.vs[1] >= 2 ? fr(ht.vs) : null, sea: fr(ht.sea) };
    let ok = true;
    for (const k of Object.keys(SCR_OPTS)) if (F[k] && !(v[k] != null && v[k] >= F[k] - 1e-9)) ok = false;
    const dv = dvpRank(sport, p.o, m, p.pos);
    if (F.dvp && !(dv && dv.r > dv.n * 2 / 3)) ok = false;
    const mg = mxGrade(sport, p, m);
    if (F.mxf && !(mg && (mg.g === 'A' || mg.g === 'B'))) ok = false;
    if (!ok) continue;
    const vsRows = withM(sport, m, gamesOf(sport, p)).filter(r => r[1] === oppKey(p)).slice(0, 10).map(r => marketValue(sport, m, r, off));
    const e = evaluate(sport, p, m);
    rows.push({ p, e, v, mx: mg ? mg.s : null, vsAvg: vsRows.length ? vsRows.reduce((a, b) => a + b, 0) / vsRows.length : null, nVs: vsRows.length, edge: p.mk[m][0] - Number(L.line) });
  }
  const key = F.sort || 'l10';
  const val = r => key === 'vsAvg' ? (r.vsAvg ?? -1) : key === 'mx' ? (r.mx ?? -9) : key === 'edge' ? r.edge : (r.v[key] ?? -1);
  rows.sort((a, b) => val(b) - val(a) || (b.v.l10 ?? 0) - (a.v.l10 ?? 0));
  const chip = (k, x, lab) => `<button class="chip ${F[k] === x ? 'on' : ''}" data-act="scr" data-k="${k}" data-v="${x}">${lab}</button>`;
  const ctrl = `<div class="fpanel">
    ${Object.entries(SCR_OPTS).map(([k, [lab, opts]]) => `<div class="frow"><span class="small muted">${lab}</span>${opts.map(x => chip(k, x, x ? '≥ ' + Math.round(x * 100) + '%' : 'Tutti')).join('')}</div>`).join('')}
    <div class="frow"><span class="small muted">Altro</span>${isB(sport) ? chip('dvp', F.dvp ? 0 : 1, 'Difesa debole (DvP 21°-30°)').replace('chip ', `chip ${F.dvp ? 'on' : ''} `).replace(' on on', ' on') : ''}${isB(sport) ? chip('mxf', F.mxf ? 0 : 1, 'Matchup favorevole (A-B)').replace('chip ', `chip ${F.mxf ? 'on' : ''} `).replace(' on on', ' on') : ''}${chip('odds', F.odds ? 0 : 1, 'Solo con quota').replace('chip ', `chip ${F.odds ? 'on' : ''} `).replace(' on on', ' on')}</div>
    <div class="frow"><span class="small muted">Ordina</span>${SCR_SORT.map(([k, l]) => `<button class="chip ${key === k ? 'on' : ''}" data-act="scrSort" data-v="${k}">${l}</button>`).join('')}</div></div>`;
  const shown = rows.slice(0, 50);
  const list = shown.map(r => playerRow(sport, r.p, m, r.e, false).replace('</a>', r.nVs ? `<div class="tiny muted" style="margin-top:-2px">vs ${esc(r.p.o)}: media ${r.vsAvg.toFixed(1)} in ${r.nVs} partite · linea ${r.e.line}</div></a>` : '</a>')).join('');
  const PR = LS.get('scrPresets', []);
  const desc = `${mkLabel(sport, m)}${Object.entries(SCR_OPTS).filter(([k]) => F[k]).map(([k, [lab]]) => ` · ${lab}≥${Math.round(F[k] * 100)}`).join('')}${F.dvp ? ' · DvP' : ''}${F.odds ? ' · quota' : ''}`;
  const presets = `<div class="frow"><span class="small muted">Salvati</span>${PR.map((x, i) => `<button class="chip" data-act="scrLoad" data-v="${i}">★ ${esc(x.d)}</button><button class="chip" style="padding:0 8px" data-act="scrDel" data-v="${i}" aria-label="Elimina">✕</button>`).join('')}<button class="chip" data-act="scrSave" data-k="${sport}" data-m="${m}" data-d="${esc(desc)}">+ Salva questa ricerca</button></div>`;
  return `${presets}${ctrl}<div class="row between"><span class="small muted">${rows.length} giocatori trovati</span>${rows.length > 50 ? '<span class="tiny muted">mostro i primi 50</span>' : ''}</div>
    ${list || '<div class="empty">Nessun giocatore con questi filtri: prova ad allentarne uno.</div>'}`;
}
function rankThresholds(sport, m, rows) {
  if (BERNOULLI.has(m)) return [];
  const pre = (RANK_T[sport] || {})[m];
  if (pre) return pre;
  // altri mercati: soglie dai valori proiettati (mediana, 75° e 90° percentile)
  const mus = rows.map(r => r.p.mk[m][0]).sort((a, b) => a - b);
  if (!mus.length) return [1];
  const q = f => Math.max(1, Math.ceil(mus[Math.min(mus.length - 1, Math.floor(f * mus.length))]));
  return [...new Set([q(0.5), q(0.75), q(0.9)])].sort((a, b) => a - b);
}
const RANK_SORTS = [['proj', 'Proiezione'], ['prob', 'Probabilità soglia'], ['l10', 'Ultime 10'], ['avg', 'Media stagione']];
function rankView(sport, m, plist) {
  ensureHist();
  const [t0, t1] = dgWindow();
  const gT = {};
  for (const g of gamesList(sport)) gT[g.id] = g.t;
  let rows = plist.filter(p => p.mk[m] && !(p.st && /^(out|assente)/i.test(p.st)))
    .filter(p => S.rankDay !== 'oggi' || (() => { const x = new Date(gT[p.g]).getTime(); return x > t0 - 3 * 3600000 && x <= t1; })())
    .map(p => ({ p }));
  const bern = BERNOULLI.has(m);
  const ths = rankThresholds(sport, m, rows);
  const key = sport + '|' + m;
  let T = (S.rankT || {})[key];
  if (!ths.includes(T)) T = ths[Math.floor((ths.length - 1) / 2)];
  const off = L_OFF[sport];
  const ss = seasonStart(sport);
  for (const r of rows) {
    const [mu, rr] = r.p.mk[m];
    r.mu = mu;
    r.prob = bern ? 1 - Math.exp(-mu) : probs(T - 0.5, mu, rr).over;
    const hist = withM(sport, m, gamesOf(sport, r.p));
    const v10 = hist.slice(0, 10).map(g => marketValue(sport, m, g, off));
    r.l10 = v10.length ? [v10.filter(v => bern ? v > 0 : v >= T).length, v10.length] : null;
    const seas = hist.filter(g => g[0] >= ss).map(g => marketValue(sport, m, g, off));
    const base = seas.length >= 3 ? seas : hist.slice(0, 20).map(g => marketValue(sport, m, g, off));
    r.avg = base.length ? base.reduce((a, b) => a + b, 0) / base.length : null;
    r.t = gT[r.p.g];
  }
  const sk = S.rankSort || 'proj';
  const val = r => sk === 'prob' ? r.prob : sk === 'l10' ? (r.l10 ? r.l10[0] / r.l10[1] + r.prob / 100 : -1) : sk === 'avg' ? (r.avg ?? -1) : (bern ? r.prob : r.mu);
  rows.sort((a, b) => val(b) - val(a));
  const shown = rows.slice(0, 60);
  const lab = mkLabel(sport, m).toLowerCase();
  const thHead = bern ? 'Prob.' : `${T}+`;
  const list = shown.map((r, i) => {
    const p = r.p;
    const fs = { sport, g: p.g, pid: p.id, m, side: 'over', line: bern ? 0.5 : T - 0.5, label: `${p.n} ${bern ? 'Sì' : 'Over ' + (T - 0.5)} ${lab}`, ctx: `${SPORT_LABEL[sport]} · ${p.t} vs ${p.o}` };
    const col = x => x >= 0.6 ? 'var(--model)' : x <= 0.35 ? 'var(--muted)' : 'var(--text2)';
    return `<a href="#/g/${sport}/${esc(p.id)}/${esc(p.g)}?m=${m}" style="display:grid;grid-template-columns:22px minmax(0,1fr) 46px 46px 40px 30px;gap:6px;align-items:center;padding:9px 0;border-top:1px solid var(--line)">
      <span class="mono tiny muted">${i + 1}</span>
      <span style="display:flex;flex-direction:column;gap:1px;min-width:0"><span class="b" style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.n)}${p.st ? ` <span class="tiny" style="color:var(--book)">${esc(p.st)}</span>` : ''}</span>
        <span class="tiny muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.t)} vs ${esc(p.o)} · ${esc((fmtTime(r.t).match(/\d\d:\d\d$/) || [''])[0])}${isB(sport) ? ' · ' + p.m.toFixed(0) + ' min' : sport === 'soccer' ? ' · tit. ' + pct(p.ps) : ''}</span></span>
      <span class="mono small b model" style="text-align:right">${bern ? pct(r.prob) : r.mu.toFixed(1)}</span>
      <span class="mono small b" style="text-align:right;color:${col(r.prob)}">${pct(r.prob)}</span>
      <span class="mono tiny" style="text-align:right;color:${r.l10 ? col(r.l10[0] / r.l10[1]) : 'var(--muted)'}">${r.l10 ? r.l10[0] + '/' + r.l10[1] : '—'}</span>
      ${favBtn(fs, 'width:30px;height:30px')}</a>`;
  }).join('');
  const controls = `<div class="chips">${[['oggi', 'Oggi'], ['tutte', 'Prossimi giorni']].map(([k, l]) => `<button class="chip ${(S.rankDay || 'oggi') === k ? 'on' : ''}" data-act="rankDay" data-v="${k}">${l}</button>`).join('')}</div>
    ${ths.length ? `<div class="chips"><span class="small muted" style="align-self:center;flex-shrink:0">Soglia</span>${ths.map(t => `<button class="chip ${t === T ? 'on' : ''}" data-act="rankT" data-k="${esc(key)}" data-v="${t}">${t}+</button>`).join('')}</div>` : ''}
    <div class="chips"><span class="small muted" style="align-self:center;flex-shrink:0">Ordina</span>${RANK_SORTS.filter(x => !(bern && x[0] === 'prob')).map(([k, l]) => `<button class="chip ${sk === k ? 'on' : ''}" data-act="rankSort" data-v="${k}">${l}</button>`).join('')}</div>`;
  const body = rows.length ? `<div class="card" style="gap:0">
      <div style="display:grid;grid-template-columns:22px minmax(0,1fr) 46px 46px 40px 30px;gap:6px;padding-bottom:6px" class="tiny muted">
        <span>#</span><span>Giocatore</span><span style="text-align:right">${bern ? 'Prob.' : 'Proiez.'}</span><span style="text-align:right">${esc(thHead)}</span><span style="text-align:right">U10</span><span></span></div>
      ${list}</div>
      <p class="note">${bern ? 'Probabilità del modello.' : `${esc(thHead)} = probabilità del modello di arrivare ad almeno ${T} ${esc(lab)} (cioè Over ${T - 0.5}). U10 = volte che ci è arrivato nelle ultime 10 partite.`} Il cuore salva la giocata nei Preferiti; tocca un giocatore per la scheda completa.${rows.length > 60 ? ` Mostrati i primi 60 di ${rows.length}.` : ''}</p>`
    : `<div class="empty">Nessun giocatore ${S.rankDay === 'tutte' ? 'nei prossimi giorni' : 'nelle partite di oggi'} per ${esc(lab)}.${S.rankDay === 'tutte' ? '' : ' Prova «Prossimi giorni».'}</div>`;
  return { controls, body };
}

function viewPlayers(q) {
  ensureHist(); // storico completo (H2H, U20, stagione) anche negli elenchi
  const segHtml = sportSeg(false);
  const sport = S.sport;
  if (q.g !== undefined) {
    S.game = q.g;
    for (const sp of PROP_SPORTS) if (gamesList(sp).some(x => x.id === q.g)) { S.sport = sp; return viewPlayers({}); }
  }
  const mSel = mkOf(sport), trend = mSel === 'trend';
  const m = trend ? DEFAULT_MK[sport] : mSel;
  const term = normTxt(S.search).trim();
  const toks = term ? term.split(/\s+/) : [];
  // cercando un nome si mostrano tutti i giocatori, anche senza il mercato selezionato
  const all = players(sport).filter(p => p.mk && (p.mk[m] || toks.length));
  const games = gamesList(sport).map(g => sport === 'soccer' ? [g.id, `${g.h} – ${g.a}`, g.t] : [g.id, `${g.a} @ ${g.h}`, g.t]);
  games.sort((a, b) => a[2].localeCompare(b[2]));
  if (S.game && !games.some(g => g[0] === S.game)) S.game = '';
  // partite da guardare: quella aperta dal link, altrimenti le partite scelte (📌), altrimenti la giornata scelta
  const gT = {};
  for (const [id, , t] of games) gT[id] = t;
  const pins = pinned();
  const pinsHere = games.filter(g => pins[g[0]]).length;
  const gOk = id => S.game ? id === S.game : pinsHere ? !!pins[id] : (!S.gDaySel || S.gDaySel === 'pin' || gDay(gT[id]) === S.gDaySel);
  let rows = all.filter(p => gOk(p.g) && (!toks.length || toks.every(t => normTxt(p.n + ' ' + p.t + ' ' + p.o).includes(t))))
    .map(p => { const mm = p.mk[m] ? m : mkList(sport, p)[0][0]; return { p, mm, e: evaluate(sport, p, mm) }; });
  const viewSeg = `<div class="seg small">${[['schede', 'Schede'], ['filtri', '🔎 Filtri'], ['classifica', 'Classifica']].map(([k, l]) => `<button class="${(S.plView || 'schede') === k ? 'on' : ''}" data-act="plView" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (S.plView === 'filtri') {
    const R = screenView(sport, m, all.filter(p => gOk(p.g)));
    return header('Prop giocatori', 'Cerca con i filtri', null, `<div class="row">${searchBtn()}</div>`) + `<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">
    ${segHtml}${viewSeg}
    <div class="chips">${MARKETS[sport].map(([k, l]) => `<button class="chip ${k === m ? 'on' : ''}" data-act="market" data-v="${k}">${l}</button>`).join('')}</div>
    ${gameStrip(sport, games)}</div></header>
    <main>${R}${updatedLine()}</main>`;
  }
  if (S.plView === 'classifica' && !toks.length) {
    const R = rankView(sport, m, all.filter(p => gOk(p.g)));
    return header('Prop giocatori', 'Classifica per categoria', null, `<div class="row"><a class="iconbtn" href="#/incolla" aria-label="Incolla quote">${ICON_PASTE}</a>${searchBtn()}</div>`) + `<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">
    ${segHtml}${viewSeg}
    <div class="chips">${MARKETS[sport].map(([k, l]) => `<button class="chip ${k === m ? 'on' : ''}" data-act="market" data-v="${k}">${l}</button>`).join('')}</div>
    ${R.controls}
    <select class="sel" aria-label="Partita" data-act="game"><option value="">Tutte le partite</option>${games.map(([id, l, t]) => `<option value="${esc(id)}" ${id === S.game ? 'selected' : ''}>${esc(l)} · ${esc(fmtTime(t))}</option>`).join('')}</select></div></header>
    <main>${R.body}${updatedLine()}</main>`;
  }
  if (trend && !toks.length) {
    // Trend: tutte le giocate consigliate della giornata, di tutti i mercati, mescolate (le migliori prima)
    rows = [];
    for (const p of players(sport)) {
      if (!gOk(p.g)) continue;
      if (p.st && /out|assente|dubbio|questionable|doubtful/i.test(p.st)) continue;
      for (const [mm] of mkList(sport, p)) {
        const e = evaluate(sport, p, mm);
        if (e.ev !== null && e.ev > 0 && e.ok) rows.push({ p, mm, e, tr: 1 });
        else if (S.trOff && (e.mo || e.ver) && e.odds && !e.ulow && !e.black && !e.unrel && !e.fo && playable(e.p, e.odds)) {
          // spenta: EV del solo modello, solo come informazione (in grigio, dopo quelle con valore)
          const raw = ev(e.p, e.odds, e.push || 0);
          if (raw > 0 && raw <= 0.3) rows.push({ p, mm, e: Object.assign({}, e, { offEv: raw }), tr: 1, off: 1 });
        }
      }
    }
  }
  if (S.onlyValue) rows = rows.filter(r => r.e.ev !== null && r.e.ev > 0 && r.e.ok);
  if (S.onlyForm) rows = rows.filter(r => isForm(r.p));
  if (S.onlyUp) rows = rows.filter(r => r.p.up);
  rows.sort((a, b) => {
    if (a.tr && b.tr) return (a.off || 0) - (b.off || 0) || (b.off ? b.e.offEv - a.e.offEv : b.e.ev - a.e.ev);
    if (S.sort === 'valore') {
      const av = a.e.ev === null ? -9 : a.e.ev, bv = b.e.ev === null ? -9 : b.e.ev;
      if (av !== bv) return bv - av;
    }
    if (S.sort === 'matchup' && isB(sport)) {
      const mx = r => r.mx !== undefined ? r.mx : (r.mx = (mxGrade(sport, r.p, r.mm || m) || { s: -9 }).s);
      const d = mx(b) - mx(a);
      if (d) return d;
    }
    return b.e.mu - a.e.mu;
  });
  const lim = S.limit || 40;
  const shown = rows.slice(0, lim);
  const firstOff = shown.findIndex(r => r.off);
  const list = (firstOff === 0 ? `<div class="empty" style="padding:12px 8px">Nessuna giocata consigliata per ora. ${esc(noValueWhy(sport))}</div>` : '') + shown.map(({ p, e, mm, tr, off }, i) => (i === firstOff ? `<div class="kicker" style="margin:14px 4px 4px">Spente: solo informazione</div><p class="small muted" style="margin:0 4px 6px">EV del solo modello, dove sulle linee vere non batte il mercato (o non è ancora misurato). Non sono giocate consigliate.</p>` : '') +
    (off ? `<div class="offrow">${playerRow(sport, p, mm, e, true)}</div>` : playerRow(sport, p, mm, e, tr || mm !== m))).join('') ||
    (trend ? `<div class="empty">Nessuna giocata consigliata per ora. ${esc(noValueWhy(sport))}${S.trOff ? '' : ' Tocca «👁 Anche spente» per vedere quelle con EV positivo del solo modello, come informazione.'}</div>` : '<div class="empty">Nessun giocatore per questi filtri.</div>');
  return header('Prop giocatori', 'Statistiche giocatori', null, `<div class="row"><a class="iconbtn" href="#/incolla" aria-label="Incolla quote">${ICON_PASTE}</a>${searchBtn()}</div>`) + `<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">
    ${segHtml}${viewSeg}
    <div class="chips"><button class="chip ${trend ? 'on' : ''}" data-act="market" data-v="trend">🔥 Trend</button>${MARKETS[sport].map(([k, l]) => `<button class="chip ${!trend && k === m ? 'on' : ''}" data-act="market" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="row">
      <input class="search" type="search" placeholder="Cerca giocatore o squadra" aria-label="Cerca giocatore o squadra" data-act="search" value="${esc(S.search)}">
    </div>
    ${gameStrip(sport, games)}
    <div class="row wrap">
      ${games.length < 2 ? '' : ''}
      <button class="chip ${S.onlyValue ? 'on' : ''}" data-act="onlyValue" data-v="${S.onlyValue ? 0 : 1}">Solo valore</button>
      <button class="chip ${S.onlyForm ? 'on' : ''}" data-act="onlyForm">🔥 In forma</button>
      <button class="chip ${S.onlyUp ? 'on' : ''}" data-act="onlyUp">📈 In crescita</button>${trend ? `<button class="chip ${S.trOff ? 'on' : ''}" data-act="trOff">👁 Anche spente</button>` : ''}
      <button class="chip ${S.compact ? 'on' : ''}" data-act="compact">${S.compact ? '☰ Compatta' : '▤ Estesa'}</button>
      <button class="chip" data-act="sort">Ordina: ${S.sort === 'valore' ? 'valore' : S.sort === 'matchup' && isB(sport) ? 'matchup' : 'proiezione'}</button>
    </div></div></header>
    <main>${list}${rows.length > lim ? `<div class="row" style="gap:8px"><button class="btn ghost" style="flex:1" data-act="more">Mostra altri ${Math.min(40, rows.length - lim)}</button><button class="btn ghost" style="flex:1" data-act="moreAll">Mostra tutti (${rows.length})</button></div>` : ''}
    <a class="btn ghost small" href="#/testo">📋 Elenco completo in testo</a>
    <p class="note">Senza quote la linea mostrata è quella più vicina alla proiezione. Inserisci linea e quota del tuo bookmaker nella scheda del giocatore per vedere il valore.</p>${updatedLine()}</main>`;
}
// ------------------------------------------------------------------ SCHEDE GIOCATORE (foto, percentuali, grafico a barre)
const HS_PATH = { nba: 'nba', soccer: 'soccer', nfl: 'nfl', nhl: 'nhl', mlb: 'mlb' };
/** Foto del giocatore (archivio pubblico ESPN), con le iniziali se manca */
function headshot(sport, p, size) {
  const id = String(p.id).replace(/\D/g, '');
  const sz = size || 46;
  // p.ph = foto trovata dal server fuori da ESPN (calciatori senza foto ESPN)
  const src = p.ph ? p.ph : (id && HS_PATH[sport] ? `https://a.espncdn.com/combiner/i?img=/i/headshots/${HS_PATH[sport]}/players/full/${id}.png&w=${sz * 3}&h=${Math.round(sz * 2.2)}` : '');
  return `<span class="hs" style="width:${sz}px;height:${sz}px"><span>${esc(initials(p.n))}</span>${src ? `<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(src)}" ${p.ph ? 'class="ph"' : ''} onerror="this.remove()">` : ''}</span>`;
}
const homeIdx = sport => L_OFF[sport] + BASE[sport].length;
const rowHome = (sport, r) => { const v = r[homeIdx(sport)]; return v === undefined ? null : !!v; };
/** Classifica difese (NBA): 1° = la difesa che concede meno in quel mercato, 30° = quella che concede di piu' */
/** Storico della difesa avversaria (NBA), come il "Matchup" di Props: giocatore per giocatore, partita per partita,
    cosa hanno fatto contro questa difesa quelli del ruolo scelto, con la linea del bookmaker (se archiviata) o la loro media */
const dvpHistOk = (p, sp = 'nba') => isB(sp) && !!(S.hist && S.hist[sp + '_dvph'] && S.hist[sp + '_dvph'][p.o]);
const DVP_MK = ['pts', 'reb', 'ast', 'fg3m', 'pra', 'pr', 'pa', 'ra', 'blk', 'stl'];
function dvpHistCard(p, m, sp = 'nba') {
  const H = S.hist[sp + '_dvph'][p.o] || [];
  const pg = S.dvpPos || posGroup(p.pos) || 'G';
  const mm0 = ({ q1p: 'pts', q1r: 'reb', q1a: 'ast', dd: 'pts', tdd: 'pts' })[m] || m;
  const DVL = sp === 'eul' ? EUL_MK : DVP_MK;
  const mm = S.dvpMk && DVL.includes(S.dvpMk) ? S.dvpMk : (DVL.includes(mm0) ? mm0 : 'pts');
  const comps = mkInfo('nba', mm)[2];
  const val = (arr, off) => comps.reduce((a, c) => a + Number(arr[off + NBA_BASE.indexOf(c)] || 0), 0);
  const AVG = (S.data[sp].dvpavg || {})[pg];
  const lgAvg = AVG ? val(AVG, 0) : null;
  const tot = H.map(r => (r[3] || {})[pg]).filter(Boolean).map(a => val(a, 0));
  const mean = tot.length ? tot.reduce((a, b) => a + b, 0) / tot.length : null;
  const D = ((S.data[sp].dvpp || {})[pg] || {})[mm];
  let rank = null;
  if (D && D[p.o] != null) { const arr = Object.values(D).sort((a, b) => a - b); rank = [arr.indexOf(D[p.o]) + 1, arr.length]; }
  const rows = [];
  for (const [d, o, h, by, who] of H) {
    for (const x of ((who || {})[pg] || [])) {
      const v = val(x, 3), ln = (x[11] || {})[mm];
      const ref = ln ? Number(ln[0]) : (x[10] && x[10].length ? val(x[10], 0) : null);
      rows.push({ n: x[0], mi: x[1], st: x[2], v, line: ln ? ln[0] : null, odds: ln ? ln[1] : null, ref, d, o });
    }
  }
  const sel = (act, cur, opts) => `<select class="sel" style="height:36px;font-size:13px;width:auto;flex:0 0 auto" data-act="${act}">${opts.map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const lbl = { G: 'Guardie', F: 'Ali', C: 'Centri' };
  return `<div class="card dvph"><div class="row between"><b>Difesa ${esc(p.o)}</b><button class="iconbtn" style="width:34px;height:34px" data-act="dvpOpen" aria-label="Chiudi">✕</button></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><span class="small muted">Contro</span>${sel('dvpPos', pg, Object.entries(lbl))}${sel('dvpMk', mm, DVL.map(k => [k, mkLabel('nba', k)]))}</div>
    <div class="small muted">${mean != null ? `Concessi in media alle ${lbl[pg].toLowerCase()}: <b style="color:var(--text)">${mean.toFixed(1)}</b>${lgAvg != null ? ` (lega ${lgAvg.toFixed(1)})` : ''}` : ''}${rank ? ` · ${rank[0]}° su ${rank[1]}` : ''}</div>
    ${(() => { S._dvq = rows.some(r => r.odds); return ''; })()}
    <div class="dvrow head ${S._dvq ? 'q' : ''}"><span>Giocatore</span><span>Ris.</span><span>Linea</span>${S._dvq ? '<span>Quota</span>' : ''}<span>Data</span></div>
    ${rows.map(r => { const up = r.ref != null && r.v > r.ref; const dn = r.ref != null && !up; return `<div class="dvrow ${S._dvq ? 'q' : ''}">
      <span class="nm">${esc(r.n)}<small>${r.mi}'${r.st ? ' · T' : ''}</small></span>
      <span class="b" style="color:${up ? 'var(--good)' : dn ? 'var(--bad2)' : 'var(--text)'}">${up ? '▲' : dn ? '▼' : ''} ${r.v}</span>
      <span>${r.line != null ? r.line : r.ref != null ? `<span style="color:var(--text2)">${r.ref.toFixed(1)}</span>` : '—'}</span>
      ${S._dvq ? `<span>${r.odds ? Number(r.odds).toFixed(2) : '—'}</span>` : ''}
      <span class="muted">${esc(r.o)} ${esc(r.d.slice(8, 10) + '/' + r.d.slice(5, 7))}</span></div>`; }).join('') || '<p class="note">Nessun dato per questo ruolo.</p>'}
    <p class="note">Linea = quella del bookmaker prima della partita (archiviata dall'app da adesso in poi); se manca, la media del giocatore nelle 10 partite precedenti. ▲ sopra, ▼ sotto. T = titolare.</p>
  </div>`;
}
const posGroup = pos => { const p = String(pos || '').toUpperCase(); return !p ? '' : p[0] === 'C' ? 'C' : (p[0] === 'G' || p === 'PG' || p === 'SG') ? 'G' : 'F'; };
const POS_LBL = { G: 'guardie', F: 'ali', C: 'centri' };
/** DvP: posizione in classifica della difesa avversaria (1 = concede meno, 30 = concede di piu').
    Se c'e' il ruolo del giocatore si usa quanto concede a quel ruolo (guardie, ali, centri), come Props.Cash. */
function dvpRank(sport, opp, m, pos) {
  if (!isB(sport) || !S.data[sport]) return null;
  m = ({ q1p: 'pts', q1r: 'reb', q1a: 'ast' })[m] || m; // 1° quarto: come la partita intera
  const B_ = S.data[sport], pg = posGroup(pos), PP = B_.dvpp;
  let D = pg && PP && PP[pg] && PP[pg][m], by = pg;
  if (!D || D[opp] == null) { D = B_.dvp && B_.dvp[m]; by = ''; }
  if (!D || D[opp] == null) return null;
  const arr = Object.values(D).sort((a, b) => a - b);
  return { r: arr.indexOf(D[opp]) + 1, n: arr.length, by, f: D[opp] };
}
const hitCol = x => x == null ? 'var(--muted)' : x >= 0.6 ? 'var(--good)' : x <= 0.4 ? 'var(--bad2)' : 'var(--text)';
/** Le 6 caselle: stagione, H2H, DvP, ultime 5/10/20 */
function hitChips(sport, p, m, line, side) {
  const ht = hitTable(sport, p, m, line, side);
  const f = x => x ? x[0] / x[1] : null;
  const dv = dvpRank(sport, p.o, m, p.pos);
  const cells = [['Stag.', f(ht.sea)], ['H2H', f(ht.vs)], ['DvP', dv], ['U5', f(ht.l5)], ['U10', f(ht.l10)], ['U20', f(ht.l20)]];
  return `<div class="hc6">${cells.map(([k, v]) => {
    if (k === 'DvP') {
      if (!v) { const of = (p.of || {})[m]; return `<div class="hc"><span>Avv.</span><b style="color:${of == null ? 'var(--muted)' : of >= 1.05 ? 'var(--good)' : of <= 0.95 ? 'var(--bad2)' : 'var(--text)'}">${of == null ? '—' : (of >= 1 ? '+' : '−') + Math.abs((of - 1) * 100).toFixed(0) + '%'}</b></div>`; }
      const good = side === 'under' ? v.r <= v.n / 3 : v.r > v.n * 2 / 3, bad = side === 'under' ? v.r > v.n * 2 / 3 : v.r <= v.n / 3;
      return `<div class="hc"><span>DvP</span><b style="color:${good ? 'var(--good)' : bad ? 'var(--bad2)' : 'var(--text)'}">${v.r}°</b></div>`;
    }
    return `<div class="hc"><span>${k}</span><b style="color:${hitCol(v)}">${v == null ? '—' : Math.round(v * 100) + '%'}</b></div>`;
  }).join('')}</div>`;
}
/** Striscia delle partite (tocca per filtrare) */
function gameStrip(sport, games) {
  if (games.length < 2) return '';
  // giornate (dalle 8 alle 8 del mattino dopo) e scelta di piu' partite: tocca una partita per aggiungerla o toglierla
  const pins = pinned();
  const day = games.filter(([id, , t]) => !S.gDaySel || S.gDaySel === 'pin' ? true : gDay(t) === S.gDaySel || pins[id]);
  const nSel = games.filter(g => pins[g[0]]).length;
  return gDayChips(games.map(([id, , t]) => ({ id, t }))) + `<div class="chips gstrip"><button class="gs ${!S.game && !nSel ? 'on' : ''}" data-act="gameAll" data-v=""><b>${nSel ? 'Togli scelte' : 'Tutte'}</b><span>${nSel ? nSel + ' scelte' : day.length + ' partite'}</span></button>${day.map(([id, l, t]) => {
    const [a, h] = l.split(sport === 'soccer' ? ' – ' : ' @ ');
    return `<button class="gs ${S.game === id || pins[id] ? 'on' : ''}" data-act="pinG" data-v="${esc(id)}" data-t="${esc(t)}"><b>${esc(a || l)}</b><b>${esc(h || '')}</b><span>${(() => { const d = new Date(t); return isNaN(d) ? '' : esc(String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + (fmtTime(t).match(/\d\d:\d\d$/) || [''])[0]); })()}</span></button>`;
  }).join('')}</div>${nSel ? '<div class="small muted" style="margin-top:-4px">Tocca altre partite per aggiungerle, o di nuovo per toglierle. Le scelte valgono anche in Partite (📌).</div>' : ''}`;
}
/** Grafico a barre delle partite: verde sopra la linea, rosso sotto */
function barChart(sport, p, m, line, side, win, filt) {
  const off = L_OFF[sport];
  let rows = withM(sport, m, gamesOf(sport, p));
  if (win === 'h2h') rows = rows.filter(r => r[1] === oppKey(p));
  if (win === 'sea') { const ss = seasonStart(sport); rows = rows.filter(r => r[0] >= ss); }
  if (filt === 'casa') rows = rows.filter(r => rowHome(sport, r) === true);
  if (filt === 'fuori') rows = rows.filter(r => rowHome(sport, r) === false);
  const n = win === 'l5' ? 5 : win === 'l10' ? 10 : 20;
  rows = rows.slice(0, n).reverse();
  if (!rows.length) return '<p class="note">Nessuna partita per questo filtro.</p>';
  const vals = rows.map(r => marketValue(sport, m, r, off));
  const bern = BERNOULLI.has(m);
  const max = Math.max(line * 1.3, ...vals, 1);
  const H = 170;
  const ok = v => side === 'under' ? v < line : v > line;
  const ly = (line / max * H).toFixed(0);
  return `<div class="bars" style="height:${H + 4}px"><div class="bline" style="bottom:${ly}px"><span>${bern ? '' : line}</span></div>
      ${vals.map((v, i) => { const inner = `<div class="bar2 ${!v ? 'zero' : ok(v) ? 'up' : 'dn'}" style="height:${Math.max(16, v / max * H).toFixed(0)}px"><b>${v}</b></div>`;
        return isB(sport) ? `<a class="bcol" href="#/box/${sport}/${esc(rows[i][0])}/${esc(rows[i][1])}?pid=${esc(p.id)}" aria-label="Tabellino della partita">${inner}</a>` : `<div class="bcol">${inner}</div>`; }).join('')}</div>
    <div class="blab ${rows.length > 12 ? 'sparse' : ''}">${rows.map((r, i) => { const hm = rowHome(sport, r); const show = rows.length <= 12 || (rows.length - 1 - i) % 4 === 0; return `<span>${show ? esc(r[0].slice(8, 10) + '/' + r[0].slice(5, 7)) + '<br>' + (hm === false ? '@' : '') + esc(r[1]) : ''}</span>`; }).join('')}</div>${isB(sport) ? '<p class="tiny muted" style="text-align:center;margin:2px 0 0">Tocca una barra per il tabellino completo della partita</p>' : ''}`;
}

// ------------------------------------------------------------------ OCCASIONI: perche' stasera un giocatore puo' fare piu' del solito
/* Per ogni giocatore di basket delle partite di oggi: proiezione molto sopra la sua media E almeno un motivo concreto
   (difesa avversaria debole in quel mercato per il suo ruolo, piu' minuti per le assenze, compagni fuori, in forma, precedenti). */
const OCC_MIN = { pts: 8, reb: 4, ast: 3, fg3m: 1.5 };  // solo i mercati principali, giocatori con numeri veri
const occasions = () => memo('occ', occasionsRaw);
function occasionsRaw() {
  const [t0, t1] = dgWindow();
  const inWin = t => { const x = new Date(t).getTime(); return x > t0 - 15 * 60000 && x <= t1; };
  const out = [];
  for (const sp of ['nba', 'eul']) {
    const gt = Object.fromEntries(gamesList(sp).map(g => [g.id, g.t]));
    for (const p of players(sp)) {
      if (!inWin(gt[p.g]) || isBlack(p) || (p.st && /^(out|assente|doubt)/i.test(p.st)) || (p.m || 0) < 18) continue;
      const rows = gamesOf(sp, p) || [];
      const off = L_OFF[sp];
      for (const [m, label] of mkList(sp, p)) {
        if (!(m in OCC_MIN) || !realMk(sp, p, m, null)) continue;
        const a = Number((p.a30 || {})[m]);
        const [mu, r] = p.mk[m] || [0, null];
        if (!(a >= OCC_MIN[m]) || !(mu > 0)) continue;
        const d = mu / a - 1;
        if (d < 0.08) continue;
        const lw = label.toLowerCase();
        const why = [];
        const dv = dvpRank(sp, p.o, m, p.pos);
        if (dv && dv.r > dv.n * 0.75) why.push(`${p.o} concede tanti ${lw}${dv.by ? ' alle ' + POS_LBL[dv.by] : ''}: ${dv.r}ª difesa peggiore su ${dv.n}`.replace(`${dv.r}ª difesa peggiore`, `${dv.n - dv.r + 1}ª peggiore`));
        if (p.m0 != null && p.m - p.m0 >= 2) why.push(`${(p.m - p.m0).toFixed(0)} minuti in più del solito (${p.m.toFixed(0)} attesi)`);
        const ass = (p.adj || []).find(x => /^Assenti/.test(x));
        if (ass) why.push(ass.replace(/\s*\(\d+ min\)/g, ''));
        const vals = rows.slice(0, 5).map(x => marketValue(sp, m, x, off)).filter(v => v != null);
        const a5 = vals.length >= 3 ? vals.reduce((x, y) => x + y, 0) / vals.length : null;
        if (a5 != null && a5 >= a * 1.15) why.push(`In forma: ${a5.toFixed(1)} di media nelle ultime ${vals.length}`);
        const hh = rows.filter(x => x[1] === oppKey(p)).slice(0, 6).map(x => marketValue(sp, m, x, off)).filter(v => v != null);
        const ah = hh.length >= 2 ? hh.reduce((x, y) => x + y, 0) / hh.length : null;
        if (ah != null && ah >= a * 1.15) why.push(`Contro ${p.o}: ${ah.toFixed(1)} di media (${hh.length} partite)`);
        if (!(why.length >= 2 || (why.length >= 1 && d >= 0.18))) continue;
        const auto = p.odds && p.odds[m];
        const L = auto ? Number(auto[0]) : Math.floor(a) + 0.5;  // la linea del bookmaker di solito e' vicina alla media
        const pr = probs(L, mu, r);
        out.push({ sp, p, m, label, mu, a, d, why, L, prob: pr.over, q: auto ? auto[1] : null, t: gt[p.g],
          href: `#/g/${sp}/${encodeURIComponent(p.id)}/${encodeURIComponent(p.g)}?m=${m}`, score: Math.min(d, 0.6) + 0.07 * why.length });
      }
    }
  }
  // al massimo un mercato per giocatore (il piu' forte)
  const seen = new Set();
  return out.sort((x, y) => y.score - x.score).filter(x => !seen.has(x.sp + x.p.id) && seen.add(x.sp + x.p.id));
}
function occCard(x) {
  const hm = (fmtTime(x.t).match(/\d\d:\d\d$/) || [''])[0];
  return `<a class="card occ" href="${x.href}">
    <div class="row" style="gap:10px;align-items:center">${headshot(x.sp, x.p, 42)}
      <span style="display:flex;flex-direction:column;min-width:0;flex:1"><span class="tiny muted">${esc(SPORT_LABEL[x.sp])} · ${esc(x.p.t)} vs ${esc(x.p.o)} · ${esc(hm)}</span>
        <b style="font-size:15px">${esc(x.p.n)}</b><span class="small" style="color:var(--accent);font-weight:700">${esc(x.label)}: ${x.mu.toFixed(1)} attesi <span class="muted" style="font-weight:500">(media ${x.a.toFixed(1)}, +${(x.d * 100).toFixed(0)}%)</span></span></span>
      <span class="occ-p"><b class="mono">${pct(x.prob)}</b><small>Over ${x.L}${x.q ? ' @' + Number(x.q).toFixed(2) : ''}</small></span></div>
    <ul class="occ-why">${x.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul></a>`;
}

// ------------------------------------------------------------------ TABELLINO di una partita passata (tocca una barra del grafico)
/* NBA: ESPN (calendario del giorno -> partita con quell'avversario -> tabellino completo con i non entrati e il motivo).
   Eurolega: API ufficiale (calendario della stagione -> partita -> statistiche). Tutto scaricato al momento dal telefono. */
const BOX = {};
const ymd = (d, add) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + (add || 0)); return x.toISOString().slice(0, 10); };
async function loadBoxNba(date, opp, pid) {
  for (const d of [date, ymd(date, -1)]) {
    const sb = await fetch(ESPN + 'basketball/nba/scoreboard?dates=' + d.replace(/-/g, '')).then(r => r.json());
    const evs = (sb.events || []).filter(e => ((e.competitions || [{}])[0].competitors || []).some(c => (c.team || {}).abbreviation === opp));
    if (!evs.length) continue;
    const summ = await fetch(ESPN + 'basketball/nba/summary?event=' + evs[0].id).then(r => r.json());
    const comp = ((summ.header || {}).competitions || [{}])[0];
    const teams = (comp.competitors || []).map(c => ({ id: String((c.team || {}).id), ab: (c.team || {}).abbreviation, n: (c.team || {}).displayName || (c.team || {}).name,
      home: c.homeAway === 'home', sc: c.score, q: (c.linescores || []).map(l => l.displayValue != null ? l.displayValue : l.value), pl: [], dnp: [] }));
    for (const tb of (summ.boxscore || {}).players || []) {
      const T = teams.find(t => t.id === String((tb.team || {}).id));
      if (!T) continue;
      for (const st of tb.statistics || []) {
        const k = st.keys || [];
        const g = (a, key) => { const j = k.indexOf(key); return j < 0 ? '' : String((a.stats || [])[j] ?? ''); };
        for (const a of st.athletes || []) {
          const nm = (a.athlete || {}).displayName || '?', id = String((a.athlete || {}).id || '');
          if (a.didNotPlay || !(a.stats || []).length) { T.dnp.push([nm, a.reason || '']); continue; }
          T.pl.push({ id, n: nm, st: !!a.starter, min: g(a, 'minutes'), pts: g(a, 'points'), reb: g(a, 'rebounds'), ast: g(a, 'assists'),
            tre: g(a, 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'), stl: g(a, 'steals'), blk: g(a, 'blocks'), to: g(a, 'turnovers'),
            fg: g(a, 'fieldGoalsMade-fieldGoalsAttempted'), pm: g(a, 'plusMinus') });
        }
      }
    }
    return { date: d, teams };
  }
  throw new Error('Partita non trovata');
}
const EUL_API = 'https://api-live.euroleague.net/v2/competitions/E/seasons/';
async function loadBoxEul(date, opp) {
  const y = +date.slice(0, 4), mo = +date.slice(5, 7);
  const season = 'E' + (mo >= 7 ? y : y - 1);
  BOX['g' + season] = BOX['g' + season] || await fetch(EUL_API + season + '/games').then(r => r.json()).then(j => j.data || j);
  const g = BOX['g' + season].find(x => String(x.utcDate || x.date || '').slice(0, 10) === date && [x.local, x.road].some(s => ((s || {}).club || {}).code === opp))
    || BOX['g' + season].find(x => [ymd(date, -1), ymd(date, 1)].includes(String(x.utcDate || x.date || '').slice(0, 10)) && [x.local, x.road].some(s => ((s || {}).club || {}).code === opp));
  if (!g) throw new Error('Partita non trovata');
  const st = await fetch(EUL_API + season + '/games/' + g.gameCode + '/stats').then(r => r.json());
  const mm = s => { s = +s || 0; return Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'); };
  const nm = pr => { const r = String(pr.name || '?'); const [a, b] = r.split(','); return b ? (b.trim() + ' ' + a.trim()).toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : r; };
  const teams = ['local', 'road'].map(side => {
    const G = g[side] || {}, c = G.club || {}, P = G.partials || {};
    const T = { id: c.code, ab: c.code, n: c.name, home: side === 'local', sc: G.score, q: [P.partials1, P.partials2, P.partials3, P.partials4].filter(x => x != null), pl: [], dnp: [] };
    for (const it of ((st[side] || {}).players || [])) {
      const pp = it.player || {}, x = it.stats || {}, n = nm(pp.person || {}), id = 'el' + ((pp.person || {}).code || '');
      if (!(+x.timePlayed > 0)) { T.dnp.push([n, 'non entrato']); continue; }
      T.pl.push({ id, n, st: !!x.startFive, min: mm(x.timePlayed), pts: x.points, reb: x.totalRebounds, ast: x.assistances, tre: (x.fieldGoalsMade3 || 0) + '-' + (x.fieldGoalsAttempted3 || 0),
        stl: x.steals, blk: x.blocksFavour, to: x.turnovers, fg: (x.fieldGoalsMadeTotal || 0) + '-' + (x.fieldGoalsAttemptedTotal || 0), pm: x.plusMinus });
    }
    return T;
  });
  return { date, teams };
}
function viewBox(sport, date, opp, pid) {
  const key = [sport, date, opp].join('|');
  const back = pid ? 'javascript:history.back()' : '#/partite';
  const B = BOX[key];
  if (!B) {
    BOX[key] = { loading: true };
    (sport === 'eul' ? loadBoxEul(date, opp) : loadBoxNba(date, opp, pid))
      .then(d => { BOX[key] = { d }; }).catch(e => { BOX[key] = { err: String(e.message || e) }; })
      .then(() => { if (location.hash.startsWith('#/box/')) render(); });
  }
  const hdr = t => header(t, `${SPORT_LABEL[sport]} · ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`, back);
  if (!B || B.loading) return hdr('Tabellino') + `</header><main>${'<div class="skel"><i></i><i></i><i></i></div>'.repeat(4)}</main>`;
  if (B.err) return hdr('Tabellino') + `</header><main><div class="empty">Tabellino non disponibile (${esc(B.err)}).</div></main>`;
  const T = B.d.teams.slice().sort((a, b) => sport === 'eul' ? (b.home - a.home) : (a.home - b.home));  // NBA ospite-casa, Eurolega casa-ospite
  const title = `${T[0].ab} ${T[0].sc ?? ''} – ${T[1].sc ?? ''} ${T[1].ab}`;
  const qn = Math.max(T[0].q.length, T[1].q.length);
  const qtab = qn ? `<div class="card" style="gap:6px"><div class="bxq head" style="--qn:${qn}"><span></span>${Array.from({ length: qn }, (_, i) => `<span>${i < 4 ? i + 1 + '°' : 'S' + (i - 3)}</span>`).join('')}<span>Tot</span></div>
    ${T.map(t => `<div class="bxq" style="--qn:${qn}"><b>${esc(t.ab)}</b>${Array.from({ length: qn }, (_, i) => `<span>${esc(t.q[i] ?? '')}</span>`).join('')}<b>${esc(t.sc ?? '')}</b></div>`).join('')}</div>` : '';
  const num = (x, k) => k === 'min' ? (String(x.min).includes(':') ? (+String(x.min).split(':')[0]) + (+String(x.min).split(':')[1] || 0) / 60 : parseFloat(x.min) || 0)
    : k === 'tre' ? parseFloat(String(x.tre).split('-')[0]) || 0 : parseFloat(x[k]) || 0;
  const SO = S.bxSort || {};
  const COLS_BX = [['min', 'MIN'], ['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST'], ['tre', '3PT'], ['stl', 'RUB'], ['blk', 'STO']];
  // giocatori con una scheda (partita in programma): il nome porta alla scheda
  const plink = {};
  for (const pp of rawPlayers(sport)) if (!plink[pp.id]) plink[pp.id] = `#/p/${sport}/${encodeURIComponent(pp.id)}/${encodeURIComponent(pp.g)}`;
  const tcard = t => {
    const pl = t.pl.slice().sort((a, b) => SO.k ? (SO.d * (num(a, SO.k) - num(b, SO.k)) || (b.st - a.st)) : ((b.st - a.st) || (num(b, 'min') - num(a, 'min'))));
    const head = COLS_BX.map(([k, l]) => `<button class="bxh ${SO.k === k ? 'on' : ''}" data-act="bxSort" data-v="${k}">${l}${SO.k === k ? (SO.d === -1 ? '▼' : '▲') : ''}</button>`).join('');
    return `<div class="card bx" style="gap:0"><div class="row between" style="padding-bottom:6px"><b>${esc(t.n)}</b><span class="tiny muted">${t.home ? 'in casa' : 'in trasferta'}</span></div>
      <div class="bxr head"><span>Giocatore</span>${head}</div>
      ${pl.map(x => { const lk = plink[x.id]; const nmh = `${esc(x.n)}${x.st ? ' <small>T</small>' : ''}`;
        return `<div class="bxr ${x.id === pid ? 'me' : ''}">${lk ? `<a class="nm lk" href="${lk}">${nmh}</a>` : `<span class="nm">${nmh}</span>`}<span>${esc(String(x.min).split(':')[0])}</span><b>${esc(x.pts)}</b><span>${esc(x.reb)}</span><span>${esc(x.ast)}</span><span>${esc(String(x.tre).split('-')[0])}</span><span>${esc(x.stl)}</span><span>${esc(x.blk)}</span></div>`; }).join('')}
      ${t.dnp.length ? `<p class="small" style="margin-top:8px;color:var(--text2)"><b>Non hanno giocato:</b> ${t.dnp.map(([n, r]) => `${esc(n)}${r ? ` <span class="muted">(${esc(String(r).toLowerCase())})</span>` : ''}`).join(', ')}</p>` : ''}</div>`;
  };
  return hdr(title) + `</header><main>${qtab}${T.map(tcard).join('')}<p class="note">Tocca MIN, PTS, REB… per ordinare (ritocca per invertire). I nomi sottolineati aprono la scheda del giocatore (solo chi ha una partita in programma). T = titolare. RUB = rubate, STO = stoppate. In evidenza il giocatore da cui sei arrivato. Dati ${sport === 'eul' ? 'ufficiali Eurolega' : 'ESPN'}.</p></main>`;
}

function playerRow(sport, p, m, e, showMk) {
  const val = e.ev !== null && e.ev > 0 && e.ok;
  const bern = BERNOULLI.has(m);
  const sideLbl = bern ? (e.side === 'over' ? 'Sì' : 'No') : (e.side === 'over' ? 'Over' : 'Under');
  const badge = e.offEv != null ? `<span class="badge no">${e.ver ? 'In verifica' : 'Spenta'} · solo modello ${sgn(e.offEv)}</span>` : e.black || isBlack(p) ? `<span class="badge no">⛔ Lista nera</span>` : e.unrel ? `<span class="badge no">Non affidabile</span>` : e.fo && e.ev > 0 ? `<span class="badge no">Fuori focus</span>` : e.ver && e.ev > 0 ? `<span class="badge no">In verifica</span>` : e.hi && e.ev > 0 ? `<span class="badge warn">Da verificare: oltre il 70%</span>` : e.mo && e.ev > 0 ? `<span class="badge no">Quota sopra la media ${sgn(e.ev)}</span>` : e.ulow ? `<span class="badge no">Under: serve +8%</span>` : e.risky ? `<span class="badge no">Rischiosa</span>` : e.ev !== null && e.ev > 0.15 ? `<span class="badge warn">Da verificare</span>` : val ? `<span class="badge val">EV ${sgn(e.ev)}</span>` : '';
  const proj = bern ? pct(1 - Math.exp(-e.mu)) : e.mu.toFixed(1);
  const projCol = bern ? 'var(--model)' : (e.side === 'under' ? e.mu < e.line : e.mu > e.line) ? 'var(--good)' : 'var(--text)';
  return `<a class="card pcard ${val ? 'value' : ''} ${isBlack(p) ? 'lsblk' : ''}" href="#/g/${sport}/${esc(p.id)}/${esc(p.g)}?m=${m}">
    <div class="row" style="gap:12px;align-items:center">${headshot(sport, p, 52)}
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1">
        <span class="pname">${esc(p.n)} <small>${esc(p.t)}</small>${isForm(p) ? ' <span class="lsf">🔥 In forma</span>' : ''}${p.up ? ' <span class="lsf up" title="Minuti o produzione in crescita nelle ultime 4 partite">📈</span>' : ''}</span>
        <span class="pline">${sideLbl} ${bern ? '' : e.line + ' '}${esc(mkLabel(sport, m))}${e.src ? '' : ' <small class="muted">(stima)</small>'}${bern ? '' : lineMove(p, m, e)}</span>
        ${p.st ? `<span class="tiny" style="color:var(--book)">${esc(p.st)}</span>` : ''}${sport === 'soccer' && p.lu ? (p.ps >= 0.9 ? '<span class="tiny" style="color:var(--good);font-weight:700">Titolare ✓</span>' : p.ps < 0.3 ? '<span class="tiny" style="color:var(--bad2);font-weight:700">In panchina</span>' : '') : ''}</div>
      <div class="pk"><span>QUOTA</span><b>${e.odds ? e.odds.toFixed(2) : (e.side === 'over' ? e.over : e.under) ? (e.side === 'over' ? e.over : e.under).toFixed(2) : '—'}</b><i class="qsrc">${e.mine ? (e.src === 'bet365' ? 'bet365' : 'tua') : e.over || e.under ? 'media' : ''}</i></div>
      <div class="pk"><span>PROIEZ.</span><b style="color:${projCol}">${proj}</b></div></div>
    <div class="row" style="gap:6px;align-items:center">${badge}<span class="tiny muted">${esc(p.t)} vs ${esc(p.o)}${isB(sport) ? ' · ' + p.m.toFixed(0) + ' min' : ''}</span>${(() => { const x = mxGrade(sport, p, m); return x ? `<span class="tiny muted" style="margin-left:auto">Matchup</span>${mxBadge(x)}` : '<span style="margin-left:auto"></span>'; })()}<input class="myq" inputmode="decimal" placeholder="tua" aria-label="La tua quota ${esc(p.n)}" value="${(() => { const mn = S.manual[oddsKey(sport, p, m)]; const v = mn && (e.side === 'under' ? mn.under : mn.over); return v || ''; })()}" data-act="myQ" data-sp="${sport}" data-pid="${esc(p.id)}" data-g="${esc(p.g)}" data-m="${m}" data-side="${e.side || 'over'}" data-line="${e.line}" onclick="event.preventDefault();event.stopPropagation()">${(() => {
      const sd = e.side || 'over';
      return favBtn({ sport, g: p.g, pid: p.id, m, side: sd, line: e.line, label: `${p.n} ${sideTxt(m, sd, e.line)} ${mkLabel(sport, m).toLowerCase()}`, ctx: `${SPORT_LABEL[sport]} · ${p.t} vs ${p.o}` }, 'width:34px;height:34px;flex-shrink:0');
    })()}</div>
    ${hitChips(sport, p, m, e.line, e.side)}</a>`;
}
function playerRowOld(sport, p, m, e, showMk) {
  const hits = hitRate(sport, p, m, e.line, e.side);
  const nh = hits.filter(Boolean).length;
  const val = e.ev !== null && e.ev > 0 && e.ok;
  const status = p.st ? `<span class="badge warn">${esc(p.st)}</span>` : '';
  const badge = e.ev === null ? status : (e.risky ? `<span class="badge no">Rischiosa ${sgn(e.ev, 0)}</span>` : e.ev > 0.15 ? `<span class="badge warn">Da verificare ${sgn(e.ev, 0)}</span>` : val ? `<span class="badge val">EV ${sgn(e.ev)}</span>` : '<span class="badge no">Nessun valore</span>');
  const sideLbl = BERNOULLI.has(m) ? (e.side === 'over' ? 'Sì' : 'No') : (e.side === 'over' ? 'O' : 'U');
  const xi = expInfo(sport, p);
  const sub = sport === 'soccer' ? ` · titolare ${pct(p.ps)}${p.lu ? ' (formazione ufficiale)' : ''}` : isB(sport) ? ` · ${p.m.toFixed(0)} min${p.rel ? ' · affidabilità ' + REL[p.rel] : ''}` : (p.pos ? ' · ' + p.pos : '');
  const warn = e.ev !== null && e.ev > 0.15;
  return `<a class="card ${val ? 'value' : ''}" href="#/g/${sport}/${esc(p.id)}/${esc(p.g)}?m=${m}">
    <div class="row between" style="align-items:flex-start">
      <div class="row" style="min-width:0"><span class="avatar">${esc(initials(p.n))}</span>
        <div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span style="font-size:15px;font-weight:600">${esc(p.n)}</span>
        <span class="small muted">${esc(p.t)} vs ${esc(p.o)}${sub}${showMk ? ' · <b>' + esc(mkLabel(sport, m)) + '</b>' : ''}</span></div></div>${badge}</div>
    <div class="grid4">
      <div class="kv"><span>Linea${e.src ? '' : ' (stima)'}</span><span>${sideLbl} ${e.line}</span></div>
      <div class="kv"><span>Quota</span><span>${e.odds ? e.odds.toFixed(2) : '—'}</span></div>
      <div class="kv"><span>Proiezione</span><span class="model">${BERNOULLI.has(m) ? pct(1 - Math.exp(-e.mu)) : projTxt(e)}</span></div>
      <div class="kv"><span>Prob.</span><span class="model">${pct(e.p)}</span></div>
    </div>
    <div class="row"><span class="tiny muted" style="width:64px">Ultime ${hits.length}</span>
      <div class="hits">${hits.map(h => `<span class="${h ? 'y' : ''}"></span>`).join('')}</div>
      <span class="mono small" style="color:var(--text2)">${nh}/${hits.length}</span></div></a>`;
}

// ------------------------------------------------------------------ vista: giocatore
function viewPlayer(sport, id, g, mq) {
  const p = findPlayer(sport, id, g);
  if (!p) return header('Giocatore', '', '#/giocatori') + '</header><main><div class="empty">Giocatore non presente nelle prossime partite.</div></main>';
  if (sport !== S.sport) { S.sport = sport; }
  const m = p.mk[mq] ? mq : (p.mk[mkOf(sport)] ? mkOf(sport) : mkList(sport, p)[0][0]);
  const e = evaluate(sport, p, m);
  const key = oddsKey(sport, p, m);
  const off = L_OFF[sport];
  const vals = withM(sport, m, p.l).map(x => marketValue(sport, m, x, off));
  const max = Math.max(e.line * 1.25, ...vals, 1);
  const H = 120;
  const hitsO = vals.filter(v => v > e.line).length;
  const bern = BERNOULLI.has(m);
  const fOk = e.fair != null;
  const pcO = fOk ? calP(sport, e.pOver, e.fair, m, 'over') : null, pcU = fOk ? calP(sport, e.pUnder, 1 - e.fair, m, 'under') : null;
  const kO = e.over ? (pcO != null ? kellyC(pcO, e.over, e.push) : kelly(e.pOver, e.over, e.push)) * S.kellyFrac : 0;
  const kU = e.under ? (pcU != null ? kellyC(pcU, e.under, e.push) : kelly(e.pUnder, e.under, e.push)) * S.kellyFrac : 0;
  const evO = e.over ? (pcO != null ? evC(pcO, e.over, e.push) : ev(e.pOver, e.over, e.push)) : null;
  const evU = e.under ? (pcU != null ? evC(pcU, e.under, e.push) : ev(e.pUnder, e.under, e.push)) : null;
  const avg10 = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  ensureHist();
  const ht = hitTable(sport, p, m, e.line, 'over');
  let altHtml = '';
  if (!bern) {
    const step = 1;
    let lo = Math.max(0.5, e.line - 3 * step);
    const lines = [];
    for (let L = lo; lines.length < 7; L += step) lines.push(L);
    altHtml = `<div class="card" style="gap:0"><h2 style="padding-bottom:8px">Linee alternative</h2>
      <div style="display:grid;grid-template-columns:0.8fr 1fr 1fr 1fr 1fr 0.8fr;gap:4px;padding-bottom:6px" class="tiny muted"><span>Linea</span><span>P over</span><span>Quota giusta</span><span>P under</span><span>Quota giusta</span><span>U10</span></div>
      ${lines.map(L => {
        const pr = probs(L, e.mu, e.r);
        const h10 = hitTable(sport, p, m, L, 'over').l10;
        const cur = L === Number(e.line);
        return `<div style="display:grid;grid-template-columns:0.8fr 1fr 1fr 1fr 1fr 0.8fr;gap:4px;padding:8px 0;border-top:1px solid var(--line);${cur ? 'background:var(--bg);' : ''}" class="mono small">
          <span class="b">${L}</span><span class="model b">${pct(pr.over, 1)}</span><span>${pr.over > 0 ? (1 / pr.over).toFixed(2) : '—'}</span>
          <span class="book b">${pct(pr.under, 1)}</span><span>${pr.under > 0 ? (1 / pr.under).toFixed(2) : '—'}</span>${fracCell(h10)}</div>`;
      }).join('')}
      <p class="note" style="margin-top:8px">Se il tuo bookmaker paga più della quota giusta, quella linea ha valore.</p></div>`;
  }
  const sideBox = (side, label, pp, q, e2, k, pc) => {
    const ok = q ? playable(pp, q) : false;
    const ulow = sport === 'nfl' && side === 'under' && e2 !== null && e2 < 0.08;
    const ver = inVerifica(sport, m, pc);
    const mo = mktOnly(sport, m) && pc != null && !ver;
    const hi = pc != null && pc > HI_P;
    const good = e2 !== null && e2 > 0 && ok && !p.unrel && !ulow && !mo && !ver && !hi && !isBlack(p) && !offFocus(sport);
    const pf = pc != null ? pc : q ? pAdj(pp, q) : null;
    const fs = { sport, g: p.g, pid: p.id, m, side, line: e.line, label: `${p.n} ${sideTxt(m, side, e.line)} ${mkLabel(sport, m).toLowerCase()}`, ctx: `${SPORT_LABEL[sport]} · ${p.t} vs ${p.o}` };
    return `<div class="cell ${good ? 'value' : ''}"><div class="row between"><span class="b">${label}</span><span class="row" style="gap:6px"><span class="mono model b">${pct(pp, 1)}</span>${favBtn(fs)}</span></div>
      <span class="tiny muted">Quota giusta (modello) ${pp > 0 ? (1 / pp).toFixed(2) : '—'}</span>
      ${q ? `<span class="tiny" style="color:var(--text2)">Con il mercato${pc != null ? ` (peso modello ${Math.round((mwOf(sport, m) || 0) * 100)}%)` : ''}: <b>${pct(pf, 1)}</b> · giusta ${(1 / pf).toFixed(2)}</span>
        <span class="mono b ${good ? 'acc' : 'muted'}">EV ${sgn(e2)}${good ? ' · Kelly ' + pct(k, 1) : ''}${ver && e2 > 0 ? ' · in verifica: mercato non ancora misurato sulle linee vere' : hi && e2 > 0 ? ' · da verificare: sopra il 70% (sulle linee vere questa fascia esce molto meno)' : ''}${p.unrel ? ' · non affidabile' : ''}${offFocus(sport) && e2 > 0 ? ' · fuori dalla modalità focus' : mo && e2 > 0 ? ' · quota sopra la media dei bookmaker, non una giocata consigliata' : ulow && e2 > 0 ? ' · Under NFL: serve +8%' : ''}</span>
        ${mineLine(q, side === 'under' ? e.medU : e.med, e.per, side === 'under' ? 1 : 0, x => pc != null ? evC(pc, x, e.push || 0) : ev(pp, x, e.push || 0), e.mine ? (e.book || '') : undefined)}
        <button class="btn small ghost" data-act="bkFrom" data-side="${side}">✓ L'ho giocata</button>
        ${e2 > 0 && !ok ? `<span class="tiny muted">Rischiosa per lo stile «${ST().label}»: quota oltre ${ST().maxO.toFixed(2)} o probabilità sotto ${pct(ST().minP)}</span>` : ''}
        ` : '<span class="tiny muted">Inserisci la quota</span>'}
      <div class="row" style="gap:6px;align-items:center"><input class="myq" inputmode="decimal" placeholder="tua" aria-label="La tua quota ${esc(label)}" value="${(() => { const mn = S.manual[oddsKey(sport, p, m)]; const v = mn && (side === 'under' ? mn.under : mn.over); return v || ''; })()}" data-act="myQ" data-sp="${sport}" data-pid="${esc(p.id)}" data-g="${esc(p.g)}" data-m="${m}" data-side="${side}" data-line="${e.line}">
        <span class="tiny muted">la tua quota su <b>${esc(S.bookLast)}</b></span></div></div>`;
  };
  const factors = [];
  const xi = expInfo(sport, p);
  if (xi) factors.push(isB(sport) && p.m0 != null && Math.abs(p.m - p.m0) >= 0.5 ? [xi[0], `${p.m0.toFixed(1)} → ${p.m.toFixed(1)}`] : xi);
  if (isB(sport) && p.rel) factors.push(['Affidabilità (partite e stabilità minuti)', REL[p.rel]]);
  for (const a of p.adj || []) factors.push([a, '']);
  if (sport === 'soccer') factors.push(['Probabilità da titolare', pct(p.ps) + (p.lu ? ' (formazione ufficiale)' : '')]);
  factors.push(['Media ultime ' + vals.length, bern ? pct(avg10) : avg10.toFixed(1)]);
  factors.push(['Media ultime 30', bern ? pct(p.a30[m]) : Number(p.a30[m]).toFixed(1)]);
  const of = p.of[m] || 1;
  factors.push([`Avversario (${p.o}) concede`, (of >= 1 ? '+' : '−') + Math.abs((of - 1) * 100).toFixed(0) + '% vs media']);
  if (sport === 'soccer' && p.rf && (m === 'card' || m === 'fc')) factors.push(['Arbitro', (p.rf >= 1 ? '+' : '−') + Math.abs((p.rf - 1) * 100).toFixed(0) + '% cartellini']);
  factors.push([p.h ? 'In casa' : 'In trasferta', '']);
  if (p.st) factors.push(['Stato', p.st]);
  if (p.unrel) factors.push(['⚠ Partita tra campionati diversi: modello non affidabile, valore (EV) nascosto', '']);
  // ---- scheda in alto: foto, numeri chiave, grafico a barre e percentuali
  const side0 = noUnder(sport, m) ? 'over' : (e.side || 'over');
  const win = S.pWin || 'l10', filt = S.pFilt || '';
  const mates = teammates(sport, p);
  // compagni scelti (anche piu' di uno): "-id" = senza, "+id" = con
  const mSel = mates.length ? [].concat((S.pMate || {})[p.id] || []).filter(Boolean) : [];
  const mate = mSel.length ? mSel : '';
  const minF = isB(sport) ? (S.pMin || 0) : 0;
  const nF = (filt ? 1 : 0) + mSel.length + (minF ? 1 : 0);
  const mName = id => esc((mates.find(x => x[0] === id) || [0, '?'])[1]);
  const pf = filt || mate || minF ? Object.assign({}, p, { _rows: filterRows(sport, p, filt, mSel, minF) }) : p;
  const htx = pf === p ? hitTable(sport, p, m, e.line, side0) : hitTableRaw(sport, pf, m, e.line, side0);
  const fr = x => x ? x[0] / x[1] : null;
  const winVal = { sea: fr(htx.sea), h2h: fr(htx.vs), l5: fr(htx.l5), l10: fr(htx.l10), l20: fr(htx.l20) };
  const v10 = withM(sport, m, gamesOf(sport, p)).slice(0, 10).map(r => marketValue(sport, m, r, off));
  const avgU10 = v10.length ? v10.reduce((a, b) => a + b, 0) / v10.length : 0;
  const dv = dvpRank(sport, p.o, m, p.pos);
  const mxg = mxGrade(sport, p, m);
  const gm = findGame(sport, p.g);
  const hasHome = gamesOf(sport, p).some(r => rowHome(sport, r) !== null);
  const hero = `<div class="card hero">
      <div class="row" style="gap:14px;align-items:center">${headshot(sport, p, 60)}
        <div style="display:flex;flex-direction:column;gap:3px;min-width:0"><span class="hname">${esc(p.n)}</span>
          <span class="small muted">${esc(p.t)}${p.pos ? ' · ' + esc(p.pos) : ''}${isB(sport) ? ' · ' + p.m.toFixed(0) + ' min attesi' : sport === 'soccer' ? ' · titolare ' + pct(p.ps) : ''}</span>
          <span class="small" style="color:var(--text2)">${p.h ? 'vs' : '@'} ${esc(p.o)}${gm ? ' · ' + esc(fmtTime(gm.t)) : ''}</span>
          ${mxg ? `<button class="chip mxbtn ${S.mxOpen ? 'on' : ''}" data-act="mxOpen">Matchup ${mxBadge(mxg)} <span class="muted">${S.mxOpen ? '▴' : '▾'}</span></button>` : ''}</div></div>
      ${(() => { const w = listOf(p.n), loc = (S.lsLoc || {})[nk(p.n)];
        const cmd = loc ? (loc.w === 'none' ? '/togli ' : loc.w === 'nera' ? '/nera ' : '/forma ') + p.n : '';
        return `<div class="row" style="gap:8px;flex-wrap:wrap"><button class="chip ${w === 'nera' ? 'on lsn' : ''}" data-act="lsSet" data-v="nera">⛔ ${w === 'nera' ? 'In lista nera' : 'Lista nera'}</button><button class="chip ${w === 'forma' ? 'on' : ''}" data-act="lsSet" data-v="forma">🔥 ${w === 'forma' ? 'In forma' : 'Segna in forma'}</button></div>
          ${loc ? `<div class="lsnote"><span class="small">Cambiato solo su questo dispositivo. Per averlo su tutti (e negli avvisi) manda al bot: <b class="mono">${esc(cmd)}</b></span><button class="btn small" data-act="lsBot" data-v="${esc(cmd)}">Copia e apri Telegram</button></div>` : ''}`; })()}
      ${mxg && S.mxOpen ? `<div class="mxpanel">${mxg.parts.map(([k, v]) => `<div class="list-row"><span style="color:var(--text2)">${esc(k)}</span><span class="mono b">${esc(v)}</span></div>`).join('')}
        <div class="list-row"><span class="b">Punteggio complessivo</span><span class="mono b">${sgn(mxg.s, 1)} → ${mxBadge(mxg)}</span></div>
        <p class="note">Quanto la partita aiuta ${esc(mkLabel(sport, m).toLowerCase())} rispetto a una partita media: difesa avversaria contro il suo ruolo, ritmo e punti attesi dalle quote. A ≥ +7%, B ≥ +3%, C nella media, D fino a −7%, F sotto. Riassume l'avversario, non i minuti né la forma del giocatore.</p></div>` : ''}
      <div class="grid4 hstats">
        <div class="kv"><span>Media U10</span><span style="color:${(side0 === 'under' ? avgU10 < e.line : avgU10 > e.line) ? 'var(--good)' : 'var(--bad2)'}">${(side0 === 'under' ? avgU10 < e.line : avgU10 > e.line) ? '▲' : '▼'} ${bern ? pct(avgU10) : avgU10.toFixed(1)}</span></div>
        <div class="kv"><span>Linea</span><span>${bern ? 'Sì' : e.line}${bern ? '' : lineMove(p, m, e)}</span></div>
        <div class="kv"><span>Hit rate</span><span style="color:${hitCol(winVal[win])}">${winVal[win] == null ? '—' : Math.round(winVal[win] * 100) + '%'}</span></div>
        <div class="kv" ${dv && dvpHistOk(p, sport) ? `role="button" tabindex="0" data-act="dvpOpen" style="cursor:pointer"` : ''}><span>${dv ? 'DvP' + (dv.by ? ' ' + dv.by : '') + (dvpHistOk(p, sport) ? ' ›' : '') : 'Avversario'}</span><span style="color:${dv ? (dv.r > dv.n * 2 / 3 ? 'var(--good)' : dv.r <= dv.n / 3 ? 'var(--bad2)' : 'var(--text)') : 'inherit'}">${dv ? dv.r + '°<small class="muted" style="font-size:11px">/' + dv.n + '</small>' : (p.of && p.of[m] ? ((p.of[m] >= 1 ? '+' : '−') + Math.abs((p.of[m] - 1) * 100).toFixed(0) + '%') : '—')}</span></div></div>
      ${barChart(sport, pf, m, e.line, side0, win, '')}
      <div class="row" style="gap:8px;align-items:stretch"><div class="seg wseg" style="flex:1;min-width:0">${[['sea', 'Stag.'], ['h2h', 'H2H'], ['l5', 'U5'], ['l10', 'U10'], ['l20', 'U20']].map(([k, l]) => `<button class="${win === k ? 'on' : ''}" data-act="pWin" data-v="${k}">${l}<small style="color:${win === k ? 'inherit' : hitCol(winVal[k])}">${winVal[k] == null ? '—' : Math.round(winVal[k] * 100) + '%'}</small></button>`).join('')}</div>
        ${(hasHome || mates.length || isB(sport)) ? `<button class="iconbtn fbtn ${S.fOpen || filt || mate || minF ? 'on' : ''}" style="height:auto;width:52px" data-act="fOpen" aria-label="Filtri">${ICON_FILTER}${nF ? `<i>${nF}</i>` : ''}</button>` : ''}</div>
      ${!S.fOpen && (filt || mate || minF) ? `<div class="chips">${minF ? `<button class="chip on" data-act="pMin" data-v="${minF}">Min ≥ ${minF} ✕</button>` : ''}${filt ? `<button class="chip on" data-act="pFilt" data-v="${filt}">${filt === 'casa' ? 'In casa' : 'In trasferta'} ✕</button>` : ''}${mSel.map(x => `<button class="chip on" data-act="pMateClear" data-k="${esc(p.id)}" data-v="${esc(x)}">${x[0] === '-' ? 'Senza' : 'Con'} ${mName(x.slice(1))} ✕</button>`).join('')}</div>` : ''}
      ${S.fOpen ? `<div class="fpanel">
      ${isB(sport) ? `<div class="chips"><span class="small muted" style="align-self:center">Minuti</span>${[[0, 'Tutte'], [20, '≥ 20'], [25, '≥ 25'], [30, '≥ 30']].map(([k, l]) => `<button class="chip ${minF === k ? 'on' : ''}" data-act="pMin" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
      ${hasHome ? `<div class="chips"><span class="small muted" style="align-self:center">Dove</span>${[['casa', 'In casa'], ['fuori', 'In trasferta']].map(([k, l]) => `<button class="chip ${filt === k ? 'on' : ''}" data-act="pFilt" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
      ${mates.length ? `<div class="small muted">Compagni · tocca una volta = <b style="color:var(--bad2)">senza</b>, due volte = <b style="color:var(--good)">con</b>, tre = tutti. Puoi sceglierne più di uno.</div>
      <div class="mates">${mates.slice().sort((a, b) => ((b[3] ? 1 : 0) - (a[3] ? 1 : 0)) || (b[2] - a[2])).map(x => {
        const st = mSel.includes('-' + x[0]) ? 'sx' : mSel.includes('+' + x[0]) ? 'cx' : '';
        return `<button class="chip ${st}" data-act="pMate" data-k="${esc(p.id)}" data-v="${esc(x[0])}">${st === 'sx' ? 'Senza ' : st === 'cx' ? 'Con ' : ''}${esc(x[1])}${x[3] ? ` <span class="st">${esc(x[3])}</span>` : ''}</button>`;
      }).join('')}</div>` : ''}
      </div>` : ''}
      ${mate || filt || minF ? `<p class="note">${minF ? 'Tolte le partite sotto ' + minF + ' minuti (finite presto, infortunio a metà gara, poco spazio). ' : ''}Percentuali e grafico solo sulle partite filtrate (${gamesOf(sport, pf).length} partite).</p>` : ''}
    </div>`;
  return header(p.n, `${sportCtx(sport, p)} · ${p.t} ${p.h ? 'vs' : '@'} ${p.o}`, '#/giocatori', `<a class="chip" style="display:flex;align-items:center;flex-shrink:0" href="#/p/${sport}/${esc(p.id)}/${esc(p.g)}">Tutti</a>`, 'slim') + `
    <div style="padding:0 16px"><div class="chips">${mkList(sport, p).map(([k, l]) => `<a class="chip ${k === m ? 'on' : ''}" style="display:flex;align-items:center" href="#/g/${sport}/${esc(p.id)}/${esc(p.g)}?m=${k}">${l}</a>`).join('')}</div></div></header>
    <main>
      ${hero}
      ${S.dvpOpen && dvpHistOk(p, sport) ? dvpHistCard(p, m, sport) : ''}
      <div class="card">
        <div class="grid3">
          <div class="kv"><span>Proiezione (media)</span><span class="model big">${bern ? pct(1 - Math.exp(-e.mu)) : projTxt(e)}</span></div>
          <div class="kv"><span>Sopra la linea</span><span class="big">${hitsO}/${vals.length}</span></div>
          <div class="kv"><span>Fonte quote</span><span style="font-size:13px">${esc(e.src || '—')}</span></div>
        </div>
        <div class="grid3">
          <div class="field fline"><label for="in-line">Linea</label><div class="stepper"><button class="iconbtn" data-act="lineStep" data-v="-1" aria-label="Linea più bassa">−</button><input id="in-line" inputmode="decimal" data-act="odds" data-k="line" value="${e.line}"><button class="iconbtn" data-act="lineStep" data-v="1" aria-label="Linea più alta">+</button></div></div>
          <div class="field"><label for="in-over">Quota ${bern ? 'Sì' : 'Over'}</label><input id="in-over" inputmode="decimal" data-act="odds" data-k="over" value="${e.over || ''}" placeholder="—"></div>
          ${noUnder(sport, m) ? '<div></div>' : `<div class="field"><label for="in-under">Quota ${bern ? 'No' : 'Under'}</label><input id="in-under" inputmode="decimal" data-act="odds" data-k="under" value="${e.under || ''}" placeholder="—"></div>`}
        </div>
        ${(() => { if (bern) return ''; const md = medianOf(e.mu, e.r), L = Number(e.line);
          if (e.mu > L && md < L) return `<p class="note" style="margin:0">La media (${e.mu.toFixed(1)}) è sopra la linea ma la mediana (${md}) è sotto: in più di metà delle partite resta sotto ${L}, sono le poche partite molto alte ad alzare la media. Per questo l'Under può avere valore.</p>`;
          if (e.mu < L && md > L) return `<p class="note" style="margin:0">La media (${e.mu.toFixed(1)}) è sotto la linea ma la mediana (${md}) è sopra: in più di metà delle partite supera ${L}, sono le poche partite molto basse ad abbassare la media.</p>`;
          return ''; })()}
        <div class="grid2">${sideBox('over', bern ? 'Sì' : 'Over ' + e.line, e.pOver, e.over, evO, kO, pcO)}${noUnder(sport, m) ? '' : sideBox('under', bern ? 'No' : 'Under ' + e.line, e.pUnder, e.under, evU, kU, pcU)}</div>
        ${S.manual[key] ? '<button class="chip" data-act="clearOdds" style="align-self:flex-start">Ripristina quote automatiche</button>' : ''}
      </div>
      ${altHtml}
      <div class="card"><h2>Da dove arriva la proiezione</h2>
        <div>${factors.map(([k, v]) => `<div class="list-row"><span style="color:var(--text2)">${esc(k)}</span><span class="mono b">${esc(v)}</span></div>`).join('')}</div>
        ${e.ev !== null && e.ev > 0.15 ? '<div class="warnbox"><span>Valore molto alto: prima di giocare controlla minuti/ruolo, infortuni e che linea e quota siano giuste. I vantaggi reali di solito sono tra +2% e +8%. La puntata consigliata viene ridotta.</span></div>' : ''}
        <p class="note">Tasso per unità di gioco (minuti, turni in battuta, eliminazioni o partite) pesato sulle partite recenti e corretto verso la media del ruolo, moltiplicato per quanto giocherà e per i fattori avversario${sport === 'soccer' ? ', casa/trasferta e arbitro' : ' e casa/trasferta'}. La distribuzione tiene conto della variabilità del giocatore.</p></div>
      ${updatedLine()}
    </main>`;
}

// ------------------------------------------------------------------ storico lungo (caricato su richiesta)
function ensureHist() {
  if (S.hist || S.histLoading) return;
  S.histLoading = true;
  fetchData('hist').catch(() => null)
    .then(h => { S.hist = h || { nba: {}, soccer: {} }; S.histLoading = false; render(); });
}
const seasonStart = sport => {
  const d = new Date();
  const y = d.getFullYear(), mo = d.getMonth() + 1;
  if (sport === 'nba') return `${mo >= 10 ? y : y - 1}-10-01`;
  if (sport === 'eul') return `${mo >= 9 ? y : y - 1}-09-01`;
  if (sport === 'nfl') return `${mo >= 8 ? y : y - 1}-08-01`;
  if (sport === 'mlb') return `${mo >= 3 ? y : y - 1}-03-01`;
  if (sport === 'nhl') return `${mo >= 10 ? y : y - 1}-10-01`;
  return `${mo >= 7 ? y : y - 1}-07-01`;
};
/** Sigla dell'avversario come compare nello storico delle partite */
const oppKey = p => p.oa || p.o;
function gamesOf(sport, p) { return p._rows || (S.hist && S.hist[sport] && S.hist[sport][p.id]) || p.l; }
const D0 = Date.UTC(2020, 0, 1);
const dayNum = d => Math.round((Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') - D0) / 86400000);
/** Compagni di squadra (NBA) con le date in cui hanno giocato: [id, nome, minuti medi, stato, giorni] */
function teammates(sport, p) {
  const T = isB(sport) && S.hist && S.hist[sport + '_tm'] && S.hist[sport + '_tm'][p.t];
  return (T || []).filter(x => x[0] !== p.id);
}
/** Partite filtrate: in casa/trasferta e con/senza un compagno ("-id" = senza, "+id" = con) */
function filterRows(sport, p, filt, mates, minMin) {
  let rows = gamesOf(sport, p);
  if (minMin) rows = rows.filter(r => Number(r[2]) >= minMin);
  if (filt === 'casa') rows = rows.filter(r => rowHome(sport, r) === true);
  if (filt === 'fuori') rows = rows.filter(r => rowHome(sport, r) === false);
  for (const mate of [].concat(mates || []).filter(Boolean)) {
    const tm = teammates(sport, p).find(x => x[0] === mate.slice(1));
    if (tm) {
      const set = new Set(tm[4]);
      const from = tm[4][0];  // solo da quando il compagno e' in squadra (prima non avrebbe senso "senza di lui")
      rows = rows.filter(r => { const d = dayNum(r[0]); return d >= from && (mate[0] === '-' ? !set.has(d) : set.has(d)); });
    }
  }
  return rows;
}
/** Frazioni sopra la linea su ultime 5/10/20 e stagione */
const hitTable = (sport, p, m, line, side) => memo('ht|' + sport + '|' + p.id + '|' + p.g + '|' + m + '|' + line + '|' + side, () => hitTableRaw(sport, p, m, line, side));
function hitTableRaw(sport, p, m, line, side) {
  const rows = withM(sport, m, gamesOf(sport, p)), off = L_OFF[sport];
  const ok = g => { const v = marketValue(sport, m, g, off); return side === 'under' ? v < line : v > line; };
  const ss = seasonStart(sport);
  const seas = rows.filter(g => g[0] >= ss);
  const f = list => list.length ? [list.filter(ok).length, list.length] : null;
  return { l5: f(rows.slice(0, 5)), l10: f(rows.slice(0, 10)), l20: rows.length >= 11 ? f(rows.slice(0, 20)) : null, sea: f(seas),
    vs: f(rows.filter(g => g[1] === oppKey(p)).slice(0, 10)) };
}
function fracCell(x) {
  if (!x) return '<span class="muted mono small">—</span>';
  const r = x[0] / x[1];
  const col = r >= 0.6 ? 'var(--model)' : r <= 0.4 ? 'var(--book)' : 'var(--text2)';
  return `<span class="mono small b" style="color:${col}">${x[0]}/${x[1]}</span>`;
}

// ------------------------------------------------------------------ vista: ricerca globale
function normTxt(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function viewSearch() {
  ensureHist(); // storico completo (H2H, U20, stagione) anche negli elenchi
  const term = normTxt(S.gsearch || '').trim();
  let res = [];
  if (term.length >= 2) {
    const toks = term.split(/\s+/);
    for (const sport of PROP_SPORTS) {
      for (const p of players(sport)) {
        const hay = normTxt(p.n + ' ' + p.t);
        if (toks.every(t => hay.includes(t))) res.push({ sport, p });
      }
    }
  }
  res.sort((a, b) => a.p.n.localeCompare(b.p.n));
  // partite (tutti gli sport) che contengono le parole cercate
  let games = [];
  if (term.length >= 2) {
    const saved = S.msearch; S.msearch = term;
    for (const sp of ['soccer', 'nba', 'eul', 'nfl', 'nhl', 'mlb', 'tennis']) {
      const lst = gamesList(sp);
      for (const g of lst) if (matchHit(sp, g)) games.push({ sp, g });
    }
    S.msearch = saved;
    games.sort((a, b) => a.g.t.localeCompare(b.g.t));
  }
  const gHtml = games.slice(0, 20).map(({ sp, g }) => {
    const href = sp === 'soccer' ? `#/partita/${g.id}` : sp === 'tennis' ? `#/tennis/${g.id}` : `#/giocatori?g=${g.id}`;
    const title = sp === 'soccer' ? `${g.h} – ${g.a}` : sp === 'tennis' ? `${g.p1} – ${g.p2}` : `${g.an} @ ${g.hn}`;
    const ctx = sp === 'soccer' ? ((S.data.leagues || {})[g.lg] || 'Calcio') : sp === 'tennis' ? `${g.tour} · ${g.tn}` : SPORT_LABEL[sp];
    return `<a class="card" style="gap:2px" href="${href}"><span class="b" style="font-size:15px">${esc(title)}</span><span class="small muted">${esc(ctx)} · ${esc(fmtTime(g.t))}${g.live ? ' · IN CORSO' : ''}</span></a>`;
  }).join('');
  const list = res.slice(0, 60).map(({ sport, p }) => {
    const gm = gamesList(sport).find(g => g.id === p.g);
    const lg = sportCtx(sport, p);
    return `<a class="card" style="flex-direction:row;align-items:center;gap:12px" href="#/p/${sport}/${esc(p.id)}/${esc(p.g)}">
      <span class="avatar">${esc(initials(p.n))}</span>
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1"><span style="font-size:15px;font-weight:600">${esc(p.n)}</span>
      <span class="small muted">${esc(lg)} · ${esc(p.t)} vs ${esc(p.o)}${gm ? ' · ' + esc(fmtTime(gm.t)) : ''}</span></div>
      ${p.st ? `<span class="badge warn">${esc(p.st)}</span>` : ''}</a>`;
  }).join('');
  return header('Cerca', 'Tutti gli sport', '#/giocatori') + `<div style="padding:0 16px">
    <input class="search" type="search" placeholder="Squadra, partita o giocatore" aria-label="Cerca squadra, partita o giocatore" data-act="gsearch" value="${esc(S.gsearch || '')}"></div></header>
    <main>${term.length < 2 ? '<p class="note">Scrivi almeno 2 lettere: trovi partite, squadre e giocatori dei prossimi giorni.</p>'
      : ((gHtml ? '<div class="league">Partite</div>' + gHtml : '') + (list ? '<div class="league">Giocatori</div>' + list : '') || '<div class="empty">Nessun risultato nelle prossime partite.</div>')}</main>`;
}

// ------------------------------------------------------------------ vista: scheda completa del giocatore
function viewCard(sport, id, g) {
  const p = findPlayer(sport, id, g);
  if (!p) return header('Giocatore', '', '#/cerca') + '</header><main><div class="empty">Giocatore non presente nelle prossime partite.</div></main>';
  ensureHist();
  const rows = mkList(sport, p).map(([m, label]) => {
    const e = evaluate(sport, p, m);
    const ht = hitTable(sport, p, m, e.line, e.side);
    const bern = BERNOULLI.has(m);
    const val = e.ev !== null && e.ev > 0 && e.ok;
    const sideLbl = bern ? (e.side === 'over' ? 'Sì' : 'No') : (e.side === 'over' ? 'O' : 'U');
    const fs = { sport, g: p.g, pid: p.id, m, side: e.side, line: e.line, label: `${p.n} ${sideTxt(m, e.side, e.line)} ${label.toLowerCase()}`, ctx: `${SPORT_LABEL[sport]} · ${p.t} vs ${p.o}` };
    return `<a href="#/g/${sport}/${esc(p.id)}/${esc(p.g)}?m=${m}" style="display:grid;grid-template-columns:30px minmax(0,1.3fr) 0.9fr 0.8fr repeat(4,0.62fr);gap:4px;align-items:center;padding:10px 0;border-top:1px solid var(--line)">${favBtn(fs, 'width:30px;height:30px')}
      <span style="font-size:13px;font-weight:600">${label}${val ? ` <span class="badge val" style="font-size:10px;padding:1px 6px">${sgn(e.ev, 0)}</span>` : ''}</span>
      <span class="mono small b" style="white-space:nowrap;font-size:12px">${sideLbl} ${e.line}${e.odds ? `<span class="tiny muted" style="display:block">@${e.odds.toFixed(2)}</span>` : ''}</span>
      <span class="mono small b model">${pct(e.p)}<span class="tiny muted" style="display:block">${bern ? '' : 'proj ' + e.mu.toFixed(1) + (Math.abs(medianOf(e.mu, e.r) - e.mu) >= 0.8 ? ' · med ' + medianOf(e.mu, e.r) : '')}</span></span>
      ${fracCell(ht.l5)}${fracCell(ht.l10)}${fracCell(ht.sea)}${fracCell(ht.vs)}</a>`;
  }).join('');
  const vs = gamesOf(sport, p).filter(x => x[1] === oppKey(p)).slice(0, 8);
  const COLS = {
    nba: [['PTS', 'pts'], ['REB', 'reb'], ['AST', 'ast'], ['3PT', 'fg3m'], ['STL', 'stl'], ['BLK', 'blk']],
    eul: [['PTS', 'pts'], ['REB', 'reb'], ['AST', 'ast'], ['3PT', 'fg3m']],
    soccer: [['Tiri', 'shots'], ['In porta', 'sot'], ['Falli', 'fc'], ['Subiti', 'fs'], ['Gialli', 'card'], ['Gol', 'g']],
    nfl: [['P.YD', 'pass_yds'], ['P.TD', 'pass_td'], ['CORSE', 'rush_att'], ['C.YD', 'rush_yds'], ['REC', 'rec'], ['R.YD', 'rec_yds']],
    mlb: String(p.id).endsWith('p') ? [['OUT', 'outs'], ['K', 'p_k'], ['ER', 'er'], ['H', 'p_h'], ['BB', 'p_bb'], ['', 'p_bb']]
      : [['H', 'h'], ['R', 'r'], ['RBI', 'rbi'], ['HR', 'hr'], ['BB', 'bb'], ['K', 'so']],
    nhl: String(p.id).endsWith('p') ? [['PARATE', 'sv']] : [['PTS', 'pts'], ['A', 'a'], ['TIRI', 'sog'], ['BLK', 'bs'], ['HIT', 'hit']],
  };
  const cols = COLS[sport];
  const off = L_OFF[sport];
  const vsHtml = vs.length ? `<div style="display:grid;grid-template-columns:1.2fr repeat(7,1fr);gap:4px;font-size:11px" class="muted"><span>Data</span><span>${sport === 'nfl' ? '' : sport === 'mlb' ? (String(p.id).endsWith('p') ? 'OUT' : 'PA') : 'Min'}</span>${cols.map(c => `<span>${c[0]}</span>`).join('')}</div>` +
    vs.map(x => `<div style="display:grid;grid-template-columns:1.2fr repeat(7,1fr);gap:4px;padding:6px 0;border-top:1px solid var(--line)" class="mono small">
      <span>${esc(fmtDate(x[0]))}</span><span>${sport === 'nfl' ? '' : x[2]}</span>${cols.map(c => `<span class="b">${marketValue(sport, c[1], x, off)}</span>`).join('')}</div>`).join('')
    : `<p class="note">Nessuna partita contro ${esc(p.o)} nello storico disponibile.</p>`;
  const lg = sportCtx(sport, p);
  const xi = expInfo(sport, p);
  return header(p.n, `${lg} · ${p.t} vs ${p.o}`, 'javascript:history.back()') + `</header><main>
    <div class="grid3">
      <div class="card" style="padding:12px;gap:2px"><span class="tiny muted">${xi ? xi[0] : 'Partite recenti'}</span><span class="mono b">${xi ? xi[1] : p.l.length}</span></div>
      <div class="card" style="padding:12px;gap:2px"><span class="tiny muted">${sport === 'soccer' ? 'Titolare' : 'Ruolo'}</span><span class="mono b">${sport === 'soccer' ? pct(p.ps) + (p.lu ? ' ✓' : '') : esc(p.pos || '—')}</span></div>
      <div class="card" style="padding:12px;gap:2px"><span class="tiny muted">${p.h ? 'In casa' : 'Trasferta'}</span><span class="mono b" style="font-size:13px">${p.st ? esc(p.st) : 'Disponibile'}</span></div>
    </div>
    ${(p.adj && p.adj.length) || p.rel ? `<div class="card" style="gap:4px">${p.rel ? `<div class="list-row" style="border-top:0"><span>Affidabilità</span><span class="mono b">${REL[p.rel]}</span></div>` : ''}${(p.adj || []).map(a => `<div class="list-row"><span style="color:var(--text2)">${esc(a)}</span></div>`).join('')}</div>` : ''}
    <div class="card" style="gap:0">
      <div style="display:grid;grid-template-columns:30px minmax(0,1.3fr) 0.9fr 0.8fr repeat(4,0.62fr);gap:4px;padding-bottom:8px" class="tiny muted">
        <span></span><span>Mercato</span><span>Linea</span><span>Prob.</span><span>U5</span><span>U10</span><span>Stag.</span><span>H2H</span></div>
      ${rows}
      <p class="note" style="margin-top:10px">U5/U10 = volte sopra la linea nelle ultime 5 e 10 partite; Stag. = stagione in corso; H2H = contro ${esc(p.o)} (ultime 10 sfide).${S.hist ? '' : ' Carico lo storico completo…'} Tocca un mercato per inserire le quote.</p>
    </div>
    <div class="card"><h2>Contro ${esc(p.o)}</h2>${vsHtml}</div>
    ${updatedLine()}</main>`;
}

// ------------------------------------------------------------------ vista: incolla quote
const MK_WORDS = {
  nba: [['tripla doppia', 'tdd'], ['triple double', 'tdd'], ['triple-double', 'tdd'], ['doppia doppia', 'dd'], ['double double', 'dd'], ['double-double', 'dd'], ['p+r+a', 'pra'], ['pra', 'pra'], ['punti+rimbalzi+assist', 'pra'], ['punti rimbalzi assist', 'pra'], ['p+r', 'pr'], ['punti+rimbalzi', 'pr'], ['p+a', 'pa'], ['punti+assist', 'pa'],
    ['r+a', 'ra'], ['rimbalzi+assist', 'ra'], 
    ['tiri da tre', 'fg3m'], ['triple', 'fg3m'], ['tripla', 'fg3m'], ['threes', 'fg3m'], ['3pt', 'fg3m'], ['3pm', 'fg3m'],
    ['stoppate', 'blk'], ['stoppata', 'blk'], ['blocks', 'blk'], ['blk', 'blk'], ['rubate', 'stl'], ['rubata', 'stl'], ['steals', 'stl'], ['stl', 'stl'],
    ['rimbalzi', 'reb'], ['rebounds', 'reb'], ['reb', 'reb'], ['punti', 'pts'], ['points', 'pts'], ['pts', 'pts'], ['assist', 'ast'], ['ast', 'ast'], ['pr', 'pr'], ['pa', 'pa'], ['ra', 'ra']],
  nfl: [['yard passate', 'pass_yds'], ['passing yards', 'pass_yds'], ['pass yds', 'pass_yds'], ['td passati', 'pass_td'], ['passing td', 'pass_td'],
    ['passaggi completati', 'pass_cmp'], ['completions', 'pass_cmp'], ['passaggi tentati', 'pass_att'], ['intercetti', 'int'], ['interceptions', 'int'],
    ['yard corse+ricevute', 'rr_yds'], ['rush+rec', 'rr_yds'], ['yard corse', 'rush_yds'], ['rushing yards', 'rush_yds'], ['rush yds', 'rush_yds'],
    ['corse', 'rush_att'], ['ricezioni', 'rec'], ['receptions', 'rec'], ['yard ricevute', 'rec_yds'], ['receiving yards', 'rec_yds'], ['rec yds', 'rec_yds'],
    ['touchdown', 'td'], ['anytime td', 'td'], ['td', 'td']],
  nhl: [['tiri in porta', 'sog'], ['shots on goal', 'sog'], ['tiri', 'sog'], ['parate', 'sv'], ['saves', 'sv'], ['tiri bloccati', 'bs'], ['blocked', 'bs'],
    ['marcatore', 'gs'], ['segna', 'gs'], ['anytime goal', 'gs'], ['assist', 'a'], ['punti', 'pts'], ['points', 'pts'], ['hits', 'hit']],
  mlb: [['h+r+rbi', 'hrr'], ['hrr', 'hrr'], ['valide', 'h'], ['hits', 'h'], ['rbi', 'rbi'], ['fuoricampo', 'hr'], ['home run', 'hr'], ['homer', 'hr'],
    ['strikeout lanciatore', 'p_k'], ['strikeouts', 'p_k'], ['strikeout', 'p_k'], ['eliminazioni', 'outs'], ['outs', 'outs'], ['punti concessi', 'er'],
    ['earned runs', 'er'], ['basi su ball', 'bb'], ['walks', 'bb'], ['runs', 'r']],
  soccer: [['tiri in porta', 'sot'], ['tiro in porta', 'sot'], ['shots on target', 'sot'], ['sot', 'sot'], ['tip', 'sot'], ['falli subiti', 'fs'], ['falli commessi', 'fc'], ['falli', 'fc'], ['fouls', 'fc'],
    ['cartellino', 'card'], ['ammonito', 'card'], ['ammonizione', 'card'], ['giallo', 'card'], ['card', 'card'], ['gol o assist', 'goa'], ['segna o assist', 'goa'], ['gol+assist', 'ga'], ['g+a', 'ga'],
    ['marcatore', 'g'], ['segna', 'g'], ['gol', 'g'], ['goal', 'g'], ['tiri', 'shots'], ['tiro', 'shots'], ['shots', 'shots'], ['assist', 'a']],
};
MK_WORDS.eul = MK_WORDS.nba.filter(x => EUL_MK.includes(x[1]));
function parseLine(raw) {
  let t = ' ' + normTxt(raw).replace(/(\d),(\d)/g, '$1.$2').replace(/[;|\t'-]/g, ' ') + ' ';
  let side = 'over';
  const sideRe = [[/\s(under|sotto|meno|no|u)\s/, 'under'], [/\s(over|sopra|piu|si|yes|o)\s/, 'over']];
  for (const [re, sd] of sideRe) { const m = t.match(re); if (m) { side = sd; t = t.replace(re, ' '); break; } }
  const found = {};
  for (const sp of PROP_SPORTS) {
    for (const [w, m] of MK_WORDS[sp]) {
      const re = new RegExp('(^|\\s)' + w.replace(/[+]/g, '\\+') + '(\\s|$)');
      if (re.test(t)) { found[sp] = { m, w }; break; }
    }
  }
  let nums = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  let words = t;
  for (const sp in found) words = words.replace(new RegExp('(^|\\s)' + found[sp].w.replace(/[+]/g, '\\+') + '(?=\\s|$)'), ' ');
  words = words.replace(/\d+(?:\.\d+)?/g, ' ').replace(/[@+]/g, ' ').split(/\s+/).filter(x => x.length >= 2);
  // giocatore
  let best = null;
  for (const sp of PROP_SPORTS) {
    if (Object.keys(found).length && !found[sp]) continue;
    for (const p of players(sp)) {
      const nt = normTxt(p.n).split(/[\s'-]+/);
      let sc = 0;
      for (const w of words) if (nt.some(x => x === w || (w.length >= 4 && (x.startsWith(w) || w.startsWith(x)) && x.length >= 4))) sc++;
      if (!sc && nt.length >= 2 && words.some(w => w.length >= 2 && w === nt.map(x => x[0]).join(''))) sc = words.length; // sigle: SGA, KAT
      if (!sc) continue;
      const score = sc / Math.max(words.length, 1) + (nt.includes(words[words.length - 1]) ? 0.01 : 0);
      if (!best || score > best.score) best = { score, sport: sp, p };
    }
  }
  const r = { raw, side, line: null, odds: null, p: null, sport: null, m: null, err: '' };
  if (!best || best.score < 0.5) { r.err = 'giocatore non trovato'; return r; }
  r.p = best.p; r.sport = best.sport;
  r.m = found[r.sport] ? found[r.sport].m : null;
  if (!r.m) { r.err = 'mercato non riconosciuto'; return r; }
  const bern = BERNOULLI.has(r.m) || r.m === 'g' || r.m === 'a';
  // i numeri vanno letti dopo aver tolto il nome del giocatore
  let rest = t;
  for (const x of normTxt(r.p.n).split(/[\s'-]+/).filter(Boolean)) rest = rest.replace(new RegExp('(^|\\s)' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'g'), ' ');
  nums = (rest.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (nums.length >= 2) { r.line = nums[0]; r.odds = nums[nums.length - 1]; }
  else if (nums.length === 1) { if (bern && nums[0] > 1) { r.line = 0.5; r.odds = nums[0]; } else r.line = nums[0]; }
  else if (bern) r.line = 0.5;
  if (r.line === null) r.err = 'linea mancante';
  if (r.odds !== null && !(r.odds > 1 && r.odds < 100)) { r.odds = null; }
  return r;
}
function parsePaste(text) { return String(text || '').split(/\n+/).map(x => x.trim()).filter(Boolean).slice(0, 60).map(parseLine); }
function savePasteOdds(r) {
  const k = oddsKey(r.sport, r.p, r.m);
  const cur = S.manual[k] && S.manual[k].line === r.line ? S.manual[k] : { line: r.line, over: null, under: null };
  cur.line = r.line;
  if (r.odds) cur[r.side] = r.odds;
  S.manual[k] = cur;
}
function viewPaste() {
  const rows = (S.pasteRows || []).map((r, i) => {
    if (r.err) return `<div class="list-row"><span class="small">${esc(r.raw)}</span><span class="badge warn">${esc(r.err)}</span></div>`;
    const [mu, rr] = r.p.mk[r.m] || [0, null];
    const pr = probs(r.line, mu, rr);
    const pp = r.side === 'over' ? pr.over : pr.under;
    const e = r.odds ? ev(pp, r.odds, pr.push) : null;
    const bern = BERNOULLI.has(r.m);
    return `<div style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
      <div class="row between"><a href="#/g/${r.sport}/${esc(r.p.id)}/${esc(r.p.g)}?m=${r.m}" class="b" style="font-size:14px">${esc(r.p.n)}</a>
        ${e !== null ? `<span class="badge ${e > 0 ? 'val' : 'no'}">EV ${sgn(e)}</span>` : '<span class="badge no">senza quota</span>'}</div>
      <div class="row between"><span class="small muted">${esc(mkLabel(r.sport, r.m))} · ${bern ? (r.side === 'over' ? 'Sì' : 'No') : (r.side === 'over' ? 'Over' : 'Under') + ' ' + r.line}${r.odds ? ' @' + r.odds.toFixed(2) : ''} · ${esc(r.p.t)} vs ${esc(r.p.o)}</span>
        <span class="mono small b model">${pct(pp, 1)}</span></div>
      ${r.odds ? `` : ''}</div>`;
  }).join('');
  return header('Incolla quote', 'Più prop in una volta', '#/giocatori') + `</header><main>
    <div class="card">
      <label class="small muted" for="pasteBox">Una prop per riga: giocatore, over/under, linea, mercato, quota</label>
      <textarea id="pasteBox" data-act="paste" rows="6" style="width:100%;border-radius:10px;border:1px solid var(--line);background:var(--bg);padding:10px;font:500 15px var(--mono);color:var(--text);resize:vertical" placeholder="Tatum over 27.5 punti 1.87&#10;Jokic u 10.5 assist 1.95&#10;Lautaro over 1.5 tiri in porta 2.05&#10;Barella cartellino 3.75">${esc(S.pasteText || '')}</textarea>
      <button class="btn" data-act="parse">Valuta</button>
    </div>
    ${rows ? `<div class="card" style="gap:0"><div class="row between" style="padding-bottom:8px"><h2>Risultato</h2><button class="chip" data-act="pasteSave">Salva quote nelle schede</button></div>${rows}</div>` : ''}
    <p class="note">Funziona con i giocatori delle partite dei prossimi giorni. Abbreviazioni accettate: o/u, pts, reb, ast, 3pt, blk, stl, pra, p+r, p+a, r+a, sot, tiri, falli, cartellino, gol.</p>
  </main>`;
}

// ------------------------------------------------------------------ vista: schedina
/** Disegna la schedina su un'immagine pulita e la condivide (WhatsApp ecc.) o la scarica */
async function shareSlip() {
  const items = S.slip;
  if (!items.length) return;
  const W = 1080, rowH = 150, H = 300 + items.length * rowH + 220;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#16212C'); g.addColorStop(1, '#0B0F14');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#C8F25A'; x.font = '800 64px Inter, system-ui, sans-serif'; x.fillText('Valore', 70, 130);
  x.fillStyle = '#8D99A6'; x.font = '500 34px Inter, system-ui, sans-serif';
  x.fillText((items.length > 1 ? 'Multipla · ' + items.length + ' selezioni' : 'Giocata') + ' · ' + new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }), 70, 190);
  let yy = 260, tot = 1, pTot = 1;
  const clip = (t, w) => { let s2 = String(t); while (x.measureText(s2).width > w && s2.length > 3) s2 = s2.slice(0, -2); return s2 === String(t) ? s2 : s2 + '…'; };
  for (const it of items) {
    x.fillStyle = '#141B23'; x.beginPath(); x.roundRect ? x.roundRect(50, yy, W - 100, rowH - 20, 28) : x.rect(50, yy, W - 100, rowH - 20); x.fill();
    x.fillStyle = '#8D99A6'; x.font = '500 28px Inter, system-ui, sans-serif'; x.fillText(clip(it.ctx || '', 700), 85, yy + 48);
    x.fillStyle = '#EEF2F6'; x.font = '700 36px Inter, system-ui, sans-serif'; x.fillText(clip(it.label || '', 720), 85, yy + 98);
    x.fillStyle = '#C8F25A'; x.font = '800 48px JetBrains Mono, monospace'; x.textAlign = 'right'; x.fillText(it.odds.toFixed(2), W - 85, yy + 85); x.textAlign = 'left';
    tot *= it.odds; pTot *= it.p || 0; yy += rowH;
  }
  x.fillStyle = '#EEF2F6'; x.font = '700 40px Inter, system-ui, sans-serif'; x.fillText('Quota totale', 70, yy + 70);
  x.fillStyle = '#C8F25A'; x.font = '800 64px JetBrains Mono, monospace'; x.textAlign = 'right'; x.fillText(tot.toFixed(2), W - 70, yy + 75); x.textAlign = 'left';
  x.fillStyle = '#6B7682'; x.font = '500 26px Inter, system-ui, sans-serif'; x.fillText('Gioco vietato ai minori di 18 anni. Gioca responsabilmente.', 70, H - 50);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'schedina.png', { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Schedina' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'schedina.png'; document.body.appendChild(a); a.click(); a.remove();
  toast('Immagine salvata');
}
function viewSlip() {
  const items = S.slip;
  if (S.slipMode === 'multi' && items.length >= 2) return viewSlipMulti();
  let total = 0, evTot = 0;
  const rows = items.map((s, i) => {
    const sug = suggestedStake(s);
    const stake = s.stake != null ? s.stake : Math.round(sug * 100) / 100;
    const e = ev(s.p, s.odds, s.push || 0);
    total += stake; evTot += stake * e;
    return `<div class="card"><div class="row between" style="align-items:flex-start">
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="small muted">${esc(s.ctx)}</span><span style="font-size:15px;font-weight:600">${esc(s.label)}</span></div>
      <div class="row"><span class="mono big">${s.odds.toFixed(2)}</span><button class="iconbtn" style="width:36px;height:36px" aria-label="Rimuovi" data-act="rmSlip" data-i="${i}">${ICON_X}</button></div></div>
      <div class="grid3"><div class="kv"><span>Modello</span><span class="model">${pct(s.p, 1)}</span></div>
        <div class="kv"><span>EV</span><span class="${e > 0 ? 'acc' : 'book'}">${sgn(e)}</span></div>
        <div class="field"><label for="st-${i}">Puntata €</label><input id="st-${i}" inputmode="decimal" data-act="stake" data-i="${i}" value="${stake.toFixed(2)}"></div></div>
      ${planOn() ? `<div class="seg tall">${Object.entries(SPOTS).map(([k, sp]) => `<button class="${(s.spot || 'normale') === k ? 'on' : ''}" data-act="slipSpot" data-i="${i}" data-v="${k}">${sp.label}<small>${eur(spotStake(k))}</small></button>`).join('')}</div>`
        : `<span class="tiny muted">${sug > 0 ? 'Suggerita (Kelly): ' + eur(sug) : 'Valore atteso negativo: il modello suggerisce di non giocarla.'}</span>`}
      ${e <= 0 ? '<span class="tiny" style="color:var(--book)">Valore atteso negativo secondo il modello.</span>' : ''}</div>`;
  }).join('');
  return header('Schedina', items.length + (items.length === 1 ? ' selezione' : ' selezioni'), null, BK_LINK) + slipModeSeg() + `</header><main>${items.length ? '<button class="btn ghost small" data-act="slipShare">📤 Condividi come immagine</button>' : ''}
    ${bankrollCard()}
    ${rows || '<div class="empty">Nessuna selezione. Aggiungile dalla scheda di un giocatore o di una partita, o dalla pagina Chicche.</div>'}
    ${items.length ? `<div class="card">
      <div class="row between"><span class="muted">Puntata totale</span><span class="mono b">${eur(total)}</span></div>
      <div class="row between"><span class="muted">Esposizione sul bankroll</span><span class="mono b">${S.bankroll ? pct(total / S.bankroll, 1) : '—'}</span></div>
      <div class="row between"><span class="muted">Guadagno atteso (EV)</span><span class="mono b ${evTot >= 0 ? 'acc' : 'book'}">${evTot >= 0 ? '+' : '−'}${eur(Math.abs(evTot))}</span></div>
      <p class="note">Puntate singole: ogni selezione è una scommessa separata.</p></div>
      ${warnBox((() => { const w = []; let st = 0; items.forEach((s, i) => { st = s.stake != null ? s.stake : suggestedStake(s); ruleWarnings(st, todayStr(), i + 1).forEach(x => { if (!w.includes(x)) w.push(x); }); }); return w; })())}
      <button class="btn" data-act="register">Registra le scommesse</button>
      <button class="btn ghost" data-act="clearSlip">Svuota schedina</button>` : ''}
    ${slipWarn()}
  </main>`;
}
function slipModeSeg() {
  return `<div style="padding:0 16px"><div class="seg">${[['single', 'Singole'], ['multi', 'Multipla']].map(([k, l]) =>
    `<button class="${S.slipMode === k ? 'on' : ''}" data-act="slipMode" data-v="${k}">${l}</button>`).join('')}</div>
    ${S.slipMode === 'multi' && S.slip.length < 2 ? '<p class="note" style="margin-top:8px">Per una multipla servono almeno 2 selezioni.</p>' : ''}</div>`;
}
const slipWarn = () => '<div class="warnbox"><span>Le probabilità sono stime, non certezze. Imposta un limite di spesa e rispettalo. Il gioco è vietato ai minori di 18 anni e può causare dipendenza.</span></div>';
function styleSeg() {
  const st = ST();
  return `<div style="display:flex;flex-direction:column;gap:8px"><span class="small muted">Stile di gioco</span>
    <div class="seg">${Object.entries(STYLES).map(([k, v]) => `<button class="${S.style === k ? 'on' : ''}" data-act="style" data-v="${k}">${v.label}</button>`).join('')}</div>
    <p class="note">${st.label}: quote fino a ${st.maxO.toFixed(2)}, probabilità almeno ${pct(st.minP)}; modello ${pct(st.w)} e quota del bookmaker ${pct(1 - st.w)} nel calcolo di EV e puntata. Le giocate fuori da questi limiti restano visibili ma segnate «rischiosa» e non entrano nelle Chicche.</p></div>`;
}
function bankrollCard() {
  if (planOn()) return `<div class="card"><div class="row between"><span class="muted small">Bankroll (dal piano)</span><span class="mono b">${eur(bankrollNow())}</span></div>
    <div class="row between"><span class="muted small">Unità</span><span class="mono b acc">${eur(unitNow())}</span></div>
    <p class="note">La puntata segue il tipo di spot del tuo piano. Lo cambi nella pagina Bankroll.</p>${styleSeg()}</div>`;
  return `<div class="card"><div class="row between"><label class="muted small" for="bankroll">Bankroll €</label>
      <input id="bankroll" class="search mono" style="max-width:150px;text-align:right;font-weight:700" inputmode="decimal" data-act="bankroll" value="${S.bankroll}"></div>
      <div style="display:flex;flex-direction:column;gap:8px"><span class="small muted">Frazione di Kelly</span>
      <div class="seg">${[[0.25, 'Kelly ¼'], [0.5, 'Kelly ½'], [1, 'Kelly pieno']].map(([v, l]) => `<button class="${S.kellyFrac === v ? 'on' : ''}" data-act="kelly" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${styleSeg()}</div>`;
}
function viewSlipMulti() {
  const legs = S.slip;
  const mi = multiInfo(legs);
  const sug = suggestedStake({ p: mi.p, odds: mi.odds, push: 0 });
  const stake = S.multiStake != null ? S.multiStake : Math.round(sug * 100) / 100;
  const rows = legs.map((s, i) => `<div class="list-row"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <span class="b" style="font-size:14px">${esc(s.label)}</span><span class="tiny muted">${esc(s.ctx)} · modello ${pct(s.p)} · EV ${sgn(ev(s.p, s.odds, s.push || 0))}</span></div>
      <div class="row"><span class="mono b">${s.odds.toFixed(2)}</span><button class="iconbtn" style="width:36px;height:36px" aria-label="Rimuovi" data-act="rmSlip" data-i="${i}">${ICON_X}</button></div></div>`).join('');
  return header('Multipla', legs.length + ' selezioni') + slipModeSeg() + `</header><main><button class="btn ghost small" data-act="slipShare">📤 Condividi come immagine</button>
    ${bankrollCard()}
    <div class="card" style="gap:0">${rows}</div>
    <div class="card">
      <div class="grid3"><div class="kv"><span>Quota totale</span><span class="big">${mi.odds.toFixed(2)}</span></div>
        <div class="kv"><span>Probabilità</span><span class="model big">${pct(mi.p, 1)}</span></div>
        <div class="kv"><span>EV</span><span class="big ${mi.ev > 0 ? 'acc' : 'book'}">${sgn(mi.ev)}</span></div></div>
      <div class="row between"><label class="muted" for="mstake">Puntata €</label><input id="mstake" class="search mono" style="max-width:150px;text-align:right;font-weight:700" inputmode="decimal" data-act="multiStake" value="${stake.toFixed(2)}"></div>
      <div class="row between"><span class="muted">Vincita potenziale</span><span class="mono b">${eur(stake * mi.odds)}</span></div>
      <div class="row between"><span class="muted">Guadagno atteso (EV)</span><span class="mono b ${mi.ev >= 0 ? 'acc' : 'book'}">${mi.ev >= 0 ? '+' : '−'}${eur(Math.abs(stake * mi.ev))}</span></div>
      <span class="tiny muted">${sug > 0 ? 'Suggerita (Kelly): ' + eur(sug) : 'Valore atteso negativo: il modello suggerisce di non giocarla.'}</span>
      ${mi.sameGame ? '<div class="warnbox"><span>Ci sono più selezioni della stessa partita: gli esiti sono collegati (ad esempio punti e assist dello stesso giocatore) e la probabilità reale può essere diversa da quella calcolata. Molti bookmaker non accettano queste combinazioni.</span></div>' : ''}
      <p class="note">La probabilità della multipla è il prodotto delle probabilità delle singole selezioni. Il margine del bookmaker si moltiplica a ogni selezione: conviene solo se ogni selezione ha valore. Se una selezione viene annullata, la multipla prosegue con le altre.</p>
    </div>
    <button class="btn" data-act="registerMulti">Registra la multipla</button>
    <button class="btn ghost" data-act="clearSlip">Svuota schedina</button>
    ${slipWarn()}
  </main>`;
}
// ------------------------------------------------------------------ vista: ROI
// ------------------------------------------------------------------ BANKROLL: piano, registro, statistiche
/* Piano: budget iniziale, unita' = 2% del bankroll (ricalcolata ogni 14 giorni), puntata per tipo di spot.
   Regole: max perdita giornaliera 6% del bankroll, max 3 giocate al giorno, max 1,5 unita' a giocata.
   Tutto e' salvato sul dispositivo (localStorage) e nel backup Esporta/Importa. */
const SPOTS = { debole: { label: 'Debole', u: 0.5 }, normale: { label: 'Normale', u: 1 }, forte: { label: 'Forte', u: 1.5 } };
const PLAN_DEF = { unitPct: 0.02, lossPct: 0.06, maxBets: 3, maxUnits: 1.5, recalcDays: 14 };
const BK_SPORTS = ['NBA', 'NFL', 'NCAA', 'NHL', 'MLB', 'Calcio', 'Tennis', 'Altro'];
const BK_MARKETS = ['Punti', 'Rimbalzi', 'Assist', 'P+R+A', 'Triple', 'Yard ricevute', 'Yard corse', 'Yard passate', 'Ricezioni', 'Touchdown',
  'Tiri', 'Tiri in porta', 'Gol', 'Cartellino', 'Tiri in porta (NHL)', 'Punti (NHL)', 'Valide', 'Strikeout', 'Over/Under partita', 'Vincente', 'Handicap', 'Goal/No goal'];
const r2 = x => Math.round(x * 100) / 100;
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayOf = b => b.day || (() => { const d = new Date(b.ts); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const fmtDay = d => { const x = new Date(d + 'T12:00'); return isNaN(x) ? d : x.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };
const planOn = () => !!(S.plan && S.plan.start > 0);
const P = k => (S.plan && S.plan[k] != null ? S.plan[k] : PLAN_DEF[k]);
/** Scommesse che contano per il piano (dalla data di inizio) */
const planBets = () => S.bets.filter(b => !planOn() || dayOf(b) >= S.plan.startDate);
function bankrollNow() {
  if (!planOn()) return S.bankroll;
  return r2(S.plan.start + planBets().filter(b => b.status !== 'pending').reduce((a, b) => a + (b.profit || 0), 0));
}
const unitNow = () => planOn() ? S.plan.unit : r2(S.bankroll * PLAN_DEF.unitPct);
const spotStake = spot => r2(unitNow() * (SPOTS[spot] || SPOTS.normale).u);
/** Ricalcolo dell'unita' ogni 14 giorni (o a mano): 2% del bankroll di quel momento */
function recalcUnit(force) {
  if (!planOn()) return false;
  const days = (new Date(todayStr()) - new Date(S.plan.unitDate)) / 864e5;
  if (!force && days < P('recalcDays')) return false;
  const br = bankrollNow();
  S.plan.unit = r2(br * P('unitPct'));
  S.plan.unitDate = todayStr();
  (S.plan.hist = S.plan.hist || []).push({ d: todayStr(), br, u: S.plan.unit });
  S.bankroll = br;
  return true;
}
/** Situazione di un giorno: giocate, profitto chiuso, puntate ancora aperte */
function dayStatus(day) {
  const list = planBets().filter(b => dayOf(b) === day);
  const closed = list.filter(b => b.status !== 'pending');
  const pl = closed.reduce((a, b) => a + (b.profit || 0), 0);
  const open = list.filter(b => b.status === 'pending').reduce((a, b) => a + b.stake, 0);
  const brStart = bankrollNow() - (day === todayStr() ? pl : 0);
  return { n: list.length, pl: r2(pl), open: r2(open), limit: r2(brStart * P('lossPct')) };
}
/** Avvisi delle regole per una nuova giocata (stake) nel giorno indicato */
function ruleWarnings(stake, day, extra) {
  if (!planOn()) return [];
  const w = [];
  const ds = dayStatus(day || todayStr());
  const n = ds.n + (extra || 1);
  if (n > P('maxBets')) w.push(`Superi il massimo di ${P('maxBets')} giocate al giorno (questa sarebbe la ${n}ª).`);
  const maxSt = r2(unitNow() * P('maxUnits'));
  if (stake > maxSt + 0.004) w.push(`Puntata sopra ${String(P('maxUnits')).replace('.', ',')} unità (massimo ${eur(maxSt)}).`);
  if (-ds.pl >= ds.limit) w.push(`Limite di perdita giornaliero raggiunto (${eur(-ds.pl)} su ${eur(ds.limit)}): stop per oggi.`);
  else if (-ds.pl + ds.open + stake > ds.limit) w.push(`Se perdi questa e le giocate aperte superi il limite di perdita giornaliero (${eur(ds.limit)}).`);
  return w;
}
const warnBox = ws => ws.length ? `<div class="warnbox" style="border-color:var(--book);color:var(--book);flex-direction:column;gap:4px">${ws.map(x => `<span>⚠ ${esc(x)}</span>`).join('')}</div>` : '';

/* ---------- campi del registro e raggruppamenti */
const sportName = b => b.type === 'multi' ? 'Multiple' : (SPORT_LABEL[b.sport] || b.sport || '—');
function marketName(b) {
  if (b.market) return b.market;
  if (b.type === 'multi') return 'Multipla';
  if (b.pid) return mkLabel(b.sport, b.m);
  if (b.sport === 'tennis') return 'Vincente';
  if (b.m === 'tm') return 'Mercati partita';
  return '1X2';
}
const spotName = b => (SPOTS[b.spot] || {}).label || 'Non indicato';
const ST_LBL = { won: 'Vinta', lost: 'Persa', void: 'Rimborsata', cashout: 'Cash out', pending: 'In attesa' };
const ST_COL = { won: 'var(--accent)', lost: 'var(--book)', void: 'var(--muted)', cashout: 'var(--model)', pending: 'var(--muted)' };

/* ---------- vista */
function viewBankroll() {
  if (S.plan && recalcUnit(false)) { save(); toast('Unità ricalcolata: ' + eur(S.plan.unit)); }
  const tab = S.bkTab || 'piano';
  const seg = `<div style="padding:0 16px"><div class="seg">${[['piano', 'Piano'], ['registro', 'Registro'], ['stats', 'Statistiche']].map(([k, l]) =>
    `<button class="${tab === k ? 'on' : ''}" data-act="bkTab" data-v="${k}">${l}</button>`).join('')}</div></div>`;
  const body = tab === 'registro' ? bkRegister() : tab === 'stats' ? bkStats() : bkPlan();
  return header('Bankroll', 'Piano, registro e statistiche', '#/schedina') + seg + `</header><main>${body}</main>`;
}
function bkPlan() {
  if (!planOn() || S.planEdit) {
    const p = S.plan || {};
    return `<div class="card"><h2>${planOn() ? 'Modifica il piano' : 'Imposta il tuo piano'}</h2>
      <div class="grid2"><div class="field"><label for="pl-start">Budget iniziale €</label><input id="pl-start" inputmode="decimal" value="${p.start || ''}" placeholder="es. 500"></div>
        <div class="field"><label for="pl-date">Data di inizio</label><input id="pl-date" type="date" value="${p.startDate || todayStr()}"></div></div>
      <div class="grid2"><div class="field"><label for="pl-unit">Unità (% del bankroll)</label><input id="pl-unit" inputmode="decimal" value="${(P('unitPct') * 100)}"></div>
        <div class="field"><label for="pl-loss">Perdita max giornaliera %</label><input id="pl-loss" inputmode="decimal" value="${(P('lossPct') * 100)}"></div></div>
      <div class="grid2"><div class="field"><label for="pl-max">Giocate max al giorno</label><input id="pl-max" inputmode="numeric" value="${P('maxBets')}"></div>
        <div class="field"><label for="pl-mu">Puntata max (unità)</label><input id="pl-mu" inputmode="decimal" value="${P('maxUnits')}"></div></div>
      <p class="note">Le giocate registrate dalla data di inizio in poi aggiornano il bankroll. L'unità viene ricalcolata ogni ${PLAN_DEF.recalcDays} giorni sul bankroll di quel momento.</p>
      <button class="btn" data-act="planSave">Salva il piano</button>
      ${planOn() ? '<button class="btn ghost" data-act="planCancel">Annulla</button>' : ''}</div>`;
  }
  const br = bankrollNow(), u = unitNow(), start = S.plan.start;
  const next = new Date(new Date(S.plan.unitDate).getTime() + P('recalcDays') * 864e5);
  const ds = dayStatus(todayStr());
  const lossUsed = Math.max(0, -ds.pl);
  const lossPctUsed = ds.limit ? Math.min(1, lossUsed / ds.limit) : 0;
  const warn = [];
  if (ds.n >= P('maxBets')) warn.push(`Hai già fatto ${ds.n} giocate oggi: il piano ne prevede al massimo ${P('maxBets')}.`);
  if (lossUsed >= ds.limit) warn.push(`Limite di perdita giornaliero raggiunto: stop per oggi.`);
  const over = planBets().filter(b => dayOf(b) === todayStr() && b.stake > u * P('maxUnits') + 0.004);
  if (over.length) warn.push(`${over.length === 1 ? 'Una giocata' : over.length + ' giocate'} di oggi sopra ${String(P('maxUnits')).replace('.', ',')} unità.`);
  const delta = br - start;
  return `<div class="card" style="gap:14px"><div class="row between" style="align-items:flex-end">
      <div class="kv"><span>Bankroll attuale</span><span style="font-size:30px">${eur(br)}</span></div>
      <div class="kv" style="align-items:flex-end"><span>Da inizio piano</span><span style="color:${delta >= 0 ? 'var(--accent)' : 'var(--book)'}">${delta >= 0 ? '+' : '−'}${eur(Math.abs(delta))} (${sgn(start ? delta / start : 0)})</span></div></div>
      <div class="grid3"><div class="kv"><span>Budget iniziale</span><span>${eur(start)}</span></div>
        <div class="kv"><span>Unità (${pct(P('unitPct'))})</span><span class="acc">${eur(u)}</span></div>
        <div class="kv"><span>Prossimo ricalcolo</span><span style="font-size:13px">${next.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</span></div></div></div>
    <div class="card"><h2>Quanto puntare</h2>
      <div class="grid3">${Object.entries(SPOTS).map(([k, s]) => `<div class="cell" style="align-items:center;text-align:center"><span class="small muted">${s.label}</span>
        <span class="mono b" style="font-size:20px;color:${k === 'forte' ? 'var(--accent)' : 'var(--text)'}">${eur(spotStake(k))}</span><span class="tiny muted">${String(s.u).replace('.', ',')} unità</span></div>`).join('')}</div></div>
    <div class="card"><div class="row between"><h2>Oggi</h2><span class="tiny muted">${fmtDay(todayStr())}</span></div>
      <div class="grid2"><div class="kv"><span>Giocate</span><span style="color:${ds.n >= P('maxBets') ? 'var(--book)' : 'var(--text)'}">${ds.n} / ${P('maxBets')}</span></div>
        <div class="kv"><span>Risultato di oggi</span><span style="color:${ds.pl >= 0 ? 'var(--accent)' : 'var(--book)'}">${ds.pl >= 0 ? '+' : '−'}${eur(Math.abs(ds.pl))}</span></div></div>
      <div style="display:flex;flex-direction:column;gap:6px"><div class="row between tiny muted"><span>Perdita del giorno</span><span>${eur(lossUsed)} di ${eur(ds.limit)} (${pct(P('lossPct'))})</span></div>
        <div class="bar" style="height:8px"><div style="width:${(lossPctUsed * 100).toFixed(0)}%;background:${lossPctUsed >= 1 ? 'var(--live)' : lossPctUsed >= 0.66 ? 'var(--book)' : 'var(--model)'}"></div></div>
        ${ds.open ? `<span class="tiny muted">In gioco adesso: ${eur(ds.open)}</span>` : ''}</div>
      ${warnBox(warn)}
      <button class="btn" data-act="bkNew">+ Registra una giocata</button></div>
    <div class="card"><h2>Regole del piano</h2>
      <div class="list-row" style="border-top:0"><span>Unità</span><span class="mono b">${pct(P('unitPct'))} del bankroll, ricalcolata ogni ${P('recalcDays')} giorni</span></div>
      <div class="list-row"><span>Perdita max al giorno</span><span class="mono b">${pct(P('lossPct'))} (${eur(ds.limit)})</span></div>
      <div class="list-row"><span>Giocate max al giorno</span><span class="mono b">${P('maxBets')}</span></div>
      <div class="list-row"><span>Puntata max</span><span class="mono b">${String(P('maxUnits')).replace('.', ',')} unità (${eur(u * P('maxUnits'))})</span></div>
      <div class="row wrap"><button class="chip" data-act="planEdit">Modifica il piano</button><button class="chip" data-act="unitNow">Ricalcola l'unità adesso</button></div></div>
    ${(S.plan.hist || []).length ? `<div class="card" style="gap:0"><h2 style="padding-bottom:8px">Storico unità</h2>${S.plan.hist.slice().reverse().slice(0, 12).map(h => `<div class="list-row"><span>${fmtDay(h.d)}</span><span class="mono small">bankroll ${eur(h.br)} → unità <b>${eur(h.u)}</b></span></div>`).join('')}</div>` : ''}
    ${bkBackup()}`;
}
function bkBackup() {
  return `<div class="card"><h2>Backup</h2><p class="note">Piano e registro sono salvati su questo dispositivo e restano tra una sessione e l'altra. Esporta un file di backup ogni tanto, o per spostarli su un altro telefono o PC.</p>
      <div class="row"><button class="btn ghost small" data-act="export">Esporta</button><label class="btn ghost small" style="cursor:pointer">Importa<input type="file" accept="application/json" data-act="import" hidden></label></div></div>
    ${accountCard()}
    ${S.locked ? '<button class="btn ghost" data-act="logout">Esci (dimentica il codice)</button>' : ''}`;
}
/** Modulo per una giocata (nuova o da modificare) */
function bkForm() {
  const e = S.bkEdit != null ? S.bets[S.bkEdit] : null;
  const f = S.bkDraft || (e ? { day: dayOf(e), sport: sportName(e), league: e.league || '', game: e.game || e.ctx || '', player: e.player || '', market: marketName(e),
    line: e.line ?? '', side: e.side || '', odds: e.odds, stake: e.stake, book: e.book || '', reason: e.reason || '', spot: e.spot || 'normale' }
    : { day: todayStr(), sport: 'NBA', league: '', game: '', player: '', market: '', line: '', side: 'over', odds: '', stake: spotStake('normale'), book: S.lastBook || '', reason: '', spot: 'normale' });
  S.bkDraft = f;
  const books = [...new Set(S.bets.map(b => b.book).filter(Boolean))];
  const leagues = [...new Set(S.bets.map(b => b.league).filter(Boolean).concat(['NBA', 'NFL', 'NCAA Football', 'NCAA Basketball', 'NHL', 'MLB', 'Serie A', 'Premier League', 'LaLiga', 'Champions League']))];
  const inp = (k, lab, type, extra) => `<div class="field"><label for="bf-${k}">${lab}</label><input id="bf-${k}" ${type ? `type="${type}"` : ''} ${extra || ''} data-act="bkField" data-k="${k}" value="${esc(f[k] ?? '')}"></div>`;
  const ws = ruleWarnings(Number(f.stake) || 0, f.day, e ? 0 : 1);
  const im = !e && S.bkImport ? `<div class="warnbox" style="flex-direction:column;gap:4px;border-color:var(--model)"><span><b>Letto ${S.bkImport.src === 'foto' ? 'dallo screenshot' : 'dal testo'}:</b> controlla i campi prima di registrare.</span>
      ${S.bkImport.notes.map(n => `<span style="color:var(--book)">• ${esc(n)}</span>`).join('')}
      <details><summary class="tiny muted">Testo letto</summary><pre style="white-space:pre-wrap;font-size:11px;color:var(--muted);margin:6px 0 0">${esc(S.bkImport.text)}</pre></details></div>` : '';
  return `<div class="card" style="gap:10px"><div class="row between"><h2>${e ? 'Modifica giocata' : 'Nuova giocata'}</h2><button class="chip" data-act="bkClose">Chiudi</button></div>${im}
    <div class="grid2">${inp('day', 'Data', 'date')}<div class="field"><label for="bf-sport">Sport</label><select id="bf-sport" data-act="bkField" data-k="sport">${BK_SPORTS.map(x => `<option ${x === f.sport ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    <div class="grid2">${inp('league', 'Campionato', '', 'list="bk-leagues" placeholder="es. NBA"')}${inp('game', 'Partita', '', 'placeholder="es. Chiefs – Bills"')}</div>
    <div class="grid2">${inp('player', 'Giocatore', '', 'placeholder="facoltativo"')}${inp('market', 'Mercato', '', 'list="bk-markets" placeholder="es. Yard ricevute"')}</div>
    <div class="grid3">${inp('line', 'Linea', '', 'inputmode="decimal" placeholder="es. 54.5"')}<div class="field"><label for="bf-side">Lato</label><select id="bf-side" data-act="bkField" data-k="side">${[['over', 'Over'], ['under', 'Under'], ['si', 'Sì'], ['no', 'No'], ['', '—']].map(([k, l]) => `<option value="${k}" ${k === f.side ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${inp('odds', 'Quota', '', 'inputmode="decimal" placeholder="1.90"')}</div>
    <div style="display:flex;flex-direction:column;gap:6px"><span class="small muted">Tipo di spot</span>
      <div class="seg tall">${Object.entries(SPOTS).map(([k, s]) => `<button class="${f.spot === k ? 'on' : ''}" data-act="bkSpot" data-v="${k}">${s.label}<small>${eur(spotStake(k))}</small></button>`).join('')}</div></div>
    <div class="grid2">${inp('stake', 'Puntata €', '', 'inputmode="decimal"')}${inp('book', 'Bookmaker', '', 'list="bk-books" placeholder="es. Snai"')}</div>
    ${inp('reason', 'Motivo dello spot', '', 'placeholder="es. Swift: X out"')}
    ${f.legs && f.legs.length ? `<div style="display:flex;flex-direction:column;gap:4px"><span class="small muted">Selezioni (${f.legs.length})</span>${f.legs.map(l => `<span class="tiny" style="color:var(--text2);padding:6px 8px;border:1px solid var(--line);border-radius:8px">${esc(l)}</span>`).join('')}</div>` : ''}
    ${e ? '' : `<div class="grid2"><div class="field"><label for="bf-st">Esito</label><select id="bf-st" data-act="bkField" data-k="st">${[['pending', 'In attesa'], ['won', 'Vinta'], ['lost', 'Persa'], ['void', 'Rimborsata'], ['cashout', 'Cash out']].map(([k, l]) => `<option value="${k}" ${k === (f.st || 'pending') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${f.st === 'cashout' ? inp('cash', 'Incassato €', '', 'inputmode="decimal"') : '<div></div>'}</div>`}
    <datalist id="bk-books">${books.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <datalist id="bk-leagues">${leagues.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <datalist id="bk-markets">${BK_MARKETS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    ${warnBox(ws)}
    <button class="btn" data-act="bkSave">${e ? 'Salva le modifiche' : ws.length ? 'Registra comunque' : 'Registra la giocata'}</button></div>`;
}
function betRow(b) {
  const i = S.bets.indexOf(b);
  const res = b.status === 'pending' ? `<span class="small muted">In attesa</span>`
    : `<span class="mono b" style="color:${ST_COL[b.status]}">${b.status === 'void' ? 'Rimborsata' : (b.profit >= 0 ? '+' : '−') + eur(Math.abs(b.profit))}</span>`;
  const title = b.type === 'manual' && b.legs_txt ? b.label : b.type === 'manual' ? [b.player, b.player ? '' : b.game].filter(Boolean).join('') + ' ' + [b.side === 'over' ? 'Over' : b.side === 'under' ? 'Under' : b.side === 'si' ? 'Sì' : b.side === 'no' ? 'No' : '', b.line, b.market].filter(x => x !== '' && x != null).join(' ') : b.label;
  const sub = [fmtDay(dayOf(b)), sportName(b), b.league && b.league !== sportName(b) ? b.league : '', b.type === 'manual' ? (b.player ? b.game : '') : (b.type === 'multi' ? '' : b.ctx), b.book].filter(Boolean).join(' · ');
  const settleUI = S.bkDel === i ? `<div class="warnbox" style="flex-direction:column;gap:8px;border-color:var(--bad2)"><span>Vuoi eliminare questa giocata? Non si può annullare.</span>
      <div class="row" style="gap:8px"><button class="btn small" style="flex:1;background:var(--bad2);color:#fff" data-act="delBetOk" data-i="${i}">Sì, elimina</button><button class="btn small ghost" style="flex:1" data-act="delBetNo">No, tienila</button></div></div>`
    : S.bkCash === i ? `<div class="row" style="gap:6px"><input inputmode="decimal" placeholder="importo incassato €" data-act="bkCashAmt" style="flex:1;height:38px;border-radius:10px;border:1px solid var(--line);background:var(--bg2);padding:0 10px;font:700 14px var(--mono);color:var(--text)">
      <button class="chip" data-act="bkCashOk" data-i="${i}">Conferma</button><button class="chip" data-act="bkCashNo">Annulla</button></div>`
    : `<div class="row wrap">${b.status === 'pending' || S.bkOpen === i ? ['won', 'lost', 'void'].map(o => `<button class="chip ${b.status === o ? 'on' : ''}" data-act="settle" data-i="${i}" data-v="${o}">${ST_LBL[o]}</button>`).join('') + `<button class="chip ${b.status === 'cashout' ? 'on' : ''}" data-act="bkCash" data-i="${i}">Cash out</button>` : `<button class="chip" data-act="bkOpen" data-i="${i}">Cambia esito</button>`}
      ${b.type !== 'multi' ? `<button class="chip" data-act="bkEdit" data-i="${i}">Modifica</button>` : ''}<button class="chip" data-act="delBet" data-i="${i}">Elimina</button></div>`;
  return `<div style="display:flex;flex-direction:column;gap:6px;padding:12px 0;border-top:1px solid var(--line)">
    <div class="row between" style="align-items:flex-start;gap:8px"><span class="b" style="font-size:14px;min-width:0">${esc(title.trim() || b.label || 'Giocata')}</span>${res}</div>
    <span class="tiny muted">${esc(sub)}</span>
    <div class="row wrap" style="gap:6px"><span class="badge no">@${Number(b.odds).toFixed(2)}</span><span class="badge no">${eur(b.stake)}${planOn() && unitNow() ? ' · ' + (b.stake / unitNow()).toFixed(1).replace('.', ',') + 'u' : ''}</span>${b.spot ? `<span class="badge no">${spotName(b)}</span>` : ''}${b.status === 'cashout' ? `<span class="badge no">incassati ${eur(b.cash)}</span>` : ''}</div>
    ${b.reason ? `<span class="small" style="color:var(--text2)">«${esc(b.reason)}»</span>` : ''}
    ${b.legs_txt ? `<div style="display:flex;flex-direction:column;gap:2px">${b.legs_txt.map(l => `<span class="tiny" style="color:var(--text2)">· ${esc(l)}</span>`).join('')}</div>` : ''}
    ${b.status === 'pending' && b.type !== 'multi' && b.g ? liveProgress(b) : ''}
    ${b.type === 'multi' ? `<div style="display:flex;flex-direction:column;gap:2px">${b.legs.map(l => `<span class="tiny" style="color:${ST_COL[l.status] || 'var(--muted)'}">${l.status === 'won' ? '✓' : l.status === 'lost' ? '✗' : l.status === 'void' ? '–' : '·'} ${esc(l.label)} @${l.odds.toFixed(2)}</span>`).join('')}</div>` : ''}
    ${settleUI}</div>`;
}
function bkRegister() {
  const fl = S.bkFilter || 'tutte';
  let list = S.bets.slice().sort((a, b) => (dayOf(b) + b.ts).localeCompare(dayOf(a) + a.ts));
  if (fl === 'aperte') list = list.filter(b => b.status === 'pending');
  if (fl === 'chiuse') list = list.filter(b => b.status !== 'pending');
  const lim = S.limit || 40;
  const imp = S.bkOcr ? `<div class="card" style="flex-direction:row;align-items:center;gap:10px"><span class="badge live">…</span><span id="ocrMsg" class="small">${esc(S.bkOcr)}</span></div>`
    : S.bkPaste ? `<div class="card" style="gap:8px"><h2>Incolla il testo della giocata</h2>
        <textarea id="bkPasteTxt" rows="6" placeholder="Nell'app del bookmaker: Condividi la giocata → Copia, poi incolla qui" style="width:100%;border-radius:12px;border:1px solid var(--line);background:var(--bg2);color:var(--text);padding:10px;font:14px/1.4 inherit;resize:vertical"></textarea>
        <div class="row"><button class="btn small" style="flex:1" data-act="bkPasteGo">Leggi</button><button class="btn small ghost" data-act="bkPasteNo">Annulla</button></div></div>`
    : `<div class="grid2"><label class="btn ghost small" style="cursor:pointer">📷 Da screenshot<input type="file" accept="image/*" data-act="bkShot" hidden></label><button class="btn ghost small" data-act="bkPasteOpen">Incolla testo</button></div>`;
  return `${S.bkForm ? bkForm() : `<button class="btn" data-act="bkNew">+ Registra una giocata</button>${imp}`}
    <div class="chips">${[['tutte', 'Tutte'], ['aperte', 'In attesa'], ['chiuse', 'Chiuse']].map(([k, l]) => `<button class="chip ${fl === k ? 'on' : ''}" data-act="bkFilter" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="card" style="gap:0;padding-top:4px">${list.slice(0, lim).map(betRow).join('') || '<p class="note" style="padding-top:10px">Ancora nessuna giocata.</p>'}</div>
    ${list.length > lim ? `<button class="btn ghost" data-act="more">Mostra altre (${list.length - lim})</button>` : ''}
    <p class="note">Le giocate fatte dall'app (Schedina) si chiudono da sole quando arriva il risultato. Quelle inserite a mano le chiudi tu: Vinta, Persa, Rimborsata o Cash out con l'importo incassato.</p>`;
}
function groupTable(title, rows) {
  if (!rows.length) return '';
  return `<div class="card" style="gap:0"><h2 style="padding-bottom:8px">${title}</h2>
    <div style="display:grid;grid-template-columns:minmax(0,1.5fr) 34px 52px 76px 58px;gap:6px;padding-bottom:6px" class="tiny muted"><span></span><span style="text-align:right">N</span><span style="text-align:right">Vinte</span><span style="text-align:right">Profitto</span><span style="text-align:right">ROI</span></div>
    ${rows.map(([k, d]) => `<div style="display:grid;grid-template-columns:minmax(0,1.5fr) 34px 52px 76px 58px;gap:6px;padding:8px 0;border-top:1px solid var(--line);align-items:center">
      <span style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(k)}</span><span class="mono small" style="text-align:right">${d.n}</span>
      <span class="mono small" style="text-align:right">${d.g ? pct(d.w / d.g) : '—'}</span>
      <span class="mono small b" style="text-align:right;color:${d.pr >= 0 ? 'var(--accent)' : 'var(--book)'}">${d.pr >= 0 ? '+' : '−'}${eur(Math.abs(d.pr)).replace('€ ', '€')}</span>
      <span class="mono small b" style="text-align:right;color:${d.pr >= 0 ? 'var(--accent)' : 'var(--book)'}">${d.st ? sgn(d.pr / d.st) : '—'}</span></div>`).join('')}</div>`;
}
function bkStats() {
  const days = { d7: 7, d30: 30, d90: 90, all: 1e6 }[S.roiPeriod] || 1e6;
  const cut = new Date(Date.now() - days * 864e5);
  const cutS = `${cut.getFullYear()}-${String(cut.getMonth() + 1).padStart(2, '0')}-${String(cut.getDate()).padStart(2, '0')}`;
  const all = (planOn() ? planBets() : S.bets).filter(b => days > 1e5 || dayOf(b) >= cutS);
  const closed = all.filter(b => b.status !== 'pending');
  const graded = closed.filter(b => b.status !== 'void');
  const staked = graded.reduce((a, b) => a + b.stake, 0);
  const profit = closed.reduce((a, b) => a + (b.profit || 0), 0);
  const won = graded.filter(b => b.status === 'won' || (b.status === 'cashout' && (b.profit || 0) > 0)).length;
  const avgOdds = graded.length ? graded.reduce((a, b) => a + Number(b.odds), 0) / graded.length : 0;
  // andamento del bankroll, giorno per giorno
  const base = planOn() ? S.plan.start + planBets().filter(b => b.status !== 'pending' && dayOf(b) < (days > 1e5 ? '0' : cutS)).reduce((a, b) => a + (b.profit || 0), 0) : 0;
  const byDay = {};
  for (const b of closed) byDay[dayOf(b)] = (byDay[dayOf(b)] || 0) + (b.profit || 0);
  const ds = Object.keys(byDay).sort();
  const pts = [base];
  let cum = base;
  for (const d of ds) { cum += byDay[d]; pts.push(cum); }
  const lo = Math.min(...pts), hi = Math.max(...pts), span = (hi - lo) || 1;
  const W = 326, H = 140;
  const xy = (v, i) => [(i / Math.max(1, pts.length - 1) * W), (H - 8 - (v - lo) / span * (H - 16))];
  const poly = pts.map((v, i) => xy(v, i).map(n => n.toFixed(1)).join(',')).join(' ');
  const area = `0,${H} ${poly} ${W},${H}`;
  const baseY = xy(base, 0)[1].toFixed(1);
  const grp = f => {
    const o = {};
    for (const b of closed) {
      const k = f(b); const d = o[k] = o[k] || { n: 0, g: 0, w: 0, st: 0, pr: 0 };
      d.n++; if (b.status !== 'void') { d.g++; d.st += b.stake; if (b.status === 'won' || (b.status === 'cashout' && b.profit > 0)) d.w++; }
      d.pr += b.profit || 0;
    }
    return Object.entries(o).sort((a, b) => b[1].n - a[1].n);
  };
  const kpi = [['Profitto', `${profit >= 0 ? '+' : '−'}${eur(Math.abs(profit))}`, profit >= 0 ? 'var(--accent)' : 'var(--book)'], ['ROI', staked ? sgn(profit / staked) : '—', profit >= 0 ? 'var(--accent)' : 'var(--book)'],
    ['Vinte', graded.length ? `${pct(won / graded.length)} (${won}/${graded.length})` : '—'], ['Quota media', avgOdds ? avgOdds.toFixed(2) : '—'], ['Puntato', eur(staked)], ['In attesa', String(all.filter(b => b.status === 'pending').length)]];
  return `<div class="chips">${[['d7', '7 giorni'], ['d30', '30 giorni'], ['d90', '90 giorni'], ['all', 'Tutto']].map(([k, l]) => `<button class="chip ${(S.roiPeriod || 'all') === k ? 'on' : ''}" data-act="period" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="card"><div class="row between" style="align-items:flex-end"><div class="kv"><span>${planOn() ? 'Bankroll' : 'Profitto cumulato'}</span><span style="font-size:28px">${planOn() ? eur(cum) : (profit >= 0 ? '+' : '−') + eur(Math.abs(profit))}</span></div>
      <span class="tiny muted">${ds.length ? fmtDay(ds[0]) + ' → ' + fmtDay(ds[ds.length - 1]) : 'nessuna giocata chiusa'}</span></div>
      <svg class="curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Andamento del bankroll" style="height:150px">
        <defs><linearGradient id="bkg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C8F25A" stop-opacity=".28"/><stop offset="1" stop-color="#C8F25A" stop-opacity="0"/></linearGradient></defs>
        <polygon points="${area}" fill="url(#bkg)"></polygon>
        <line x1="0" y1="${baseY}" x2="${W}" y2="${baseY}" stroke="#33404D" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"></line>
        <polyline points="${poly}" fill="none" stroke="#C8F25A" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></polyline></svg>
      <span class="tiny muted">Linea tratteggiata: ${planOn() ? 'bankroll a inizio periodo' : 'pareggio'} (${eur(base)}).</span></div>
    <div class="grid3">${kpi.map(([k, v, c]) => `<div class="card" style="padding:12px;gap:2px"><span class="tiny muted">${k}</span><span class="mono b" style="${c ? 'color:' + c : ''}">${v}</span></div>`).join('')}</div>
    ${groupTable('Per sport', grp(sportName))}
    ${groupTable('Per mercato', grp(marketName))}
    ${groupTable('Per tipo di spot', grp(spotName))}
    ${groupTable('Per bookmaker', grp(b => b.book || 'Non indicato'))}
    ${closed.length ? '' : '<div class="empty">Le statistiche compaiono quando chiudi le prime giocate.</div>'}`;
}

// ------------------------------------------------------------------ REGISTRO DA SCREENSHOT (lettura del testo sul telefono)
/* Lo screenshot della giocata viene letto sul telefono con Tesseract (OCR, gratuito, nessun dato inviato a server):
   dal testo si ricavano giocatore, mercato, linea, quota, importo, bookmaker e data, che finiscono nel modulo
   della giocata da controllare. Funziona anche incollando il testo della giocata condivisa dall'app del bookmaker. */
const BOOKS = [['bet365', 'Bet365'], ['snai', 'Snai'], ['sisal', 'Sisal'], ['eurobet', 'Eurobet'], ['goldbet', 'Goldbet'], ['lottomatica', 'Lottomatica'],
  ['better', 'Better'], ['william hill', 'William Hill'], ['planetwin', 'Planetwin365'], ['betflag', 'Betflag'], ['starcasino', 'StarCasinò'], ['netbet', 'NetBet'],
  ['bwin', 'Bwin'], ['leovegas', 'LeoVegas'], ['unibet', 'Unibet'], ['888', '888sport'], ['betfair', 'Betfair'], ['admiral', 'Admiral'], ['domusbet', 'Domusbet'],
  ['vincitu', 'Vincitu'], ['betwin', 'Betwin360'], ['betwins', 'Betwin360'], ['pokerstars', 'PokerStars'], ['marathonbet', 'Marathonbet'], ['betway', 'Betway'], ['e-play24', 'E-Play24'], ['sportitaliabet', 'Sportitaliabet']];
const SPORT_BK = { nba: 'NBA', eul: 'Eurolega', soccer: 'Calcio', nfl: 'NFL', nhl: 'NHL', mlb: 'MLB', tennis: 'Tennis' };
function loadOcr() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (loadOcr._p) return loadOcr._p;
  loadOcr._p = new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload = () => ok(window.Tesseract); s.onerror = () => { loadOcr._p = null; ko(new Error('rete')); };
    document.head.appendChild(s);
  });
  return loadOcr._p;
}
/** Prepara l'immagine: scala di grigi, sfondo chiaro (gli screenshot in modalita' scura vengono invertiti), piu' grande se piccola */
function prepImage(file) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const k = img.width < 1000 ? 2 : img.width > 2200 ? 2200 / img.width : 1;
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
      let sum = 0;
      for (let i = 0; i < a.length; i += 4) { const g = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; a[i] = a[i + 1] = a[i + 2] = g; sum += g; }
      const inv = sum / (a.length / 4) < 128;
      for (let i = 0; i < a.length; i += 4) { let g = inv ? 255 - a[i] : a[i]; g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 128)); a[i] = a[i + 1] = a[i + 2] = g; }
      x.putImageData(d, 0, 0);
      URL.revokeObjectURL(img.src);
      ok(c);
    };
    img.onerror = () => ko(new Error('immagine'));
    img.src = URL.createObjectURL(file);
  });
}
async function ocrSlip(file) {
  S.bkOcr = 'Preparo la lettura… (la prima volta scarica circa 10 MB)'; render();
  const T = await loadOcr();
  const canvas = await prepImage(file);
  const worker = await T.createWorker('ita+eng', 1, {
    logger: m => { if (m.status === 'recognizing text') { const t = 'Leggo lo screenshot… ' + Math.round(m.progress * 100) + '%'; if (S.bkOcr !== t) { S.bkOcr = t; const e = document.getElementById('ocrMsg'); if (e) e.textContent = t; } } },
  });
  const { data } = await worker.recognize(canvas);
  await worker.terminate();
  return data.text || '';
}
const num2 = s => parseFloat(String(s).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
/** Dal testo della giocata ai campi del registro */
function parseSlip(text) {
  const raw = String(text || '');
  const lines = raw.split(/\n+/).map(x => x.trim()).filter(Boolean);
  const nl = lines.map(l => normTxt(l).replace(/(\d)\s*,\s*(\d)/g, '$1.$2'));
  const t = ' ' + nl.join('\n') + ' ';
  const out = { notes: [] };
  // bookmaker
  for (const [k, n] of BOOKS) if (t.includes(k)) { out.book = n; break; }
  // importi: "Etichetta 10,00 €" sulla stessa riga, oppure etichette su una riga e valori sotto (Sisal, bet365)
  const STAKE = /(importo|puntata|punt\b|giocata|stake|costo)/, WIN = /(vincit\w*|potenzial\w*|payout|ritorno)/;
  const moneyIn = s => [...s.matchAll(/(\d+\.\d{2})/g)].map(m => +m[1]);
  let win = null;
  for (let i = 0; i < nl.length; i++) {
    const l = nl[i];
    const hasS = STAKE.test(l), hasW = WIN.test(l);
    if (!hasS && !hasW) continue;
    const here = moneyIn(l), next = i + 1 < nl.length ? moneyIn(nl[i + 1]) : [];
    if (hasS && hasW && !here.length && next.length >= 2) { out.stake = out.stake ?? next[0]; win = win ?? next[1]; continue; }
    const v = here.length ? here : next;
    if (!v.length) continue;
    if (hasS && out.stake == null && !/(vincit|ritorno)/.test(l.slice(0, l.search(STAKE)))) out.stake = v[0];
    else if (hasW && win == null) win = v[v.length - 1];
  }
  // esito gia' noto
  const cash = t.match(/(\d+\.\d{2})\s*€?\s*scommessa chiusa|(?:cash ?out|incassat\w*)[^\d\n]{0,20}(\d+\.\d{2})/);
  if (cash) { out.status = 'cashout'; out.cash = +(cash[1] || cash[2]); }
  else if (/(tip|scommessa|biglietto|giocata) vincente|(^|\s)vinta(\s|!|$)|pagata/.test(t)) out.status = 'won';
  else if (/(^|\s)(persa|perdente)(\s|!|$)/.test(t)) out.status = 'lost';
  else if (/rimborsat|annullat/.test(t)) out.status = 'void';
  // quota totale
  const qs = [...t.matchAll(/quota\s*:?\s*(\d{1,4}\.\d{2})/g)];
  const tot = t.match(/quota\s*(?:totale|complessiva)\s*:?\s*(\d{1,4}\.\d{2})/) || (qs.length === 1 && /multipla|tip|combo/.test(t) ? qs[0] : null);
  if (tot) out.odds = +tot[1];
  if (!out.odds && out.stake && win && win > out.stake * 1.005 && out.status !== 'cashout') out.odds = Math.round(win / out.stake * 100) / 100;
  // data della giocata
  const d = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) || raw.match(/(\d{1,2})[.-](\d{1,2})[.-](\d{4})/);
  if (d && +d[1] <= 31 && +d[2] <= 12) out.day = `${d[3]}-${String(d[2]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`;
  // selezioni: righe "Squadra - Squadra" / "Squadra vs Squadra", oppure righe con una quota
  const isMeta = l => STAKE.test(l) || WIN.test(l) || /quota|giocat[oa] (il|del)|adm|seguimi|tipster|cerca|account|riutilizza|condividi/.test(l);
  const gameRe = /^([a-z][a-z0-9 .'&]{2,40}?)\s+(?:-|vs\.?|v)\s+([a-z][a-z0-9 .'&]{2,40}?)(?:\s+\d{1,2}\/\d{1,2}.*)?$/;
  const legs = [];
  let cur = null;
  for (let i = 0; i < nl.length; i++) {
    const l = nl[i].replace(/^\d{1,2}\/\d{1,2}\/\d{4}.*?-\s*(calcio|basket|tennis|football|hockey)\s*-\s*.*$/, '');
    if (!l) continue;
    const g = l.match(gameRe);
    if (g && !isMeta(l)) { cur = { game: lines[i].replace(/\s+\d{1,2}\/\d{1,2}.*$/, ''), pick: [], odds: null }; legs.push(cur); continue; }
    if (cur && !isMeta(l) && cur.pick.length < 3) {
      const o = l.match(/(?:^|\s)(\d{1,2}\.\d{2})(?=\s|$)/);
      if (o && !cur.odds && +o[1] > 1) cur.odds = +o[1];
      const txt = lines[i].replace(/\s*\d{1,2}[.,]\d{2}\s*\S{0,3}$/, '').trim();
      if (txt && !/^[^a-z0-9]{0,3}$/i.test(txt)) cur.pick.push(txt);
    }
  }
  if (legs.length < 2) {
    // bet365: niente "Squadra - Squadra" su una riga; ogni selezione e' "scelta quota" + descrizione del mercato
    const ol = [];
    for (let i = 0; i < nl.length; i++) {
      const qo = nl[i].match(/^quota\s*:?\s*(\d{1,2}\.\d{2})$/);
      if (qo && i > 0 && !isMeta(nl[i - 1])) { ol.push({ game: '', pick: [lines[i - 1]], odds: +qo[1] }); continue; }
      const o = nl[i].match(/^[^\d]{0,4}?(.{1,40}?)\s+(\d{1,2}\.\d{2})(?=\s|$)/);
      if (!o || isMeta(nl[i]) || +o[2] <= 1 || +o[2] === out.stake || +o[2] === win) continue;
      ol.push({ game: '', pick: [lines[i].replace(/^(?:[^A-Za-zÀ-ú0-9+-]+|[eo•·»]\s+)+/, '').replace(/\s+\d{1,2}[.,]\d{2}.*$/, ''), lines[i + 1] || ''].filter(Boolean), odds: +o[2] });
    }
    if (ol.length >= 2) { legs.length = 0; legs.push(...ol); }
  }
  if (legs.length >= 2) {
    out.legs = legs.map(x => `${x.game ? x.game + ': ' : ''}${x.pick.join(' ').replace(/\s+/g, ' ').replace(/\s*o suo sost\.?[\s\S]*?rigori\s*:?\s*/i, ' ').replace(/\s*\(?€\)?\s*$/, '').trim().slice(0, 90)}${x.odds ? ' @' + x.odds.toFixed(2) : ''}`);
    if (!out.odds) { const os = legs.map(x => x.odds); if (os.every(Boolean)) out.odds = Math.round(os.reduce((a, b) => a * b, 1) * 100) / 100; }
    out.market = 'Multipla'; out.sport = /calcio|goal|segnano|angoli|cartellin|over|under|u\/o/.test(t) ? 'Calcio' : 'Altro';
    out.game = legs.map(x => x.game).filter(Boolean).slice(0, 3).join(' / ') + (legs.length > 3 ? ' …' : '');
    out.player = '';
    out.notes.push(`Multipla da ${legs.length} selezioni: registrata come una giocata con la quota totale.`);
  } else {
    // singola: lato e linea, giocatore (se c'e'), partita
    const sl = t.match(/(over|under|pi\w{0,2} di|meno di|oltre|sopra|sotto)\s*:?\s*(\d+(?:\.\d)?)/) || t.match(/(\d+\.5)\s*(over|under|piu|meno)/);
    if (sl) { const w = isNaN(+sl[1]) ? sl[1] : sl[2], n = isNaN(+sl[1]) ? sl[2] : sl[1]; out.side = /under|meno|sotto/.test(w) ? 'under' : 'over'; out.line = +n; }
    else if (/(^|\s|:)(si|yes)(\s|$)/.test(t)) out.side = 'si';
    if (!out.odds) {
      const q = [...t.matchAll(/(?:quota|@)\s*:?\s*(\d{1,2}\.\d{2})/g)].map(m => +m[1]).filter(x => x > 1);
      const c = q.length ? q : [...t.matchAll(/(?:^|\s)(\d{1,2}\.\d{2})(?=\s|$)/g)].map(m => +m[1]).filter(x => x > 1.01 && x < 50 && x !== out.stake && x !== win && x !== out.line);
      if (c.length) out.odds = c[0];
    }
    const words = new Set(t.split(/[^a-z0-9]+/).filter(w => w.length >= 3));
    const found = new Map();
    for (const sp of PROP_SPORTS) {
      for (const p of rawPlayers(sp)) {
        const nt = normTxt(p.n).split(/[\s'.-]+/).filter(x => x.length >= 2 && !/^\d+$/.test(x));
        if (!nt.length) continue;
        const last = nt[nt.length - 1];
        if (!words.has(last) || last.length < 3) continue;
        const hit = nt.filter(x => words.has(x)).length;
        if (nt.length >= 2 && hit < 2 && last.length < 5) continue;
        const sc = hit + 0.5 + 0.1 * hit / nt.length + (last.length >= 6 ? 0.05 : 0);
        const old = found.get(p.n);
        if (!old || sc > old.sc) found.set(p.n, { sc, sp, p });
      }
    }
    const best = [...found.values()].sort((a, b) => b.sc - a.sc)[0];
    const findMk = sp => { for (const [w, m] of MK_WORDS[sp] || []) if (new RegExp('(^|\\s)' + w.replace(/[+]/g, '\\+') + '(\\s|$)').test(t)) return m; return null; };
    if (best) {
      const p = best.p, sp = best.sp;
      out.player = p.n; out.sport = SPORT_BK[sp]; out.league = sp === 'soccer' ? ((S.data.leagues || {})[p.lg] || '') : SPORT_BK[sp];
      out.game = `${p.t} – ${p.o}`;
      const m = findMk(sp);
      if (m) out.market = mkLabel(sp, m); else out.notes.push('Mercato non riconosciuto: scrivilo tu.');
      if (m && BERNOULLI.has(m) && out.line == null) { out.line = 0.5; out.side = out.side || 'si'; }
    } else {
      if (legs.length === 1) { out.game = legs[0].game; out.market = legs[0].pick.join(' ').slice(0, 60); if (legs[0].odds && !out.odds) out.odds = legs[0].odds; }
      out.sport = /calcio|goal|segnano|angoli|cartellin|u\/o/.test(t) ? 'Calcio' : undefined;
      if (!legs.length) out.notes.push('Giocatore o partita non riconosciuti: controlla.');
    }
  }
  if (!out.odds) out.notes.push('Quota non trovata: scrivila tu.');
  if (!out.stake) out.notes.push('Importo non trovato: scrivilo tu.');
  if (out.status) out.notes.push('Esito letto: ' + ({ won: 'vinta', lost: 'persa', void: 'rimborsata', cashout: 'cash out ' + eur(out.cash) }[out.status]) + '.');
  return out;
}
/* ---------- Schedine di prop (bet365, Betwin360, Sisal): giocatore, over/under, linea, mercato e quota di ogni selezione ----------
 * bet365:    "Bennett Stirtz: 10+ punti 2.40"                         -> Over 9.5 punti @2.40
 * Betwin360: "LEDAY, ZACH (HAPOEL TEL-AVIV) SEGNA ALMENO 15 PUNTI  SI 3.00"  -> Over 14.5 punti @3.00
 * Sisal:     "SUGGS Jalen U/O 15 PUNTI INCL. T.S. (3 ESITI)  OVER (1.85)"   -> Over 15.5 punti (3 esiti: il 15 esatto perde)
 *            "Boozer, Cameron REALIZZA ALMENO 15 PUNTI ...  SI (1.95)"      -> Over 14.5 punti */
const SLIP_MK = [[/punti\s*\+\s*rimbalzi\s*\+\s*assist|p\s*\+\s*r\s*\+\s*a/, 'punti+rimbalzi+assist', 'pra'], [/punti\s*\+\s*rimbalzi/, 'punti+rimbalzi', 'pr'],
  [/punti\s*\+\s*assist/, 'punti+assist', 'pa'], [/rimbalzi\s*\+\s*assist/, 'rimbalzi+assist', 'ra'], [/triple|tiri da 3|canestri da 3|3 punti realizzat/, 'triple', 'fg3m'],
  [/rimbalz/, 'rimbalzi', 'reb'], [/assist/, 'assist', 'ast'], [/stoppat/, 'stoppate', 'blk'], [/rubat|palle recuperate/, 'rubate', 'stl'], [/punti/, 'punti', 'pts']];
const SLIP_ANCHOR = /(?:\b(?:almeno|minimo)\s+(\d{1,2}(?:[.,]5)?)\s+|\bu\s*\/\s*o\s+(\d{1,2}(?:[.,]5)?)\s+|(?:^|[\s:])(\d{1,2})\s*\+\s*)((?:punti|rimbalzi|assist|triple|stoppate|rubate|tiri da 3)(?:\s*\+\s*(?:rimbalzi|assist))*)/gi;
function slipName(seg) {
  // ultimo nome nel pezzo di testo prima della selezione
  const s = seg.replace(/\([^)]{0,40}\)/g, ' ').replace(/\b(?:si|no|segna|realizza|fa|ottiene|giocatore)\b/gi, ' ').replace(/[|@©•·»]/g, ' ');
  const cand = [];
  for (const m of s.matchAll(/([A-Za-zÀ-ÿ'.-]{2,}(?: [A-Za-zÀ-ÿ'.-]{2,})?),\s*([A-Za-zÀ-ÿ'.-]{2,}(?: [A-Za-zÀ-ÿ'.-]{2,})?)/g)) cand.push([m.index, m[2] + ' ' + m[1]]);
  for (const m of s.matchAll(/\b([A-ZÀ-Ý][A-ZÀ-Ý'-]{1,}(?: [A-ZÀ-Ý][A-ZÀ-Ý'-]+)?) ([A-ZÀ-Ý][a-zà-ÿ'.-]+)\b/g)) cand.push([m.index, m[2] + ' ' + m[1]]);
  for (const m of s.matchAll(/([A-ZÀ-Ý][\wÀ-ÿ'.-]+(?: [A-ZÀ-Ý][\wÀ-ÿ'.-]+){1,2})\s*:\s*$/g)) cand.push([m.index, m[1]]);
  // Betwin360 / tutto maiuscolo: "JORDAN POOLE (BROOKLYN NETS) SEGNA ALMENO 10 PUNTI"
  const STOP = /^(SI|NO|OVER|UNDER|NBA|USA|BASKET|ALMENO|PUNTI|QUOTA|TOTALE|STATO|ADM)$/;
  for (const m of s.matchAll(/(?:^|[^A-Za-zÀ-ÿ])([A-ZÀ-Ý][A-ZÀ-Ý'.-]+(?: [A-ZÀ-Ý][A-ZÀ-Ý'.-]+){1,2})(?=[^A-Za-zÀ-ÿ]|$)/g)) {
    const w = m[1].split(' ');
    if (w.some(x => STOP.test(x)) || w.every(x => x.length <= 2)) continue;
    cand.push([m.index + m[0].indexOf(m[1]), m[1]]);
  }
  if (!cand.length) return null;
  const n = cand.sort((a, b) => b[0] - a[0])[0][1].replace(/^[^A-Za-zÀ-ÿ]+/, '').trim();
  return n.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}
/** Nome letto (anche con un errore di lettura: "EDAY" per "LEDAY") -> giocatore nei dati, se uno solo corrisponde */
function slipPlayer(name) {
  const lev = (a, b) => { if (Math.abs(a.length - b.length) > 1) return 9; const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
  const w = normTxt(name).split(/[\s'.-]+/).filter(x => x.length >= 2);
  if (w.length < 2) return null;
  const first = w[0], last = w[w.length - 1];
  const hits = new Map();
  const add = (sp, n) => {
    const v = normTxt(n).split(/[\s'.-]+/).filter(x => x.length >= 2 && !/^(jr|sr|ii|iii|iv)$/.test(x));
    if (v.length < 2) return;
    const L = v[v.length - 1], F = v[0];
    if (F[0] !== first[0]) return;
    const d = lev(L, last) + (F === first ? 0 : lev(F, first) <= 1 ? 0.5 : 1);
    if (d <= 1.5 && (!hits.has(n) || hits.get(n).d > d)) hits.set(n, { d, sp, n });
  };
  for (const sp of PROP_SPORTS) {
    for (const p of rawPlayers(sp)) add(sp, p.n);
    for (const n of Object.values(((S.results || {}).names || {})[sp] || {})) add(sp, n);
  }
  const best = [...hits.values()].sort((a, b) => a.d - b.d);
  return best.length && (best.length === 1 || best[0].d < best[1].d) ? best[0] : null;
}
function propLegs(text) {
  const t = String(text || '').replace(/\r/g, '');
  const anchors = [...t.matchAll(SLIP_ANCHOR)];
  const legs = [];
  let prevEnd = 0;
  anchors.forEach((a, i) => {
    const start = a.index, end = a.index + a[0].length;
    const nextStart = i + 1 < anchors.length ? anchors[i + 1].index : t.length;
    const n0 = a[1] || a[2] || a[3];
    const N = parseFloat(n0.replace(',', '.'));
    const mkTxt = normTxt(a[4]);
    const mk = SLIP_MK.find(([re]) => re.test(mkTxt)) || SLIP_MK[SLIP_MK.length - 1];
    const after = t.slice(end, Math.min(nextStart, end + 60));
    const afterCut = after.split(/\d{1,2}\/\d{1,2}\/\d{2,4}/)[0];
    const before = t.slice(prevEnd, start);
    let side = 'over', line;
    if (a[3]) line = N - 0.5;                                   // "10+ punti"
    else if (a[1]) { line = Number.isInteger(N) ? N - 0.5 : N;  // "almeno 15 punti": Si = over 14.5, No = under
      if (/\bno\b/i.test(afterCut + ' ' + before.slice(-25)) && !/\bsi\b/i.test(afterCut + ' ' + before.slice(-25))) side = 'under'; }
    else {                                                      // "U/O 15 punti (3 esiti) OVER"
      side = /\bunder\b/i.test(afterCut) ? 'under' : 'over';
      const tre = /3\s*esiti/i.test(afterCut);
      line = Number.isInteger(N) ? (tre ? (side === 'over' ? N + 0.5 : N - 0.5) : N + 0.5) : N;
    }
    // quota: subito dopo la selezione (bet365, Sisal), altrimenti l'ultima prima (Betwin360: "SI | 3.00" sulla riga sopra)
    const qa = afterCut.match(/(?:^|[\s(|])(\d{1,2}[.,]\d{2})(?=[\s).]|$)/);
    const qb = [...before.matchAll(/(?:^|[\s(|])(\d{1,2}[.,]\d{2})(?=[\s).]|$)/g)].pop();
    const odds = qa ? num2(qa[1]) : qb ? num2(qb[1]) : null;
    const raw = slipName(t.slice(Math.max(prevEnd, start - 160), start));
    const pl = raw ? slipPlayer(raw) : null;
    legs.push({ name: pl ? pl.n : raw, sp: pl ? pl.sp : null, known: !!pl, side, line, mk: mk[2], mkw: mk[1], odds: odds && odds > 1 && odds < 100 ? odds : null });
    prevEnd = end + (qa ? qa.index + qa[0].length : 0);
  });
  return legs.filter(l => l.name);
}
/** Riconosce il sito anche senza il nome nello screenshot */
function slipBook(text) {
  const t = normTxt(text);
  if (/betwin|adm\s*:|importo pagato|giocata del/.test(t)) return 'Betwin360';
  if (/sisal|3 esiti|dettaglio biglietto|riporta eventi|incl\.?\s*t\.?s/.test(t)) return 'Sisal';
  if (/bet365|riutilizza selezioni|vincita totale|aggiungila alla tua schedina/.test(t)) return 'bet365';
  return null;
}
/** Combinazioni da registrare per l'importazione (indici delle selezioni) */
function bkImpCombos(I) {
  const n = I.legs.length;
  const sizes = I.mode === 'single' ? [1] : I.mode === 'sys' ? (I.sizes && !(I.sizes.length === 1 && I.sizes[0] === 1) ? I.sizes : [1, n]) : [n];
  const out = [];
  for (const k of sizes) { const rec = (i, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let j = i; j < n; j++) { acc.push(j); rec(j + 1, acc); acc.pop(); } }; rec(0, []); }
  return out;
}
const SYS_N = ['', 'singole', 'doppie', 'triple', 'quadruple', 'cinquine', 'sestine', 'settine', 'ottine'];
const SYS_1 = ['', 'singola', 'doppia', 'tripla', 'quadrupla', 'cinquina', 'sestina', 'settina', 'ottina'];
function sysLabel(sizes, n) {
  const C = (a, b) => { let r = 1; for (let i = 0; i < b; i++) r = r * (a - i) / (i + 1); return Math.round(r); };
  return sizes.map(k => { const c = C(n, k); return `${c} ${c === 1 ? SYS_1[k] : SYS_N[k]}`; }).join(' + ');
}
/** Dal testo (screenshot letto o incollato) al modulo «Nuova giocata» della Bankroll; l'importo diventa unita' */
function slipToBank(text, src) {
  // piu' schedine nello stesso screenshot (bet365: ogni giocata comincia con "€10,00 Singola"): una giocata per schedina
  const heads = [...String(text || '').matchAll(/€\s?(\d{1,5}[.,]\d{2})\s+(singola|multipla|doppia|tripla|quadrupla|cinquina|sistema)\b/gi)];
  if (heads.length >= 2) {
    const tk = heads.map((h, i) => {
      const block = text.slice(h.index, i + 1 < heads.length ? heads[i + 1].index : text.length);
      const legs = propLegs(block), stake = num2(h[1]);
      const qs = legs.map(l => l.odds);
      const q = qs.length && qs.every(Boolean) ? Math.round(qs.reduce((a, b) => a * b, 1) * 100) / 100 : null;
      return { legs, stake, q, t: legs.length > 1 ? 'multipla' : 'singola' };
    }).filter(x => x.legs.length);
    if (tk.length >= 2) {
      const N = S.bkNew = Object.assign({ t: 'singola' }, S.bkNew || {});
      const book = slipBook(text);
      if (book && S.books.some(b => sameBook(b, book))) S.bookLast = S.books.find(b => sameBook(b, book));
      const notes = [];
      const unk = tk.flatMap(x => x.legs).filter(l => !l.known).map(l => l.name);
      if (unk.length) notes.push(`Non trovati nei dati: ${unk.join(', ')} (controlla il nome: la giocata si chiude da sola solo con il nome giusto).`);
      if (!(S.bkUnit > 0)) notes.push('Imposta il valore di 1 unità (sotto) per avere gli importi in unità.');
      if (tk.some(x => !x.q)) notes.push('Manca la quota di qualche giocata: correggila nel registro dopo.');
      N.n = tk.map(x => x.legs.map(l => `${l.name} ${l.side} ${l.line} ${l.mkw}`).join(', ')).join(' | ');
      N.q = String(tk[0].q || ''); N.s = String(tk.reduce((a, x) => a + x.stake, 0));
      const sp = tk.flatMap(x => x.legs).map(l => l.sp).find(Boolean); if (sp) N.sp = sp;
      S.bkImport = { src, notes, legs: tk.flatMap(x => x.legs), tickets: tk, mode: 'tickets' };
      S.bkOcr = null; S.bkPaste = false;
      return;
    }
  }
  const r = parseSlip(text);
  const legs = propLegs(text);
  const notes = [];
  const N = S.bkNew = Object.assign({ t: 'singola' }, S.bkNew || {});
  const book = slipBook(text) || r.book;
  if (book) {
    if (!S.books.some(b => sameBook(b, book))) notes.push(`Sito letto: ${book} (non è tra i tuoi bookmaker).`);
    else S.bookLast = S.books.find(b => sameBook(b, book));
  }
  if (legs.length) {
    N.n = legs.map(l => `${l.name} ${l.side} ${l.line} ${l.mkw}`).join(', ');
    N.t = legs.length > 1 ? 'multipla' : 'singola';
    const sps = [...new Set(legs.map(l => l.sp).filter(Boolean))];
    const sp = sps.length === 1 ? sps[0] : /eurolega|euroleague/i.test(text) ? 'eul' : /nba/i.test(text) ? 'nba' : sps[0] || null;
    if (sp && BK_SP.some(x => x[0] === sp)) N.sp = sp;
    N.mk = legs.length > 1 ? 'mix' : legs[0].mk;
    const unk = legs.filter(l => !l.known).map(l => l.name);
    if (unk.length) notes.push(`Non trovati nei dati: ${unk.join(', ')} (controlla il nome: la giocata si chiude da sola solo con il nome giusto).`);
  } else {
    N.n = [r.player, r.side && r.line != null ? `${r.side} ${r.line}` : '', r.market].filter(Boolean).join(' ') || (r.legs || []).join(', ');
    if (r.legs && r.legs.length > 1) N.t = 'multipla';
    notes.push('Selezioni non riconosciute come prop: controlla il nome dell\'evento.');
  }
  let q = r.odds;
  const ql = legs.map(l => l.odds);
  if (!q && ql.length && ql.every(Boolean)) { q = Math.round(ql.reduce((a, b) => a * b, 1) * 100) / 100; if (legs.length > 1) notes.push('Quota totale calcolata moltiplicando le quote lette: controlla che ci siano tutte le selezioni.'); }
  if (q) N.q = String(q); else notes.push('Quota totale non trovata: scrivila tu.');
  if (r.stake) {
    N.s = String(r.stake);
    if (S.bkUnit > 0) N.u = +(r.stake / S.bkUnit).toFixed(4); else notes.push('Imposta il valore di 1 unità (sotto) per avere l\'importo in unità.');
  } else notes.push('Importo non trovato: scrivilo tu.');
  // esito gia' scritto sulla schedina (Betwin360: "Stato: DA NON PAGARE" = persa, "DA PAGARE"/"PAGATA" = vinta)
  const tn = normTxt(text);
  const st0 = /da non pagare|perdente|\bpersa\b/.test(tn) ? 'persa' : /\bda pagare\b|\bpagata\b|\bvincente\b|\bvinta\b/.test(tn) ? 'vinta' : /rimborsat|annullat/.test(tn) ? 'rimborso' : null;
  if (st0) notes.push(`Esito letto: ${st0}. La giocata viene registrata già chiusa.`);
  // importo e vincita massima anche senza etichette (Il Mio Tip Sisal: "50,00€ 198,37€")
  let stake = r.stake, win = null;
  const wm = normTxt(text).match(/vincita\s*(?:max\w*|massima|potenziale|totale)\s*:?\s*€?\s*(\d+[.,]\d{2})/);
  if (wm) win = num2(wm[1]);
  const two = String(text).split(/\n/).map(l => [...l.matchAll(/(\d{1,5}[.,]\d{2})\s*€|€\s*(\d{1,5}[.,]\d{2})/g)].map(m => num2(m[1] || m[2]))).find(v => v.length >= 2);
  if (two && two[1] > two[0]) { if (!stake) stake = two[0]; if (!win) win = two[1]; }
  if (stake && !r.stake) { N.s = String(stake); if (S.bkUnit > 0) N.u = +(stake / S.bkUnit).toFixed(4); const ix = notes.indexOf('Importo non trovato: scrivilo tu.'); if (ix >= 0) notes.splice(ix, 1); }
  // sistema: quali combinazioni (singole, doppie, ... multipla) spiegano la vincita massima con quell'importo
  let mode = 'multi', sizes = null;
  const n = legs.length;
  if (n > 1 && n <= 8 && stake && win && legs.every(l => l.odds)) {
    const combos = k => { const out = []; const rec = (i, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let j = i; j < n; j++) { acc.push(j); rec(j + 1, acc); acc.pop(); } }; rec(0, []); return out; };
    const pay = ks => { const cs = ks.flatMap(combos); const per = stake / cs.length; return cs.reduce((a, c) => a + per * c.reduce((x, j) => x * legs[j].odds, 1), 0); };
    let best = null;
    for (let mask = 1; mask < (1 << n); mask++) {
      const ks = []; for (let k = 1; k <= n; k++) if (mask & (1 << (k - 1))) ks.push(k);
      const e = Math.abs(pay(ks) / win - 1);
      if (e < 0.01 && (!best || e < best.e - 1e-9 || (Math.abs(e - best.e) < 1e-9 && ks.length < best.ks.length))) best = { ks, e };
    }
    if (best && !(best.ks.length === 1 && best.ks[0] === n)) {
      sizes = best.ks; mode = sizes.length === 1 && sizes[0] === 1 ? 'single' : 'sys';
      notes.push(`Vincita massima ${eur(win)}: è un sistema (${sysLabel(sizes, n)}). Verranno registrate ${sizes.reduce((a, k) => a + combos(k).length, 0)} giocate con l'importo diviso in parti uguali.`);
    }
  } else if (n > 1 && /\bsistema\b|integrale/i.test(text)) { mode = 'sys'; sizes = [1, n]; notes.push('Letto «sistema»: controlla sotto le combinazioni.'); }
  S.bkImport = { src, notes, legs, mode, sizes: sizes || [1, n], r: st0 };
  S.bkOcr = null; S.bkPaste = false;
}

/** Porta i dati letti nel modulo della giocata */
function slipToForm(text, src) {
  const r = parseSlip(text);
  const spot = 'normale';
  S.bkDraft = { day: r.day || todayStr(), sport: r.sport || 'NBA', league: r.league || '', game: r.game || '', player: r.player || '', market: r.market || '',
    line: r.line ?? '', side: r.line != null || r.side ? (r.side || 'over') : '', odds: r.odds || '', stake: r.stake || spotStake(spot), book: r.book || S.lastBook || '', reason: '', spot,
    legs: r.legs || null, st: r.status || 'pending', cash: r.cash ?? '' };
  S.bkImport = { src, notes: r.notes, text: String(text).slice(0, 1500) };
  S.bkTab = 'registro'; S.bkForm = true; S.bkEdit = null; S.bkOcr = null;
}

function viewRoi() { return viewBankroll(); }

// ------------------------------------------------------------------ vista: bankroll (semplice)
/** Registro delle giocate fatte: nome evento, singola o multipla, quota totale, puntata (facoltativa) e esito.
    Resta salvato su questo telefono (memoria del browser); «Esporta» ne fa una copia. */
S.bk = LS.get('bk2', []);
for (const b of S.bk) if (/^betwin369$/i.test(b.bk || '')) b.bk = 'Betwin360';
S.bkUnit = LS.get('bkUnit', null);
S.bkUDef = LS.get('bkUDef', 1);
S.bkNew = S.bkNew || { t: 'singola' };
const bkSave = () => LS.set('bk2', S.bk);
const BK_RES = [['vinta', 'Vinta'], ['persa', 'Persa'], ['rimborso', 'Rimborso']];
/* ---------- Bankroll: chiusura automatica con i risultati veri ----------
 * Le giocate registrate con «L'ho giocata» hanno gia' giocatore, partita, mercato e linea. Per quelle scritte a mano si
 * prova a riconoscerle dal testo: nome (o cognome, se unico tra chi gioca in quei giorni), Over/Under, linea e mercato,
 * anche piu' gambe in una multipla (separate da virgola, punto e virgola, «/» o a capo). Se manca qualcosa resta a mano. */
const BK_MKW = [[/\b(p\s*\+\s*r\s*\+\s*a|pra|punti\s*\+?\s*rimbalzi\s*\+?\s*assist)\b/, 'pra'], [/\b(p\s*\+\s*r|pr)\b/, 'pr'], [/\b(p\s*\+\s*a|pa)\b/, 'pa'], [/\b(r\s*\+\s*a|ra)\b/, 'ra'],
  [/\b(triple|3pt|tiri da 3|fg3m|threes)\b/, 'fg3m'], [/\b(rimbalz\w*|reb\w*)\b/, 'reb'], [/\b(assist\w*|ast)\b/, 'ast'],
  [/\b(stoppat\w*|blk|blocks?)\b/, 'blk'], [/\b(rubat\w*|stl|steals?)\b/, 'stl'], [/\b(punti|pts|points?|pt)\b/, 'pts'],
  [/\b(tiri in porta|sot)\b/, 'sot'], [/\b(tiri|shots?)\b/, 'shots']];
function bkLegs(b) {
  if (b.lg) return b.lg;
  const txt = normTxt(b.n || '');
  const parts = txt.split(/\s*(?:[,;/\n|]| e (?=[a-z]))\s*/).filter(x => x.trim());
  const d0 = new Date((b.d || todayStr()) + 'T12:00:00'), lo = new Date(d0.getTime() - 36 * 3600000).toISOString().slice(0, 10), hi = new Date(d0.getTime() + 60 * 3600000).toISOString().slice(0, 10);
  // giocatori candidati: partite in arrivo (dati dell'app) e partite gia' giocate nei giorni della giocata (risultati)
  const cand = [];
  for (const sp of PROP_SPORTS) {
    for (const p of players(sp)) { const g = gamesList(sp).find(x => x.id === p.g); if (g && g.t.slice(0, 10) >= lo && g.t.slice(0, 10) <= hi) cand.push({ sp, pid: String(p.id), g: p.g, n: normTxt(p.n), d: g.t.slice(0, 10) }); }
    const R = (S.results || {})[sp] || {}, N = ((S.results || {}).names || {})[sp] || {};
    for (const [gid, r] of Object.entries(R)) {
      if (!r.d || r.d < lo || r.d > hi) continue;
      for (const pid of Object.keys(r.p || {})) if (N[pid]) cand.push({ sp, pid: String(pid), g: gid, n: normTxt(N[pid]), d: r.d });
    }
  }
  const legs = [];
  for (const part of parts) {
    const sm = part.match(/\b(over|under|o|u|piu di|meno di)\s*(\d+(?:[.,]\d+)?)/);
    if (!sm) return null;
    const side = /^(over|o|piu)/.test(sm[1]) ? 'over' : 'under', line = parseFloat(sm[2].replace(',', '.'));
    const rest = part.replace(sm[0], ' ');
    const mk = (BK_MKW.find(([re]) => re.test(rest)) || [])[1];
    // nome completo, altrimenti cognome unico
    const words = ' ' + rest.replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ') + ' ';
    let hit = cand.filter(c => c.n && words.includes(' ' + c.n + ' '));
    if (!hit.length) hit = cand.filter(c => { const last = c.n.split(' ').filter(w => !/^(jr|sr|ii|iii|iv)$/.test(w)).pop(); return last && last.length >= 4 && words.includes(' ' + last + ' '); });
    // un solo giocatore; se ha piu' partite in quei giorni, quella piu' vicina alla data della giocata
    const who = [...new Set(hit.map(c => c.sp + '|' + c.pid))];
    if (who.length !== 1 || !mk || !isFinite(line)) return null;
    const dist = c => Math.abs(new Date(c.d + 'T12:00:00') - d0) + (c.d < (b.d || '') ? 1 : 0);
    const c = hit.slice().sort((x, y) => dist(x) - dist(y))[0];
    if (!(MARKETS[c.sp] || []).some(x => x[0] === mk)) return null;
    legs.push({ sport: c.sp, g: c.g, pid: c.pid, m: mk, side, line });
  }
  if (!legs.length || (b.t !== 'multipla' && legs.length > 1)) return null;
  return legs;
}
/** Linea di chiusura delle singole sui giocatori (dal motore, ultimi 7 giorni): b.cv = [linea, quota mediana, +1 a favore / 0 / -1 contro] */
function bkClv(b) {
  if (b.cv || !b.lg || b.lg.length !== 1 || !(+b.q > 1)) return false;
  const l = b.lg[0], g = ((S.results || {})[l.sport] || {})[l.g];
  const c = g && g.cl && g.cl[String(l.pid)] && g.cl[String(l.pid)][l.m];
  if (!c) return false;
  const over = l.side !== 'under', L1 = +c[0], q1 = +(over ? c[1] : c[2]) || null, q = +b.q;
  let v;
  if (L1 !== +l.line) v = (L1 > +l.line) === over ? 1 : -1;
  else if (q1) v = q > q1 * 1.01 ? 1 : q < q1 * 0.99 ? -1 : 0;
  else return false;
  b.cv = [L1, q1, v];
  return true;
}
/** Chiude da sola le giocate aperte quando i risultati sono arrivati. Ritorna quante ne ha chiuse. */
function bkSettle() {
  if (!S.results || !S.bk) return 0;
  let n = 0;
  for (const b of S.bk) if (b.lg) bkClv(b);
  for (const b of S.bk) {
    if (b.r && b.r !== 'aperta') continue;
    const legs = bkLegs(b);
    if (!legs) continue;
    b.lg = legs;
    const out = legs.map(l => { const L = Object.assign({}, l); const o = legOutcome(L); return [o, L.actual]; });
    if (out.some(([o]) => o === 'lost')) b.r = 'persa';
    else if (out.every(([o]) => o && o !== 'pending')) b.r = out.every(([o]) => o === 'void') ? 'rimborso' : 'vinta';
    else continue;
    b.auto = out.map(([o, v]) => (v != null ? v : o === 'void' ? 'annullata' : '?')).join(' · ');
    bkClv(b);
    n++;
  }
  bkSave();
  return n;
}
const BK_SP = [['nba', 'NBA'], ['eul', 'Eurolega'], ['nfl', 'NFL'], ['soccer', 'Calcio'], ['altro', 'Altro']];
const BK_MK = { nba: ['pts', 'reb', 'ast', 'fg3m', 'pra', 'pr', 'pa', 'ra', 'tm'], eul: ['pts', 'reb', 'ast', 'fg3m', 'pra', 'tm'],
  nfl: ['pass_yds', 'rush_yds', 'rec_yds', 'rec', 'td', 'tm'], soccer: ['sot', 'shots', 'g', 'card', 'tm'], altro: ['tm'] };
const bkSpL = sp => (BK_SP.find(x => x[0] === sp) || [sp, SPORT_LABEL[sp] || sp])[1];
const bkMkL = (sp, m) => m === 'tm' ? 'Squadra / risultato' : m === 'mix' ? 'Mista' : m ? (() => { try { return mkLabel(sp === 'altro' ? 'nba' : sp, m) || m; } catch (e) { return m; } })() : '';
/** Profitto a 1 unita' per giocata: vinta = quota - 1, persa = -1, rimborso = 0 */
/** Unita' della giocata: quelle scelte; altrimenti dalla puntata in euro (se c'e' il valore dell'unita'); altrimenti 1 */
const bkUnits = b => b.u != null && +b.u > 0 ? +b.u : (b.s > 0 && S.bkUnit > 0 ? b.s / S.bkUnit : 1);
/** Profitto in unita', pesato sulle unita' giocate: vinta = unita' x (quota - 1), persa = -unita', rimborso = 0 */
const bkU = b => (b.r === 'vinta' ? Number(b.q) - 1 : b.r === 'persa' ? -1 : 0) * bkUnits(b);
const fmtU = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(Math.abs(x) < 10 ? 2 : 1) + ' u';
const fmtUE = x => fmtU(x) + (S.bkUnit > 0 ? ` <small class="muted">(${x >= 0 ? '+' : '−'}${eur(Math.abs(x) * S.bkUnit)})</small>` : '');
const BK_UQ = [0.1, 0.25, 0.5, 1, 2];
/** Le tue statistiche: rendimento per fascia di quota, singola/multipla, sito, over/under, puntata e mese; CLV delle singole */
function bkStats(closed) {
  const C = closed.filter(b => +b.q > 1);
  if (C.length < 3) return '';
  const grp = (keyf, order) => {
    const g = {};
    for (const b of C) { const k = keyf(b); if (k) (g[k] = g[k] || []).push(b); }
    const ks = Object.keys(g);
    return (order ? order.filter(k => g[k]) : ks.sort((a, b) => g[b].length - g[a].length)).map(k => [k, g[k]]);
  };
  const row = (lab, rows) => {
    const st = rows.filter(b => b.r !== 'rimborso'), u = st.reduce((a, b) => a + bkU(b), 0), tu = st.reduce((a, b) => a + bkUnits(b), 0);
    const w = rows.filter(b => b.r === 'vinta').length, l = rows.filter(b => b.r === 'persa').length;
    const roi = tu ? u / tu : null;
    return `<div class="list-row"><span>${esc(lab)} <small class="muted">${w}-${l}</small></span><span class="mono small"><b style="color:${u >= 0 ? 'var(--good)' : 'var(--bad2)'}">${fmtU(u)}</b>${roi != null ? ` · ${roi >= 0 ? '+' : '−'}${Math.abs(Math.round(roi * 100))}%` : ''}</span></div>`;
  };
  const sec = (title, list) => list.length > 1 ? `<div class="kicker" style="margin-top:8px">${title}</div>${list.map(([k, r]) => row(k, r)).join('')}` : '';
  const QB = ['meno di 1.60', '1.60 – 1.99', '2.00 – 2.99', '3.00 – 4.99', '5.00 e più'];
  const qb = b => { const q = +b.q; return q < 1.6 ? QB[0] : q < 2 ? QB[1] : q < 3 ? QB[2] : q < 5 ? QB[3] : QB[4]; };
  const UB = ['fino a 0.5 u', 'da 0.5 a 1 u', 'oltre 1 u'];
  const ub = b => { const u = bkUnits(b); return u < 0.5 ? UB[0] : u <= 1 ? UB[1] : UB[2]; };
  const side = b => b.t === 'multipla' ? '' : (b.lg && b.lg.length === 1) ? (b.lg[0].side === 'under' ? 'Under' : 'Over') : /\bunder\b/i.test(b.n || '') ? 'Under' : /\bover\b/i.test(b.n || '') ? 'Over' : '';
  const MN = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const mon = b => b.d ? MN[+b.d.slice(5, 7) - 1] + ' ' + b.d.slice(0, 4) : '';
  const months = grp(mon); months.sort((a, b) => (b[1][0].d || '').localeCompare(a[1][0].d || ''));
  const cv = C.filter(b => b.cv);
  const pro = cv.filter(b => b.cv[2] > 0).length, con = cv.filter(b => b.cv[2] < 0).length;
  const clv = cv.length ? `<div class="kicker" style="margin-top:8px">Linea di chiusura (singole sui giocatori)</div>
    <div class="list-row"><span>Giocate misurate</span><b class="mono">${cv.length}</b></div>
    <div class="list-row"><span>Mercato andato dalla tua parte</span><span class="mono small"><b style="color:var(--good)">${Math.round(pro / cv.length * 100)}%</b> · contro <b style="color:var(--bad2)">${Math.round(con / cv.length * 100)}%</b></span></div>` : '';
  return `<div class="card" style="gap:4px"><h2 style="margin:0">📊 Le tue statistiche</h2>
    ${sec('Per quota', grp(qb, QB))}${sec('Singole e multiple', grp(b => b.t === 'multipla' ? 'Multiple' : 'Singole', ['Singole', 'Multiple']))}
    ${sec('Over e under', grp(side, ['Over', 'Under']))}${sec('Per sito', grp(b => b.bk || ''))}${sec('Per puntata', grp(ub, UB))}
    ${sec('Per mese', months.slice(0, 6))}${clv}
    <p class="note" style="margin:0">Solo giocate chiuse. Accanto al profitto in unità c'è il rendimento (profitto ÷ unità giocate). Linea di chiusura: confronto tra la tua linea e quota e l'ultima linea prima del via (quota mediana dei bookmaker). Se il mercato va spesso dalla tua parte, scegli bene anche quando i risultati non girano: con poche giocate il profitto dipende molto dalla fortuna, la linea di chiusura molto meno. Si misura solo sulle singole che l'app riconosce (giocatore, over/under, linea, mercato).</p></div>`;
}
function viewBank() {
  const B = S.bk;
  const closed = B.filter(b => b.r && b.r !== 'aperta');
  const won = closed.filter(b => b.r === 'vinta'), lost = closed.filter(b => b.r === 'persa');
  const decided = won.length + lost.length;
  const staked = closed.filter(b => b.r !== 'rimborso');
  const profit = staked.reduce((a, b) => a + bkU(b), 0);
  const tot = staked.reduce((a, b) => a + bkUnits(b), 0);
  const N = S.bkNew;
  const nU = N.u != null ? +N.u : (S.bkUDef || 1);
  const I = S.bkImport && S.bkImport.legs ? S.bkImport : null;
  const imp = S.bkOcr ? `<div class="card" style="flex-direction:row;align-items:center;gap:10px"><span class="badge live">…</span><span id="ocrMsg" class="small">${esc(S.bkOcr)}</span></div>`
    : S.bkPaste ? `<div class="card" style="gap:8px"><h2>Incolla il testo della giocata</h2>
        <textarea id="bkPasteTxt" rows="6" placeholder="Nell'app del bookmaker: Condividi la giocata → Copia, poi incolla qui" style="width:100%;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--text);padding:10px;font:14px var(--sans)"></textarea>
        <div class="row"><button class="btn small" style="flex:1" data-act="bkPasteGo">Leggi</button><button class="btn small ghost" data-act="bkPasteNo">Annulla</button></div></div>`
    : `<div class="grid2"><label class="btn ghost small" style="cursor:pointer">📷 Da screenshot<input type="file" accept="image/*" data-act="bkShot" hidden></label><button class="btn ghost small" data-act="bkPasteOpen">📋 Incolla testo</button></div>`;
  const impNote = I ? `<div class="warnbox" style="flex-direction:column;gap:4px;border-color:var(--model)"><span><b>Letto ${I.src === 'foto' ? 'dallo screenshot' : 'dal testo'}:</b> ${I.tickets ? I.tickets.length + ' schedine' : I.legs.length ? I.legs.length + (I.legs.length === 1 ? ' selezione' : ' selezioni') : 'nessuna selezione riconosciuta'}. Controlla e premi «Aggiungi».</span>${I.notes.map(n => `<span class="small">• ${esc(n)}</span>`).join('')}
      ${I.tickets ? `<span class="small"><b>${I.tickets.length} giocate separate</b> (verranno registrate una per una):</span>${I.tickets.map(x => `<span class="small mono">• ${esc(x.legs.map(l => `${l.name} ${l.side} ${l.line} ${l.mkw}`).join(', '))} @${x.q ? x.q.toFixed(2) : '?'} · ${eur(x.stake)}${S.bkUnit > 0 ? ` (${+(x.stake / S.bkUnit).toFixed(3)} u)` : ''}</span>`).join('')}` : ''}
      ${I.legs.length > 1 && !I.tickets ? `<div class="chips" style="flex-wrap:wrap;margin-top:4px"><span class="small muted" style="align-self:center">Tipo</span>${[['multi', 'Multipla unica'], ['sys', `Sistema: ${sysLabel(I.sizes && !(I.sizes.length === 1 && I.sizes[0] === 1) ? I.sizes : [1, I.legs.length], I.legs.length)}`], ['single', `${I.legs.length} singole`]].map(([k, l]) => `<button class="chip ${I.mode === k ? 'on' : ''}" data-act="bkImpMode" data-v="${k}">${l}</button>`).join('')}</div>
        ${I.mode !== 'multi' ? (() => { const k = bkImpCombos(I).length; return `<span class="small muted">Importo totale diviso in ${k} giocate uguali${num(S.bkNew.s) ? ` (${eur(num(S.bkNew.s) / k)} l'una)` : ''}. Scrivi sotto l'importo totale.</span>`; })() : ''}` : ''}</div>` : '';
  const form = `${imp}<div class="card" style="gap:10px"><h2>Nuova giocata</h2>${impNote}
      <div class="field"><label for="bk-name">Evento</label><input id="bk-name" data-act="bkField" data-k="n" placeholder="es. Ighodaro over 11.5 P+R+A" value="${esc(N.n || '')}"><span class="tiny muted">Scritta così (giocatore, over/under, linea, mercato) si chiude da sola con il risultato. Multipla: gambe separate da virgola.</span></div>
      <div class="chips"><span class="small muted" style="align-self:center">Sito</span>${S.books.map(b => `<button class="chip ${S.bookLast === b ? 'on' : ''}" data-act="bookLast" data-v="${esc(b)}">${esc(b)}</button>`).join('')}</div>
      <div class="seg" style="display:grid;grid-template-columns:1fr 1fr">${[['singola', 'Singola'], ['multipla', 'Multipla']].map(([k, l]) => `<button class="${N.t === k ? 'on' : ''}" data-act="bkType" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="chips" style="flex-wrap:wrap"><span class="small muted" style="align-self:center">Sport</span>${BK_SP.map(([k, l]) => `<button class="chip ${N.sp === k ? 'on' : ''}" data-act="bkSp" data-v="${k}">${l}</button>`).join('')}</div>
      ${N.sp ? `<div class="chips" style="flex-wrap:wrap"><span class="small muted" style="align-self:center">Mercato</span>${(N.t === 'multipla' ? ['mix'] : []).concat(BK_MK[N.sp] || ['tm']).map(k => `<button class="chip ${N.mk === k ? 'on' : ''}" data-act="bkMk" data-v="${k}">${esc(bkMkL(N.sp, k))}</button>`).join('')}</div>` : ''}
      <div class="chips" style="flex-wrap:wrap"><span class="small muted" style="align-self:center">Unità</span>${BK_UQ.map(u => `<button class="chip ${Math.abs(nU - u) < 1e-9 ? 'on' : ''}" data-act="bkUq" data-v="${u}">${u}</button>`).join('')}
        <input class="myq" inputmode="decimal" placeholder="altro" aria-label="Unità" data-act="bkUin" value="${BK_UQ.includes(nU) ? '' : nU}"></div>
      <div class="grid2"><div class="field"><label for="bk-q">Quota totale</label><input id="bk-q" inputmode="decimal" data-act="bkField" data-k="q" placeholder="es. 1.95" value="${N.q || ''}"></div>
        <div class="field"><label for="bk-s">Puntata €</label><input id="bk-s" inputmode="decimal" data-act="bkEur" placeholder="${S.bkUnit > 0 ? (nU * S.bkUnit).toFixed(2).replace(/\.00$/, '') : '—'}" value="${N.s || ''}"><span class="tiny muted">${S.bkUnit > 0 ? `${nU} u = ${eur(nU * S.bkUnit)}` : 'scrivi il valore dell\'unità qui sotto'}</span></div></div>
      <button class="btn" data-act="bkAdd">Aggiungi</button></div>`;
  const sum = B.length ? `<div class="card"><div class="grid3">
      <div class="kv"><span>Giocate</span><span>${B.length}${B.length - closed.length ? ` <small class="muted" style="font-size:12px">(${B.length - closed.length} in corso)</small>` : ''}</span></div>
      <div class="kv"><span>Vinte</span><span style="color:var(--good)">${won.length}<small class="muted" style="font-size:12px"> / ${decided}</small></span></div>
      <div class="kv"><span>% vinte</span><span>${decided ? Math.round(won.length / decided * 100) + '%' : '—'}</span></div></div>
      ${tot ? `<div class="grid2"><div class="kv"><span>Profitto</span><span style="color:${profit >= 0 ? 'var(--good)' : 'var(--bad2)'}">${fmtUE(profit)}</span></div>
        <div class="kv"><span>Rendimento</span><span>${(profit >= 0 ? '+' : '') + Math.round(profit / tot * 100)}% <small class="muted">su ${tot.toFixed(2).replace(/\.?0+$/, '')} u</small></span></div></div>` : ''}
      <div class="row" style="gap:8px;align-items:center"><span class="small muted">Valore di 1 unità</span><input class="myq" style="width:80px" inputmode="decimal" placeholder="es. 100" aria-label="Valore di 1 unità in euro" data-act="bkUnit" value="${S.bkUnit || ''}"><span class="small muted">€</span></div></div>` : '';
  const wm = B.filter(b => b.med > 1 && b.q > 1);
  const vsMed = wm.length ? wm.reduce((a, b) => a + (b.q / b.med - 1), 0) / wm.length : null;
  const byBook = {};
  for (const b of wm) (byBook[b.bk || '—'] = byBook[b.bk || '—'] || []).push(b.q / b.med - 1);
  const qcard = vsMed != null ? `<div class="card" style="gap:6px"><h2>Le tue quote contro la media del mercato</h2>
      <div class="list-row" style="border-top:0"><span>Tutte (${wm.length})</span><b class="mono" style="color:${vsMed >= 0 ? 'var(--good)' : 'var(--bad2)'}">${vsMed >= 0 ? '+' : '−'}${Math.abs(vsMed * 100).toFixed(1)}%</b></div>
      ${Object.entries(byBook).map(([k, v]) => { const a = v.reduce((x, y) => x + y, 0) / v.length; return `<div class="list-row"><span>${esc(k)} (${v.length})</span><span class="mono" style="color:${a >= 0 ? 'var(--good)' : 'var(--bad2)'}">${a >= 0 ? '+' : '−'}${Math.abs(a * 100).toFixed(1)}%</span></div>`; }).join('')}
      <p class="note" style="margin:0">Solo le giocate registrate con «L'ho giocata» (hanno la quota media del mercato di quel momento). Negativo = il tuo sito paga meno della media: quella parte di valore la perdi.</p></div>` : '';
  const grp = {};
  for (const b of closed) {
    if (!b.sp) continue;
    const k1 = bkSpL(b.sp), k2 = k1 + (b.mk ? ' · ' + bkMkL(b.sp, b.mk) : '');
    (grp[k1] = grp[k1] || { rows: [], sub: {} }).rows.push(b);
    if (b.mk) (grp[k1].sub[k2] = grp[k1].sub[k2] || []).push(b);
  }
  const uRow = (lab, rows, cls) => { const u = rows.reduce((a, b) => a + bkU(b), 0), w = rows.filter(b => b.r === 'vinta').length, l = rows.filter(b => b.r === 'persa').length;
    return `<div class="list-row ${cls || ''}"><span>${esc(lab)} <small class="muted">${w}-${l}</small></span><span class="mono ${cls ? '' : 'b'}" style="color:${u >= 0 ? 'var(--good)' : 'var(--bad2)'}">${fmtUE(u)}</span></div>`; };
  const nNo = closed.filter(b => !b.sp).length;
  const scard = Object.keys(grp).length ? `<div class="card" style="gap:4px"><h2>Per sport e mercato</h2>
      ${Object.entries(grp).sort((a, b) => b[1].rows.length - a[1].rows.length).map(([k1, g]) => uRow(k1, g.rows) +
        Object.entries(g.sub).sort((a, b) => b[1].length - a[1].length).map(([k2, r]) => uRow('   ' + k2.split(' · ').slice(1).join(' · '), r, 'bksub')).join('')).join('')}
      <p class="note" style="margin:0">Solo giocate chiuse, conti sulle unità giocate (vinta = unità × (quota − 1), persa = − unità).${nNo ? ` ${nNo} giocate senza sport non sono contate.` : ''}</p></div>` : '';
  const list = B.slice().reverse().map(b => `<div class="card bkrow" style="gap:8px">
      <div class="row between" style="align-items:flex-start;gap:8px"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
        <span class="b" style="font-size:15px">${esc(b.n)}</span>
        <span class="tiny muted">${b.auto && b.r !== 'aperta' ? `<b style="color:var(--text2)">✓ chiusa da sola · fatti ${esc(b.auto)}</b><br>` : b.r === 'aperta' ? (bkLegs(b) ? '🔗 si chiude da sola quando arriva il risultato<br>' : '✍️ da chiudere a mano (non ho riconosciuto giocatore, linea o mercato)<br>') : ''}${esc(fmtDay(b.d))} · ${b.t === 'multipla' ? 'Multipla' : 'Singola'}${b.sp ? ' · ' + esc(bkSpL(b.sp)) + (b.mk ? ' ' + esc(bkMkL(b.sp, b.mk)).toLowerCase() : '') : ''}${b.bk ? ' · ' + esc(b.bk) : ''} · quota <b class="mono" style="color:var(--text)">${Number(b.q).toFixed(2)}</b>${b.med ? ` <small>(media ${Number(b.med).toFixed(2)})</small>` : ''}${b.t === 'multipla' && b.q > 1 ? ` · esce circa 1 volta su ${Math.max(2, Math.round(b.q * 1.1))}` : ''}</span></div>
        <button class="iconbtn" style="width:32px;height:32px;flex-shrink:0" data-act="bkDel" data-v="${esc(b.id)}" aria-label="Elimina ${esc(b.n)}">✕</button></div>
      <div class="row" style="gap:8px;align-items:center"><span class="small muted">Unità</span><input class="myq" style="width:64px" inputmode="decimal" aria-label="Unità giocate" data-act="bkUedit" data-id="${esc(b.id)}" value="${+bkUnits(b).toFixed(3)}">
        <span class="small muted">${S.bkUnit > 0 ? eur(bkUnits(b) * S.bkUnit) : ''}</span>${b.r !== 'aperta' && b.r ? `<span class="small mono" style="margin-left:auto;color:${bkU(b) >= 0 ? 'var(--good)' : 'var(--bad2)'}">${fmtUE(bkU(b))}</span>` : ''}</div>
      <div class="seg" style="display:grid;grid-template-columns:repeat(3,1fr)">${BK_RES.map(([k, l]) => `<button class="${b.r === k ? 'on bk-' + k : ''}" data-act="bkRes" data-id="${esc(b.id)}" data-v="${k}">${l}</button>`).join('')}</div></div>`).join('');
  return header('Bankroll', 'Le tue giocate') + `</header><main>${form}${sum}${bkStats(closed)}${scard}${qcard}${list || '<div class="empty">Nessuna giocata registrata.</div>'}
    <a class="btn ghost small" href="#/stato">I miei bookmaker (impostazioni)</a>
    ${B.length ? '<button class="btn ghost small" data-act="bkExport">Esporta (copia di sicurezza)</button>' : ''}</main>`;
}

// ------------------------------------------------------------------ eventi
/** Le spiegazioni lunghe restano chiuse sotto "Come funziona": la pagina resta pulita */
function tidy(root) {
  root.querySelectorAll('p.note').forEach(p => {
    if (p.textContent.length < 170 || p.closest('details')) return;
    const d = document.createElement('details');
    d.className = 'how';
    d.innerHTML = '<summary>Come funziona</summary>';
    p.replaceWith(d);
    d.appendChild(p);
  });
}
const SEARCH_ACTS = new Set(['search', 'gsearch', 'msearch']);
function bind(root) {
  (root || document).querySelectorAll('[data-act]').forEach(el => {
    const act = el.dataset.act;
    if (SEARCH_ACTS.has(act)) {
      // ricerca: solo l'elenco si aggiorna, il campo non viene mai ricreato
      el.addEventListener('input', () => {
        S[act] = el.value; clearTimeout(bind._t);
        bind._t = setTimeout(() => render({ keepHeader: true }), 200);
      });
      el.addEventListener('keydown', ev => { if (ev.key === 'Enter') el.blur(); });
      return;
    }
    const evName = ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) ? 'change' : 'click';
    el.addEventListener(evName, ev => { if (act === 'fav') { ev.preventDefault(); ev.stopPropagation(); } handle(act, el, ev); });
  });
}
function currentPlayer() {
  const { parts, q } = route();
  if (parts[0] !== 'g') return null;
  const p = findPlayer(parts[1], parts[2], parts[3]);
  const m = p && p.mk[q.m] ? q.m : (p && p.mk[mkOf(parts[1])] ? mkOf(parts[1]) : (p ? mkList(parts[1], p)[0][0] : null));
  return p ? { sport: parts[1], p, m } : null;
}
function handle(act, el) {
  const v = el.dataset.v;
  switch (act) {
    case 'sport': S.sport = v; S.game = ''; S.limit = 0; if (location.hash.includes('g=')) location.hash = '#/giocatori'; break;
    case 'market': S.market[S.sport] = v; S.limit = 0; break;
    case 'slipMode': S.slipMode = v; break;
    case 'multiStake': { const x = num(el.value); S.multiStake = x !== null && x >= 0 ? x : null; break; }
    case 'chTab': S.chTab = v; break;
    case 'onlyForm': S.onlyForm = !S.onlyForm; S.limit = 0; break;
    case 'onlyUp': S.onlyUp = !S.onlyUp; S.limit = 0; break;
    case 'trOff': S.trOff = !S.trOff; LS.set('trOff', S.trOff); S.limit = 0; break;
    case 'tmStat': S.tmStat = v; S.tmLine = null; break;
    case 'tmWin': S.tmWin = v; break;
    case 'tmHA': S.tmHA = v; break;
    case 'tmLine': { const cur = document.querySelector('[data-act=tmLine] + .mono'); const L = cur ? parseFloat(cur.textContent.replace('linea ', '')) : 0.5; S.tmLine = Math.max(0.5, L + Number(v)); S.tmLineK = S.tmStat || 'sot'; break; }
    case 'gDaySel': S.gDaySel = v; S.limit = 0; break;
    case 'sbIn': sbLogin(false); return;
    case 'sbUp': sbLogin(true); return;
    case 'sbNow': SB.st = '…'; render(); sbPush().then(() => sbPull(false)).then(render); return;
    case 'sbOut': if (sbSess()) sbPush().finally(() => { sbSetSess(null); localStorage.removeItem('valore.sbT'); SB.st = ''; render(); toast('Uscito: i dati restano su questo dispositivo'); }); return;
    case 'gameAll': { S.game = ''; S.pinG = {}; LS.set('pinG', {}); S.limit = 0; if (location.hash.includes('g=')) history.replaceState(null, '', '#/giocatori'); S.ver = (S.ver || 0) + 1; break; }
    case 'pinG': { if (S.game) { S.game = ''; if (location.hash.includes('g=')) history.replaceState(null, '', '#/giocatori'); } const P = pinned(); if (P[v]) delete P[v]; else P[v] = el.dataset.t || new Date().toISOString(); S.pinG = P; LS.set('pinG', P); S.ver = (S.ver || 0) + 1; break; }
    case 'onlyPin': S.onlyPin = !S.onlyPin; S.limit = 0; break;
    case 'focus': S.focus = !S.focus; LS.set('focus', S.focus); S.ver = (S.ver || 0) + 1; break;
    case 'myQ': {
      const sp = el.dataset.sp, pl = findPlayer(sp, el.dataset.pid, el.dataset.g); if (!pl) return;
      const m = el.dataset.m, k = oddsKey(sp, pl, m), x = num(el.value), side = el.dataset.side;
      const man = Object.assign({ line: Number(el.dataset.line) }, S.manual[k] || {});
      if (x === null || x <= 1) { delete man[side]; } else { man[side] = x; man.book = S.bookLast; }
      if (man.over || man.under) S.manual[k] = man; else delete S.manual[k];
      save(); break;
    }
    case 'bkFrom': {
      const c = currentPlayer(); if (!c) return;
      const e = evaluate(c.sport, c.p, c.m), side = el.dataset.side;
      const q = side === 'under' ? e.under : e.over;
      if (!q) { toast('Scrivi prima la quota che hai preso'); return; }
      const pm = side === 'under' ? e.pUnder : e.pOver;
      const fs = e.fair != null ? (side === 'under' ? 1 - e.fair : e.fair) : null;
      S.bk.push({ id: Date.now().toString(36), d: todayStr(), n: `${c.p.n} ${sideTxt(c.m, side, e.line)} ${mkLabel(c.sport, c.m).toLowerCase()}`, t: 'singola', q: +q,
        s: null, r: 'aperta', sp: c.sport, mk: c.m, bk: e.mine ? (S.manual[oddsKey(c.sport, c.p, c.m)] || {}).book || (e.src === 'bet365' ? 'bet365' : '') : '',
        med: side === 'under' ? e.medU || null : e.med || null, p: calP(c.sport, pm, fs, c.m, side) ?? pm,
        lg: [{ sport: c.sport, g: c.p.g, pid: String(c.p.id), m: c.m, side, line: e.line }], u: S.bkUDef || 1 });
      bkSave(); toast('Aggiunta al Bankroll'); return;
    }
    case 'book': { S.books = S.books.includes(v) ? S.books.filter(b => b !== v) : S.books.concat([v]); LS.set('books', S.books); S.ver = (S.ver || 0) + 1; break; }
    case 'bookLast': S.bookLast = v; LS.set('bookLast', v); break;
    case 'lsSet': {
      const cp = currentPlayer(); if (!cp) return;
      const k = nk(cp.p.n), cur = listOf(cp.p.n), w = cur === v ? 'none' : v;
      if (srvList(k) === (w === 'none' ? '' : w)) delete S.lsLoc[k]; else S.lsLoc[k] = { n: cp.p.n, w };
      LS.set('liste_loc', S.lsLoc); S.ver = (S.ver || 0) + 1;
      toast(w === 'nera' ? 'In lista nera' : w === 'forma' ? 'Segnato in forma' : 'Tolto dalle liste'); break;
    }
    case 'lsBot': {
      try { navigator.clipboard && navigator.clipboard.writeText(v); } catch (e) { /* niente appunti */ }
      const bot = S.data && S.data.tgbot;
      toast('Comando copiato: incollalo nella chat del bot');
      if (bot) window.open('https://t.me/' + encodeURIComponent(bot), '_blank');
      return;
    }
    case 'bkType': S.bkNew.t = v; if (v !== 'multipla' && S.bkNew.mk === 'mix') S.bkNew.mk = null; break;
    case 'bkSp': S.bkNew.sp = S.bkNew.sp === v ? null : v; S.bkNew.mk = null; break;
    case 'bkMk': S.bkNew.mk = S.bkNew.mk === v ? null : v; break;
    case 'bkField': S.bkNew[el.dataset.k] = el.value; return;
    case 'bkAdd': {
      if (S.bkImport && S.bkImport.tickets) {
        const id0 = Date.now().toString(36);
        const dup = e => S.bk.some(b => b.n === e.n && +b.q === +e.q && +b.s === +e.s && b.r === 'aperta');
        let skip = 0;
        const push0 = S.bk.push.bind(S.bk), pushU = e => { if (dup(e)) { skip++; return; } push0(e); };
        S.bkImport.tickets.forEach((x, i) => pushU({ id: id0 + i, d: todayStr(), n: x.legs.map(l => `${l.name} ${l.side} ${l.line} ${l.mkw}`).join(', '), t: x.t, q: x.q || 0,
          s: x.stake, u: S.bkUnit > 0 ? +(x.stake / S.bkUnit).toFixed(4) : (S.bkUDef || 1), r: 'aperta', bk: S.bookLast, sp: x.legs[0].sp || S.bkNew.sp || null, mk: x.legs.length > 1 ? 'mix' : x.legs[0].mk }));
        const k = S.bkImport.tickets.length - skip;
        bkSave(); S.bkNew = { t: 'singola', sp: S.bkNew.sp }; S.bkImport = null; toast(`${k} giocate aggiunte${skip ? ` (${skip} già registrate, saltate)` : ''}`); break;
      }
      const n = String(S.bkNew.n || '').trim(), q = num(S.bkNew.q), st = num(S.bkNew.s);
      if (!n) { toast('Scrivi il nome dell\'evento'); return; }
      if (q === null || q <= 1) { toast('Scrivi la quota totale (es. 1.95)'); return; }
      const u_ = st && st > 0 && S.bkUnit > 0 ? st / S.bkUnit : (S.bkNew.u != null ? +S.bkNew.u : (S.bkUDef || 1));
      const I_ = S.bkImport;
      if (I_ && I_.mode !== 'sys' && I_.mode !== 'single' && S.bk.some(b => b.n === n && +b.q === +q && b.r === 'aperta' && (!st || +b.s === +st))) { S.bkImport = null; S.bkNew = { t: 'singola', sp: S.bkNew.sp }; toast('Questa giocata è già registrata'); break; }
      if (I_ && I_.legs && I_.legs.length > 1 && I_.mode !== 'multi') {
        // sistema / sole singole: una giocata per ogni selezione (+ la multipla), importo diviso in parti uguali
        const L = I_.legs, cs = bkImpCombos(I_), k = cs.length, id0 = Date.now().toString(36);
        const one = x => +(x / k).toFixed(4);
        cs.forEach((c, i) => { const ls = c.map(j => L[j]);
          const qq = ls.every(l => l.odds) ? Math.round(ls.reduce((a, l) => a * l.odds, 1) * 100) / 100 : (c.length === L.length ? q : null);
          S.bk.push({ id: id0 + i, d: todayStr(), n: ls.map(l => `${l.name} ${l.side} ${l.line} ${l.mkw}`).join(', '), t: c.length > 1 ? 'multipla' : 'singola', q: qq || q,
            s: st && st > 0 ? +(st / k).toFixed(2) : null, u: one(u_), r: 'aperta', bk: S.bookLast, sp: ls[0].sp || S.bkNew.sp || null, mk: c.length > 1 ? 'mix' : ls[0].mk, sys: id0 }); });
        if (L.some(l => !l.odds)) toast('Manca la quota di qualche selezione: correggila nel registro');
        bkSave(); S.bkNew = { t: 'singola', sp: S.bkNew.sp }; S.bkImport = null; toast(`${k} giocate aggiunte`); break;
      }
      S.bk.push({ id: Date.now().toString(36), d: todayStr(), n, t: S.bkNew.t || 'singola', q, s: st && st > 0 ? st : null, u: +u_.toFixed(4), r: (I_ && I_.r && I_.mode === 'multi') ? I_.r : 'aperta', bk: S.bookLast, sp: S.bkNew.sp || null, mk: S.bkNew.sp ? S.bkNew.mk || null : null });
      S.bkUDef = +u_.toFixed(4); LS.set('bkUDef', S.bkUDef);
      bkSave(); S.bkNew = { t: S.bkNew.t || 'singola', sp: S.bkNew.sp, u: S.bkImport ? undefined : S.bkNew.u }; S.bkImport = null; toast('Giocata aggiunta'); break;
    }
    case 'bkUq': S.bkNew.u = +v; S.bkNew.s = ''; break;
    case 'bkImpMode': if (S.bkImport) S.bkImport.mode = v; break;
    case 'bkUin': { const x = num(el.value); if (x && x > 0) { S.bkNew.u = x; S.bkNew.s = ''; } break; }
    case 'bkEur': { const x = num(el.value); S.bkNew.s = el.value; if (x && x > 0 && S.bkUnit > 0) S.bkNew.u = +(x / S.bkUnit).toFixed(4); break; }
    case 'bkUnit': { const x = num(el.value); S.bkUnit = x && x > 0 ? x : null; LS.set('bkUnit', S.bkUnit); break; }
    case 'bkUedit': { const b = S.bk.find(x => x.id === el.dataset.id); const x = num(el.value); if (b && x && x > 0) { b.u = x; b.s = S.bkUnit > 0 ? +(x * S.bkUnit).toFixed(2) : b.s; bkSave(); } break; }
    case 'bkRes': { const b = S.bk.find(x => x.id === el.dataset.id); if (b) { b.r = b.r === v ? 'aperta' : v; bkSave(); } break; }
    case 'bkDel': { const b = S.bk.find(x => x.id === v); if (b && confirm('Eliminare «' + b.n + '»?')) { S.bk = S.bk.filter(x => x.id !== v); bkSave(); } break; }
    case 'bkExport': {
      const blob = new Blob([JSON.stringify(S.bk, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bankroll-valore.json'; document.body.appendChild(a); a.click(); a.remove(); return;
    }
    case 'homeMore': S.homeMore = !S.homeMore; break;
    case 'rcF': S.rcF = v; break;
    case 'trF': S.trF = v; S.trLim = 40; break;
    case 'trMore': S.trLim = (S.trLim || 40) + 40; break;
    case 'multiT': S.multiT = +v; break;
    case 'multiTc': { const x = num(el.value); if (x !== null && x >= 1.3 && x <= 200) S.multiT = Math.round(x * 100) / 100; break; }
    case 'compact': S.compact = !S.compact; LS.set('compact', S.compact); document.body.classList.toggle('compact', S.compact); break;
    case 'slipShare': shareSlip(); return;
    case 'multiAdd': if (S.autoMulti) { for (const x of S.autoMulti.legs) addToSlip(Object.assign({}, x.sel)); S.slipMode = 'multi'; } break;
    case 'theme': LS.set('theme', v); applyTheme(v); break;
    case 'onlyValue': S.onlyValue = v === '1'; break;
    case 'plView': S.plView = v; break;
    case 'scr': S.scr = Object.assign({}, S.scr, { [el.dataset.k]: +v }); LS.set('scr', S.scr); break;
    case 'scrSort': S.scr = Object.assign({}, S.scr, { sort: v }); LS.set('scr', S.scr); break;
    case 'scrSave': { const PR = LS.get('scrPresets', []); PR.push({ d: el.dataset.d, f: Object.assign({}, S.scr), sport: el.dataset.k, m: el.dataset.m }); LS.set('scrPresets', PR.slice(-8)); toast('Ricerca salvata'); break; }
    case 'scrLoad': { const x = LS.get('scrPresets', [])[+v]; if (x) { S.scr = Object.assign({}, x.f); LS.set('scr', S.scr); S.sport = x.sport; S.market[x.sport] = x.m; } break; }
    case 'scrDel': { const PR = LS.get('scrPresets', []); PR.splice(+v, 1); LS.set('scrPresets', PR); break; }
    case 'gView': S.gView = v; break;
    case 'gamePick': S.game = v; S.limit = 0; if (location.hash.includes('g=')) history.replaceState(null, '', '#/giocatori'); break;
    case 'pWin': S.pWin = v; break;
    case 'pFilt': S.pFilt = S.pFilt === v ? '' : v; break;
    case 'dvpOpen': S.dvpOpen = !S.dvpOpen; S.dvpPos = ''; S.dvpMk = ''; break;
    case 'dvpPos': S.dvpPos = el.value; break;
    case 'dvpMk': S.dvpMk = el.value; break;
    case 'fOpen': S.fOpen = !S.fOpen; break;
    case 'pMin': S.pMin = (S.pMin || 0) === +v ? 0 : +v; break;
    case 'mxOpen': S.mxOpen = !S.mxOpen; break;
    case 'pMateClear': {
      const cur = [].concat((S.pMate || {})[el.dataset.k] || []);
      S.pMate = Object.assign({}, S.pMate, { [el.dataset.k]: cur.filter(x => x !== v) }); break;
    }
    case 'moreAll': { S.limit = 100000; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    case 'more': { S.limit = (S.limit || 40) + 40; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    case 'mrKey': S.mrKey = S.mrKey || {}; S.mrKey[S.sport] = v; break;
    case 'mrDay': S.mrDay = v; break;
    case 'mrSort': S.mrSort = v; break;
    case 'mrLg': S.mrLg = v; break;
    case 'rankDay': S.rankDay = v; break;
    case 'rankSort': S.rankSort = v; break;
    case 'rankT': S.rankT = S.rankT || {}; S.rankT[el.dataset.k] = +v; break;
    case 'sort': S.sort = S.sort === 'valore' ? 'proiezione' : S.sort === 'proiezione' && isB(S.sport) ? 'matchup' : 'valore'; break;
    case 'pMate': {
      // ogni tocco: tutti -> senza -> con -> tutti
      const cur = [].concat((S.pMate || {})[el.dataset.k] || []).filter(Boolean);
      const nx = cur.includes('-' + v) ? cur.filter(x => x !== '-' + v).concat('+' + v) : cur.includes('+' + v) ? cur.filter(x => x !== '+' + v) : cur.concat('-' + v);
      S.pMate = Object.assign({}, S.pMate, { [el.dataset.k]: nx }); break;
    }
    case 'game': S.game = el.value; if (location.hash.includes('g=')) { history.replaceState(null, '', '#/giocatori'); } break;
    case 'search': S.search = el.value; break;
    case 'gsearch': S.gsearch = el.value; break;
    case 'paste': S.pasteText = el.value; return;
    case 'parse': { const t = document.querySelector('[data-act=paste]'); S.pasteText = t ? t.value : S.pasteText; S.pasteRows = parsePaste(S.pasteText); break; }
    case 'pasteSave': {
      let n = 0;
      for (const r of S.pasteRows || []) { if (r.p && r.odds) { savePasteOdds(r); n++; } }
      save(); toast(n + ' quote salvate nelle schede'); break;
    }
    case 'pasteAdd': {
      const r = (S.pasteRows || [])[+el.dataset.i]; if (!r || !r.p) return;
      savePasteOdds(r);
      const e = evaluate(r.sport, r.p, r.m);
      const odds = r.side === 'over' ? e.over : e.under;
      const pp = r.side === 'over' ? e.pOver : e.pUnder;
      const bern = BERNOULLI.has(r.m);
      addToSlip({ sport: r.sport, g: r.p.g, pid: r.p.id, m: r.m, side: r.side, line: e.line, odds, p: pp, push: e.push,
        label: `${r.p.n} ${bern ? (r.side === 'over' ? 'Sì' : 'No') : (r.side === 'over' ? 'Over' : 'Under') + ' ' + e.line} ${mkLabel(r.sport, r.m).toLowerCase()}`,
        ctx: `${SPORT_LABEL[r.sport]} · ${r.p.t} vs ${r.p.o}` });
      break;
    }
    case 'odds': {
      const c = currentPlayer(); if (!c) return;
      const k = oddsKey(c.sport, c.p, c.m);
      const cur = lineFor(c.sport, c.p, c.m);
      const man = { line: cur.line, over: cur.over, under: cur.under };
      const x = num(el.value);
      if (el.dataset.k === 'line') { if (x === null || x < 0) return render(); man.line = x; }
      else man[el.dataset.k] = x && x > 1 ? x : null;
      S.manual[k] = man; break;
    }
    case 'lineStep': {
      // +/- : da 9.5 a 10.5 (sempre linee .5); una linea intera (9) passa alla .5 vicina
      const c = currentPlayer(); if (!c) return;
      const k = oddsKey(c.sport, c.p, c.m);
      const cur = lineFor(c.sport, c.p, c.m);
      const L = Number(cur.line), d = +v;
      let x = Number.isInteger(L) ? L + d * 0.5 : L + d;
      x = Math.max(0.5, Math.round(x * 2) / 2);
      const auto = c.p.odds && c.p.odds[c.m];
      if (auto && Number(auto[0]) === x) delete S.manual[k];
      else S.manual[k] = { line: x, over: null, under: null };
      break;
    }
    case 'clearOdds': { const c = currentPlayer(); if (c) delete S.manual[oddsKey(c.sport, c.p, c.m)]; break; }
    case 'addProp': {
      const c = currentPlayer(); if (!c) return;
      const e = evaluate(c.sport, c.p, c.m);
      const side = el.dataset.side;
      const odds = side === 'over' ? e.over : e.under;
      const p = side === 'over' ? e.pOver : e.pUnder;
      const bern = BERNOULLI.has(c.m);
      const lbl = `${c.p.n} ${bern ? (side === 'over' ? 'Sì' : 'No') : (side === 'over' ? 'Over' : 'Under') + ' ' + e.line} ${mkLabel(c.sport, c.m).toLowerCase()}`;
      addToSlip({ sport: c.sport, g: c.p.g, pid: c.p.id, m: c.m, side, line: e.line, odds, p, push: e.push, label: lbl,
        ctx: `${SPORT_LABEL[c.sport]} · ${c.p.t} vs ${c.p.o}` });
      break;
    }
    case 'mGroup': S.mGroup = v; break;
    // tabellino: tocca una colonna per ordinare (prima dal piu' alto, ritocca per il contrario, terzo tocco = ordine originale)
    case 'bxSort': { const o = S.bxSort || {}; S.bxSort = o.k !== v ? { k: v, d: -1 } : o.d === -1 ? { k: v, d: 1 } : {}; break; }
    case 'mAcc': S.mOpen = Object.assign({}, S.mOpen, { [v]: !(S.mOpen || {})[v] }); if (v === '__stand' && S.mOpen[v]) loadStand(el.dataset.lg); break;
    case 'lgFilter': S.lgFilter = v; S.limit = 0; break;
    case 'lgPanel': S.lgPanel = !S.lgPanel; break;
    case 'lgToggle': {
      const cur = new Set(S.myLg || []);
      if (cur.has(v)) cur.delete(v); else cur.add(v);
      S.myLg = [...cur]; LS.set('myLg', S.myLg); S.ver = (S.ver || 0) + 1; S.lgFilter = ''; break;
    }
    case 'lgAll':
      S.myLg = v === 'top' ? ['ita.1', 'ita.2', 'eng.1', 'esp.1', 'ger.1', 'fra.1', 'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'ita.coppa_italia'] : [];
      LS.set('myLg', S.myLg); S.ver = (S.ver || 0) + 1; S.lgFilter = ''; break;
    case 'tnFilter': S.tnFilter = v; break;
    case 'msearch': S.msearch = el.value; break;
    case 'codeIn': return;
    case 'unlock': {
      const c = (document.getElementById('codeIn') || {}).value || '';
      if (!c) return;
      S.code = c;
      if ((document.getElementById('codeRem') || {}).checked) LS.set('code', c);
      S.needCode = false; S.codeErr = ''; S.keys = {};
      load(); return;
    }
    case 'logout': S.code = null; LS.set('code', null); S.data = null; load(); return;
    case 'tmOdds': {
      const k = (el.dataset.sp || 'soccer') + '|mk|' + el.dataset.id;
      const cur = S.manual[k] || {};
      const x = num(el.value);
      cur[el.dataset.k] = x && x > 1 ? x : 0;
      S.manual[k] = cur; break;
    }
    case 'addTm': {
      const sp = el.dataset.sp || 'soccer';
      const m = findGame(sp, el.dataset.id);
      const row = m && (m.mk || []).find(x => x[0] === el.dataset.k);
      const q = m && tmOddsG(sp, m)[el.dataset.k];
      if (!row || !q) return;
      const ctx = sp === 'soccer' ? `${m.h} – ${m.a}` : sp === 'tennis' ? `${m.tour} · ${m.p1} – ${m.p2}` : `${SPORT_LABEL[sp]} · ${m.an} @ ${m.hn}`;
      const label = sp === 'soccer' || sp === 'tennis' ? row[2] : `${row[2]} (${m.a} @ ${m.h})`;
      addToSlip({ sport: sp, g: m.id, pid: null, m: 'tm', side: row[0], line: null, odds: q, p: row[3], push: 0,
        label, ctx, id1: m.id1, id2: m.id2, bo: m.bo });
      break;
    }
    case 'matchOdds': {
      const m = S.data.soccer.matches.find(x => x.id === el.dataset.id);
      const k = 'soccer|match|' + m.id;
      const cur = matchOdds(m) || {};
      const man = { o1: cur.o1 || null, ox: cur.ox || null, o2: cur.o2 || null, book: 'manuale' };
      const x = num(el.value); man[el.dataset.k] = x && x > 1 ? x : null;
      S.manual[k] = man; break;
    }
    case 'addMatch': {
      const m = S.data.soccer.matches.find(x => x.id === el.dataset.id);
      const o = matchOdds(m); const side = el.dataset.side;
      const odds = side === '1' ? o.o1 : side === 'X' ? o.ox : o.o2;
      const p = side === '1' ? m.p1 : side === 'X' ? m.px : m.p2;
      addToSlip({ sport: 'soccer', g: m.id, pid: null, m: '1x2', side, line: null, odds, p, push: 0,
        label: `${side === '1' ? m.h : side === '2' ? m.a : 'Pareggio'} (${side})`, ctx: `${m.h} – ${m.a}` });
      break;
    }
    case 'rmSlip': S.slip.splice(+el.dataset.i, 1); break;
    case 'clearSlip': S.slip = []; break;
    case 'stake': { const x = num(el.value); S.slip[+el.dataset.i].stake = x !== null && x >= 0 ? x : null; break; }
    case 'bankroll': { const x = num(el.value); if (x !== null && x > 0) S.bankroll = x; break; }
    case 'kelly': S.kellyFrac = +v; S.slip.forEach(s => { s.stake = null; }); break;
    case 'style': if (STYLES[v]) { S.style = v; S.slip.forEach(s => { s.stake = null; }); } break;
    case 'register': {
      const ts = new Date().toISOString();
      const keep = [];
      let n = 0;
      for (const s of S.slip) {
        const stake = s.stake != null ? s.stake : Math.round(suggestedStake(s) * 100) / 100;
        if (stake <= 0) { keep.push(s); continue; }
        S.bets.push({ ...s, stake, ts, day: todayStr(), spot: s.spot || (planOn() ? 'normale' : undefined), status: 'pending' }); n++;
      }
      S.slip = keep; save(); settleBets();
      if (keep.length) { toast(n + ' registrate. ' + keep.length + ' con puntata 0: inserisci tu l\'importo.'); render(); return; }
      toast('Scommesse registrate'); S.bkTab = 'registro'; location.hash = '#/roi'; return;
    }
    case 'registerMulti': {
      const mi = multiInfo(S.slip);
      const sug = suggestedStake({ p: mi.p, odds: mi.odds, push: 0 });
      const stake = S.multiStake != null ? S.multiStake : Math.round(sug * 100) / 100;
      if (!(stake > 0)) { toast('Inserisci la puntata della multipla'); return; }
      const ts = new Date().toISOString();
      S.bets.push({ type: 'multi', sport: 'multi', id: 'multi|' + ts, legs: S.slip.map(l => ({ ...l, status: 'pending' })),
        odds: mi.odds, p: mi.p, stake, ts, day: todayStr(), status: 'pending', label: `Multipla (${S.slip.length})`,
        ctx: S.slip.map(l => l.label).join(' + ') });
      S.slip = []; S.multiStake = null; save(); settleBets(); toast('Multipla registrata'); S.bkTab = 'registro'; location.hash = '#/roi'; return;
    }
    case 'tennisOdds': {
      const m = S.data.tennis.matches.find(x => x.id === el.dataset.id);
      const k = 'tennis|match|' + m.id;
      const cur = S.manual[k] || {};
      const x = num(el.value);
      S.manual[k] = { o1: cur.o1 || null, o2: cur.o2 || null, [el.dataset.k]: x && x > 1 ? x : null };
      break;
    }
    case 'addTennis': {
      const m = S.data.tennis.matches.find(x => x.id === el.dataset.id);
      const o = tennisOdds(m) || {};
      const side = el.dataset.side;
      const odds = side === '1' ? o.o1 : o.o2;
      if (!odds) return;
      addToSlip({ sport: 'tennis', g: m.id, pid: null, m: 'win', side, win: side === '1' ? m.id1 : m.id2, line: null, odds,
        p: side === '1' ? m.pr1 : 1 - m.pr1, push: 0, label: `${side === '1' ? m.p1 : m.p2} vincente`, ctx: `${m.tour} · ${m.p1} – ${m.p2}` });
      break;
    }
    case 'fav': { try { toggleFav(JSON.parse(el.dataset.sel)); } catch (e) { return; } break; }
    case 'favDel': S.favs.splice(+el.dataset.i, 1); updateBadge(); break;
    case 'favClear': S.favs = []; updateBadge(); break;
    case 'favSlip': {
      const f = S.favs[+el.dataset.i]; if (!f) return;
      const n = favNow(f); if (!n.odds || n.p == null) return;
      const { key, t, ts, ...sel } = f;
      addToSlip({ ...sel, odds: n.odds, p: n.p, push: n.push || 0 });
      break;
    }
    case 'dgOdds': {
      const c = (S.daily || [])[+el.dataset.i]; if (!c) return;
      const x = num(el.value);
      const q = x && x > 1 ? x : null;
      if (c.kind === 'p') {
        const k = oddsKey(c.sport, c.pl, c.m);
        const cur = S.manual[k] && Number(S.manual[k].line) === Number(c.line) ? S.manual[k] : { line: c.line, over: null, under: null };
        cur[c.side] = q; S.manual[k] = cur;
      } else {
        const k = c.sport + '|mk|' + c.g;
        const cur = S.manual[k] || {}; cur[c.k] = q || 0; S.manual[k] = cur;
      }
      break;
    }
    case 'dgAdd': { const c = (S.daily || [])[+el.dataset.i]; if (c && c.q) addToSlip(dgSel(c, c.q)); break; }
    case 'dgMulti': {
      const D = buildDaily();
      const miss = D.multi.filter(c => !c.q);
      if (miss.length) { toast('Scrivi prima la quota di ' + miss.map(c => c.title).join(', ')); return; }
      for (const c of D.multi) addToSlip(dgSel(c, c.q));
      S.slipMode = 'multi'; break;
    }
    case 'addChicca': {
      const c = (S.chicche || [])[+el.dataset.i]; if (!c) return;
      addToSlip(c.sel); break;
    }
    case 'settle': setOutcome(S.bets[+el.dataset.i], v); S.bkOpen = null; break;
    case 'bkTab': S.bkTab = v; S.limit = 0; S.bkForm = false; break;
    case 'bkFilter': S.bkFilter = v; S.limit = 0; break;
    case 'planEdit': S.planEdit = true; break;
    case 'planCancel': S.planEdit = false; break;
    case 'planSave': {
      const g = id => num((document.getElementById(id) || {}).value);
      const start = g('pl-start');
      if (!(start > 0)) { toast('Inserisci il budget iniziale'); return; }
      const old = S.plan || {};
      const pc = (x, d) => x > 0 && x < 100 ? x / 100 : d;
      S.plan = { ...old, start, startDate: (document.getElementById('pl-date') || {}).value || todayStr(),
        unitPct: pc(g('pl-unit'), 0.02), lossPct: pc(g('pl-loss'), 0.06), maxBets: Math.max(1, Math.round(g('pl-max') || 3)), maxUnits: g('pl-mu') > 0 ? g('pl-mu') : 1.5 };
      S.plan.unitDate = todayStr(); S.plan.unit = r2(bankrollNow() * S.plan.unitPct);
      S.plan.hist = (old.hist || []).concat([{ d: todayStr(), br: bankrollNow(), u: S.plan.unit }]);
      S.bankroll = bankrollNow(); S.planEdit = false; toast('Piano salvato'); break;
    }
    case 'unitNow': recalcUnit(true); toast('Unità ricalcolata: ' + eur(S.plan.unit)); break;
    case 'bkNew': S.bkTab = 'registro'; S.bkForm = true; S.bkEdit = null; S.bkDraft = null; S.bkImport = null; window.scrollTo(0, 0); break;
    case 'bkClose': S.bkForm = false; S.bkEdit = null; S.bkDraft = null; S.bkImport = null; break;
    case 'bkPasteOpen': S.bkPaste = true; break;
    case 'bkPasteNo': S.bkPaste = false; break;
    case 'bkPasteGo': {
      const tx = (document.getElementById('bkPasteTxt') || {}).value || '';
      if (!tx.trim()) { toast('Incolla prima il testo'); return; }
      S.bkPaste = false; slipToBank(tx, 'testo'); window.scrollTo(0, 0); break;
    }
    case 'bkShot': {
      const f = el.files && el.files[0]; if (!f) return;
      ocrSlip(f).then(tx => { slipToBank(tx, 'foto'); render(); window.scrollTo(0, 0); })
        .catch(() => { S.bkOcr = null; toast('Non riesco a leggere lo screenshot (serve la connessione la prima volta)'); render(); });
      return;
    }
    case 'bkEdit': S.bkTab = 'registro'; S.bkForm = true; S.bkEdit = +el.dataset.i; S.bkDraft = null; window.scrollTo(0, 0); break;
    case 'bkField': { if (S.bkDraft) S.bkDraft[el.dataset.k] = el.value; break; }
    case 'bkSpot': if (S.bkDraft) { S.bkDraft.spot = v; S.bkDraft.stake = spotStake(v); } break;
    case 'bkSave': {
      const f = S.bkDraft; if (!f) return;
      const odds = num(f.odds), stake = num(f.stake);
      if (!(odds > 1)) { toast('Inserisci una quota valida'); return; }
      if (!(stake > 0)) { toast('Inserisci la puntata'); return; }
      const line = f.line === '' ? null : num(f.line);
      const fields = { day: f.day || todayStr(), sport: f.sport, league: f.league.trim(), game: f.game.trim(), player: f.player.trim(), market: f.market.trim(),
        line, side: f.side, odds, stake, book: f.book.trim(), reason: f.reason.trim(), spot: f.spot };
      const lbl = f.legs && f.legs.length ? `Multipla (${f.legs.length})` : [fields.player || fields.game, { over: 'Over', under: 'Under', si: 'Sì', no: 'No' }[fields.side] || '', line ?? '', fields.market].filter(x => x !== '').join(' ');
      if (S.bkEdit != null && S.bets[S.bkEdit]) {
        const b = S.bets[S.bkEdit];
        if (b.type === 'manual') Object.assign(b, fields, { label: lbl, ctx: [fields.league, fields.game].filter(Boolean).join(' · ') });
        else Object.assign(b, { day: fields.day, odds, stake, book: fields.book, reason: fields.reason, spot: fields.spot, league: fields.league || b.league });
        if (b.status !== 'pending') setOutcome(b, b.status, b.cash);
        toast('Giocata aggiornata');
      } else {
        const ts = new Date().toISOString();
        const nb = { type: 'manual', id: 'man|' + ts, ts, status: 'pending', label: lbl, ctx: [fields.league, fields.game].filter(Boolean).join(' · '), ...fields };
        if (f.legs && f.legs.length) nb.legs_txt = f.legs;
        S.bets.push(nb);
        if (f.st && f.st !== 'pending') {
          const c = num(f.cash);
          if (f.st === 'cashout' && !(c >= 0)) { toast("Inserisci l'importo incassato"); S.bets.pop(); return; }
          setOutcome(nb, f.st, c);
        }
        toast('Giocata registrata');
      }
      if (fields.book) S.lastBook = fields.book;
      S.bkForm = false; S.bkEdit = null; S.bkDraft = null; S.bkImport = null; break;
    }
    case 'bkOpen': S.bkOpen = +el.dataset.i; break;
    case 'bkCash': S.bkCash = +el.dataset.i; break;
    case 'bkCashNo': S.bkCash = null; break;
    case 'bkCashAmt': S.bkCashVal = num(el.value); return;
    case 'bkCashOk': {
      const inp = document.querySelector('[data-act=bkCashAmt]');
      const x = num(inp ? inp.value : S.bkCashVal);
      if (x === null || x < 0) { toast("Inserisci l'importo incassato"); return; }
      setOutcome(S.bets[+el.dataset.i], 'cashout', x); S.bkCash = null; S.bkOpen = null; break;
    }
    case 'slipSpot': { const it = S.slip[+el.dataset.i]; if (it) { it.spot = v; it.stake = null; } break; }
    case 'delBet': S.bkDel = +el.dataset.i; S.bkCash = null; break;
    case 'delBetNo': S.bkDel = null; break;
    case 'delBetOk': { const i = +el.dataset.i; if (S.bkDel === i && S.bets[i]) { S.bets.splice(i, 1); toast('Giocata eliminata'); } S.bkDel = null; S.bkOpen = null; break; }
    case 'period': S.roiPeriod = v; break;
    case 'export': {
      const blob = new Blob([JSON.stringify({ bets: S.bets, bankroll: S.bankroll, manual: S.manual, favs: S.favs, plan: S.plan }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'valore-backup.json'; a.click();
      return;
    }
    case 'import': {
      const f = el.files && el.files[0]; if (!f) return;
      f.text().then(t => {
        try {
          const d = JSON.parse(t);
          const ids = new Set(S.bets.map(b => b.id + b.ts));
          for (const b of d.bets || []) if (!ids.has(b.id + b.ts)) S.bets.push(b);
          if (d.bankroll) S.bankroll = d.bankroll;
          if (d.plan && !planOn()) S.plan = d.plan;
          for (const f of d.favs || []) if (!S.favs.some(x => x.key === f.key)) S.favs.push(f);
          save(); toast('Backup importato'); render();
        } catch (e) { toast('File non valido'); }
      });
      return;
    }
    default: return;
  }
  save();
  // dopo una modifica in un campo il rendering e' ritardato: cosi' un tocco su un pulsante
  // (che fa perdere il fuoco al campo) arriva comunque al pulsante giusto
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) { clearTimeout(handle._r); handle._r = setTimeout(render, 180); }
  else { clearTimeout(handle._r); render(); }
}

load();
