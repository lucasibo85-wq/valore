"""Storico dei consigli (30 giorni): ogni giocata con valore viene "fotografata" prima del via (quota e probabilita'
dell'ultimo aggiornamento prima della partita) e poi chiusa con il risultato vero. L'app mostra il bilancio per sport
e per mercato: dove il modello funziona davvero e dove no.
Valore prudente (come gli avvisi Telegram): probabilita' del modello mescolata 50/50 con quella del bookmaker."""
import datetime as dt

from . import models, notify, props, store

CAT_SP = {"soccer": "Calcio", "nba": "NBA", "nfl": "NFL", "mlb": "MLB", "eul": "Eurolega"}


def _markets(sp):
    if sp == "eul":
        return models.NBA_MARKETS
    if sp == "nba":
        mk = dict(models.NBA_MARKETS)
        mk.update({"q1p": ["q1p"], "q1r": ["q1r"], "q1a": ["q1a"]})
        return mk
    if sp == "soccer":
        return models.SOC_MARKETS
    return props.SPORTS.get(sp, {}).get("markets", {})


def _row(app, v):
    """Riga quote attuale della giocata: prop -> riga del giocatore; 1X2 -> quote della partita."""
    sp = v.get("s") or v.get("sport")
    if (v.get("kd") or v.get("kind")) == "1x2":
        for m in app.get("soccer", {}).get("matches", []):
            if m["id"] == v["g"]:
                return m.get("odds")
        return None
    for p in app.get(sp, {}).get("players", []):
        if p.get("g") == v["g"] and str(p.get("id")) == str(v.get("pid")):
            return (p.get("odds") or {}).get(v.get("m"))
    return None


def _fair_side(app, v, row):
    if not row:
        return None
    if (v.get("kd") or v.get("kind")) == "1x2":
        from . import x12
        f = x12.fair(row)
        i = {"1": 0, "X": 1, "2": 2}.get(v.get("sd") or v.get("side"))
        return round(f[i], 4) if f and i is not None else None
    fair = row[4] if len(row) > 4 else None
    if fair is None:
        return None
    return round(fair if (v.get("sd") or v.get("side")) != "under" else 1 - fair, 4)


def cur_fair(app, c):
    return _fair_side(app, c, _row(app, c))


def closing(app, v):
    """[linea, quota mediana del lato, probabilita' giusta del lato] adesso (diventa la chiusura all'ultimo giro prima del via)."""
    row = _row(app, v)
    if not row:
        return None
    if v.get("kd") == "1x2":
        i = {"1": 0, "X": 1, "2": 2}.get(v.get("sd"))
        if i is None:
            return None
        q = row[12 + i] if len(row) > 14 and row[12 + i] else row[i]
        return [None, q, _fair_side(app, v, row)]
    under = v.get("sd") == "under"
    q = (row[8] if len(row) > 8 and row[8] else row[2]) if under else (row[6] if len(row) > 6 and row[6] else row[1])
    return [row[0], q, _fair_side(app, v, row)]


def clv_of(v):
    """+1 il mercato si e' spostato verso la giocata (linea salita per l'Over / scesa per l'Under, oppure stessa linea e
    probabilita' giusta salita di almeno 1 punto), -1 contro, 0 fermo, None se non si sa."""
    cl = v.get("cl")
    if not cl:
        return None
    if v.get("kd") != "1x2" and cl[0] is not None and v.get("ln") is not None and float(cl[0]) != float(v["ln"]):
        up = float(cl[0]) > float(v["ln"])
        return 1 if up == (v.get("sd") != "under") else -1
    f0, f1 = v.get("f0"), cl[2]
    if f0 is None or f1 is None:
        return None
    d = f1 - f0
    return 1 if d > 0.01 else (-1 if d < -0.01 else 0)


def summary(tr, keys=None):
    """Rendimento alla quota del primo consiglio e alla quota di chiusura (stessa linea), CLV, per sport."""
    out = {}
    for k, v in tr.items():
        if keys is not None and k not in keys:
            continue
        sp = v.get("s")
        d = out.setdefault(sp, {"n": 0, "w": 0, "l": 0, "pl": 0.0, "nc": 0, "plc": 0.0, "pro": 0, "contro": 0, "fermo": 0, "x": 0})
        c = clv_of(v)
        if c is not None:
            d["pro" if c > 0 else "contro" if c < 0 else "fermo"] += 1
        if v.get("x"):
            d["x"] += 1
        if v.get("o") not in ("W", "L"):
            continue
        d["n"] += 1
        d["w"] += v["o"] == "W"
        d["l"] += v["o"] == "L"
        d["pl"] += (v["q"] - 1) if v["o"] == "W" else -1
        cl = v.get("cl")
        if cl and cl[1] and (v.get("kd") == "1x2" or (cl[0] is not None and float(cl[0]) == float(v["ln"]))):
            d["nc"] += 1
            d["plc"] += (cl[1] - 1) if v["o"] == "W" else -1
    for d in out.values():
        d["roi"] = round(d["pl"] / d["n"], 3) if d["n"] else None
        d["roi_cl"] = round(d["plc"] / d["nc"], 3) if d["nc"] else None
        d["pl"] = round(d["pl"], 2)
        d["plc"] = round(d["plc"], 2)
    return out


def update(app, now, matches, logs_by_sport, log=print):
    tr = store.read_json("picks.json", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    # 1) giocate con valore delle prossime 48 ore: si fissa la PRIMA volta che l'app le consiglia (linea, quota mediana,
    #    probabilita'), quella che si poteva prendere; poi fino al via si aggiorna solo la linea di chiusura ("cl"), anche se
    #    nel frattempo il valore sparisce ("x": 1). Cosi' si misura il CLV di tutte le giocate consigliate.
    cands = notify.candidates(app, now, hours=48, min_ev=0.02)
    live_keys = {c["k"] for c in cands}
    for c in cands:
        if c["t"][:16] <= t_now:
            continue
        old = tr.get(c["k"])
        if old:
            continue
        tr[c["k"]] = {"t": c["t"][:16], "s": c["sport"], "g": c["g"], "kd": c["kind"], "sd": c.get("side"), "pid": c.get("pid"),
                      "m": c.get("m"), "ln": c.get("line"), "q": round(c["q"], 2), "p": round(c["p"], 3), "e": round(c["e"], 3),
                      "lb": c["label"], "t0": t_now, "f0": cur_fair(app, c)}
    for k, v in tr.items():
        if v.get("o") or v["t"] <= t_now:
            continue  # partita iniziata: la linea di chiusura e' l'ultima registrata
        cl = closing(app, v)
        if cl:
            v["cl"] = cl
        v["x"] = 0 if k in live_keys else 1
    # 2) chiusura con i risultati
    mrow = {m["gid"]: m for m in matches if m.get("hs") not in (None, "")}
    rows = {}
    for sp, logs in logs_by_sport.items():
        for r in logs:
            rows[(sp, r["gid"], str(r["pid"]))] = r
    limit = (now - dt.timedelta(hours=4)).strftime("%Y-%m-%dT%H:%M")
    n_set = 0
    for v in tr.values():
        if v.get("o") or v["t"] > limit:
            continue
        m = mrow.get(v["g"])
        if not m:
            continue
        if v["kd"] == "1x2":
            h, a = float(m["hs"]), float(m["as"])
            res = "1" if h > a else "2" if h < a else "X"
            v["o"] = "W" if res == v["sd"] else "L"
            v["av"] = "%d-%d" % (int(h), int(a))
        else:
            r = rows.get((v["s"], v["g"], str(v["pid"])))
            comps = _markets(v["s"]).get(v["m"])
            if r is None:
                v["o"] = "V"  # non ha giocato: scommessa annullata
            elif not comps or any(c not in r or r[c] in (None, "") for c in comps):
                continue
            else:
                val = models.market_value(r, comps, v["m"])
                if val == float(v["ln"]):
                    v["o"] = "V"  # linea intera centrata: rimborso
                elif v.get("sd") == "under":
                    v["o"] = "W" if val < float(v["ln"]) else "L"
                else:
                    v["o"] = "W" if val > float(v["ln"]) else "L"
                v["av"] = round(val, 1) if val != int(val) else int(val)
        n_set += 1
    old = (now - dt.timedelta(days=35)).strftime("%Y-%m-%dT%H:%M")
    tr = {k: v for k, v in tr.items() if v["t"] >= old}
    store.write_json("picks.json", tr, compact=True)
    with_t0 = {k: v for k, v in tr.items() if v.get("t0")}
    if with_t0:
        app.setdefault("bt", {})["clv_all"] = {"dal": min(v["t0"] for v in with_t0.values())[:10], "sport": summary(with_t0)}
    since = (now - dt.timedelta(days=30)).strftime("%Y-%m-%dT%H:%M")
    app["track"] = [[v["t"][:10], v["s"], CAT_SP.get(v["s"], v["s"]) + " · " + ("1X2" if v["kd"] == "1x2" else notify.MK_IT.get(v["m"], v["m"])),
                     v["q"], v["p"], v["e"], v["o"], v.get("lb", ""), v.get("av", ""), v["t"]]
                    for v in sorted(tr.values(), key=lambda x: x["t"], reverse=True) if v.get("o") and v["t"] >= since]
    if n_set:
        log("Storico consigli: chiuse %d giocate, %d negli ultimi 30 giorni" % (n_set, len(app["track"])))
