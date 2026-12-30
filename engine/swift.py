"""Allarme Swift (NBA): quando un giocatore importante diventa Out poco prima della partita.

1. detect(): confronta il referto infortuni ESPN di adesso con quello del giro precedente. Un giocatore e'
   "nuovo Out" se prima non era Out, gioca di solito almeno MIN_MIN minuti e ha giocato negli ultimi 14 giorni.
   Avvisa solo per partite che iniziano entro HOURS ore (la prima volta che si vede una partita si memorizza e basta).
2. snapshot(): le linee salvate PRIMA di riscaricarle, per quelle partite. Le partite con un nuovo Out vengono
   riscaricate subito (non si aspettano le 2 ore normali), cosi' si vede se i bookmaker hanno gia' spostato le linee.
3. alert(): dopo le proiezioni (che danno gia' i minuti dell'assente ai compagni) manda su Telegram i compagni
   dello stesso ruolo con linea ancora ferma e valore.
"""
import datetime as dt

from . import liste, models, notify, odds

HOURS = 12
K_SHIFT = 1.0  # quanto dello spostamento previsto dal modello si e' visto davvero nel mercato (calib_shift, ogni giorno)
MIN_MIN = 22.0
MIN_EV = 0.03
MARKETS = ("pts", "reb", "ast", "pra", "pr", "pa", "ra", "fg3m")


def _key(n):
    t = odds.norm(n)
    return " ".join(x for x in t if x not in ("jr", "sr", "ii", "iii", "iv"))


def is_out(st):
    return str(st or "").lower().startswith("out")


def pos_group(pos):
    p = str(pos or "").upper()
    if not p:
        return ""
    if p.startswith("C"):
        return "C"
    if p.startswith("G") or p in ("PG", "SG"):
        return "G"
    return "F"


def _hours_to(ev, now):
    try:
        return (dt.datetime.fromisoformat(ev["date"][:16].replace("Z", "")) - now).total_seconds() / 3600
    except ValueError:
        return 99


def detect(previews, upcoming, state, now, logs, log=print):
    """{id partita: [{pid, n, tid, min, pg}]} dei nuovi Out importanti. Aggiorna il referto memorizzato."""
    sw = state.setdefault("swift", {})
    prev_all = sw.setdefault("inj", {})
    by_pid = {}
    for r in logs:
        by_pid.setdefault(r["pid"], []).append(r)
    recent = (now.date() - dt.timedelta(days=14)).isoformat()
    out = {}
    seen = set()
    for sport, _, _, ev in upcoming:
        if sport != "nba" or ev["id"] not in previews:
            continue
        eid = ev["id"]
        seen.add(eid)
        inj = previews[eid].get("inj") or {}
        injt = previews[eid].get("injt") or {}
        cur = {pid: st for pid, st in inj.items()}
        prev = prev_all.get(eid)
        prev_all[eid] = cur
        h = _hours_to(ev, now)
        if prev is None or not (0 < h <= HOURS):
            continue
        teams_ev = {str(ev["home"]["id"]), str(ev["away"]["id"])}
        for pid, st in cur.items():
            if not is_out(st) or is_out(prev.get(pid)):
                continue
            g = sorted(by_pid.get(pid, []), key=lambda r: r["date"], reverse=True)
            if not g or g[0]["date"] < recent:
                continue  # fermo da tempo: il mercato lo sa gia'
            last = g[:10]
            mn = sum(float(r["min"]) for r in last) / len(last)
            if mn < MIN_MIN:
                continue
            tid = str(injt.get(pid) or g[0]["team"])
            if tid not in teams_ev:
                continue
            nw = ((state.get("tgnews") or {}).get("st") or {}).get(pid)
            out.setdefault(eid, []).append({"pid": pid, "n": g[0].get("name", "?"), "tid": tid, "min": round(mn, 1),
                                            "pg": pos_group(g[0].get("pos", "")), "news": nw[3] if nw and nw[0] == "Out" else ""})
    for eid in [e for e in prev_all if e not in seen]:
        del prev_all[eid]
    if out:
        log("Allarme Swift: nuovi Out importanti in %d partite" % len(out))
    return out


def snapshot(odds_cache, new_out, state):
    """Linee attuali delle partite con un nuovo Out (prima di riscaricarle) e riscaricamento forzato."""
    snap = {}
    for eid in new_out:
        rows = (odds_cache.get("nba") or {}).get(eid) or []
        snap[eid] = {(_key(r[0]), r[1]): (r[2], r[8] if len(r) > 8 else None) for r in rows}
        (state.get("propline_events") or {}).pop(eid, None)
    return snap


def matchup(app, hist, p, mk):
    """Riga di contesto: come difende l'avversario contro quel ruolo in quel mercato (classifica DvP per ruolo) e
    quante volte i giocatori di quel ruolo hanno superato la loro linea contro di lui nelle ultime 10 partite."""
    opp, role = p.get("o", ""), pos_group(p.get("pos"))
    dv = (((app.get("nba") or {}).get("dvpp") or {}).get(role) or {}).get(mk) or {}
    out = ""
    if opp in dv and len(dv) >= 10:
        rank = sorted(dv, key=lambda t: -dv[t]).index(opp) + 1
        out = "contro %s %s: %dª difesa più generosa su %d (%+d%%)" % ({"G": "le guardie", "F": "le ali", "C": "i centri"}.get(role, role),
                                                                 MK_SHORT.get(mk, mk), rank, len(dv), round((dv[opp] - 1) * 100))
    comps = models.NBA_MARKETS.get(mk) or [mk]
    ix = {b: i for i, b in enumerate(models.NBA_BASE)}
    ov = tot = 0
    for g in ((hist or {}).get("nba_dvph") or {}).get(opp, [])[:10]:
        for pl in (g[4] or {}).get(role, []) if len(g) > 4 else []:
            ln = (pl[-1] or {}).get(mk) if isinstance(pl[-1], dict) else None
            if not ln:
                continue
            try:
                val = sum(float(pl[3 + ix[b]]) for b in comps)
            except (KeyError, IndexError, TypeError, ValueError):
                continue
            tot += 1
            ov += 1 if val > float(ln[0]) else 0
    if tot >= 4:
        out += ("; " if out else "") + "over %d su %d delle linee in quel ruolo contro di loro" % (ov, tot)
    return out


MK_SHORT = {"pts": "punti", "reb": "rimbalzi", "ast": "assist", "fg3m": "triple", "pra": "P+R+A", "pr": "P+R", "pa": "P+A", "ra": "R+A"}


def plays(app, new_out, snap, teams, hist=None):
    """Per ogni nuovo Out: i compagni dello stesso ruolo con valore (al massimo 3), con la linea ferma o gia' mossa
    dopo la notizia, la difesa avversaria contro quel ruolo e, a parte, quelli la cui linea si e' gia' mossa e non ha
    piu' valore."""
    res = []
    players = (app.get("nba") or {}).get("players") or []
    for eid, outs in new_out.items():
        for o in outs:
            abbr = (teams.get("nba", {}).get(o["tid"]) or {}).get("abbr", "?")
            cands, gone = [], []
            for p in players:
                if p.get("g") != eid or p.get("t") != abbr or p.get("id") == o["pid"]:
                    continue
                if o["pg"] and pos_group(p.get("pos")) != o["pg"]:
                    continue
                if is_out(p.get("st")) or (notify.BLACK and liste.norm(p.get("n")) in notify.BLACK):
                    continue
                for mk in MARKETS:
                    row = (p.get("odds") or {}).get(mk)
                    if not row or mk not in (p.get("mk") or {}):
                        continue
                    old = snap.get(eid, {}).get((_key(p["n"]), mk))
                    if not old:
                        continue  # linea uscita dopo la notizia: non si sa se si e' mossa
                    moved = float(old[0]) != float(row[0])
                    g_ = lambda i: row[i] if len(row) > i and row[i] else None
                    q = g_(6) or g_(1)  # quota mediana dei bookmaker
                    fair = g_(4)
                    nb = g_(5) or 0
                    if not q or not fair or nb < 1:
                        continue  # senza almeno un bookmaker con Over e Under la probabilita' giusta non e' affidabile
                    mu, r = p["mk"][mk]
                    # Il mercato ha prezzato la linea PRIMA della notizia: il valore e' solo lo spostamento che l'assenza
                    # porta alla proiezione (minuti in piu'), aggiunto alla probabilita' giusta del mercato. Il peso
                    # generale del modello qui non conta: conta se il modello sa leggere l'effetto della notizia.
                    m1, m0 = float(p.get("m", 0) or 0), float(p.get("m0", p.get("m", 0)) or 0)
                    mu0 = mu * (m0 / m1) if m1 > 0 and m0 > 0 else mu
                    L = float(row[0])
                    from .linearch import cal_apply
                    cal = notify.CAL.get("nba")
                    p_now = cal_apply(models.prob_over(L, mu, r), cal, mk) if cal else models.prob_over(L, mu, r)
                    p_bef = cal_apply(models.prob_over(L, mu0, r), cal, mk) if cal else models.prob_over(L, mu0, r)
                    shift = (p_now - p_bef) * K_SHIFT
                    pb = min(0.95, max(0.05, fair + shift)) if not moved else fair
                    e = pb * q - 1
                    dm = round(float(p.get("m", 0)) - float(p.get("m0", p.get("m", 0))), 1)
                    if e < MIN_EV or q > notify.MAX_ODDS_PROP:
                        if moved and float(row[0]) > float(old[0]):
                            gone.append({"n": p["n"], "m": mk, "l0": old[0], "l1": row[0]})
                        continue
                    pt = notify.per_te(row[10] if len(row) > 10 and isinstance(row[10], dict) else {}, 0)
                    cands.append({"pid": p["id"], "n": p["n"], "m": mk, "line": row[0], "l0": old[0], "moved": moved, "q": q, "sh": round(shift, 3),
                                  "mu": mu, "e": e, "dm": dm, "pt": pt, "pb": pb, "mx": matchup(app, hist, p, mk)})
            best = {}
            for c in sorted(cands, key=lambda c: (c["moved"], -c["e"])):
                best.setdefault(c["pid"], c)  # un mercato per giocatore: prima le linee ferme, poi il valore
            seen = set()
            gone_u = []
            for x in gone:
                if x["n"] not in seen and x["n"] not in {c["n"] for c in best.values()}:
                    seen.add(x["n"])
                    gone_u.append(x)
            res.append({"g": eid, "out": o, "abbr": abbr, "plays": sorted(best.values(), key=lambda c: (c["moved"], -c["e"]))[:3],
                        "gone": gone_u[:3]})
    return res


def text(items):
    parts = []
    for it in items:
        o = it["out"]
        s = "🚨 <b>%s</b> (%s) è <b>OUT</b> · di solito %d minuti" % (notify._esc(o["n"]), notify._esc(it["abbr"]), round(o["min"]))
        if o.get("news"):
            s += "\n📰 <i>%s</i>" % notify._esc(o["news"][:200])
        if it["plays"]:
            s += "\nCompagni nello stesso ruolo con valore:"
            for c in it["plays"]:
                st = "linea ferma" if not c["moved"] else "⚠️ linea già mossa %s → %s" % (c["l0"], c["line"])
                s += "\n• %s Over %s %s @ <b>%.2f</b> (mediana) · %s · proiezione %.1f%s · valore +%d%%" % (
                    notify._esc(c["n"]), c["line"], notify.MK_IT.get(c["m"], c["m"]), c["q"], st, c["mu"],
                    (" · %+.0f min" % c["dm"]) if c["dm"] >= 1 else "", round(c["e"] * 100))
                if c.get("sh"):
                    s += " · assenza %+d punti di probabilità" % round(c["sh"] * 100)
                if c.get("pt"):
                    s += " · per te %.2f %s (%+d%%)" % (c["pt"][0], notify._esc(c["pt"][1]), round((c["pb"] * c["pt"][0] - 1) * 100))
                if c.get("mx"):
                    s += "\n   ↳ %s" % notify._esc(c["mx"])
        else:
            s += "\nNessun compagno nello stesso ruolo con valore."
        if it.get("gone"):
            s += "\nGià mosse, senza più valore: " + ", ".join("%s %s %s → %s" % (notify._esc(x["n"]), notify.MK_IT.get(x["m"], x["m"]), x["l0"], x["l1"]) for x in it["gone"])
        parts.append(s)
    return "⚡ <b>Allarme Swift</b>\n\n" + "\n\n".join(parts) + \
        "\n\n<i>Le linee si muovono in fretta: controlla sul tuo sito prima di giocare.</i>"


def alert(app, new_out, snap, state, now, teams, log=print, hist=None):
    if not new_out:
        return
    sw = state.setdefault("swift", {})
    sent = sw.setdefault("sent", {})
    old = (now - dt.timedelta(days=3)).strftime("%Y-%m-%d")
    for k in [k for k, d in sent.items() if d < old]:
        del sent[k]
    items = [it for it in plays(app, new_out, snap, teams, hist) if "%s|%s" % (it["g"], it["out"]["pid"]) not in sent]
    app["swift"] = [{"g": it["g"], "n": it["out"]["n"], "t": it["abbr"],
                     "p": [[c["pid"], c["m"], c["line"], round(c["e"], 3)] for c in it["plays"]]} for it in items]
    if not items:
        return
    record(items, app, now)
    tok, chat = notify._keys()
    if not tok or not chat:
        log("Allarme Swift: Telegram non impostato")
        return
    if notify._send(text(items)):
        lg = [d for d in sw.get("log", []) if d >= (now - dt.timedelta(days=35)).strftime("%Y-%m-%d")]
        for it in items:
            sent["%s|%s" % (it["g"], it["out"]["pid"])] = now.strftime("%Y-%m-%d")
            lg.append(now.strftime("%Y-%m-%d"))
        sw["log"] = lg
        log("Allarme Swift: inviato (%d giocatori Out)" % len(items))


# ------------------------------------------------------------------ spostamento previsto contro mercato
def calib_shift(arch, cal, min_n=150, thr=0.04):
    """Sulle linee vere NBA: tra la prima linea vista e quella di chiusura, quanto si e' spostato il modello
    (soprattutto per assenze e notizie) e quanto il mercato, in probabilita' alla stessa linea. k = pendenza
    mercato/modello (stimata sul periodo vecchio, provata su quello nuovo). Controllo: dove il modello si sposta
    piu' del mercato, l'Over esce come dice la chiusura (il mercato aveva ragione) o come dice il modello?"""
    from .linearch import cal_apply
    rows = []
    for g in arch.values():
        if g.get("s") != "nba":
            continue
        for pid, ms in (g.get("f") or {}).items():
            last = (g.get("p") or {}).get(pid, {})
            for m, f in ms.items():
                c = last.get(m)
                if not c or f[-1] >= g["t"] or m in models.BERNOULLI or m in ("dd", "tdd"):
                    continue
                L0, L1, mu0, mu1, r0, r1, f0, f1 = float(f[0]), float(c[0]), f[4], c[4], f[5], c[5], f[3], c[3]
                if None in (mu0, mu1, f0, f1):
                    continue
                P = models.prob_over
                C = (lambda p: cal_apply(p, cal, m)) if cal else (lambda p: p)
                dpm = C(P(L0, mu1, r1)) - C(P(L0, mu0, r0))
                dpk = f1 + (P(L0, mu1, r1) - P(L1, mu1, r1)) - f0  # mercato alla stessa linea L0
                if abs(dpm) >= thr:
                    rows.append((dpm, dpk, g["t"]))
    if len(rows) < min_n:
        return None
    rows.sort(key=lambda x: x[2])
    slope = lambda rr: sum(a * b for a, b, _ in rr) / sum(a * a for a, _, _ in rr) if rr else None
    cut = rows[int(len(rows) * 0.6)][2]
    tr = [x for x in rows if x[2] < cut]
    te = [x for x in rows if x[2] >= cut]
    k_all = slope(rows)
    return {"k": round(min(1.0, max(0.15, k_all)), 3), "n": len(rows), "k_train": round(slope(tr), 3) if tr else None,
            "k_test": round(slope(te), 3) if te else None, "dal": cut[:10],
            "mod": round(sum(abs(a) for a, _, _ in rows) / len(rows), 3),
            "mkt": round(sum(b * (1 if a > 0 else -1) for a, b, _ in rows) / len(rows), 3)}


# ------------------------------------------------------------------ risultati degli allarmi (Stato)
FILE = "swift_picks.json"


def record(items, app, now):
    """Le giocate proposte dall'allarme, fissate al momento dell'allarme (linea, quota mediana, probabilita' giusta)."""
    from . import store, track
    sp = store.read_json(FILE, {})
    t_of = {g["id"]: g["t"] for g in (app.get("nba") or {}).get("games", [])}
    for it in items:
        for c in it["plays"]:
            k = "%s|%s|%s" % (it["g"], c["pid"], c["m"])
            if k in sp:
                continue
            v = {"t": t_of.get(it["g"], "")[:16], "s": "nba", "g": it["g"], "kd": "prop", "sd": "over", "pid": c["pid"], "m": c["m"],
                 "ln": c["line"], "q": round(c["q"], 2), "e": round(c["e"], 3), "lb": "%s Over %s %s" % (c["n"], c["line"], c["m"]),
                 "t0": now.strftime("%Y-%m-%dT%H:%M"), "moved": 1 if c.get("moved") else 0, "out": it["out"]["n"]}
            v["f0"] = track.cur_fair(app, v)
            sp[k] = v
    store.write_json(FILE, sp, compact=True)


def track_update(app, now, logs):
    """Linea di chiusura fino al via, poi risultato; riepilogo per lo Stato in app["bt"]["swift"]."""
    from . import store, track
    sp = store.read_json(FILE, {})
    if not sp:
        return
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    rows, done = {}, set()
    for r in logs:
        rows[(str(r["gid"]), str(r["pid"]))] = r
        done.add(str(r["gid"]))
    for v in sp.values():
        if v.get("o"):
            continue
        if v["t"] and v["t"] > t_now:
            cl = track.closing(app, v)
            if cl:
                v["cl"] = cl
            continue
        if str(v["g"]) not in done:
            continue
        r = rows.get((str(v["g"]), str(v["pid"])))
        if r is None:
            v["o"] = "V"
            continue
        comps = models.NBA_MARKETS.get(v["m"])
        if not comps:
            continue
        val = models.market_value(r, comps, v["m"])
        v["av"] = val
        v["o"] = "V" if val == float(v["ln"]) else ("W" if val > float(v["ln"]) else "L")
    old = (now - dt.timedelta(days=120)).strftime("%Y-%m-%d")
    sp = {k: v for k, v in sp.items() if v.get("t0", "") >= old}
    store.write_json(FILE, sp, compact=True)
    s_ = track.summary(sp).get("nba")
    if s_:
        s_["aperte"] = sum(1 for v in sp.values() if not v.get("o"))
        s_["ferme"] = sum(1 for v in sp.values() if not v.get("moved"))
        app.setdefault("bt", {})["swift"] = s_
