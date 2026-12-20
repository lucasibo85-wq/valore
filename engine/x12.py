"""Calcio 1X2: quanto pesa il modello rispetto al mercato.

Ogni giro si "fotografa" ogni partita di campionato in arrivo: probabilita' 1/X/2 del modello e probabilita' giuste
del mercato (Pinnacle o mediana senza margine; con le sole quote ESPN, le tre quote normalizzate). Resta l'ultima
fotografia prima del via (quote di chiusura). A partita finita si confronta con il risultato e si sceglie il peso w
che spiega meglio i risultati: p = w * modello + (1 - w) * mercato (log-verosimiglianza a tre esiti).
Il peso si usa (app e Telegram, chiave "s1x2") solo da MIN_N partite in su; prima l'app usa 0.5 con un tetto all'EV.
Partite tra campionati diversi (stime grezze) escluse.
"""
import datetime as dt
import math

from . import store

MIN_N = 300
W_GRID = [i / 20 for i in range(21)]
FILE = "x12_arch.json"


def fair(odds):
    """[p1, px, p2] giuste dalla riga quote dell'app: f1/fx/f2 se ci sono, altrimenti le tre quote senza margine."""
    if not odds or len(odds) < 3 or not all(odds[:3]):
        return None
    if len(odds) > 6 and all(odds[4:7]):
        s = sum(float(x) for x in odds[4:7])
        return [round(float(x) / s, 4) for x in odds[4:7]]
    inv = [1 / float(x) for x in odds[:3]]
    s = sum(inv)
    return [round(x / s, 4) for x in inv]


def snapshot(app, now):
    arch = store.read_json(FILE, {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    for m in (app.get("soccer") or {}).get("matches", []):
        if m.get("t", "")[:16] <= t_now or m.get("p1") is None or m.get("unrel") or m.get("xl"):
            continue
        f = fair(m.get("odds"))
        if not f:
            continue
        arch[m["id"]] = {"t": m["t"][:16], "lg": m.get("lg", ""), "pm": [m["p1"], m["px"], m["p2"]], "pf": f}
    old = (now - dt.timedelta(days=400)).strftime("%Y-%m-%d")
    arch = {k: v for k, v in arch.items() if v.get("t", "") >= old}
    store.write_json(FILE, arch, compact=True)
    return arch


def rows(arch, matches):
    res = {m["gid"]: m for m in matches if m.get("hs") not in (None, "") and m.get("as") not in (None, "")}
    out = []
    for gid, v in arch.items():
        r = res.get(gid)
        if not r:
            continue
        h, a = float(r["hs"]), float(r["as"])
        out.append((v["pm"], v["pf"], 0 if h > a else 1 if h == a else 2))
    return out


def fit(rws):
    """{w, n, ll_mod, ll_mkt, ll_w}: peso migliore e log-loss medio (solo modello, solo mercato, miscela)."""
    if not rws:
        return None

    def ll(w):
        s = 0.0
        for pm, pf, y in rws:
            s += math.log(max(1e-4, w * float(pm[y]) + (1 - w) * float(pf[y])))
        return -s / len(rws)
    best = min(W_GRID, key=ll)
    return {"w": best, "n": len(rws), "ll_mod": round(ll(1.0), 4), "ll_mkt": round(ll(0.0), 4), "ll_w": round(ll(best), 4)}


def update(app, state, now, matches, log=print):
    arch = snapshot(app, now)
    f = fit(rows(arch, matches))
    if not f:
        return
    app.setdefault("bt", {})["x12"] = f
    if f["n"] >= MIN_N:
        state.setdefault("mkt_w", {})["s1x2"] = f["w"]
        app.setdefault("mw", {})["s1x2"] = f["w"]
    log("Calcio 1X2: %d partite chiuse, peso del modello %.2f%s (log-loss modello %.3f, mercato %.3f, miscela %.3f)" % (
        f["n"], f["w"], "" if f["n"] >= MIN_N else " (non ancora usato, servono %d)" % MIN_N, f["ll_mod"], f["ll_mkt"], f["ll_w"]))
