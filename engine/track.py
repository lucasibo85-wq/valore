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


def update(app, now, matches, logs_by_sport, log=print):
    tr = store.read_json("picks.json", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    # 1) fotografia delle giocate con valore delle prossime 48 ore (si aggiorna fino al via)
    for c in notify.candidates(app, now, hours=48, min_ev=0.02):
        if c["t"][:16] <= t_now:
            continue
        old = tr.get(c["k"])
        if old and old.get("o"):
            continue
        tr[c["k"]] = {"t": c["t"][:16], "s": c["sport"], "g": c["g"], "kd": c["kind"], "sd": c.get("side"), "pid": c.get("pid"),
                      "m": c.get("m"), "ln": c.get("line"), "q": round(c["q"], 2), "p": round(c["p"], 3), "e": round(c["e"], 3),
                      "lb": c["label"]}
    # giocate che non hanno piu' valore prima del via: tolte (conta solo l'ultima fotografia)
    live_keys = {c["k"] for c in notify.candidates(app, now, hours=48, min_ev=0.02)}
    for k in [k for k, v in tr.items() if not v.get("o") and v["t"] > t_now and k not in live_keys]:
        del tr[k]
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
    since = (now - dt.timedelta(days=30)).strftime("%Y-%m-%dT%H:%M")
    app["track"] = [[v["t"][:10], v["s"], CAT_SP.get(v["s"], v["s"]) + " · " + ("1X2" if v["kd"] == "1x2" else notify.MK_IT.get(v["m"], v["m"])),
                     v["q"], v["p"], v["e"], v["o"], v.get("lb", ""), v.get("av", ""), v["t"]]
                    for v in sorted(tr.values(), key=lambda x: x["t"], reverse=True) if v.get("o") and v["t"] >= since]
    if n_set:
        log("Storico consigli: chiuse %d giocate, %d negli ultimi 30 giorni" % (n_set, len(app["track"])))
