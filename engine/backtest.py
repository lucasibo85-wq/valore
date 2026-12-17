"""Controllo sulle ultime settimane gia' giocate (NFL): il modello rifatto "come se fosse quel giorno", usando solo le
partite precedenti, e confrontato con quello che e' successo davvero.

Linea di riferimento: la MEDIANA del giocatore nelle 8 partite precedenti, a .5 (i bookmaker fissano la linea vicino
al valore che il giocatore supera in meta' delle partite, non alla media, che per le yard e' piu' alta). Per ogni fascia di probabilita' prevista (es. 55-65%) si guarda quante volte l'Over e' uscito davvero:
se il modello e' tarato bene, le giocate al 60% escono circa il 60% delle volte. Si confrontano il metodo vecchio
(partenza dalla media del ruolo) e quello nuovo (partenza dalla media recente del giocatore)."""
import datetime as dt
import math
from collections import defaultdict

from . import models

MK = {"rec_yds": ["rec_yds"], "rush_yds": ["rush_yds"], "rec": ["rec"], "pass_yds": ["pass_yds"]}
MIN_AVG = {"rec_yds": 15, "rush_yds": 15, "rec": 1.5, "pass_yds": 120}
BUCKETS = [(0.0, 0.35), (0.35, 0.45), (0.45, 0.55), (0.55, 0.65), (0.65, 1.01)]


def nfl(logs, today, days=21, half_life=6, prior_exposure=2.0):
    cut = (today - dt.timedelta(days=days)).isoformat()
    train = [r for r in logs if r["date"] < cut]
    if len(train) < 500:
        return None
    priors = models.league_priors("nfl", train, MK, (today - dt.timedelta(days=400)).isoformat())
    opp_f, _ = models.opponent_factors(train, MK, (today - dt.timedelta(days=400)).isoformat(), 8)
    byp = defaultdict(list)
    for r in sorted(logs, key=lambda r: r["date"], reverse=True):
        byp[str(r["pid"])].append(r)
    res = {}
    for name, own in (("vecchio", False), ("nuovo", True)):
        rows = []
        for r in logs:
            if r["date"] < cut or str(r["pid"]).endswith("p"):
                continue
            hist = [g for g in byp[str(r["pid"])] if g["date"] < r["date"]]
            if len(hist) < 6:
                continue
            fac = {m: opp_f.get(r["opp"], {}).get(m, 1.0) for m in MK}
            proj = models.project(hist, "nfl", MK, priors, 1.0, 0.0, fac, half_life, prior_exposure, own_prior=own)
            for m, comps in MK.items():
                prev = sorted(models.market_value(g, comps, m) for g in hist[:8])
                avg = sum(prev) / len(prev)
                if avg < MIN_AVG[m]:
                    continue
                med = (prev[(len(prev) - 1) // 2] + prev[len(prev) // 2]) / 2
                line = math.floor(med) + 0.5
                mu, rr = proj[m]
                p = models.prob_over(line, mu, rr)
                rows.append((p, 1 if models.market_value(r, comps, m) > line else 0, mu, models.market_value(r, comps, m)))
        if not rows:
            continue
        b = []
        for lo, hi in BUCKETS:
            sel = [x for x in rows if lo <= x[0] < hi]
            if sel:
                b.append([round((lo + min(hi, 1)) / 2, 2), len(sel), round(sum(x[0] for x in sel) / len(sel), 3),
                          round(sum(x[1] for x in sel) / len(sel), 3)])
        n = len(rows)
        res[name] = {"n": n, "p": round(sum(x[0] for x in rows) / n, 3), "y": round(sum(x[1] for x in rows) / n, 3),
                     "over55": round(sum(1 for x in rows if x[0] >= 0.55) / n, 3),
                     "under45": round(sum(1 for x in rows if x[0] <= 0.45) / n, 3),
                     "bias": round(sum(x[3] for x in rows) / max(1e-9, sum(x[2] for x in rows)) - 1, 3),
                     "brier": round(sum((x[0] - x[1]) ** 2 for x in rows) / n, 4), "b": b}
    return {"giorni": days, "dal": cut, **res} if res else None


# ------------------------------------------------------------ basket (NBA / Eurolega)
BK_MK = {"pts": ["pts"], "reb": ["reb"], "ast": ["ast"], "fg3m": ["fg3m"]}
BK_MIN_AVG = {"pts": 5, "reb": 2, "ast": 1.5, "fg3m": 0.8}
# "recente" (piu' peso alle ultime partite) e DvP (squadra / ruolo) provati a dicembre 2026: nessun miglioramento
BK_VARIANTS = (("vecchio", False, 12), ("nuovo", True, 12))


def _pg(pos):
    """Ruolo come nel DvP dell'app (run.pos_group): G, F, C."""
    p = str(pos or "").upper()
    if not p:
        return ""
    if p.startswith("C"):
        return "C"
    if p.startswith("G") or p in ("PG", "SG"):
        return "G"
    return "F"


def basket(logs, today, sport="nba", days=14, prior_minutes=60):
    """Come nfl(), ma per il basket: minuti attesi = media pesata delle ultime 10 (come l'app prima della
    ridistribuzione). Diviso tra titolari (>= 28 minuti attesi) e giocatori di contorno, dove il difetto della
    partenza dalla media del ruolo pesa di piu'. "recente" = metodo nuovo con piu' peso alle ultime partite."""
    cut = (today - dt.timedelta(days=days)).isoformat()
    train = [r for r in logs if r["date"] < cut]
    if len(train) < 3000:
        return None
    priors = models.league_priors("nba", train, BK_MK, (today - dt.timedelta(days=380)).isoformat())
    # DvP calcolato solo con le partite PRIMA del periodo di prova (stessa finestra e stessa formula dell'app)
    since_d = (today - dt.timedelta(days=days + 150)).isoformat()
    opp_sq, _ = models.opponent_factors(train, BK_MK, since_d, k=15)
    by_pos = defaultdict(list)
    for r in train:
        if r["date"] >= since_d:
            by_pos[_pg(r.get("pos"))].append(r)
    opp_ru = {pg: models.opponent_factors(rows_, BK_MK, since_d, k=15)[0] for pg, rows_ in by_pos.items() if len(rows_) > 500}
    byp = defaultdict(list)
    for r in sorted(logs, key=lambda r: r["date"], reverse=True):
        byp[str(r["pid"])].append(r)
    tests = []
    for r in logs:
        if r["date"] < cut:
            continue
        hist = [g for g in byp[str(r["pid"])] if g["date"] < r["date"]][:40]
        if len(hist) < 10:
            continue
        mins = [float(g["min"]) for g in hist[:10]]
        ws = models.decay_weights(len(mins), 4)
        exp = models.wmean(mins, ws)
        if exp < 15:
            continue
        var_min = min(36.0, models.wmean([(m_ - exp) ** 2 for m_ in mins], ws))
        tests.append((r, hist, exp, var_min))
    res = {}
    # minuti attesi (media pesata delle ultime 10) contro minuti giocati, solo per chi ha giocato
    mn = {}
    for grp, f_ in (("titolari", lambda e: e >= 28), ("stelle", lambda e: e >= 32), ("contorno", lambda e: e < 28)):
        sel = [(e, float(r["min"])) for r, _, e, _ in tests if f_(e) and float(r["min"]) > 0]
        if sel:
            se, sr = sum(x[0] for x in sel), sum(x[1] for x in sel)
            mn[grp] = {"n": len(sel), "exp": round(se / len(sel), 1), "real": round(sr / len(sel), 1),
                       "bias": round(sr / se - 1, 3), "mae": round(sum(abs(x[1] - x[0]) for x in sel) / len(sel), 1)}
    if mn:
        res["minuti"] = mn
    variants = list(BK_VARIANTS)
    for name, own, hl in variants:
        rows = []
        for r, hist, exp, var_min in tests:
            if name == "dvp_sq":
                fac = opp_sq.get(r["opp"], {})
            elif name == "dvp_ruolo":
                fac = opp_ru.get(_pg(hist[0].get("pos")), {}).get(r["opp"], {})
            else:
                fac = {}
            proj = models.project(hist, "nba", BK_MK, priors, exp, var_min, fac, hl, prior_minutes, own_prior=own)
            for m, comps in BK_MK.items():
                prev = sorted(models.market_value(g, comps, m) for g in hist[:10])
                if sum(prev) / len(prev) < BK_MIN_AVG[m]:
                    continue
                med = (prev[(len(prev) - 1) // 2] + prev[len(prev) // 2]) / 2
                line = math.floor(med) + 0.5
                mu, rr = proj[m]
                v = models.market_value(r, comps, m)
                rows.append((models.prob_over(line, mu, rr), 1 if v > line else 0, mu, v, exp >= 28))
        if not rows:
            continue
        out = {}
        for grp, sel_ in (("tutti", rows), ("titolari", [x for x in rows if x[4]]), ("contorno", [x for x in rows if not x[4]])):
            n = len(sel_)
            if not n:
                continue
            b = []
            for lo, hi in BUCKETS:
                s = [x for x in sel_ if lo <= x[0] < hi]
                if s:
                    b.append([round((lo + min(hi, 1)) / 2, 2), len(s), round(sum(x[0] for x in s) / len(s), 3),
                              round(sum(x[1] for x in s) / len(s), 3)])
            hi_ = [x for x in sel_ if x[0] >= 0.55]
            out[grp] = {"n": n, "p": round(sum(x[0] for x in sel_) / n, 3), "y": round(sum(x[1] for x in sel_) / n, 3),
                        "over55": round(len(hi_) / n, 3),
                        "y55": round(sum(x[1] for x in hi_) / len(hi_), 3) if hi_ else None,
                        "p55": round(sum(x[0] for x in hi_) / len(hi_), 3) if hi_ else None,
                        "bias": round(sum(x[3] for x in sel_) / max(1e-9, sum(x[2] for x in sel_)) - 1, 3),
                        "brier": round(sum((x[0] - x[1]) ** 2 for x in sel_) / n, 4), "b": b,
                        "mae": round(sum(abs(x[3] - x[2]) for x in sel_) / n, 3)}
        res[name] = out
    return {"giorni": days, "dal": cut, **res} if res else None
