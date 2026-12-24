"""Mercati di squadra USA (NBA, NFL, Eurolega, NHL, MLB): quanto pesa il modello rispetto al mercato.

Come per l'1X2 del calcio: ogni giro si fotografa, per ogni partita in arrivo, ogni mercato di squadra che ha la quota
di entrambi i lati (vincente casa/ospite, handicap casa/ospite, over/under): probabilita' del modello, probabilita'
giusta del mercato (i due lati senza margine) e quota. Resta l'ultima fotografia prima del via (chiusura).
A partita finita si sceglie il peso w che spiega meglio i risultati: p = w * modello + (1 - w) * mercato.
Il peso diventa "misurato" da MIN_G partite in su: prima l'app non segna valore sulle squadre di quello sport
(modello in verifica); sotto il 15% le giocate restano solo come informazione (il modello non batte il mercato).
Per scegliere w si stima sulle partite piu' vecchie e si prova sulle piu' recenti (stesso metodo della correzione NBA).
"""
import datetime as dt
import math

from . import store, teamus

SPORTS = ("nba", "nfl", "eul", "nhl", "mlb")
MIN_G = 150
W_GRID = [i / 20 for i in range(21)]
FILE = "ustm_arch.json"


def partner(k):
    if k == "ml1":
        return "ml2"
    if k == "ml2":
        return "ml1"
    if ":" not in k:
        return None
    pre, L = k.split(":", 1)
    if pre in ("hsp", "asp"):
        return ("asp:" if pre == "hsp" else "hsp:") + ("%g" % -float(L))
    flip = {"o": "u", "u": "o", "ho": "hu", "hu": "ho", "ao": "au", "au": "ao"}
    return flip[pre] + ":" + L if pre in flip else None


def game_odds(g):
    out = {}
    o = g.get("odds") or {}
    if o.get("h") and o.get("a"):
        out["ml1"], out["ml2"] = o["h"], o["a"]
    out.update(g.get("eo") or {})
    return {k: float(v) for k, v in out.items() if v}


def snapshot(app, now):
    arch = store.read_json(FILE, {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    for sp in SPORTS:
        for g in (app.get(sp) or {}).get("games", []):
            if not g.get("mk") or g.get("t", "")[:16] <= t_now or g.get("unrel"):
                continue
            od = game_odds(g)
            rows = []
            for k, _grp, _lab, p in g["mk"]:
                q, k2 = od.get(k), partner(k)
                q2 = od.get(k2) if k2 else None
                if not q or not q2 or q <= 1 or q2 <= 1:
                    continue
                f = (1 / q) / (1 / q + 1 / q2)
                rows.append([k, round(float(p), 4), round(f, 4), q])
            if rows:
                arch[g["id"]] = {"s": sp, "t": g["t"][:16], "r": rows}
    old = (now - dt.timedelta(days=400)).strftime("%Y-%m-%d")
    arch = {k: v for k, v in arch.items() if v.get("t", "") >= old}
    store.write_json(FILE, arch, compact=True)
    return arch


def rows(arch, matches, sp):
    """(p_modello, p_mercato, esito 1/0, quota, data, partita) per i mercati con risultato (rimborsi esclusi)."""
    res = {m["gid"]: m for m in matches if m.get("sport") == sp and m.get("hs") not in (None, "") and m.get("as") not in (None, "")}
    out = []
    for gid, v in arch.items():
        if v.get("s") != sp or gid not in res:
            continue
        r = res[gid]
        for k, p, f, q in v["r"]:
            y = teamus.eval_key(k, [r["hs"], r["as"]])
            if y is None or y == "void":
                continue
            out.append((p, f, 1 if y else 0, q, v["t"], gid))
    return out


def _ll(rr, w):
    return -sum(math.log(max(1e-4, (w * p + (1 - w) * f) if y else 1 - (w * p + (1 - w) * f))) for p, f, y, *_ in rr) / max(1, len(rr))


def fit(rr):
    if not rr:
        return None
    ng = len({x[5] for x in rr})
    best = min(W_GRID, key=lambda w: _ll(rr, w))
    out = {"w": best, "n": len(rr), "g": ng, "ll_mod": round(_ll(rr, 1.0), 4), "ll_mkt": round(_ll(rr, 0.0), 4), "ll_w": round(_ll(rr, best), 4)}
    # stima sulle partite piu' vecchie (60%), prova sulle piu' recenti
    days = sorted({x[4] for x in rr})
    if ng >= 40:
        cut = days[int(len(days) * 0.6)]
        tr = [x for x in rr if x[4] < cut]
        te = [x for x in rr if x[4] >= cut]
        if tr and te:
            wt = min(W_GRID, key=lambda w: _ll(tr, w))
            out.update({"w_train": wt, "dal": cut[:10], "ll_test_w": round(_ll(te, wt), 4), "ll_test_mkt": round(_ll(te, 0.0), 4)})
    # giocate con valore alla chiusura (EV > 3% con miscela 50/50, tetto 12%): rendimento
    pk = [x for x in rr if 0.03 < (0.5 * x[0] + 0.5 * x[1]) * x[3] - 1 <= 0.12 and x[3] <= 3.5]
    if pk:
        out["picks"] = {"n": len(pk), "w": sum(x[2] for x in pk), "roi": round(sum((x[3] - 1) if x[2] else -1 for x in pk) / len(pk), 3)}
    return out


def update(app, state, now, matches, log=print):
    arch = snapshot(app, now)
    bt = app.setdefault("bt", {}).setdefault("ustm", {})
    for sp in SPORTS:
        f = fit(rows(arch, matches, sp))
        if not f:
            continue
        bt[sp] = f
        if f["g"] >= MIN_G:
            state.setdefault("mkt_w", {})["tm_" + sp] = f["w"]
            app.setdefault("mw", {})["tm_" + sp] = f["w"]
        log("Squadre %s: %d partite chiuse (%d mercati), peso del modello %.2f%s" % (
            sp.upper(), f["g"], f["n"], f["w"], "" if f["g"] >= MIN_G else " (in verifica, servono %d partite)" % MIN_G))
