"""Assenze NBA / Eurolega: a chi vanno i minuti, i tiri e gli assist di chi manca.

Metodo attuale ("vecchio"): i minuti liberi vanno ai compagni in base allo spazio che hanno (fino a 40), senza guardare
il ruolo; la produzione si riallinea poi al totale di squadra in proporzione (correzione di squadra).
Metodo nuovo:
  1. minuti per RUOLO: i minuti di una guardia assente vanno soprattutto alle guardie, poi alle ali, poco ai centri;
  2. storico "senza di lui": nelle partite recenti in cui l'assente mancava (e c'erano tutti gli altri titolari, e la
     partita non e' finita con le riserve: scarto sotto i 20 punti) si guarda chi ha preso davvero minuti e palloni.
     Si mescola con la regola del ruolo con peso n / (n + 3), n = partite trovate;
  3. tiri e assist a parte: la produzione dell'assente che i minuti in piu' non coprono va ai compagni in base a quanto
     usano gia' la palla (punti / assist / triple / rimbalzi al minuto x minuti), corretta con lo storico.
Si considerano solo le assenze "fresche" (ha giocato una delle ultime 3 partite della squadra): quelle lunghe sono gia'
dentro le medie recenti dei compagni.
backtest(): prova su tutte le partite passate con un titolare Out, metodo vecchio contro nuovo (e nuovo + difesa per
ruolo, solo come prova). Il nuovo si usa nelle proiezioni solo se attivato (config "assenze_v2": true).
"""
import datetime as dt
from collections import defaultdict

BASE = ("pts", "reb", "ast", "fg3m")
AFF = {("G", "G"): 1.0, ("F", "F"): 1.0, ("C", "C"): 1.0, ("G", "F"): 0.45, ("F", "G"): 0.45,
       ("F", "C"): 0.45, ("C", "F"): 0.45, ("G", "C"): 0.12, ("C", "G"): 0.12}
HIST_K = 3.0
MAX_MIN = 42.0


def pg(pos):
    p = str(pos or "").upper()
    if not p:
        return "F"
    if p.startswith("C"):
        return "C"
    if p.startswith("G") or p in ("PG", "SG"):
        return "G"
    return "F"


def rates(games, n=12):
    """Produzione al minuto nelle ultime n partite."""
    g = games[:n]
    mn = sum(float(r["min"]) for r in g)
    return {b: (sum(float(r[b]) for r in g) / mn if mn > 0 else 0.0) for b in BASE}


# ------------------------------------------------------------------ indice di squadra
class TeamIndex:
    """Righe dei tabellini per squadra e partita, per lo storico "senza di lui"."""

    def __init__(self, logs):
        self.rows = defaultdict(dict)  # (team, gid) -> {pid: riga}
        self.games = defaultdict(list)  # team -> [(data, gid)] ordinate
        self.pts = defaultdict(float)  # (team, gid) -> punti fatti
        seen = set()
        for r in logs:
            k = (str(r["team"]), r["gid"])
            self.rows[k][str(r["pid"])] = r
            self.pts[k] += float(r["pts"])
            if k not in seen:
                seen.add(k)
                self.games[str(r["team"])].append((r["date"], r["gid"], str(r["opp"])))
        for t in self.games:
            self.games[t].sort()

    def before(self, team, date, days=150):
        lo = (dt.date.fromisoformat(date) - dt.timedelta(days=days)).isoformat()
        return [(d, g, o) for d, g, o in self.games.get(str(team), []) if lo <= d < date]

    def margin(self, team, gid, opp):
        return self.pts.get((str(team), gid), 0.0) - self.pts.get((str(opp), gid), 0.0)


def starters_of(idx, team, date, n=10):
    """Titolari abituali: partiti titolari in almeno il 60% delle partite giocate tra le ultime n della squadra."""
    gl = idx.before(team, date)[-n:]
    cnt, st = defaultdict(int), defaultdict(int)
    for d, g, o in gl:
        for pid, r in idx.rows[(str(team), g)].items():
            if float(r["min"]) > 0:
                cnt[pid] += 1
                st[pid] += int(float(r.get("starter") or 0))
    return {pid for pid in cnt if cnt[pid] >= 3 and st[pid] / cnt[pid] >= 0.6}


def history(idx, team, date, absent, others_core, cand_ids):
    """Storico "senza di lui": partite (ultimi 150 giorni) in cui `absent` mancava ma era in squadra (ha giocato entro
    10 giorni prima o dopo), c'erano tutti gli altri titolari `others_core`, scarto finale sotto i 20.
    Ritorna (n partite, {pid: (minuti in piu' medi, {stat: rapporto produzione al minuto})})."""
    gl = idx.before(team, date)
    played = [d for d, g, o in gl if absent in idx.rows[(str(team), g)] and float(idx.rows[(str(team), g)][absent]["min"]) > 0]
    if not played:
        return 0, {}
    pdates = [dt.date.fromisoformat(d) for d in played]
    with_, without = [], []
    for d, g, o in gl:
        rows = idx.rows[(str(team), g)]
        here = absent in rows and float(rows[absent]["min"]) > 0
        if here:
            with_.append(g)
            continue
        dd = dt.date.fromisoformat(d)
        if not any(abs((dd - p).days) <= 10 for p in pdates):
            continue  # non era in squadra (o fermo da tanto)
        if any(c not in rows or float(rows[c]["min"]) <= 0 for c in others_core):
            continue  # mancavano anche altri titolari
        if abs(idx.margin(team, g, o)) >= 20:
            continue  # finita con le riserve in campo
        without.append(g)
    if not without or len(with_) < 3:
        return len(without), {}
    with_ = with_[-15:]
    out = {}
    for pid in cand_ids:
        w_rows = [idx.rows[(str(team), g)][pid] for g in with_ if pid in idx.rows[(str(team), g)]]
        o_rows = [idx.rows[(str(team), g)][pid] for g in without if pid in idx.rows[(str(team), g)] and float(idx.rows[(str(team), g)][pid]["min"]) > 0]
        if len(w_rows) < 3 or not o_rows:
            continue
        mw = sum(float(r["min"]) for r in w_rows) / len(w_rows)
        mo = sum(float(r["min"]) for r in o_rows) / len(o_rows)
        tw = sum(float(r["min"]) for r in w_rows)
        to = sum(float(r["min"]) for r in o_rows)
        ratio = {}
        for b in BASE:
            rw = sum(float(r[b]) for r in w_rows) / tw if tw > 0 else 0
            ro = sum(float(r[b]) for r in o_rows) / to if to > 0 else 0
            ratio[b] = max(0.7, min(1.5, (ro + 0.02) / (rw + 0.02))) if rw > 0 else 1.0
        out[pid] = (mo - mw, ratio)
    return len(without), out


# ------------------------------------------------------------------ distribuzione
def old_minutes(cands, team_min):
    """Metodo attuale: minuti liberi in base allo spazio (40 - minuti), senza ruolo."""
    tot = sum(c["exp"] * c["av"] for c in cands)
    add = {c["pid"]: 0.0 for c in cands}
    if tot < team_min - 4:
        free = team_min - tot
        room = {c["pid"]: max(0.0, 40 - c["exp"]) * (1 if c["exp"] >= 15 else 0.5) for c in cands}
        rs = sum(room.values()) or 1.0
        for c in cands:
            add[c["pid"]] = min(room[c["pid"]], free * room[c["pid"]] / rs)
    elif tot > team_min + 10:
        k_ = (team_min + 5) / tot
        for c in cands:
            add[c["pid"]] = c["exp"] * (k_ - 1)
    return add


def plan(cands, absents, team_min, idx=None, team=None, date=None):
    """Metodo nuovo. cands: [{pid, pg, exp, av, rate}], absents: [{pid, pg, exp (minuti persi), rate}] (assenze fresche).
    Ritorna (minuti in piu' per pid, {pid: {stat: produzione in piu'}}, note)."""
    add = old_minutes(cands, team_min)
    free = sum(add.values())
    if free <= 0 or not absents:
        return add, {}, None
    lost = sum(a["exp"] for a in absents) or 1.0
    share = defaultdict(float)
    for a in absents:
        share[a["pg"]] += a["exp"] / lost
    # 1) regola del ruolo
    room = {c["pid"]: max(0.0, MAX_MIN - c["exp"]) * (1 if c["exp"] >= 15 else 0.5) for c in cands}
    wr = {c["pid"]: room[c["pid"]] * sum(s * AFF[(c["pg"], r)] for r, s in share.items()) for c in cands}
    sw = sum(wr.values()) or 1.0
    role = {pid: free * w / sw for pid, w in wr.items()}
    # 2) storico "senza di lui", per ogni assente fresco
    hist_add, ratio, hn = defaultdict(float), {}, 0
    a_w = 0.0
    if idx is not None:
        core = starters_of(idx, team, date)
        ids = [c["pid"] for c in cands]
        for a in absents:
            n, h = history(idx, team, date, a["pid"], core - {a["pid"]} - {x["pid"] for x in absents}, ids)
            if not h:
                continue
            k = n / (n + HIST_K)
            a_w += k * a["exp"] / lost
            hn = max(hn, n)
            for pid, (dm, rt) in h.items():
                hist_add[pid] += dm * k
                for b, x in rt.items():
                    ratio.setdefault(pid, {}).setdefault(b, 1.0)
                    ratio[pid][b] *= x ** k
    # miscela: storico (gia' pesato per n) + ruolo per la parte restante; poi stesso totale di minuti liberi
    mix = {}
    for c in cands:
        pid = c["pid"]
        mix[pid] = max(-0.3 * c["exp"], hist_add.get(pid, 0.0) + (1 - a_w) * role[pid])
        mix[pid] = min(mix[pid], MAX_MIN - c["exp"])
    # stesso totale dei minuti liberi, senza superare MAX_MIN (cio' che avanza va agli altri, in proporzione)
    cap = {c["pid"]: MAX_MIN - c["exp"] for c in cands}
    for _ in range(6):
        neg = sum(v for v in mix.values() if v < 0)
        open_ = {p: v for p, v in mix.items() if v > 0 and v < cap[p] - 1e-9}
        fixed = sum(v for p, v in mix.items() if v > 0 and p not in open_)
        po = sum(open_.values())
        if po <= 0:
            break
        kk = (free - neg - fixed) / po
        for p in open_:
            mix[p] = min(cap[p], mix[p] * kk)
        if abs(sum(mix.values()) - free) < 1e-6:
            break
    # 3) tiri / assist / rimbalzi: la produzione persa che i minuti in piu' non coprono, a chi usa gia' la palla
    bonus = defaultdict(dict)
    for b in BASE:
        lost_b = sum(a["rate"].get(b, 0.0) * a["exp"] for a in absents)
        covered = sum(c["rate"].get(b, 0.0) * mix[c["pid"]] for c in cands)
        left = max(0.0, lost_b - covered) * 0.8  # una parte si perde (ritmo, efficienza)
        if left <= 0:
            continue
        use = {c["pid"]: c["rate"].get(b, 0.0) * (c["exp"] + mix[c["pid"]]) * c["av"] * ratio.get(c["pid"], {}).get(b, 1.0) for c in cands}
        su = sum(use.values())
        if su <= 0:
            continue
        for pid, u in use.items():
            bonus[pid][b] = left * u / su
    note = ("storico senza di lui: %d partite" % hn) if hn else "regola del ruolo"
    return mix, bonus, note


# ------------------------------------------------------------------ prova sulle partite passate
def _dvp_role(logs_before, opp, role, b, league):
    """Fattore difesa per ruolo (solo prova): produzione al minuto concessa al ruolo / media della lega, ridotta."""
    rows = logs_before.get((opp, role), [])
    mn = sum(m for m, _ in rows)
    if mn <= 0 or not league.get((role, b)):
        return 1.0
    f = (sum(x[b] for _, x in rows) / mn) / league[(role, b)]
    w = mn / (mn + 3000.0)
    return 1 + w * (f - 1)


def backtest(logs, today, days=120, team_min=240):
    """Partite degli ultimi `days` giorni con almeno un titolare Out (assenza fresca): proiezione dei compagni rifatta
    con i dati di prima, metodo vecchio / nuovo / nuovo + difesa per ruolo, contro i minuti e i numeri veri."""
    idx = TeamIndex(logs)
    byp = defaultdict(list)
    for r in sorted(logs, key=lambda r: r["date"], reverse=True):
        byp[str(r["pid"])].append(r)
    cut = (today - dt.timedelta(days=days)).isoformat()
    err = {k: defaultdict(float) for k in ("vecchio", "nuovo", "nuovo_dvp", "vecchio_diversi", "nuovo_diversi", "nuovo_dvp_diversi")}
    n_rows, n_games, n_hist = 0, 0, 0
    # difesa per ruolo (prova C): produzione concessa per avversario e ruolo negli ultimi 60 giorni prima della partita
    # (approssimazione: finestra fissa per mese, per non ricalcolare ogni giorno)
    by_month = {}

    def dvp_tables(date):
        key = date[:7]
        if key in by_month:
            return by_month[key]
        lo = (dt.date.fromisoformat(key + "-01") - dt.timedelta(days=60)).isoformat()
        hi = key + "-01"
        agg = defaultdict(list)
        lg = defaultdict(lambda: [0.0, 0.0])
        for r in logs:
            if lo <= r["date"] < hi and float(r["min"]) > 0:
                role = pg(r.get("pos"))
                x = {b: float(r[b]) for b in BASE}
                agg[(str(r["opp"]), role)].append((float(r["min"]), x))
                for b in BASE:
                    lg[(role, b)][0] += x[b]
                    lg[(role, b)][1] += float(r["min"])
        league = {k: (v[0] / v[1] if v[1] > 0 else 0) for k, v in lg.items()}
        by_month[key] = (agg, league)
        return by_month[key]

    for team, gl in idx.games.items():
        for i, (date, gid, opp) in enumerate(gl):
            if date < cut or i < 10:
                continue
            rows = idx.rows[(team, gid)]
            prev3 = [g for _, g, _ in gl[max(0, i - 3):i]]
            core = starters_of(idx, team, date)
            # titolari assenti "freschi": titolari abituali, non in campo oggi, in campo in una delle ultime 3
            absent_ids = [p for p in core if (p not in rows or float(rows[p]["min"]) <= 0)
                          and any(p in idx.rows[(team, g)] and float(idx.rows[(team, g)][p]["min"]) > 0 for g in prev3)]
            if not absent_ids:
                continue
            if abs(idx.margin(team, gid, opp)) >= 25:
                continue
            cands, absents = [], []
            for pid, r in rows.items():
                if float(r["min"]) <= 0:
                    continue
                hist = [g for g in byp[pid] if g["date"] < date][:12]
                if len(hist) < 5:
                    continue
                exp = sum(float(g["min"]) for g in hist[:10]) / len(hist[:10])
                cands.append({"pid": pid, "pg": pg(r.get("pos")), "exp": exp, "av": 1.0, "rate": rates(hist), "real": r})
            for pid in absent_ids:
                hist = [g for g in byp[pid] if g["date"] < date][:12]
                if len(hist) < 5:
                    continue
                absents.append({"pid": pid, "pg": pg(hist[0].get("pos")), "exp": sum(float(g["min"]) for g in hist[:10]) / len(hist[:10]),
                                "rate": rates(hist)})
            if len(cands) < 6 or not absents:
                continue
            n_games += 1
            tw = idx.before(team, date)[-15:]
            team_avg = {b: sum(sum(float(x[b]) for x in idx.rows[(team, g)].values()) for _, g, _ in tw) / max(1, len(tw)) for b in BASE}
            old = old_minutes(cands, team_min)
            new, bonus, note = plan(cands, absents, team_min, idx, team, date)
            if note and note.startswith("storico"):
                n_hist += 1
            agg, league = dvp_tables(date)
            P = {}
            for name, mins, bon, dvp in (("vecchio", old, {}, False), ("nuovo", new, bonus, False), ("nuovo_dvp", new, bonus, True)):
                proj = {}
                for c in cands:
                    m_ = max(4.0, c["exp"] + mins.get(c["pid"], 0.0))
                    proj[c["pid"]] = {b: c["rate"][b] * m_ + bon.get(c["pid"], {}).get(b, 0.0) for b in BASE}
                    if dvp:
                        for b in BASE:
                            proj[c["pid"]][b] *= _dvp_role(agg, opp, c["pg"], b, league)
                    proj[c["pid"]]["min"] = m_
                # correzione di squadra come nelle proiezioni vere (proporzionale, limitata)
                for b in BASE:
                    s = sum(p[b] for p in proj.values())
                    if s > 0:
                        k = max(0.88, min(1.12, 1 + 0.6 * ((team_avg[b] * 0.97) / s - 1)))
                        for p in proj.values():
                            p[b] *= k
                P[name] = proj
            for c in cands:
                r = c["real"]
                if float(r["min"]) < 10:
                    continue
                n_rows += 1
                # "diversi": i compagni per cui i due metodi danno almeno 2 minuti di differenza (dove la scelta conta)
                diff = abs(P["nuovo"][c["pid"]]["min"] - P["vecchio"][c["pid"]]["min"]) >= 2
                for name, proj in P.items():
                    p = proj[c["pid"]]
                    for e in ([err[name]] + ([err[name + "_diversi"]] if diff else [])):
                        e["n"] += 1
                        e["min"] += abs(p["min"] - float(r["min"]))
                        for b in BASE:
                            e[b] += abs(p[b] - float(r[b]))
                        e["pra"] += abs(p["pts"] + p["reb"] + p["ast"] - float(r["pts"]) - float(r["reb"]) - float(r["ast"]))
    if not n_rows:
        return None
    res = {"partite": n_games, "giocatori": n_rows, "con_storico": n_hist, "giorni": days}
    for name, e in err.items():
        n = e["n"] or 1
        res[name] = {k: (round(v / n, 3) if k != "n" else int(v)) for k, v in e.items()}
    return res
