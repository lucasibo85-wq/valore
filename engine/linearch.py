"""Archivio delle linee vere dei bookmaker (prop dei giocatori) con la proiezione del modello di quel momento.

Per ogni partita si tiene l'ULTIMA fotografia prima del via: linea, quota Over, quota Under, probabilita' "giusta"
del mercato (senza margine) e proiezione del modello (media e dispersione). Quando arriva il tabellino si confronta
con quello che e' successo: e' l'unico controllo che dice davvero se le probabilita' e l'EV dell'app valgono qualcosa,
perche' usa le linee vere e non una linea stimata. Tenuto 75 giorni."""
import datetime as dt
from collections import defaultdict

from . import models, props, store

SPORTS = ("nba", "eul", "nfl", "mlb", "soccer")
BUCKETS = [(0.0, 0.35), (0.35, 0.45), (0.45, 0.55), (0.55, 0.65), (0.65, 0.75), (0.75, 1.01)]


def _markets(sp):
    if sp in ("nba", "eul"):
        mk = dict(models.NBA_MARKETS)
        mk.update({"q1p": ["q1p"], "q1r": ["q1r"], "q1a": ["q1a"]})
        return mk
    if sp == "soccer":
        return models.SOC_MARKETS
    return props.SPORTS.get(sp, {}).get("markets", {})


def snapshot(app, now):
    arch = store.read_json("lines_arch.json", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    for sp in SPORTS:
        A = app.get(sp) or {}
        t_of = {g["id"]: g.get("t", "") for g in A.get("games" if sp != "soccer" else "matches", [])}
        for p in A.get("players", []):
            t = t_of.get(p.get("g"), "")
            if not t or t[:16] <= t_now or not p.get("odds"):
                continue  # gia' iniziata: resta l'ultima fotografia prima del via
            rows = {}
            for m, row in p["odds"].items():
                if not row or not row[1] or m not in (p.get("mk") or {}):
                    continue
                mu, r = p["mk"][m]
                rows[m] = [row[0], row[1], row[2] if len(row) > 2 else None, row[4] if len(row) > 4 else None, mu, r]
            if rows:
                g = arch.setdefault(p["g"], {"s": sp, "t": t[:16], "p": {}})
                g["t"] = t[:16]
                g["p"][str(p["id"])] = rows
    old = (now - dt.timedelta(days=75)).strftime("%Y-%m-%d")
    arch = {k: v for k, v in arch.items() if v.get("t", "") >= old}
    store.write_json("lines_arch.json", arch, compact=True)
    return arch


def evaluate(arch, logs_by_sport, min_ev=0.05):
    """Sulle partite gia' giocate: probabilita' del modello alle linee vere contro i risultati, e le giocate che l'app
    avrebbe segnalato (valore >= min_ev con la stima prudente 50/50 modello-mercato) con il loro rendimento."""
    rows_by = {}
    for sp, logs in logs_by_sport.items():
        for r in logs:
            rows_by[(sp, str(r["gid"]), str(r["pid"]))] = r
    games_done = defaultdict(set)
    for (sp, gid, _pid) in rows_by:
        games_done[sp].add(gid)
    out = {}
    for sp in SPORTS:
        mk = _markets(sp)
        test, picks = [], []
        for gid, g in arch.items():
            if g.get("s") != sp or gid not in games_done[sp]:
                continue
            for pid, ms in g.get("p", {}).items():
                r = rows_by.get((sp, gid, pid))
                if r is None:
                    continue  # non ha giocato: scommessa annullata
                for m, (line, over, under, fair, mu, rr) in ms.items():
                    comps = mk.get(m)
                    if not comps or any(c not in r or r[c] in (None, "") for c in comps):
                        continue
                    v = models.market_value(r, comps, m)
                    L = float(line)
                    if m in models.BERNOULLI or m in ("dd", "tdd"):
                        p = 1 - 2.718281828 ** (-float(mu))
                    else:
                        p = models.prob_over(L, float(mu), rr)
                    if float(L).is_integer() and v == L:
                        continue  # rimborso
                    y = 1 if v > L else 0
                    test.append((p, y))
                    imp = fair if fair else (1 / over) / 1.05
                    pb = 0.5 * p + 0.5 * imp
                    e = pb * over - 1
                    if e >= min_ev and over <= 3.5:
                        picks.append((over, y, pb))
        if not test:
            continue
        b = []
        for lo, hi in BUCKETS:
            sel = [x for x in test if lo <= x[0] < hi]
            if sel:
                b.append([len(sel), round(sum(x[0] for x in sel) / len(sel), 3), round(sum(x[1] for x in sel) / len(sel), 3)])
        res = {"n": len(test), "p": round(sum(x[0] for x in test) / len(test), 3), "y": round(sum(x[1] for x in test) / len(test), 3), "b": b}
        if picks:
            res["picks"] = {"n": len(picks), "w": sum(x[1] for x in picks), "exp": round(sum(x[2] for x in picks), 1),
                            "roi": round(sum((x[0] - 1) if x[1] else -1 for x in picks) / len(picks), 3)}
        out[sp] = res
    return out
