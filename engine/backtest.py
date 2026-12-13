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
