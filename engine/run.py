"""Aggiornamento completo: scarica i dati, calcola le proiezioni, scrive docs/data/.

Uso:  python -m engine.run            (aggiornamento normale)
      python -m engine.run --no-odds  (senza quote automatiche)
"""
import argparse
import datetime as dt
import json
import math
import os
import sys
import time
import traceback
from collections import defaultdict

from . import backtest, calib, espn, euroleague, gamelog, linearch, liste, models, net, notify, odds, photos, propline, props, secure, store, swift, teamus, tennis, track, weekly, x12, tgnews, assenze, usteam, minuti, follow

ROOT = store.ROOT
OUT_DIR = os.environ.get("VALORE_OUT") or os.path.join(ROOT, "docs", "data")


def log(*a):
    print(*a, flush=True)


def d2s(d):
    return d.strftime("%Y%m%d")


def iso(d):
    return d.isoformat()


# ====================================================================== scansione
def scan_days(path, start, end, per_day):
    """Eventi tra start ed end (date). per_day=True: una chiamata per giorno."""
    events = []
    if per_day:
        d = start
        while d <= end:
            evs = espn.scoreboard(path, d2s(d))
            events.extend(evs or [])
            d += dt.timedelta(days=1)
        return events
    d = start
    while d <= end:
        e = min(end, d + dt.timedelta(days=27))
        evs = espn.scoreboard(path, "%s-%s" % (d2s(d), d2s(e)))
        if evs is None:  # intervallo non supportato: giorno per giorno
            evs = scan_days(path, d, e, True)
        events.extend(evs)
        d = e + dt.timedelta(days=1)
    return events


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-odds", action="store_true")
    ap.add_argument("--max-summaries", type=int, default=None)
    args = ap.parse_args()

    t_start = time.time()
    with open(os.environ.get("VALORE_CONFIG") or os.path.join(ROOT, "config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    net.PAUSE = float(cfg.get("request_pause_seconds", 0.3))
    max_summ = args.max_summaries or int(cfg.get("max_summaries_per_run", 1500))

    today = dt.datetime.utcnow().date()
    now = dt.datetime.utcnow()
    if os.environ.get("VALORE_TODAY"):  # solo per i test
        today = dt.date.fromisoformat(os.environ["VALORE_TODAY"])
        now = dt.datetime.combine(today, dt.time(8, 0))
    ahead = int(cfg.get("days_ahead", 2))
    state = store.read_json("state.json", {})
    state.setdefault("processed", {"nba": [], "soccer": []})
    state.setdefault("scan", {})
    processed = {k: set(v) for k, v in state["processed"].items()}
    teams = store.read_json("teams.json", {"nba": {}, "soccer": {}})
    US = [sp for sp in ("nfl", "mlb", "nhl") if cfg.get(sp, {}).get("enabled")]
    us_logs = {sp: store.read_csv(sp + "_logs.csv") for sp in US}
    for sp in US:
        teams.setdefault(sp, {})
        processed.setdefault(sp, set())

    nba_logs = store.read_csv("nba_logs.csv")
    soc_logs = store.read_csv("soccer_logs.csv")
    matches = store.read_csv("matches.csv")
    match_by_gid = {m["gid"]: m for m in matches}

    queue = []       # (sport, path, league, event)
    upcoming = []    # (sport, path, league, event)

    def remember(sport, league, ev):
        for side in ("home", "away"):
            t = ev[side]
            teams[sport][t["id"]] = {"abbr": t["abbr"], "name": t["name"]}
        if ev["completed"]:
            row = match_by_gid.get(ev["id"]) or {"referee": ""}
            row.update({"sport": sport, "league": league, "gid": ev["id"], "date": ev["date"][:10],
                        "hid": ev["home"]["id"], "aid": ev["away"]["id"], "hs": ev["hs"], "as": ev["as"]})
            if ev["id"] not in match_by_gid:
                matches.append(row)
                match_by_gid[ev["id"]] = row

    # ---------------- NBA (solo stagione regolare, play-in e playoff)
    nba_excluded = set()
    if cfg["nba"].get("enabled"):
        key = "nba"
        purge = not state.get("nba_solo_stagione")
        deep = state.get("nba_deep") != 3  # una volta sola: storico di 3 stagioni (H2H piu' lunghi)
        if purge or deep or key not in state["scan"]:
            start = today - dt.timedelta(days=cfg["nba"]["backfill_days"])
        else:
            start = dt.date.fromisoformat(state["scan"][key])
        log("NBA: scansione dal", start, "(controllo preseason sull'intero storico)" if purge else "")
        no_type = 0
        for ev in scan_days("basketball/nba", start, today, per_day=True):
            if not espn.nba_counts(ev):
                nba_excluded.add(ev["id"])
                continue
            no_type += 1 if not ev.get("stype") else 0
            remember("nba", "nba", ev)
            if ev["completed"] and ev["id"] not in processed["nba"]:
                queue.append(("nba", "basketball/nba", "nba", ev))
        # si parte da IERI (data americana): le partite della sera USA iniziano dopo la mezzanotte UTC,
        # quindi per qualche ora "oggi" in UTC e' gia' il giorno dopo ma quelle partite non sono ancora giocate
        for ev in scan_days("basketball/nba", today - dt.timedelta(days=1), today + dt.timedelta(days=ahead), per_day=True):
            if not espn.nba_counts(ev):
                continue
            remember("nba", "nba", ev)
            if not ev["completed"] and ev.get("state") != "post":  # "post" non conclusa = rinviata
                upcoming.append(("nba", "basketball/nba", "nba", ev))
        if nba_excluded:
            before = len(nba_logs)
            nba_logs = [r for r in nba_logs if r["gid"] not in nba_excluded]
            matches = [m for m in matches if not (m.get("sport") == "nba" and m["gid"] in nba_excluded)]
            for g in nba_excluded:
                match_by_gid.pop(g, None)
            processed["nba"] -= nba_excluded
            log("NBA: escluse %d partite di preseason/All-Star (%d righe tolte dall'archivio)" % (
                len(nba_excluded), before - len(nba_logs)))
        if no_type:
            log("NBA: %d partite senza tipo di stagione (tenute)" % no_type)
        state["nba_solo_stagione"] = True
        state["nba_deep"] = 3
        state["scan"][key] = iso(today - dt.timedelta(days=2))

    # ---------------- Calcio
    if cfg["soccer"].get("enabled"):
        for league in cfg["soccer"]["leagues"]:
            path = "soccer/" + league
            start = dt.date.fromisoformat(state["scan"][league]) if league in state["scan"] else today - dt.timedelta(days=cfg["soccer"]["backfill_days"])
            # ESPN accetta gli intervalli di date? Verifica una volta per lega confrontando con le singole giornate
            rok = state.setdefault("range_ok", {})
            if league not in rok:
                a_ = {e["id"] for e in scan_days(path, today - dt.timedelta(days=10), today, per_day=False)}
                b_ = {e["id"] for e in scan_days(path, today - dt.timedelta(days=10), today, per_day=True)}
                rok[league] = b_ <= a_
                if not rok[league]:
                    log("Calcio %s: gli intervalli di date non funzionano, scansione giorno per giorno" % league)
                    start = min(start, today - dt.timedelta(days=cfg["soccer"]["backfill_days"])) if league not in state["scan"] else start
            evs = scan_days(path, start, today, per_day=not rok[league])
            n_new = 0
            for ev in evs:
                remember("soccer", league, ev)
                if ev["completed"] and ev["id"] not in processed["soccer"]:
                    queue.append(("soccer", path, league, ev))
                    n_new += 1
            cnt = state.setdefault("scan_counts", {}).setdefault(league, {})
            cnt.clear()
            for ev in scan_days(path, today - dt.timedelta(days=1), today + dt.timedelta(days=ahead), per_day=True):
                remember("soccer", league, ev)
                k_ = "%s_%s" % ("oggi" if ev["date"][:10] == iso(today) else "poi", ev["state"])
                cnt[k_] = cnt.get(k_, 0) + 1
                if not ev["completed"] and ev["state"] in ("pre", "in"):
                    upcoming.append(("soccer", path, league, ev))
            state["scan"][league] = iso(today - dt.timedelta(days=3))
            log("Calcio %s: %d partite trovate, %d nuove" % (league, len(evs), n_new))

    # ---------------- NFL, MLB e NHL (solo stagione regolare e playoff)
    for sp in US:
        path = props.SPORTS[sp]["path"]
        start = dt.date.fromisoformat(state["scan"][sp]) if sp in state["scan"] else today - dt.timedelta(days=cfg[sp].get("backfill_days", 400))
        n_new = 0
        for ev in scan_days(path, start, today, per_day=True):
            if not espn.nba_counts(ev, sp):
                continue
            remember(sp, sp, ev)
            if ev["completed"] and ev["id"] not in processed[sp]:
                queue.append((sp, path, sp, ev))
                n_new += 1
        for ev in scan_days(path, today - dt.timedelta(days=1), today + dt.timedelta(days=int(cfg[sp].get("days_ahead", ahead))), per_day=True):
            if espn.nba_counts(ev, sp) and not ev["completed"] and ev.get("state") != "post":
                remember(sp, sp, ev)
                upcoming.append((sp, path, sp, ev))
        state["scan"][sp] = iso(today - dt.timedelta(days=2))
        log("%s: %d partite nuove da leggere" % (sp.upper(), n_new))

    # ---------------- Eurolega (API ufficiale gratuita: calendario e tabellini, formato come l'NBA)
    eul_on = bool(cfg.get("eul", {}).get("enabled"))
    eul_logs = store.read_csv("eul_logs.csv") if eul_on else []
    if eul_on:
        processed.setdefault("eul", set())
        upcoming += safe("Eurolega", euroleague.update, state, today, int(cfg["eul"].get("days_ahead", ahead + 1)), teams, eul_logs,
                         matches, match_by_gid, processed["eul"], cfg["eul"], log) or []

    # ---------------- Tennis (risultati per il modello Elo)
    t_matches, t_up = [], []
    if cfg.get("tennis", {}).get("enabled"):
        t_all = {m["gid"]: m for m in store.read_csv("tennis.csv")}
        up = {}
        for tour in cfg["tennis"].get("tours", ["atp", "wta"]):
            k = "tennis_" + tour
            d = dt.date.fromisoformat(state["scan"][k]) if k in state["scan"] else today - dt.timedelta(days=cfg["tennis"].get("backfill_days", 400))
            while d <= today + dt.timedelta(days=ahead):
                for m in tennis.scoreboard(tour, d) or []:
                    if m["completed"] and m["winner"] and not m["walkover"]:
                        t_all[m["gid"]] = {c: m[c] for c in tennis.COLS}
                    elif not m["completed"] and m["state"] == "pre" and m["date"][:10] >= iso(today):
                        up[m["gid"]] = m
                d += dt.timedelta(days=1)
            state["scan"][k] = iso(today - dt.timedelta(days=2))
        t_matches = list(t_all.values())
        t_up = list(up.values())
        log("Tennis: %d partite in archivio, %d in programma" % (len(t_matches), len(t_up)))

    # ---------------- Dati di squadra (angoli, cartellini, 1° tempo) per partite gia' lette in passato
    refetch = 0
    soc_paths = {lg: "soccer/" + lg for lg in cfg["soccer"].get("leagues", {})} if cfg["soccer"].get("enabled") else {}
    rf_since = iso(today - dt.timedelta(days=365))
    for m in sorted(matches, key=lambda m: m["date"], reverse=True):
        if refetch >= int(cfg.get("max_team_refetch_per_run", 600)):
            break
        if (m.get("sport") == "soccer" and m.get("ts") in (None, "") and m["gid"] in processed["soccer"]
                and m["date"] >= rf_since and m.get("league") in soc_paths):
            queue.append(("soccer", soc_paths[m["league"]], m["league"],
                          {"id": m["gid"], "date": m["date"], "home": {"id": m["hid"]}, "away": {"id": m["aid"]}, "refetch": True}))
            refetch += 1
    if refetch:
        log("Calcio: %d partite gia' in archivio da completare con angoli/cartellini/1° tempo" % refetch)

    # ---------------- Tabellini delle partite concluse (prima le piu' recenti)
    for q in state.get("queue", []):  # rimasti dalle esecuzioni precedenti
        if q[3]["id"] not in processed[q[0]] and q[3]["id"] not in nba_excluded:
            queue.append(tuple(q))
    seen = set()
    queue = [q for q in queue if not (q[3]["id"] in seen or seen.add(q[3]["id"]))]
    queue.sort(key=lambda q: q[3]["date"], reverse=True)
    log("Tabellini da scaricare: %d (massimo %d in questa esecuzione)" % (len(queue), max_summ))
    done = 0
    empty = 0
    for sport, path, league, ev in queue[:max_summ]:
        summ = espn.summary(path, ev["id"])
        if summ is None:
            continue
        date = ev["date"][:10]
        h, a = ev["home"]["id"], ev["away"]["id"]
        try:
            if sport == "nba":
                rows = espn.parse_nba_box(summ)
            elif sport == "soccer":
                rows = espn.parse_soccer_box(summ)
            else:
                rows = props.parse_box(sport, summ)
        except Exception as e:  # noqa: BLE001  formato inatteso: si salta solo questa partita
            if len(ERRORS) < 20:
                ERRORS.append("tabellino %s %s: %s" % (sport, ev["id"], e))
            rows = []
        for r in rows:
            r.update({"gid": ev["id"], "date": date, "home": 1 if r["team"] == h else 0,
                      "opp": a if r["team"] == h else h})
            if sport == "soccer":
                r["league"] = league
        if sport == "nba":
            nba_logs.extend(rows)
        elif sport in us_logs:
            us_logs[sport].extend(rows)
        else:
            if not ev.get("refetch"):
                soc_logs.extend(rows)
            mrow_ = match_by_gid.get(ev["id"])
            if mrow_ is not None:
                ref = espn.parse_referee(summ)
                if ref:
                    mrow_["referee"] = ref
                tdat = espn.parse_soccer_team(summ)
                th, ta = tdat["teams"].get(h, {}), tdat["teams"].get(a, {})
                if h in tdat["ht"] and a in tdat["ht"]:
                    mrow_["hs1"], mrow_["as1"] = tdat["ht"][h], tdat["ht"][a]
                if "corners" in th and "corners" in ta:
                    mrow_["hc"], mrow_["ac"] = th["corners"], ta["corners"]
                if "yc" in th and "yc" in ta:
                    mrow_["hk"] = th["yc"] + th.get("rc", 0)
                    mrow_["ak"] = ta["yc"] + ta.get("rc", 0)
                elif rows:  # cartellini dalla somma dei giocatori
                    mrow_["hk"] = sum(r["yc"] + r["rc"] for r in rows if r["team"] == h)
                    mrow_["ak"] = sum(r["yc"] + r["rc"] for r in rows if r["team"] == a)
                mrow_["ts"] = 1
            if ev.get("refetch"):
                processed[sport].add(ev["id"])
                done += 1
                continue
        if not rows:
            empty += 1
        processed[sport].add(ev["id"])
        done += 1
        if done % 100 == 0:
            log("  ... %d tabellini" % done)
    log("Tabellini scaricati: %d (senza statistiche giocatori: %d)" % (done, empty))
    if done and empty == done:
        log("ATTENZIONE: nessuna statistica letta. Il formato ESPN potrebbe essere cambiato.")

    # ---------------- NFL: partite giocate a zero (il tabellino non le riporta), dalla scheda partite del giocatore
    if "nfl" in us_logs and us_logs["nfl"]:
        nfl_teams = {str(ev[side]["id"]) for s_, p_, l_, ev in upcoming if s_ == "nfl" for side in ("home", "away")}
        if nfl_teams:
            glc = store.read_json("nfl_gamelog.json", {})
            safe("NFL partite a zero", gamelog.fill, us_logs["nfl"], props.SPORTS["nfl"]["base"], nfl_teams, glc, today,
                 int(cfg["nfl"].get("gamelog_per_run", 250)), log)
            store.write_json("nfl_gamelog.json", glc, compact=True)

    # ---------------- 1° quarto (punti, rimbalzi, assist) per le partite NBA gia' in archivio
    if cfg["nba"].get("enabled") and nba_logs:
        q1_since = iso(today - dt.timedelta(days=int(cfg["nba"].get("q1_days", 400))))
        tried = set(state.get("q1_tried", []))
        by_gid = defaultdict(list)
        for r in nba_logs:
            if "q1p" not in r and r["date"] >= q1_since and r["gid"] not in tried:
                by_gid[r["gid"]].append(r)
        todo = sorted(by_gid, key=lambda g: by_gid[g][0]["date"], reverse=True)[:int(cfg["nba"].get("q1_per_run", 150))]
        ok_q1 = 0
        for gid in todo:
            summ = espn.summary("basketball/nba", gid)
            if summ is None:
                continue
            q1 = espn.parse_nba_q1(summ)
            if q1 is None:
                tried.add(gid)  # cronaca mancante o incompleta: non si riprova
                continue
            for r in by_gid[gid]:
                r.update(q1.get(r["pid"], {"q1p": 0, "q1r": 0, "q1a": 0}))
            ok_q1 += 1
        state["q1_tried"] = sorted(tried)[-3000:]
        if todo:
            log("NBA 1° quarto: %d partite completate su %d (ne restano %d)" % (ok_q1, len(todo), max(0, len(by_gid) - len(todo))))

    # ---------------- Pulizia storico
    cutoff = iso(today - dt.timedelta(days=int(cfg.get("history_days", 420))))
    cutoff_nba = iso(today - dt.timedelta(days=int(cfg["nba"].get("history_days", cfg.get("history_days", 420)))))
    nba_logs = [r for r in nba_logs if r["date"] >= cutoff_nba]
    # via le partite di esibizione (All-Star con squadre "World", "Stars", "USA"...): contano solo le partite tra
    # le 30 squadre vere, cioe' quelle con molte partite in archivio
    for sp_, lst_ in [("nba", nba_logs)] + [(k, v) for k, v in us_logs.items()]:
        cnt_t = defaultdict(set)
        for r in lst_:
            cnt_t[r["team"]].add(r["gid"])
        ns_ = sorted(len(g) for g in cnt_t.values())
        med_ = ns_[len(ns_) // 2] if ns_ else 0
        real_ = {t for t, g in cnt_t.items() if len(g) >= max(4, med_ * 0.25)}
        if len(real_) >= 20 and med_ >= 12:
            bad = {r["gid"] for r in lst_ if r["team"] not in real_ or r["opp"] not in real_}
            if bad:
                lst_[:] = [r for r in lst_ if r["gid"] not in bad]
                log("%s: tolte %d partite di esibizione (All-Star)" % (sp_.upper(), len(bad)))
    soc_logs = [r for r in soc_logs if r["date"] >= cutoff]
    for sp in US:
        us_logs[sp] = [r for r in us_logs[sp] if r["date"] >= cutoff]
    t_matches = [m for m in t_matches if m["date"][:10] >= cutoff]
    matches = [m for m in matches if m["date"] >= (cutoff_nba if m.get("sport") in ("nba", "eul") else cutoff)]
    eul_logs = [r for r in eul_logs if r["date"] >= cutoff_nba]
    keep = set(r["gid"] for r in nba_logs) | set(r["gid"] for r in soc_logs) | set(m["gid"] for m in matches) | set(r["gid"] for r in eul_logs)
    for sp in US:
        keep |= set(r["gid"] for r in us_logs[sp])
    for k in processed:
        processed[k] = set(g for g in processed[k] if g in keep)

    # ---------------- Anteprime: infortuni, formazioni, arbitro
    previews = {}
    soon = (now + dt.timedelta(hours=40)).isoformat()
    for sport, path, league, ev in upcoming:
        if sport != "eul" and (ev["date"][:19] <= soon or sport == "nfl"):
            summ = espn.summary(path, ev["id"])
            if summ:
                previews[ev["id"]] = {
                    "inj": espn.parse_injuries(summ),
                    "injt": espn.parse_injury_teams(summ),
                    "lineup": espn.parse_lineup(summ) if sport == "soccer" else set(),
                    "ref": espn.parse_referee(summ) if sport == "soccer" else "",
                    "probables": (props.probables(summ) or ev.get("probables") or {}) if sport == "mlb" else {},
                    "pick": espn.parse_pickcenter(summ),
                    "h2h": espn.parse_h2h(summ) if sport == "soccer" else [],
                }

    # ---------------- Rose NBA attuali (scambi): una richiesta per squadra che gioca nelle prossime 40 ore,
    # tenuta in memoria 6 ore. Chi e' stato ceduto compare subito nella squadra nuova, anche se non ci ha ancora giocato.
    rosters = {}
    ros_c = state.setdefault("nba_ros", {})
    for sport, path, league, ev in upcoming:
        if sport != "nba" or ev["date"][:19] > soon:
            continue
        for side in ("home", "away"):
            tid = str((ev.get(side) or {}).get("id") or "")
            if not tid or tid in rosters:
                continue
            c_ = ros_c.get(tid)
            if c_ and c_.get("t", "") >= (now - dt.timedelta(hours=6)).isoformat():
                rosters[tid] = c_["ids"]
                continue
            ids_ = espn.team_roster(path, tid)
            if ids_ and len(ids_) >= 8:
                ros_c[tid] = {"t": now.isoformat(), "ids": ids_}
                rosters[tid] = ids_
            elif c_:
                rosters[tid] = c_["ids"]
    for tid in [t for t, c_ in ros_c.items() if c_.get("t", "") < (now - dt.timedelta(days=3)).isoformat()]:
        ros_c.pop(tid, None)

    # ---------------- Precedenti degli anni passati (calcio): calendari ESPN delle squadre, salvati una volta sola
    if cfg["soccer"].get("enabled"):
        hc = store.read_json("h2h_cache.json", {})
        budget = int(cfg["soccer"].get("h2h_requests_per_run", 150))
        n_seasons = int(cfg["soccer"].get("h2h_seasons", 5))
        cur = today.year if today.month >= 7 else today.year - 1
        soc_up = sorted([u for u in upcoming if u[0] == "soccer"], key=lambda u: u[3]["date"])
        for sport, path, league, ev in soc_up:
            hid, aid = ev["home"]["id"], ev["away"]["id"]
            rows = []
            for tid in (hid, aid):
                for y in range(cur, cur - n_seasons - 1, -1):
                    key = "%s|%s|%d" % (path, tid, y)
                    # stagioni passate: per sempre; stagione in corso: la copre gia' l'archivio
                    if key not in hc and y < cur and budget > 0:
                        sched = espn.team_schedule(path, tid, y)
                        budget -= 1
                        if sched is not None:
                            hc[key] = sched
                    rows += hc.get(key, [])
            ex = [{"date": r[0], "hid": r[1], "aid": r[2], "hs": r[3], "as": r[4], "comp": league}
                  for r in rows if {r[1], r[2]} == {hid, aid}]
            if ex:
                pv = previews.setdefault(ev["id"], {})
                pv["h2h"] = (pv.get("h2h") or []) + ex
        store.write_json("h2h_cache.json", hc, compact=True)
        log("Precedenti: %d calendari di squadra in archivio" % len(hc))

    # ---------------- Quote automatiche
    odds_cache = state.get("odds_cache", {})
    # allarme Swift: nuovi Out importanti (NBA) -> linee di quelle partite memorizzate e riscaricate subito
    # notizie da canali Telegram pubblici (config "tg_news"): Out / in dubbio / gioca, prima del referto ESPN
    tg_found, espn_inj = [], {k_: dict(v_.get("inj") or {}) for k_, v_ in previews.items()}
    if cfg.get("tg_news"):
        tg_found = safe("notizie Telegram", tgnews.read, cfg["tg_news"], state, now, upcoming, nba_logs, rosters, log, teams) or []
        tgnews.apply(previews, state)
    if ((state.get("swift") or {}).get("k") or {}).get("k"):
        swift.K_SHIFT = float(state["swift"]["k"]["k"])
    sw_new = safe("allarme Swift", swift.detect, previews, upcoming, state, now, nba_logs, log) or {}
    sw_snap = swift.snapshot(odds_cache, sw_new, state) if sw_new else {}
    if not args.no_odds and cfg.get("odds", {}).get("enabled") and (odds.key() or propline.key()):
        odds_cache = safe("quote", fetch_odds, cfg, state, today, upcoming, teams, odds_cache) or odds_cache
        state["odds_cache"] = odds_cache
        # bookmaker che arrivano davvero dai fornitori di quote (ultimi 14 giorni): l'app li mostra in "I miei bookmaker"
        bs = store.read_json("books_seen.json", {})
        for nm_, src_ in odds.SEEN.items():
            x_ = bs.setdefault(nm_, {"src": [], "d": ""})
            if src_ not in x_["src"]:
                x_["src"].append(src_)
            x_["d"] = iso(today)
            x_["it"] = 1 if odds.is_it(nm_) else 0
        bs = {k: v for k, v in bs.items() if v.get("d", "") >= iso(today - dt.timedelta(days=14))}
        store.write_json("books_seen.json", bs)
        # archivio delle linee NBA (l'ultima prima della partita): serve allo storico difesa "come Props"
        lh = store.read_json("lines_hist.json", {})
        dates = {ev["id"]: ev["date"][:10] for s_, p_, l_, ev in upcoming if s_ == "nba"}
        for gid, rows_ in (odds_cache.get("nba") or {}).items():
            if gid in dates and rows_:
                lh[gid] = {"d": dates[gid], "p": {}}
                for row in rows_:
                    lh[gid]["p"].setdefault(name_key(row[0]), {})[row[1]] = [row[2], row[3]]
        old = iso(today - dt.timedelta(days=70))
        lh = {g: v for g, v in lh.items() if v.get("d", "") >= old}
        store.write_json("lines_hist.json", lh, compact=True)
    else:
        log("Quote automatiche: nessuna chiave (ODDS_API_KEY / PROPLINE_API_KEY), salto (inserimento manuale nell'app).")

    # ---------------- Salvataggio archivio
    store.write_csv("nba_logs.csv", sorted(nba_logs, key=lambda r: (r["date"], r["gid"])), store.NBA_COLS)
    store.write_csv("soccer_logs.csv", sorted(soc_logs, key=lambda r: (r["date"], r["gid"])), store.SOC_COLS)
    store.write_csv("matches.csv", sorted(matches, key=lambda m: (m["date"], m["gid"])), store.MATCH_COLS)
    for sp in US:
        store.write_csv(sp + "_logs.csv", sorted(us_logs[sp], key=lambda r: (r["date"], r["gid"])), props.cols(sp))
    if eul_on:
        store.write_csv("eul_logs.csv", sorted(eul_logs, key=lambda r: (r["date"], r["gid"])), store.NBA_COLS)
    if cfg.get("tennis", {}).get("enabled"):
        store.write_csv("tennis.csv", sorted(t_matches, key=lambda m: (m["date"], m["gid"])), tennis.COLS)
    state["processed"] = {k: sorted(v) for k, v in processed.items()}
    store.write_json("teams.json", teams)

    # ---------------- Output per l'app
    app = {"generated": dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z",
           "leagues": cfg["soccer"]["leagues"], "nba": {"games": [], "players": []},
           "soccer": {"matches": [], "players": []}}
    hist = {"nba": {}, "soccer": {}}
    for sp in US:
        app[sp] = {"games": [], "players": []}
        hist[sp] = {}
        safe(sp.upper(), props.build, sp, app, us_logs[sp], upcoming, previews, teams, today, hist, matches, calib_factors(state, sp))
        # quote automatiche delle prop (PropLine), se ci sono
        by_g = {}
        for gid, rows_ in (odds_cache.get(sp) or {}).items():
            for row in rows_:
                by_g.setdefault(gid, {}).setdefault(name_key(row[0]), {})[row[1]] = row[2:]
        for p_ in app[sp]["players"]:
            od = by_g.get(p_["g"], {}).get(name_key(p_["n"]))
            if od:
                p_["odds"] = od
    if cfg.get("tennis", {}).get("enabled"):
        app["tennis"] = {"matches": []}
        safe("tennis", tennis.build, app, t_matches, t_up)
    global ASSENZE_V2
    ASSENZE_V2 = bool(cfg.get("assenze_v2"))
    # prova del metodo nuovo delle assenze (una volta al giorno): metodo attuale contro nuovo contro nuovo + difesa per ruolo
    if nba_logs and state.get("assenze_bt", {}).get("d") != iso(today):
        bt_a = safe("prova assenze", assenze.backtest, nba_logs, today, 365)
        if bt_a:
            state["assenze_bt"] = {"d": iso(today), "r": bt_a}
            log("Prova assenze (%d partite con un titolare out): errore minuti %.2f -> %.2f, P+R+A %.2f -> %.2f (attuale -> nuovo)" % (
                bt_a["partite"], bt_a["vecchio"]["min"], bt_a["nuovo"]["min"], bt_a["vecchio"]["pra"], bt_a["nuovo"]["pra"]))
    if state.get("assenze_bt"):
        app.setdefault("bt", {})["assenze"] = dict(state["assenze_bt"]["r"], attivo=1 if ASSENZE_V2 else 0)
    # minuti in tre casi (senso unico, back-to-back, rientri): stimati sul periodo vecchio, provati su quello nuovo
    global MINF
    if nba_logs and state.get("minuti_bt", {}).get("d") != iso(today):
        bt_m = safe("prova minuti", minuti.backtest, nba_logs, matches)
        if bt_m:
            state["minuti_bt"] = {"d": iso(today), "r": bt_m}
    if state.get("minuti_bt"):
        MINF = minuti.factors(state["minuti_bt"]["r"])
        app.setdefault("bt", {})["minuti"] = dict(state["minuti_bt"]["r"], usati=MINF)
        log("Minuti NBA: senso unico %+.1f titolari x%.3f riserve x%.3f, back-to-back x%.3f/x%.3f, rientri %.2f/%.2f/%.2f" % (
            MINF["spread_thr"], MINF["spread_hi"], MINF["spread_lo"], MINF["b2b_hi"], MINF["b2b_lo"], MINF["ramp0"], MINF["ramp1"], MINF["ramp2"]))
    if cfg["nba"].get("enabled"):
        safe("NBA", build_nba, app, nba_logs, upcoming, previews, teams, today, odds_cache, hist, calib_factors(state, "nba"), matches,
             store.read_json("lines_hist.json", {}), rosters=rosters)
    if eul_on:
        app["eul"] = {"games": [], "players": []}
        hist["eul"] = {}
        for s_, p_, l_, ev_ in upcoming:  # quote di partita (The Odds API), se scaricate
            if s_ == "eul" and (odds_cache.get("eul_g") or {}).get(ev_["id"]):
                ev_["odds"] = odds_cache["eul_g"][ev_["id"]]
        safe("Eurolega", build_nba, app, eul_logs, upcoming, previews, teams, today, odds_cache, hist, calib_factors(state, "eul"), matches,
             None, "eul")
        # in Italia sull'Eurolega si giocano solo punti, rimbalzi, assist e triple: il resto non si mostra
        keep_m = set(cfg["eul"].get("markets", ["pts", "reb", "ast", "fg3m"]))
        for p_ in app["eul"]["players"]:
            for k_ in ("mk", "a30", "of", "odds", "oo"):
                if isinstance(p_.get(k_), dict):
                    p_[k_] = {m: v for m, v in p_[k_].items() if m in keep_m}
        for k_ in ("dvp",):
            if isinstance(app["eul"].get(k_), dict):
                app["eul"][k_] = {m: v for m, v in app["eul"][k_].items() if m in keep_m}
        for pg_, d_ in (app["eul"].get("dvpp") or {}).items():
            app["eul"]["dvpp"][pg_] = {m: v for m, v in d_.items() if m in keep_m}
        ph_ = state.get("eul_photos", {})
        lg_ = {t: v.get("logo") for t, v in teams.get("eul", {}).items()}
        for p_ in app["eul"]["players"]:
            if ph_.get(p_["id"]):
                p_["ph"] = ph_[p_["id"]]
        app["eulTeams"] = {t: v for t, v in lg_.items() if v}
        for g_ in app["eul"]["games"]:
            g_["hlg"], g_["alg"] = lg_.get(g_["hi"], ""), lg_.get(g_["ai"], "")
            g_["hn"] = teams["eul"].get(g_["hi"], {}).get("name", g_.get("hn"))
            g_["an"] = teams["eul"].get(g_["ai"], {}).get("name", g_.get("an"))
    if cfg["soccer"].get("enabled"):
        safe("calcio", build_soccer, app, soc_logs, matches, upcoming, previews, teams, today, odds_cache, hist,
             calib_factors(state, "soccer"))
        # foto dei calciatori che ESPN non ha (TheSportsDB / Wikipedia), cercate una volta e tenute in archivio
        if not args.no_odds:
            ph = store.read_json("photos.json", {})
            safe("foto", photos.fill, app["soccer"]["players"], ph, today, int(cfg["soccer"].get("photos_per_run", 80)), log)
            store.write_json("photos.json", ph, compact=True)
    results = safe("risultati", build_results, nba_logs, soc_logs, matches, today, us_logs, t_matches, eul_logs) or {"nba": {}, "soccer": {}}
    # autocalibrazione: prima misura le previsioni passate, poi salva quelle nuove
    ev_logs = {"nba": nba_logs, "soccer": soc_logs}
    if eul_on:
        ev_logs["eul"] = eul_logs
    ev_logs.update(us_logs)
    safe("calibrazione", calib.evaluate, state, ev_logs, results, today)
    safe("calibrazione", calib.record, state, app, now, {sp: calib_factors(state, sp) for sp in ("nba", "soccer", "nfl", "mlb", "nhl", "eul")})
    diag = safe("diagnostica", build_diag, cfg, app, nba_logs, soc_logs, matches, upcoming, state, today) or {}
    diag["calib"] = safe("diagnostica", calib.report, state, today)
    safe("quote d'apertura", opening_odds, app, now)
    state.pop("nfl_vk", None)  # vecchia correzione NFL (distribuzioni allargate), sostituita dal peso modello/mercato
    notify.MW = dict(state.get("mkt_w") or {})
    notify.MWM = dict(state.get("mkt_wm") or {})  # peso per tipo di prop (dove batte il mercato da solo)
    notify.CAL = dict(state.get("pcal") or {})  # peso modello/mercato per sport (linee vere)
    # lista nera / in forma: comandi al bot Telegram, valgono su tutti i dispositivi e per gli avvisi
    liste.init(state, cfg)
    safe("liste giocatori", liste.read_telegram, state, log)
    notify.BLACK = liste.keys(state, "nera")
    notify.FOCUS = tuple(cfg.get("focus") or notify.FOCUS)
    notify.MY_BOOKS = tuple(cfg.get("my_books") or ())
    app["liste"] = {"nera": list(state["liste"]["nera"]), "forma": list(state["liste"]["forma"])}
    if state.get("tg_bot"):
        app["tgbot"] = state["tg_bot"]
    app["mw"] = dict(notify.MW)
    app["pcal"] = dict(notify.CAL)
    app["mwm"] = dict(notify.MWM)
    safe("allarme Swift (invio)", swift.alert, app, sw_new, sw_snap, state, now, teams, log, hist)
    safe("allarme Swift (risultati)", swift.track_update, app, now, nba_logs)
    if tg_found:
        safe("notizie Telegram (rientri)", tgnews.back_in, tg_found, espn_inj, state, now, teams, log)
    safe("avvisi Telegram", notify.run, app, state, now, log)
    # preferiti (❤️) di tutti gli account: avviso quando la linea o la quota si muove
    safe("preferiti: linea mossa", follow.run, app, state, now, cfg.get("supabase_url", ""), log)
    if "nfl" in us_logs and us_logs["nfl"]:
        bt = safe("controllo NFL", backtest.nfl, us_logs["nfl"], today)
        if bt:
            app.setdefault("bt", {})["nfl"] = bt
            store.write_json("backtest.json", {"data": app["generated"], "nfl": bt})
            for k_ in ("vecchio", "nuovo"):
                if k_ in bt:
                    log("Controllo NFL %s: %d prove, previsto %.0f%% uscito %.0f%%, Over>=55%% nel %.0f%% dei casi" % (
                        k_, bt[k_]["n"], bt[k_]["p"] * 100, bt[k_]["y"] * 100, bt[k_]["over55"] * 100))
    for sp_, lg_ in (("nba", nba_logs), ("eul", eul_logs if eul_on else [])):
        if not lg_:
            continue
        btb = safe("controllo " + sp_, backtest.basket, lg_, today, sp_)
        if btb:
            app.setdefault("bt", {})[sp_] = btb
            for k_ in ("vecchio", "nuovo"):
                c_ = (btb.get(k_) or {}).get("contorno")
                if c_:
                    log("Controllo %s %s (contorno): %d prove, previsto %.0f%% uscito %.0f%%, scarto %+.0f%%" % (
                        sp_, k_, c_["n"], c_["p"] * 100, c_["y"] * 100, c_["bias"] * 100))
    if app.get("bt"):
        store.write_json("backtest.json", dict({"data": app["generated"]}, **{k: v for k, v in app["bt"].items() if k != "real"}))
    if state.get("nba_calib_ver") != 2:
        # NBA/Eurolega: cambiata la partenza delle proiezioni -> l'autocalibrazione imparata col metodo vecchio si azzera
        for sp_ in ("nba", "eul"):
            state.get("calib", {}).pop(sp_, None)
        state["nba_calib_ver"] = 2
    if state.get("nfl_calib_ver") != 2:
        # NFL: l'autocalibrazione era stata imparata su uno storico senza le partite a zero (giocatori di contorno
        # sovrastimati -> correzione verso il basso applicata a tutti, anche ai migliori): si riparte da zero
        state.get("calib", {}).pop("nfl", None)
        state["nfl_calib_ver"] = 2
    if state.get("track_ver") != 2:
        # storico dei consigli azzerato (le giocate prima della correzione delle quote "fantasy" a 2.00 erano falsate)
        store.write_json("picks.json", {})
        state["track_ver"] = 2
        log("Storico consigli: azzerato, riparte da oggi")
    safe("storico consigli", track.update, app, now, matches, dict(ev_logs), log)
    safe("resoconto settimanale", weekly.run, state, now, log)
    safe("pagine squadra", team_pages, app, matches, teams, soc_logs)
    safe("riepilogo", pregame_snapshots, app, now)
    # linee vere dei bookmaker con la proiezione di quel momento: dopo le partite, il controllo che conta davvero
    arch = safe("archivio linee", linearch.snapshot, app, now)
    if arch:
        # allarmi Swift: quanto dello spostamento previsto dal modello si vede davvero nel mercato
        ks = safe("Swift: spostamento contro mercato", swift.calib_shift, arch, (state.get("pcal") or {}).get("nba"))
        if ks:
            state.setdefault("swift", {})["k"] = ks
    if (state.get("swift") or {}).get("k"):
        swift.K_SHIFT = float(state["swift"]["k"]["k"])
        app.setdefault("bt", {})["swift_k"] = state["swift"]["k"]
    if arch and results:
        # linee di chiusura delle partite gia' iniziate (ultimi 7 giorni): la Bankroll misura il CLV delle tue giocate
        safe("chiusure per la bankroll", linearch.closing_to_results, arch, results, now)
    if arch:
        real = safe("controllo linee vere", linearch.evaluate, arch, dict(ev_logs), 0.05, state.get("mkt_w"))
        if real:
            app.setdefault("bt", {})["real"] = real
            # peso del modello rispetto al mercato, per sport, stimato sulle linee vere (servono almeno 300 prove)
            mw = state.setdefault("mkt_w", {})
            pcal = state.setdefault("pcal", {})
            for sp_, x in real.items():
                wf = x.get("wfit")
                ct = x.get("calib")
                if ct and ct.get("ok"):
                    # correzione stimata sul periodo vecchio e migliore su quello nuovo: si usa, e il peso rispetto al
                    # mercato e' quello ricalcolato con le probabilita' corrette
                    pcal[sp_] = ct["pm"] or [ct["a"], ct["b"]]
                    # peso prudente: non oltre quello che regge sul periodo di prova (su tutto il periodo verrebbe gonfiato)
                    mw[sp_] = min(ct["w_cal"], ct["w_test_cal"])
                    # tipi di prop dove il modello, stimato sul periodo vecchio, batte il mercato su quello nuovo
                    # tutti i tipi misurati: peso vero dove batte il mercato, 0 dove no (cosi' non ereditano il peso
                    # dello sport, che puo' oscillare intorno al 15%); quelli non misurati usano il peso dello sport
                    all_m = {m_: (v_["w"] if v_.get("ok") else 0.0) for m_, v_ in (ct.get("wm") or {}).items()}
                    ok_m = {m_: w_ for m_, w_ in all_m.items() if w_ > 0}
                    if all_m:
                        state.setdefault("mkt_wm", {})[sp_] = all_m
                    else:
                        state.setdefault("mkt_wm", {}).pop(sp_, None)
                    if ok_m:
                        log("Linee vere %s: valore riattivato solo per %s" % (sp_.upper(), ", ".join("%s (peso %.2f)" % kv for kv in ok_m.items())))
                    log("Linee vere %s: correzione modello %s a=%.3f b=%.3f (errore %.4f -> %.4f sul periodo di prova), peso %.2f" % (
                        sp_.upper(), "per mercato" if ct.get("pm") else "generale", ct["a"], ct["b"], ct["ll_raw"], ct["ll_cal"], ct["w_cal"]))
                elif wf and wf["n"] >= 300:
                    pcal.pop(sp_, None)
                    state.setdefault("mkt_wm", {}).pop(sp_, None)
                    mw[sp_] = wf["w"]
                    log("Linee vere %s: peso del modello %.2f (su %d prove)" % (sp_.upper(), wf["w"], wf["n"]))
            app["mw"] = dict(mw)
            app["pcal"] = dict(pcal)
            notify.MWM = dict(state.get("mkt_wm") or {})
            app["mwm"] = dict(notify.MWM)
            for sp_, x in real.items():
                log("Linee vere %s: %s%s%s" % (sp_.upper(),
                    ("%d prove, previsto %.0f%% uscito %.0f%%" % (x["n"], x["p"] * 100, x["y"] * 100)) if "n" in x else "nessun risultato ancora",
                    (", valore %d: rendimento %+.0f%% (migliore) / %+.0f%% (mediana)" % (x["picks"]["n"], x["picks"]["roi"] * 100, x["picks"]["roi_med"] * 100)) if "picks" in x else "",
                    (", CLV %d: a favore %.0f%%, contro %.0f%%" % (x["clv"]["n"], x["clv"]["pro"] * 100, x["clv"]["contro"] * 100)) if "clv" in x else ""))
    # calcio 1X2: peso del modello rispetto al mercato (quote di chiusura e risultati)
    safe("calcio 1X2 mercato", x12.update, app, state, now, matches, log)
    # squadre USA (vincente, handicap, totali): peso del modello rispetto al mercato; finche' non e' misurato niente valore
    safe("squadre USA mercato", usteam.update, app, state, now, matches, log)
    app["books"] = {k: [v.get("it", 0), v.get("src", [])] for k, v in store.read_json("books_seen.json", {}).items()}
    diag["errors"] = ERRORS
    app["errors"] = ERRORS
    secure.write_outputs(OUT_DIR, {"app": app, "hist": hist, "results": results, "diag": diag})
    state["queue"] = [list(q) for q in queue if q[3]["id"] not in processed[q[0]] and q[3]["date"][:10] >= cutoff]
    state["last_run"] = app["generated"]
    store.write_json("state.json", state)
    for sp in US:
        log("%s: %d giocatori nelle prossime partite" % (sp.upper(), len(app[sp]["players"])))
    log("Fatto in %.0fs. Richieste: %d, errori: %d. Giocatori NBA: %d, calcio: %d, partite calcio: %d" % (
        time.time() - t_start, net.STATS["requests"], net.STATS["errors"],
        len(app["nba"]["players"]), len(app["soccer"]["players"]), len(app["soccer"]["matches"])))
    remaining = len([q for q in queue if q[3]["id"] not in processed[q[0]]])
    if remaining > 0:
        log("Restano %d tabellini: verranno scaricati nelle prossime esecuzioni." % remaining)


# ====================================================================== quote
def q1_cols(r):
    """Punti, rimbalzi, assist del 1° quarto in coda alla riga (vuoto se il dato manca)."""
    return [int(r["q1p"]), int(r["q1r"]), int(r["q1a"])] if "q1p" in r else []


Q1_MAP = {"q1p": "pts", "q1r": "reb", "q1a": "ast"}


ERRORS = []


def safe(label, fn, *a, **kw):
    """Esegue una parte del lavoro; se si rompe lo scrive nel registro e va avanti con il resto
    (un errore nell'hockey non deve bloccare NBA e calcio)."""
    try:
        return fn(*a, **kw)
    except Exception as e:  # noqa: BLE001
        ERRORS.append("%s: %s" % (label, e))
        log("ERRORE in %s: %s" % (label, e))
        log(traceback.format_exc())
        return None


def team_pages(app, matches, teams, soc_logs=None):
    """Medie delle squadre delle prossime partite (ultime 10 in casa e 10 in trasferta) e ultime 8 partite:
    servono alla pagina squadra dell'app."""
    out = {}
    # calcio: tiri, tiri in porta, cartellini e falli di squadra = somma dei tabellini dei giocatori
    soc_tot = {}
    for r in soc_logs or []:
        k = (r["gid"], str(r["team"]))
        x = soc_tot.setdefault(k, [0, 0, 0, 0])
        x[0] += int(float(r.get("shots") or 0))
        x[1] += int(float(r.get("sot") or 0))
        x[2] += int(float(r.get("yc") or 0)) + int(float(r.get("rc") or 0))
        x[3] += int(float(r.get("fc") or 0))
    lists = [("soccer", app.get("soccer", {}).get("matches", []))] + [(sp, app.get(sp, {}).get("games", [])) for sp in ("nba", "nfl", "mlb", "eul")]
    for sp, games in lists:
        tids = set()
        for g in games:
            for k in ("hi", "ai"):
                if g.get(k):
                    tids.add(str(g[k]))
        if not tids:
            continue
        rows = sorted([m for m in matches if m.get("sport") == sp and m.get("hs") not in (None, "")], key=lambda m: m["date"], reverse=True)
        num = lambda x: float(x) if x not in (None, "") else None
        tn = lambda t: teams.get(sp, {}).get(t, {}).get("name", "?")
        res = {}
        for t in tids:
            mine = [m for m in rows if m["hid"] == t or m["aid"] == t]
            if not mine:
                continue
            d = {"n": tn(t), "last": []}
            for side in ("home", "away"):
                ms = [m for m in mine if (m["hid"] == t) == (side == "home")][:10]
                if not ms:
                    continue
                us, th = ("hs", "as") if side == "home" else ("as", "hs")
                cu, ct = ("hc", "ac") if side == "home" else ("ac", "hc")
                ku, kt = ("hk", "ak") if side == "home" else ("ak", "hk")
                avg = lambda f: (lambda v: round(sum(v) / len(v), 2) if v else None)([num(m.get(f)) for m in ms if num(m.get(f)) is not None])
                st = {"n": len(ms), "gf": avg(us), "ga": avg(th),
                      "w": sum(1 for m in ms if float(m[us]) > float(m[th])), "d": sum(1 for m in ms if float(m[us]) == float(m[th]))}
                if sp == "soccer":
                    st.update({"cf": avg(cu), "ca": avg(ct), "kf": avg(ku), "ka": avg(kt),
                               "o25": sum(1 for m in ms if float(m["hs"]) + float(m["as"]) > 2.5),
                               "gg": sum(1 for m in ms if float(m["hs"]) > 0 and float(m["as"]) > 0)})
                d[side] = st
            if sp == "soccer" and soc_tot:
                # partita per partita (ultime 40: stagione e precedenti): fatti e subiti per il grafico della squadra
                # [data, avversaria, casa, gol fatti, gol subiti, tiri, in porta, angoli, cartellini, falli,
                #  tiri subiti, in porta subiti, angoli subiti, cartellini subiti, falli subiti, campionato, id avversaria]
                gl = []
                for m in mine[:40]:
                    home = m["hid"] == t
                    o = m["aid"] if home else m["hid"]
                    f_, a_ = soc_tot.get((m["gid"], t)), soc_tot.get((m["gid"], o))
                    cu, ct = (m.get("hc"), m.get("ac")) if home else (m.get("ac"), m.get("hc"))
                    ku, kt = (m.get("hk"), m.get("ak")) if home else (m.get("ak"), m.get("hk"))
                    iv = lambda x: int(float(x)) if x not in (None, "") else None
                    gl.append([m["date"], tn(o), int(home), iv(m["hs"] if home else m["as"]), iv(m["as"] if home else m["hs"]),
                               f_[0] if f_ else None, f_[1] if f_ else None, iv(cu), iv(ku) if ku not in (None, "") else (f_[2] if f_ else None), f_[3] if f_ else None,
                               a_[0] if a_ else None, a_[1] if a_ else None, iv(ct), iv(kt) if kt not in (None, "") else (a_[2] if a_ else None), a_[3] if a_ else None,
                               m.get("league", ""), o])
                d["gl"] = gl
            for m in mine[:8]:
                home = m["hid"] == t
                d["last"].append([m["date"], tn(m["aid"] if home else m["hid"]), int(home),
                                  int(float(m["hs"] if home else m["as"])), int(float(m["as"] if home else m["hs"]))])
            res[t] = d
        out[sp] = res
    app["teams"] = out


def opening_odds(app, now):
    """Prima quota vista per ogni esito (1X2 del calcio e prop dei giocatori): l'app mostra se la quota e' scesa o
    salita da allora. Una quota che scende molto di solito vuol dire che ci stanno puntando in tanti."""
    oo = store.read_json("open_odds.json", {})
    for m in app.get("soccer", {}).get("matches", []):
        od = m.get("odds")
        if od and od[0] and od[1] and od[2]:
            k = m["id"]
            # quota mediana dei bookmaker se c'e' (la stessa su cui l'app calcola il valore), altrimenti la sola disponibile
            md = 1 if len(od) > 14 and all(od[12:15]) else 0
            q3 = [od[12], od[13], od[14]] if md else [od[0], od[1], od[2]]
            if k not in oo or oo[k].get("md", 0) != md:
                oo[k] = {"d": m["t"][:10], "v": q3, "md": md}
            m["oo"] = oo[k]["v"]
            # andamento della quota: un punto per ogni cambio (massimo 16)
            h = oo[k].setdefault("h", [])
            cur = [round(x, 2) for x in q3]
            if not h or h[-1][1:] != cur:
                h.append([now.strftime("%m-%dT%H:%M")] + cur)
                oo[k]["h"] = h[-16:]
            if len(oo[k]["h"]) >= 2:
                m["oh"] = oo[k]["h"]
    for sp in ("nba", "nfl", "mlb", "soccer", "eul"):
        t_of = {g["id"]: g["t"] for g in app.get(sp, {}).get("games" if sp != "soccer" else "matches", [])}
        for p_ in app.get(sp, {}).get("players", []):
            for mk, row in (p_.get("odds") or {}).items():
                if not row or not row[1]:
                    continue
                k = "%s|%s|%s" % (p_["g"], p_["id"], mk)
                if k not in oo:
                    oo[k] = {"d": t_of.get(p_["g"], "")[:10], "v": [row[0], row[1]]}
                p_.setdefault("oo", {})[mk] = oo[k]["v"]
    old = (now - dt.timedelta(days=4)).strftime("%Y-%m-%d")
    oo = {k: v for k, v in oo.items() if v.get("d", "") >= old}
    store.write_json("open_odds.json", oo, compact=True)


def pregame_snapshots(app, now):
    """Fotografia di ogni partita prima del via (modello, quote, prop con quota), tenuta 2 giorni.
    Nell'app la sezione "Ultime 24 ore" mostra le giocate che avevano valore e come sono finite."""
    pg = store.read_json("pregame.json", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    keep = (now - dt.timedelta(days=2)).strftime("%Y-%m-%dT%H:%M")
    lists = [("soccer", app.get("soccer", {}).get("matches", []))] + [(sp, app.get(sp, {}).get("games", [])) for sp in ("nba", "nfl", "mlb", "eul")]
    for sp, games in lists:
        players = app.get(sp, {}).get("players", [])
        for g in games:
            if not g.get("t") or g["t"][:16] <= t_now or g.get("live"):
                continue  # gia' iniziata: resta l'ultima fotografia prima del via
            pl = [{k: p_[k] for k in ("id", "n", "t", "o", "g", "h", "st", "pos") if k in p_} |
                  {"mk": {m: v for m, v in p_["mk"].items() if m in p_["odds"]}, "odds": p_["odds"]}
                  for p_ in players if p_.get("g") == g["id"] and p_.get("odds")]
            pg[g["id"]] = {"s": sp, "t": g["t"], "g": {k: v for k, v in g.items() if k not in ("hh", "notes")}, "pl": pl}
    pg = {k: v for k, v in pg.items() if v["t"][:16] >= keep}
    store.write_json("pregame.json", pg, compact=True)
    since = (now - dt.timedelta(hours=36)).strftime("%Y-%m-%dT%H:%M")
    app["recap"] = [v for v in pg.values() if since <= v["t"][:16] <= t_now]


def pos_group(pos):
    """Ruolo NBA in tre gruppi: G (playmaker/guardie), F (ali), C (centri)."""
    p = str(pos or "").upper()
    if not p:
        return ""
    if p.startswith("C"):
        return "C"
    if p.startswith("G") or p in ("PG", "SG"):
        return "G"
    return "F"


TEAM_ALIAS = {"barca": "Barcelona", "barça": "Barcelona"}  # nomi brevi che non somigliano a quello dei bookmaker


def _match_event(events, hn, an, thr=0.34):
    """hn / an: un nome o una lista di nomi della stessa squadra (vale il piu' simile)."""
    def sim(names, other):
        names = names if isinstance(names, (list, tuple)) else [names]
        names = list(names) + [TEAM_ALIAS[n.lower()] for n in names if n and n.lower() in TEAM_ALIAS]
        return max(odds.similar(n, other) for n in names if n) if any(names) else 0.0
    best, score = None, 0.0
    for o in events:
        sh, sa = sim(hn, o.get("home_team", o.get("home", ""))), sim(an, o.get("away_team", o.get("away", "")))
        if sh >= thr and sa >= thr and sh + sa > score:
            best, score = o, sh + sa
    return best


def fetch_odds(cfg, state, today, upcoming, teams, cache):
    """Scarica le quote rispettando il budget giornaliero di crediti di The Odds API.

    NBA (prop giocatori): ogni partita si scarica quando mancano al massimo 14 ore all'inizio, perche' i
    bookmaker pubblicano le prop il giorno della partita. Se la prima volta non c'erano ancora quote,
    si riprova dopo 3 ore; se c'erano, si aggiornano dopo 10 ore. 1 credito per mercato a partita.
    Calcio (1X2): una volta ogni refresh_hours, con i crediti che avanzano.
    """
    oc = cfg["odds"]
    budget = int(oc.get("daily_credit_budget", 15))
    refresh_h = float(oc.get("refresh_hours", 24))
    st = state.get("odds_usage", {})
    now = dt.datetime.utcnow()
    if st.get("date") != iso(today):
        st = {"date": iso(today), "used": 0, "last": st.get("last", ""), "remaining": st.get("remaining")}
    evst = state.setdefault("odds_events", {})
    up_ids = {e["id"] for s_, p_, l_, e in upcoming}
    for gid in [g for g in evst if g not in up_ids]:
        del evst[gid]
    # si parte dalle quote gia' salvate delle partite ancora da giocare
    new = {k: {gid: v for gid, v in (cache.get(k) or {}).items() if gid in up_ids} for k in ("soccer", "nba", "soccer_props", "nfl", "mlb", "nhl", "eul", "eul_g")}

    def remember_rem(rem):
        if rem is not None:
            st["remaining"] = rem

    # ---- NBA prop giocatori
    markets = oc.get("nba_prop_markets", ["player_points"])
    nreg = oc.get("nba_regions", "us")
    cost = len(markets) * len(nreg.split(","))

    def hours_to(ev):
        try:
            return (dt.datetime.fromisoformat(ev["date"][:16].replace("Z", "")) - now).total_seconds() / 3600
        except ValueError:
            return 99

    def due(ev):
        h = hours_to(ev)
        if h > 14 or h < -0.25:
            return False
        rec = evst.get(ev["id"])
        if not rec:
            return True
        age = (now - dt.datetime.fromisoformat(rec["t"])).total_seconds() / 3600
        return age >= (3 if rec.get("n", 0) == 0 else 10)

    if propline.key():
        # PropLine (gratis, 1.000 richieste al giorno): tutti i mercati giocatore di NBA, NFL, MLB e calcio,
        # anche dei bookmaker italiani. Si scarica solo quando ci sono partite in programma (quindi solo in
        # stagione): ogni partita da 48 ore prima dell'inizio (i bookmaker come bet365 pubblicano presto),
        # aggiornata ogni 8 ore se manca piu' di un giorno, ogni 4 ore se mancano 14-24 ore, ogni 2 ore nelle
        # ultime 14. Massimo 200 richieste per giro e 950 al giorno (il limite gratuito e' 1.000).
        pst = state.setdefault("propline_events", {})
        if state.get("propline_ver") != 3:
            # versione corretta della lettura delle linee: via le quote scaricate prima, si riscarica tutto
            pst.clear()
            for k_ in ("nba", "nfl", "mlb", "nhl", "soccer_props"):
                new[k_] = {}
            state["propline_ver"] = 3
        for gid in [g for g in pst if g not in up_ids]:  # partite finite
            del pst[gid]

        def pl_due(e):
            h = hours_to(e)
            if not (-0.25 <= h <= 48):
                return False
            rec = pst.get(e["id"])
            if not rec:
                return True
            every = 2 if h <= 14 else 4 if h <= 24 else 8
            if not rec.get("n"):
                every = min(every, 3)  # niente linee la volta scorsa: si riprova prima
            return (now - dt.datetime.fromisoformat(rec["t"])).total_seconds() >= every * 3600

        evcache = state.setdefault("propline_evcache", {})

        def pl_events(skey, refresh=False):
            # elenco partite di PropLine, tenuto 4 ore (ogni elenco costa una richiesta)
            c = evcache.get(skey)
            if not refresh and c and (now - dt.datetime.fromisoformat(c["t"])).total_seconds() < 4 * 3600:
                return c["ev"]
            evs_ = propline.events(skey) or []
            evcache[skey] = {"t": now.replace(microsecond=0).isoformat(),
                             "ev": [{k: x.get(k) for k in ("id", "home_team", "away_team", "commence_time")} for x in evs_]}
            return evcache[skey]["ev"]

        def pl_cap():
            u = propline.STATS.get("used_today")
            return u is not None and u >= 950
        budget_pl = 200
        groups = []  # (cache key, sport key PropLine, eventi, mercati, riserva, mappa, squadre)
        for sp in ("nba", "nfl", "mlb", "nhl"):
            ev_due = [e for s_, p_, l_, e in upcoming if s_ == sp and pl_due(e)]
            if ev_due:
                skey, mk, core, mp = propline.SPORTS[sp]
                groups.append((sp, skey, ev_due, mk, core, mp, teams.get(sp, {})))
        # Eurolega: solo se PropLine la offre (elenco sport controllato una volta al giorno)
        eul_due = [e for s_, p_, l_, e in upcoming if s_ == "eul" and pl_due(e)]
        if eul_due:
            avail_e = set(state.get("propline_sports", {}).get("keys") or [])
            if not avail_e or state.get("propline_sports", {}).get("date") != iso(today):
                avail_e = set(propline.sports())
                state["propline_sports"] = {"date": iso(today), "keys": sorted(avail_e)}
            skey, mk, core, mp = propline.SPORTS["eul"]
            if skey in avail_e:
                groups.append(("eul", skey, eul_due, mk, core, mp, teams.get("eul", {})))
        soc_due = defaultdict(list)
        for s_, p_, l_, e in upcoming:
            if s_ == "soccer" and l_ in odds.SOCCER_KEYS and pl_due(e):
                soc_due[l_].append(e)
        if soc_due:
            avail = set(state.get("propline_sports", {}).get("keys") or [])
            if not avail or state.get("propline_sports", {}).get("date") != iso(today):
                avail = set(propline.sports())
                state["propline_sports"] = {"date": iso(today), "keys": sorted(avail)}
            for lg, evs_ in soc_due.items():
                sk = odds.SOCCER_KEYS[lg]
                if avail and sk not in avail:
                    continue
                mk, core, mp = propline.SOCCER
                groups.append(("soccer_props", sk, evs_, mk, core, mp, teams.get("soccer", {})))
        for ck, skey, ev_due, mk, core, mp, tnames in groups:
            if budget_pl <= 0 or pl_cap():
                break
            pevs = pl_events(skey)
            fresh_ev = False
            for ev in sorted(ev_due, key=lambda e: e["date"]):
                if budget_pl <= 0 or pl_cap():
                    break
                hn = tnames.get(ev["home"]["id"], {}).get("name", "") or ev["home"].get("name", "")
                an = tnames.get(ev["away"]["id"], {}).get("name", "") or ev["away"].get("name", "")
                thr = 0.5 if ck not in ("soccer_props", "eul") else 0.34
                if ck == "eul":  # nome breve e nome completo (es. "Barca" / "FC Barcelona"): vale il piu' simile
                    hn, an = [ev["home"].get("short"), hn], [ev["away"].get("short"), an]
                match = _match_event(pevs, hn, an, thr) if pevs else None
                if not match and not fresh_ev:
                    pevs, fresh_ev = pl_events(skey, True), True  # partita nuova: elenco aggiornato
                    match = _match_event(pevs, hn, an, thr) if pevs else None
                nm_ = lambda x: x[0] or x[1] if isinstance(x, list) else x
                if not match:
                    log("PropLine %s %s – %s: partita non trovata nell'elenco del fornitore" % (ck, nm_(an), nm_(hn)))
                    continue
                rows = propline.event_props(match["id"], skey, mk, core, mp)
                budget_pl -= 1
                pst[ev["id"]] = {"t": now.replace(microsecond=0).isoformat(), "n": len(rows)}
                if rows:
                    new.setdefault(ck, {})[ev["id"]] = [[r["player"], r["m"], r["line"], r["over"], r["under"], r["book"], r.get("fair"), r.get("nb", 0), r.get("med"), r.get("b365"), r.get("med_u"), r.get("b365_u"), r.get("per") or {}] for r in rows]
                log("PropLine %s %s – %s: %d linee" % (ck, nm_(an), nm_(hn), len(rows)))
        st["propline_used"] = propline.STATS.get("used_today")
        if propline.STATS.get("sample") is not None:
            # campione piccolo in un file a parte dell'archivio, per controllare il formato delle risposte
            first = next(iter(new.get("nba", {}).items()), (None, []))
            store.write_json("propline_debug.json", {"t": now.replace(microsecond=0).isoformat(), "sample": propline.STATS["sample"],
                                                     "nba_game": first[0], "nba_rows": first[1][:40]})
    nba_due = sorted([e for s_, p_, l_, e in upcoming if s_ == "nba" and due(e) and not propline.key()], key=lambda e: e["date"])
    if odds.key() and markets and nba_due and st["used"] + cost <= budget:
        evs = odds.nba_events()
        for ev in nba_due:
            if st["used"] + cost > budget:
                break
            hn = teams["nba"].get(ev["home"]["id"], {}).get("name", "")
            an = teams["nba"].get(ev["away"]["id"], {}).get("name", "")
            match = _match_event(evs, hn, an, 0.5)
            if not match:
                continue
            odds.LAST["cost"] = None
            rows, rem = odds.nba_props(match["id"], markets, nreg)
            st["used"] += odds.LAST["cost"] if odds.LAST.get("cost") is not None else cost
            remember_rem(rem)
            evst[ev["id"]] = {"t": now.replace(microsecond=0).isoformat(), "n": len(rows)}
            if rows:
                new["nba"][ev["id"]] = [[r["player"], r["m"], r["line"], r["over"], r["under"], r["book"], r.get("fair"), r.get("nb", 0), r.get("med"), r.get("b365"), r.get("med_u"), r.get("b365_u")] for r in rows]
            log("Quote NBA %s – %s: %d linee" % (an, hn, len(rows)))

    # ---- Eurolega: vincente, handicap e totale (3 crediti), una volta ogni refresh_hours se ci sono partite entro 36 ore
    eul_soon = [e for s_, p_, l_, e in upcoming if s_ == "eul" and -0.25 <= hours_to(e) <= 36]
    est = state.setdefault("eul_lines", {})
    eul_fresh = est.get("t") and (now - dt.datetime.fromisoformat(est["t"])).total_seconds() < float(oc.get("eul_refresh_hours", 12)) * 3600
    ecost = 3 * len(oc.get("eul_regions", "eu").split(","))
    if odds.key() and eul_soon and not eul_fresh and oc.get("eul_lines", True) and st["used"] + ecost <= budget:
        odds.LAST["cost"] = None
        rows, rem = odds.basket_lines("basketball_euroleague", oc.get("eul_regions", "eu"))
        st["used"] += odds.LAST["cost"] if odds.LAST.get("cost") is not None else ecost
        remember_rem(rem)
        est["t"] = now.replace(microsecond=0).isoformat()
        def sim_t(t, nm):  # nome completo con sponsor o nome breve, il migliore dei due
            al = TEAM_ALIAS.get((t.get("short") or "").lower(), "")
            return max(odds.similar(t.get("name", ""), nm), odds.similar(t.get("short", ""), nm), odds.similar(al, nm) if al else 0.0)
        for ev in eul_soon:
            best, sc = None, 0.0
            for o in rows:
                a_, b_ = sim_t(ev["home"], o["home_team"]), sim_t(ev["away"], o["away_team"])
                if a_ >= 0.4 and b_ >= 0.4 and a_ + b_ > sc:
                    best, sc = o, a_ + b_
            if best:
                new["eul_g"][ev["id"]] = {"h": best["h"], "a": best["a"], "spread": best["spread"], "ou": best["ou"], "book": best["book"]}
        log("Quote Eurolega: %d partite su %d" % (sum(1 for e in eul_soon if e["id"] in new["eul_g"]), len(eul_soon)))

    # ---- calcio 1X2 (con i crediti che avanzano, una volta ogni refresh_hours): solo i campionati
    # che The Odds API copre, prima quelli principali
    last = st.get("last") or ""
    fresh = last and (now - dt.datetime.fromisoformat(last)).total_seconds() < refresh_h * 3600
    region = oc.get("regions", "eu")
    cost_region = len(region.split(","))
    by_league = defaultdict(list)
    for s_, p_, l_, e_ in upcoming:
        if s_ == "soccer":
            by_league[l_].append(e_)
    if odds.key() and oc.get("soccer_h2h", True) and not fresh:
        prio = ["ita.1", "uefa.champions", "uefa.europa", "uefa.europa.conf", "eng.1", "esp.1", "ger.1", "fra.1", "ita.2"]
        lgs = [lg for lg in by_league if lg in odds.SOCCER_KEYS]
        lgs.sort(key=lambda lg: (prio.index(lg) if lg in prio else len(prio), lg))
        done = 0
        for lg in lgs:
            if st["used"] + cost_region > budget:
                break
            odds.LAST["cost"] = None
            rows, rem = odds.soccer_h2h(lg, region)
            st["used"] += odds.LAST["cost"] if odds.LAST.get("cost") is not None else cost_region
            remember_rem(rem)
            done += 1
            for ev in by_league[lg]:
                hn = teams["soccer"].get(ev["home"]["id"], {}).get("name", "")
                an = teams["soccer"].get(ev["away"]["id"], {}).get("name", "")
                best = _match_event(rows, hn, an)
                if best:
                    new["soccer"][ev["id"]] = [best["o1"], best["ox"], best["o2"], best["book"], best.get("f1"), best.get("fx"), best.get("f2"),
                                              best["b1"], best["bx"], best["b2"], best["ref"], best["nb"],
                                              # 12-14 quota mediana dei bookmaker, 15-17 bet365 (se c'e')
                                              best.get("m1"), best.get("mx"), best.get("m2"), best.get("k1"), best.get("kx"), best.get("k2"),
                                              # 18 quote una per una dei bookmaker utili in Italia {nome: [1, X, 2]}
                                              best.get("per") or {}]
        if done:
            st["last"] = now.replace(microsecond=0).isoformat()

    # ---- calcio prop giocatori (facoltative, consumano molti crediti)
    smarkets = oc.get("soccer_prop_markets", [])
    sreg = oc.get("soccer_prop_regions", "us")
    cost = len(smarkets) * len(sreg.split(","))
    if odds.key() and smarkets and not fresh:
        for lg in sorted(by_league):
            sk = odds.SOCCER_KEYS.get(lg)
            if not sk or st["used"] + cost > budget:
                continue
            evs = odds.events(sk)
            for ev in sorted(by_league[lg], key=lambda e: e["date"]):
                if st["used"] + cost > budget:
                    break
                hn = teams["soccer"].get(ev["home"]["id"], {}).get("name", "")
                an = teams["soccer"].get(ev["away"]["id"], {}).get("name", "")
                match = _match_event(evs, hn, an)
                if not match:
                    continue
                odds.LAST["cost"] = None
                rows, rem = odds.event_props(sk, match["id"], smarkets, sreg, odds.SOCCER_PROP_MAP)
                st["used"] += odds.LAST["cost"] if odds.LAST.get("cost") is not None else cost
                remember_rem(rem)
                new["soccer_props"][ev["id"]] = [[r["player"], r["m"], r["line"], r["over"], r["under"], r["book"], r.get("fair"), r.get("nb", 0), r.get("med"), r.get("b365"), r.get("med_u"), r.get("b365_u")] for r in rows]
    log("Quote: %d crediti usati oggi su %d%s" % (st["used"], budget,
        "" if st.get("remaining") is None else ", %d rimasti nel mese" % st["remaining"]))
    state["odds_usage"] = st
    return new


def name_key(n):
    t = odds.norm(n)
    return " ".join(x for x in t if x not in ("jr", "sr", "ii", "iii", "iv"))


# ====================================================================== NBA
AVAIL = (("out", 0.0), ("doubtful", 0.25), ("questionable", 0.5), ("day-to-day", 0.75), ("game time", 0.6), ("probable", 0.9))


MINF = dict(minuti.ATTUALE)  # fattori dei minuti (engine/minuti.py: si aggiornano con la prova giornaliera)


class _Ramp(dict):
    """Minuti dopo un infortunio: quota dei minuti di prima, per partite gia' giocate dal rientro (da MINF)."""
    def __getitem__(self, n):
        return MINF["ramp%d" % n]


RAMP = _Ramp()


def return_ramp(games, tg, missed_now, today, season_start=None):
    """Rientro da un'assenza di almeno 3 partite di squadra: nelle prime partite gli allenatori limitano i minuti.
    Ritorna (minuti attesi, nota) oppure None se il giocatore non sta rientrando.
    games: partite del giocatore dalla piu' recente; tg: partite della squadra [(gid, data)] in ordine;
    missed_now: partite di squadra saltate subito prima di oggi.
    Caso inizio stagione: chi salta le prime partite della stagione (infortunato dall'estate) e poi rientra e' un
    rientro anche se nel frattempo ha cambiato squadra: le partite saltate sono quelle della squadra di adesso
    dall'inizio della stagione al suo esordio."""
    def dmean(rows):
        mins = [float(r["min"]) for r in rows[:10]]
        return models.wmean(mins, models.decay_weights(len(mins), 4)) if mins else 0.0
    dates = [d for _, d in tg]
    if missed_now >= 3:
        if (today - dt.date.fromisoformat(games[0]["date"])).days > 60:
            return None  # assenza lunghissima o fine stagione: se ne occupa gia' il filtro sugli assenti
        base = dmean(games)
        return base * RAMP[0], "Rientra dopo %d partite saltate: minuti limitati (%.0f invece di %.0f)" % (missed_now, base * RAMP[0], base)
    for i in range(min(2, len(games) - 1)):
        a, b = games[i + 1]["date"], games[i]["date"]
        if season_start and a < season_start <= b:
            # prima partita della stagione: contano le partite della squadra di adesso giocate senza di lui
            gap = sum(1 for d in dates if season_start <= d < b)
        elif (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days > 120 or games[i + 1].get("team") != games[i].get("team"):
            break  # pausa estiva senza partite saltate o cambio di squadra a stagione in corso: non un infortunio
        else:
            gap = sum(1 for d in dates if a < d < b)
        if gap >= 3:
            n = i + 1  # partite gia' giocate dal rientro
            base = dmean(games[i + 1:])
            post = sum(float(r["min"]) for r in games[:n]) / n
            exp = min(base, max(base * RAMP[n], post))
            return exp, "Rientrato da %d partit%s dopo %d saltate: minuti in risalita (%.0f, prima %.0f)" % (
                n, "a" if n == 1 else "e", gap, exp, base)
    return None


def availability(status):
    s = (status or "").lower()
    for k, v in AVAIL:
        if s.startswith(k):
            return v
    return 1.0


def spread_home(odds, home_abbr, away_abbr):
    """Handicap della squadra di casa (negativo = favorita) dalle quote ESPN."""
    if not odds:
        return None
    det = str(odds.get("details") or "")
    parts = det.replace("+", " +").split()
    if len(parts) >= 2:
        try:
            v = float(parts[-1])
            ab = parts[0].upper()
            if ab == str(home_abbr).upper():
                return v
            if ab == str(away_abbr).upper():
                return -v
        except ValueError:
            pass
    sp = odds.get("spread")
    return float(sp) if sp not in (None, "") else None


ASSENZE_V2 = False  # config "assenze_v2": minuti e palloni degli assenti per ruolo + storico (si accende dopo la prova)


def trend_up(games, today):
    """Etichetta "In crescita": nelle ultime 4 partite piu' minuti o piu' produzione (P+R+A) delle 10 prima.
    games: partite del giocatore dalla piu' recente. None se non c'e' una crescita netta."""
    if len(games) < 12 or games[0]["date"] < (today - dt.timedelta(days=10)).isoformat():
        return None
    g4, g10 = games[:4], games[4:14]
    mn = lambda gs: sum(float(g["min"]) for g in gs) / len(gs)
    pra = lambda gs: sum(float(g["pts"]) + float(g["reb"]) + float(g["ast"]) for g in gs) / len(gs)
    m4, m10, p4, p10 = mn(g4), mn(g10), pra(g4), pra(g10)
    if m4 < 18 or min(float(g["min"]) for g in g4) < 10:
        return None
    if m4 - m10 >= 4 and m4 >= m10 * 1.15:
        return "In crescita: %.0f minuti nelle ultime 4 partite (prima %.0f)" % (m4, m10)
    if p10 > 0 and p4 >= p10 * 1.25 and p4 - p10 >= 5 and m4 >= m10 - 1:
        return "In crescita: %.0f punti+rimbalzi+assist nelle ultime 4 partite (prima %.0f)" % (p4, p10)
    return None


def build_nba(app, logs, upcoming, previews, teams, today, odds_cache, hist, calib=None, matches=None, lines_hist=None, bsp="nba", rosters=None):
    """Proiezioni NBA.

    1. Tasso per minuto pesato sulle partite recenti, corretto verso la media del ruolo.
    2. Minuti attesi; poi i minuti lasciati liberi dagli assenti (Out / dubbi) vengono ridistribuiti
       ai compagni, fino a 240 minuti di squadra.
    3. Fattori di contesto: difesa avversaria per statistica, casa/trasferta, back-to-back,
       rischio di partita a senso unico (handicap ampio).
    4. Coerenza con la squadra: la somma delle proiezioni deve tornare con i punti attesi della squadra
       (dalle quote ESPN se presenti, altrimenti dalla media), lo stesso per rimbalzi e assist.
    5. Autocalibrazione: correzione per mercato in base agli errori delle ultime settimane.
    Vale anche per l'Eurolega (bsp="eul"): partite da 40 minuti, quindi 200 minuti di squadra.
    """
    team_min = 240 if bsp == "nba" else 200
    a_idx = assenze.TeamIndex(logs) if ASSENZE_V2 else None
    s_month = 10 if bsp == "nba" else 9
    if not logs:
        return
    calib = calib or {}
    markets = models.NBA_MARKETS
    base = models.NBA_BASE
    since_long = iso(today - dt.timedelta(days=365))
    priors = models.league_priors("nba", logs, markets, since_long)
    since_opp = iso(today - dt.timedelta(days=150))
    if len(set(r["gid"] for r in logs if r["date"] >= since_opp)) < 300:
        since_opp = since_long
    opp_f, home_f = models.opponent_factors(logs, markets, since_opp, k=15)
    season_start = dt.date(today.year if today.month >= s_month else today.year - 1, s_month, 1).isoformat()

    by_player = defaultdict(list)
    tg_set = defaultdict(dict)
    tot = defaultdict(lambda: defaultdict(float))  # (gid, team) -> somme statistiche
    for r in logs:
        by_player[r["pid"]].append(r)
        tg_set[r["team"]][r["gid"]] = r["date"]
        t_ = tot[(r["gid"], r["team"])]
        for b in base:
            t_[b] += float(r[b])
        t_["_opp"] = r["opp"]
        t_["_date"] = r["date"]
    team_games = {t: sorted(d.items(), key=lambda x: x[1]) for t, d in tg_set.items()}
    for pid in by_player:
        by_player[pid].sort(key=lambda r: r["date"], reverse=True)
    current = defaultdict(list)
    team_of = {pid: games[0]["team"] for pid, games in by_player.items()}
    # infortunati scambiati mentre erano fermi: nei tabellini hanno ancora la squadra vecchia, il referto infortuni
    # ESPN li mette sotto quella nuova -> li sposto (cosi' contano come assenti / rientri nella squadra giusta)
    moved = {}
    for sport_, _, _, ev_ in upcoming:
        if sport_ != bsp:
            continue
        for pid, tid_ in (previews.get(ev_["id"], {}).get("injt") or {}).items():
            if pid in team_of and tid_ and team_of[pid] != tid_ and tid_ in tg_set:
                moved[pid] = (team_of[pid], tid_)
                team_of[pid] = tid_
    # rose attuali ESPN (solo squadre che giocano a breve): chi e' nella rosa di un'altra squadra passa a quella;
    # chi non e' piu' nella rosa della sua squadra (tagliato o ceduto a una squadra che non gioca) esce
    ros_of = {}
    for tid_, ids_ in (rosters or {}).items():
        for pid in ids_:
            ros_of[str(pid)] = tid_
    gone = []
    for pid in list(team_of):
        t_new = ros_of.get(pid)
        if t_new and t_new != team_of[pid] and t_new in tg_set:
            moved[pid] = (team_of[pid], t_new)
            team_of[pid] = t_new
        elif not t_new and team_of[pid] in (rosters or {}) and pid not in moved:
            gone.append(pid)
    for pid in gone:
        team_of.pop(pid, None)
    for pid, t_ in team_of.items():
        current[t_].append(pid)
    # medie di squadra (ultime 15): statistiche fatte e punti subiti
    team_avg = {}
    for t, gl in team_games.items():
        last = [g for g, _ in gl[-15:]]
        if not last:
            continue
        rows = [tot[(g, t)] for g in last]
        allowed = [tot.get((g, rows[i]["_opp"]), {}).get("pts", 0.0) for i, g in enumerate(last)]
        team_avg[t] = {b: sum(r_[b] for r_ in rows) / len(rows) for b in base}
        team_avg[t]["allowed"] = sum(allowed) / len(allowed) if allowed else team_avg[t]["pts"]
    lg_pts = sum(v["pts"] for v in team_avg.values()) / max(1, len(team_avg))
    nba_m = [m for m in (matches or []) if m.get("sport") == bsp]
    tstr = models.team_strengths(nba_m, iso(today), half_life_days=60, prior_games=6) if nba_m else None

    tabbr = lambda tid: teams[bsp].get(tid, {}).get("abbr", "?")
    # quanto concede ogni difesa per mercato (1 = media): serve alla classifica DvP nell'app
    # solo le 30 squadre vere (con almeno 10 partite nell'archivio): fuori All-Star e squadre di esibizione
    real_t = [t for t in opp_f if tabbr(t) != "?" and len(team_games.get(t, [])) >= 10]
    app[bsp]["dvp"] = {m: {tabbr(t): round(opp_f[t].get(m, 1.0), 3) for t in real_t} for m in markets}
    # storico della difesa per ruolo: cosa ha concesso ogni squadra a guardie, ali e centri nelle ultime 10 partite
    # [data, avversario, in casa, {G: [statistiche base], F: [...], C: [...]}] + media lega per partita per ruolo
    agg = defaultdict(lambda: defaultdict(lambda: [0.0] * len(base)))
    meta_d = {}
    who = defaultdict(lambda: defaultdict(list))
    gidx = {}
    for r in logs:
        if r["date"] < since_opp:
            continue
        pg = pos_group(r.get("pos", ""))
        if not pg:
            continue
        key = (r["opp"], r["gid"])
        meta_d[key] = (r["date"], r["team"], 1 - int(float(r.get("home") or 0)))
        v = agg[key][pg]
        for i, b_ in enumerate(base):
            v[i] += float(r[b_])
        if float(r.get("min") or 0) >= 8:
            # chi ha giocato in quel ruolo: cognome, minuti, titolare, statistiche
            # [nome, minuti, titolare, statistiche (7), media delle 10 partite precedenti (7), linee del bookmaker {mercato: [linea, quota over]}]
            nm = str(r.get("name", "?"))
            parts_ = nm.split(" ")
            short = (parts_[0][:1] + ". " + " ".join(parts_[1:])) if len(parts_) > 1 else nm
            if r["pid"] not in gidx:
                gidx[r["pid"]] = {g_["gid"]: i_ for i_, g_ in enumerate(by_player.get(r["pid"], []))}
            i0 = gidx[r["pid"]].get(r["gid"])
            prev = by_player.get(r["pid"], [])[i0 + 1:i0 + 11] if i0 is not None else []
            avg_p = [round(sum(float(g_[b_]) for g_ in prev) / len(prev), 1) for b_ in base] if prev else []
            ln = {m_: v_ for m_, v_ in ((lines_hist or {}).get(r["gid"]) or {}).get("p", {}).get(name_key(nm), {}).items()
                  if m_ in ("pts", "reb", "ast", "fg3m", "pra", "pr", "pa", "ra", "blk", "stl")}
            who[key][pg].append([short, round(float(r["min"])), int(float(r.get("starter") or 0))] + [int(float(r[b_])) for b_ in base] + [avg_p, ln])
    lg_sum = defaultdict(lambda: [0.0] * len(base))
    for key, d in agg.items():
        for pg, v in d.items():
            for i in range(len(base)):
                lg_sum[pg][i] += v[i]
    n_tg = max(1, len(agg))
    app[bsp]["dvpavg"] = {pg: [round(x / n_tg, 2) for x in v] for pg, v in lg_sum.items()}
    by_def = defaultdict(list)
    for (d_tid, gid), d in agg.items():
        by_def[d_tid].append((meta_d[(d_tid, gid)], d, gid))
    hist[bsp + "_dvph"] = {}
    for d_tid in real_t:
        rows_ = sorted(by_def.get(d_tid, []), key=lambda x: x[0][0], reverse=True)[:10]
        hist[bsp + "_dvph"][tabbr(d_tid)] = [[m_[0], tabbr(m_[1]), m_[2], {pg: [int(x) for x in v] for pg, v in d.items()},
                                             {pg: sorted(lst, key=lambda x: -x[1])[:4] for pg, lst in who[(d_tid, gid_)].items()}]
                                            for m_, d, gid_ in rows_]
    # quota del 1° quarto sul totale (lega): base per le proiezioni 1Q dei giocatori con pochi dati
    q1_league = {}
    rows_q1 = [r for r in logs if "q1p" in r and r["date"] >= since_long]
    for qk, b in Q1_MAP.items():
        tot_b = sum(float(r[b]) for r in rows_q1)
        q1_league[qk] = sum(float(r[qk]) for r in rows_q1) / tot_b if tot_b > 0 else None
    # DvP per ruolo (come Props.Cash): quanto concede ogni difesa a guardie, ali e centri
    since_d = since_opp
    by_pos = defaultdict(list)
    for r in logs:
        if r["date"] >= since_d:
            by_pos[pos_group(r.get("pos", ""))].append(r)
    app[bsp]["dvpp"] = {}
    for pg, rows_ in by_pos.items():
        if pg and len(rows_) > 500:
            pf, _ = models.opponent_factors(rows_, markets, since_d, k=15)
            app[bsp]["dvpp"][pg] = {m: {tabbr(t): round(pf[t].get(m, 1.0), 3) for t in real_t if t in pf} for m in markets}
    for sport, path, league, ev in upcoming:
        if sport != bsp:
            continue
        pv = previews.get(ev["id"], {})
        inj = pv.get("inj", {})
        odds_ev = ev.get("odds") or {}
        habbr, aabbr = tabbr(ev["home"]["id"]), tabbr(ev["away"]["id"])
        total = odds_ev.get("ou")
        hsp = spread_home(odds_ev, habbr, aabbr)
        game = {"id": ev["id"], "t": ev["date"], "h": habbr, "a": aabbr, "hi": ev["home"]["id"], "ai": ev["away"]["id"],
                "fh": models.team_form(matches or [], bsp, ev["home"]["id"], ev["date"][:10]),
                "fa": models.team_form(matches or [], bsp, ev["away"]["id"], ev["date"][:10]),
                "hn": ev["home"]["name"], "an": ev["away"]["name"], "odds": ev.get("odds"), "tot": total, "sp": hsp}
        if ev.get("state") == "in":
            game["live"] = 1
        hh = models.h2h_rows(matches or [], bsp, ev["home"]["id"], ev["away"]["id"])
        if hh:
            game["hh"] = hh
        eo = pick_keys(bsp, pv.get("pick"))
        if eo:
            game["eo"] = eo
            game["eob"] = pv["pick"].get("book")
        hid_, aid_ = ev["home"]["id"], ev["away"]["id"]
        if tstr and hid_ in tstr["att"] and aid_ in tstr["att"]:
            mh = tstr["avg_h"] * tstr["att"][hid_] * tstr["def"][aid_]
            ma = tstr["avg_a"] * tstr["att"][aid_] * tstr["def"][hid_]
            game.update({"mh": round(mh, 1), "ma": round(ma, 1), "mk": teamus.normal_markets(bsp, mh, ma, hsp, total)})
        app[bsp]["games"].append(game)
        props = {}
        for row in odds_cache.get(bsp, {}).get(ev["id"], []):
            props.setdefault(name_key(row[0]), {})[row[1]] = row[2:]
        for side, opp_side in (("home", "away"), ("away", "home")):
            tid, oid = ev[side]["id"], ev[opp_side]["id"]
            tg = team_games.get(tid, [])
            this_season = [g for g, d in tg if d >= season_start]
            # back-to-back: la squadra ha giocato nelle ultime ~30 ore
            ev_dt = dt.datetime.fromisoformat(ev["date"][:16].replace("Z", ""))
            b2b = bool(tg) and (ev_dt.date() - dt.date.fromisoformat(tg[-1][1])).days <= 1 and tg[-1][1] < ev["date"][:10]
            spread = None if hsp is None else (hsp if side == "home" else -hsp)
            cands = []
            missing = []  # giocatori di rotazione assenti
            fresh = []  # assenti "freschi" (metodo nuovo delle assenze)
            for pid in current.get(tid, []):
                games = by_player[pid]
                # non ha ancora giocato in questa stagione: fuori, a meno che il bookmaker abbia una sua linea per
                # stasera (rientro da un infortunio estivo: lo prende la regola dei rientri qui sotto)
                has_line = name_key(games[0]["name"]) in props
                if this_season and len(this_season) >= 2 and games[0]["date"] < season_start and not has_line:
                    continue
                if games[0]["date"] < iso(today - dt.timedelta(days=200)) and not has_line:
                    continue
                status = inj.get(pid, "")
                last10 = games[:10]
                ws = models.decay_weights(len(last10), 4)
                mins = [float(r["min"]) for r in last10]
                exp_min = models.wmean(mins, ws)
                after = [g for g, d in tg if d > games[0]["date"]]
                av = availability(status)
                ramp_note = None
                if av > 0 and len(after) < 4:
                    rr_ = return_ramp(games, tg, len(after), today, season_start)
                    if rr_:
                        exp_min, ramp_note = rr_
                # assente da 4+ partite ma non piu' nel referto: se il bookmaker ha pubblicato una sua linea per
                # questa partita quasi certamente gioca -> rientro con minuti limitati; senza linee resta fuori
                long_ret = av > 0 and len(after) >= 4 and has_line
                if long_ret:
                    base_ = exp_min
                    exp_min = base_ * RAMP[0]
                    ramp_note = "Rientra dopo %d partite saltate (c'è una sua linea dal bookmaker): minuti limitati (%.0f invece di %.0f)" % (
                        len(after), exp_min, base_)
                if av == 0.0 or (len(after) >= 4 and not long_ret):
                    if exp_min >= 12:
                        missing.append((games[0]["name"], exp_min, sum(float(r["pts"]) for r in last10) / len(last10)))
                        if av == 0.0 and len(after) <= 2:  # assenza "fresca": i compagni non l'hanno ancora assorbita
                            fresh.append({"pid": pid, "pg": assenze.pg(games[0].get("pos")), "exp": exp_min, "rate": assenze.rates(games)})
                    continue
                if exp_min < 8:
                    continue
                cands.append({"pid": pid, "games": games, "status": status, "av": av, "exp": exp_min,
                              "mins": mins, "ws": ws, "after": after, "ramp": ramp_note})
            if not cands:
                continue
            # --- ridistribuzione dei minuti verso 240
            tot_min = sum(c["exp"] * c["av"] for c in cands)
            notes_team = []
            if tot_min < team_min - 4:
                free = team_min - tot_min
                room = {c["pid"]: max(0.0, 40 - c["exp"]) * (1 if c["exp"] >= 15 else 0.5) for c in cands}
                rs = sum(room.values()) or 1.0
                for c in cands:
                    c["add"] = min(room[c["pid"]], free * room[c["pid"]] / rs)
            elif tot_min > team_min + 10:
                k_ = (team_min + 5) / tot_min
                for c in cands:
                    c["add"] = c["exp"] * (k_ - 1)
            if ASSENZE_V2 and fresh and a_idx is not None:
                mix_, bon_, note_ = assenze.plan([{"pid": c["pid"], "pg": assenze.pg(c["games"][0].get("pos")), "exp": c["exp"], "av": c["av"],
                                                   "rate": assenze.rates(c["games"])} for c in cands], fresh, team_min, a_idx, tid, iso(today))
                for c in cands:
                    c["add"] = mix_.get(c["pid"], c.get("add", 0.0))
                    c["bonus"] = bon_.get(c["pid"]) or {}
                if note_:
                    notes_team.append("Minuti e palloni degli assenti per ruolo (%s)" % note_)
            for c in cands:
                c["exp2"] = max(4.0, c["exp"] + c.get("add", 0.0))
                if b2b:
                    c["exp2"] *= MINF["b2b_hi"] if c["exp2"] >= 28 else MINF["b2b_lo"]
                if spread is not None and abs(spread) >= MINF["spread_thr"]:
                    c["exp2"] *= MINF["spread_hi"] if c["exp2"] >= 28 else MINF["spread_lo"]
            if missing:
                notes_team.append("Assenti: " + ", ".join("%s (%.0f min)" % (n, m_) for n, m_, _ in sorted(missing, key=lambda x: -x[1])[:4]))
            if b2b:
                notes_team.append("Back-to-back (ha giocato ieri)")
            if spread is not None and abs(spread) >= MINF["spread_thr"]:
                notes_team.append("Handicap %+.1f: rischio partita a senso unico, titolari un po' meno minuti" % spread)
            # --- proiezioni individuali
            for c in cands:
                fac = {}
                for m in markets:
                    fac[m] = opp_f.get(oid, {}).get(m, 1.0) * (home_f.get(m, 1.0) if side == "home" else (2 - home_f.get(m, 1.0)))
                var_min = min(36.0, models.wmean([(m_ - c["exp"]) ** 2 for m_ in c["mins"]], c["ws"]))
                # partenza dalla media recente del giocatore (ultime 12), non da quella del ruolo: altrimenti chi tira o
                # prende rimbalzi meno della media del suo ruolo (giocatori di contorno) veniva gonfiato
                c["proj"] = models.project(c["games"], "nba", markets, priors, c["exp2"], var_min, fac, 12, 60, own_prior=True)
                if c.get("bonus"):
                    # palloni degli assenti (tiri, assist, rimbalzi) oltre ai minuti in piu'
                    for m_, comps_ in markets.items():
                        bb = sum(c["bonus"].get(b_, 0.0) * fac.get(b_, 1.0) for b_ in comps_)
                        if bb > 0 and m_ in c["proj"] and m_ not in models.BERNOULLI:
                            mu_, r_ = c["proj"][m_]
                            c["proj"][m_] = (round(mu_ + bb, 3), r_)
                c["var_min"] = var_min
            # --- coerenza con i totali di squadra
            ta = team_avg.get(tid)
            k_base = {}
            mx_team = None  # per il voto matchup nell'app: ritmo partita e punti attesi della squadra
            if ta:
                exp_pts_team = ta["pts"] * opp_f.get(oid, {}).get("pts", 1.0)
                if total and hsp is not None:
                    implied = total / 2 - (hsp / 2 if side == "home" else -hsp / 2)
                    exp_pts_team = 0.35 * exp_pts_team + 0.65 * implied
                    pace = total / max(150.0, ta["pts"] + ta["allowed"]) if ta.get("allowed") else 1.0
                    notes_team.append("Punti attesi squadra %.0f (quote ESPN: totale %.1f, handicap %+.1f)" % (implied, total, spread or 0))
                else:
                    pace = 1.0
                mx_team = {"pace": round(pace, 3) if total and hsp is not None else None, "pt": round(exp_pts_team, 1), "pa": round(ta["pts"], 1)}
                targets = {"pts": exp_pts_team,
                           "reb": ta["reb"] * opp_f.get(oid, {}).get("reb", 1.0) * (pace ** 0.4),
                           "ast": ta["ast"] * opp_f.get(oid, {}).get("ast", 1.0) * (pace ** 0.6),
                           "fg3m": ta["fg3m"] * opp_f.get(oid, {}).get("fg3m", 1.0) * (pace ** 0.6)}
                for b, tgt in targets.items():
                    ssum = sum(c["proj"][b][0] * c["av"] for c in cands)
                    # la rotazione proiettata copre ~ il 97% della produzione di squadra
                    if ssum > 0:
                        k_base[b] = max(0.88, min(1.12, 1 + 0.6 * ((tgt * 0.97) / ssum - 1)))
            for c in cands:
                games = c["games"]
                proj = {}
                for m, comps in markets.items():
                    mu, r = c["proj"][m]
                    ks = [(k_base.get(b, 1.0), c["proj"][b][0]) for b in comps if b in c["proj"]]
                    wsum = sum(w for _, w in ks)
                    k = sum(kk * w for kk, w in ks) / wsum if wsum > 0 else 1.0
                    k *= calib.get(m, 1.0)
                    proj[m] = [round(mu * k, 3), r]
                # doppia doppia / tripla doppia: modello sulle proiezioni, corretto con la frequenza reale recente
                pdd, ptd = models.dd_td(proj, c["exp2"], c.get("var_min", 16.0))
                rec = games[:20]
                n_ = len(rec)
                kdd = sum(1 for r in rec if models.dd_count(r) >= 2)
                ktd = sum(1 for r in rec if models.dd_count(r) >= 3)
                pdd = (pdd * 15 + kdd) / (15 + n_)
                ptd = (ptd * 15 + ktd) / (15 + n_)
                if pdd >= 0.01:
                    proj["dd"] = [round(-math.log(1 - min(pdd, 0.97)), 4), None]
                if ptd >= 0.003:
                    proj["tdd"] = [round(-math.log(1 - min(ptd, 0.9)), 4), None]
                # 1° quarto: proiezione della partita x quota del giocatore nel 1° quarto (ultime 40 con il dato)
                gq = [r for r in games[:60] if "q1p" in r][:40]
                for qk, b in Q1_MAP.items():
                    Lq = q1_league.get(qk)
                    if Lq is None or b not in proj or len(gq) < 3:
                        continue
                    full = sum(float(r[b]) for r in gq)
                    part = sum(float(r[qk]) for r in gq)
                    n_q = len(gq)
                    sh = ((part / full) * n_q + Lq * 10) / (n_q + 10) if full > 0 else Lq
                    proj[qk] = [round(proj[b][0] * sh, 3), proj[b][1]]
                status = c["status"]
                if c["after"] and not status:
                    status = "Assente ultime %d" % len(c["after"])
                mins = c["mins"]
                mmean = sum(mins) / len(mins)
                cv = (sum((x - mmean) ** 2 for x in mins) / len(mins)) ** 0.5 / mmean if mmean else 1
                rel = "A" if len(games) >= 20 and cv < 0.18 and not status else ("B" if len(games) >= 10 and cv < 0.3 else "C")
                adj = list(notes_team)
                if c.get("ramp"):
                    adj.insert(0, c["ramp"])
                if c["pid"] in moved and not any(g_["team"] == moved[c["pid"]][1] for g_ in c["games"]):
                    adj.insert(0, "Appena arrivato da %s: non ha ancora giocato con questa squadra (rosa ESPN)" % tabbr(moved[c["pid"]][0]))
                if abs(c["exp2"] - c["exp"]) >= 1.0:
                    adj.insert(0, "Minuti %+.1f rispetto alla media recente" % (c["exp2"] - c["exp"]))
                up_ = None if c.get("ramp") else trend_up(games, today)
                if up_:
                    adj.insert(0, "📈 " + up_)
                p = {
                    "id": c["pid"], "n": games[0]["name"], "t": tabbr(tid), "o": tabbr(oid), "g": ev["id"],
                    "h": 1 if side == "home" else 0, "pos": games[0].get("pos", ""), "st": status,
                    "m": round(c["exp2"], 1), "m0": round(c["exp"], 1), "rel": rel, "cv": round(cv, 2), "up": 1 if up_ else 0,
                    "adj": adj, "mk": proj,
                    "of": {m: round(opp_f.get(oid, {}).get(m, 1.0), 3) for m in markets},
                    "mx": mx_team,
                    "a30": {m: round(sum(models.market_value(r, cc, m) for r in games[:30]) / len(games[:30]), 2)
                            for m, cc in markets.items()},
                    "l": [[r["date"], tabbr(r["opp"]), round(float(r["min"]))] + [int(float(r[b])) for b in base] + [int(float(r.get("home") or 0))] + q1_cols(r)
                          for r in games[:10]],
                }
                p["a30"]["dd"] = round(sum(1 for r in games[:30] if models.dd_count(r) >= 2) / len(games[:30]), 3)
                p["a30"]["tdd"] = round(sum(1 for r in games[:30] if models.dd_count(r) >= 3) / len(games[:30]), 3)
                od = props.get(name_key(p["n"]))
                if od:
                    p["odds"] = od
                app[bsp]["players"].append(p)
                # ultime 100 partite + tutte le sfide piu' vecchie contro l'avversario di oggi (H2H su 3 stagioni)
                hist[bsp][c["pid"]] = [[r["date"], tabbr(r["opp"]), round(float(r["min"]))] + [int(float(r[b])) for b in base] + [int(float(r.get("home") or 0))] + q1_cols(r)
                                         for r in games[:100] + [g_ for g_ in games[100:] if g_["opp"] == oid]]
    # filtro "con / senza un compagno": per le squadre in programma, le date in cui ogni giocatore della
    # rotazione ha giocato CON QUELLA SQUADRA (cosi' nell'app si vedono le partite di uno senza l'altro)
    base_d = dt.date(2020, 1, 1)
    tm = {}
    inj_all = {}
    for sport, path, league, ev in upcoming:
        if sport != bsp:
            continue
        inj_all.update(previews.get(ev["id"], {}).get("inj", {}))
        for side in ("home", "away"):
            tid = ev[side]["id"]
            ab = tabbr(tid)
            if ab == "?" or ab in tm:
                continue
            rows_t = []
            for pid in current.get(tid, []):
                g_all = [r for r in by_player[pid] if r["team"] == tid and float(r.get("min") or 0) > 0]
                if not g_all:
                    continue
                avg_min = sum(float(r["min"]) for r in g_all[:20]) / len(g_all[:20])
                if avg_min < 12 and len(g_all) < 30:
                    continue
                days = sorted({(dt.date.fromisoformat(r["date"][:10]) - base_d).days for r in g_all[:150]})
                rows_t.append([pid, g_all[0].get("name", "?"), round(avg_min, 1), inj_all.get(pid, ""), days])
            rows_t.sort(key=lambda x: -x[2])
            tm[ab] = rows_t[:15]
    hist[bsp + "_tm"] = tm


# ====================================================================== Calcio
def pick_keys(sport, pk):
    """Trasforma le quote ESPN (pickcenter) nelle chiavi dei mercati di squadra."""
    if not pk:
        return {}
    out = {}
    if sport == "soccer":
        for k, v in (("1", pk.get("h")), ("X", pk.get("d")), ("2", pk.get("a"))):
            if v:
                out[k] = v
        if pk.get("ou") is not None:
            code = "%02d" % int(round(float(pk["ou"]) * 10))
            if pk.get("over"):
                out["o" + code] = pk["over"]
            if pk.get("under"):
                out["u" + code] = pk["under"]
        sp = pk.get("spread")
        if sp is not None and abs(abs(float(sp)) - 0.5) < 1e-6:
            # handicap asiatico +/-0.5 = doppia chance / vittoria secca
            if float(sp) > 0:
                if pk.get("hs"):
                    out["1X"] = pk["hs"]
            else:
                if pk.get("as"):
                    out["X2"] = pk["as"]
        return out
    if pk.get("h"):
        out["ml1"] = pk["h"]
    if pk.get("a"):
        out["ml2"] = pk["a"]
    if pk.get("ou") is not None:
        if pk.get("over"):
            out["o:%g" % float(pk["ou"])] = pk["over"]
        if pk.get("under"):
            out["u:%g" % float(pk["ou"])] = pk["under"]
    if pk.get("spread") is not None:
        L = float(pk["spread"])
        if pk.get("hs"):
            out["hsp:%g" % L] = pk["hs"]
        if pk.get("as"):
            out["asp:%g" % (-L)] = pk["as"]
    return out


def calib_factors(state, sport):
    return calib.factors(state, sport)


def build_diag(cfg, app, nba_logs, soc_logs, matches, upcoming, state, today):
    """Copertura dei dati per la pagina Stato dati dell'app."""
    gids_pl = set(r["gid"] for r in soc_logs)
    since = iso(today - dt.timedelta(days=60))
    lg = {}
    for code, name in cfg["soccer"].get("leagues", {}).items():
        ms = [m for m in matches if m.get("sport") == "soccer" and m.get("league") == code]
        rec = [m for m in ms if m["date"] >= since]
        up = [m for m in app.get("soccer", {}).get("matches", []) if m["lg"] == code]
        pl = [p for p in app.get("soccer", {}).get("players", []) if p.get("lg") == code]
        lg[code] = {"name": name, "partite": len(ms), "recenti": len(rec),
                    "con_giocatori": sum(1 for m in rec if m["gid"] in gids_pl),
                    "con_angoli": sum(1 for m in rec if m.get("hc") not in (None, "")),
                    "con_1t": sum(1 for m in rec if m.get("hs1") not in (None, "")),
                    "prossime": len(up), "con_modello": sum(1 for m in up if m.get("p1") is not None),
                    "giocatori": len(pl), "intervalli_ok": state.get("range_ok", {}).get(code),
                    "espn": state.get("scan_counts", {}).get(code, {})}
    nb = {"partite": len(set(r["gid"] for r in nba_logs)), "recenti": len(set(r["gid"] for r in nba_logs if r["date"] >= since)),
          "prossime": len(app.get("nba", {}).get("games", [])), "giocatori": len(app.get("nba", {}).get("players", [])),
          "con_quote_espn": sum(1 for g in app.get("nba", {}).get("games", []) if g.get("tot"))}
    ou = state.get("odds_usage", {})
    odds_info = {"key": bool(odds.key() or propline.key()), "propline": bool(propline.key()), "propline_used": ou.get("propline_used"), "used": ou.get("used", 0), "budget": int(cfg.get("odds", {}).get("daily_credit_budget", 15)),
                 "remaining": ou.get("remaining"), "date": ou.get("date"),
                 "nba_games": len(app.get("nba", {}).get("games", [])),
                 "nba_with_odds": len({p["g"] for p in app.get("nba", {}).get("players", []) if p.get("odds")}),
                 "props_games": {sp: [len({p["g"] for p in app.get(sp, {}).get("players", []) if p.get("odds")}),
                                      len(app.get(sp, {}).get("games" if sp != "soccer" else "matches", []))] for sp in ("nba", "nfl", "mlb", "nhl", "soccer", "eul")}}
    return {"generated": app["generated"], "soccer": lg, "nba": nb, "queue": len(state.get("queue", [])), "odds": odds_info}


def build_soccer(app, logs, matches, upcoming, previews, teams, today, odds_cache, hist, calib_f=None):
    markets = models.SOC_MARKETS
    since_long = iso(today - dt.timedelta(days=365))
    tname = lambda tid: teams["soccer"].get(tid, {}).get("name", "?")
    tabbr = lambda tid: teams["soccer"].get(tid, {}).get("abbr", "?")
    priors = models.league_priors("soccer", logs, markets, since_long) if logs else ({}, {})
    opp_f, home_f = models.opponent_factors(logs, markets, since_long, k=8) if logs else ({}, {})
    ref_f = models.referee_factors(matches, logs)

    strengths = {}
    by_league = defaultdict(list)
    for m in matches:
        if m.get("sport") == "soccer":
            by_league[m["league"]].append(m)
    soc_all = [m for m in matches if m.get("sport") == "soccer"]
    T = iso(today)
    # coppe europee (e in generale competizioni con squadre di leghe diverse): modello unico su tutte le partite
    joint = {"g": models.team_strengths(soc_all, T), "c": models.team_strengths(soc_all, T, hf="hc", af="ac", prior_games=6, min_rows=40),
             "k": models.team_strengths(soc_all, T, hf="hk", af="ak", prior_games=6, min_rows=40),
             "f1": models.first_half_share(soc_all), "rc": models.league_dispersion(soc_all, "hc", "ac"),
             "rk": models.league_dispersion(soc_all, "hk", "ak")}
    lg_models = {}
    for lg, ms in by_league.items():
        strengths[lg] = models.team_strengths(ms, T)
        lg_models[lg] = {"g": strengths[lg], "c": models.team_strengths(ms, T, hf="hc", af="ac", prior_games=6, min_rows=40),
                         "k": models.team_strengths(ms, T, hf="hk", af="ak", prior_games=6, min_rows=40),
                         "f1": models.first_half_share(ms, joint["f1"]),
                         "rc": models.league_dispersion(ms, "hc", "ac") or joint["rc"],
                         "rk": models.league_dispersion(ms, "hk", "ak") or joint["rk"]}
    is_cup = lambda lg: lg.startswith(("uefa.", "afc.", "conmebol.", "caf.", "concacaf.", "fifa.")) or "cup" in lg or "coppa" in lg or "pokal" in lg or "copa" in lg or "coupe" in lg or lg in ("eng.fa",) or lg.endswith("_qual")
    # --- campionato di ogni squadra (quello in cui ha giocato piu' partite nell'ultimo anno, coppe escluse).
    # Chi nei nostri dati gioca solo coppe e' di una categoria non seguita: "<paese>.low" (es. Bradford -> eng.low)
    since_y = iso(today - dt.timedelta(days=365))
    lg_cnt = defaultdict(lambda: defaultdict(int))
    cup_cc = defaultdict(set)
    for m in soc_all:
        if m["date"] < since_y:
            continue
        lg_ = m.get("league", "")
        for t_ in (m["hid"], m["aid"]):
            if is_cup(lg_):
                cc_ = lg_.split(".")[0]
                if cc_ in ("eng", "esp", "ita", "ger", "fra", "por", "ned", "sco", "bra", "arg", "usa", "mex"):
                    cup_cc[t_].add(cc_)
            else:
                lg_cnt[t_][lg_] += 1
    team_lg = {}
    for t_ in set(lg_cnt) | set(cup_cc):
        if lg_cnt.get(t_):
            team_lg[t_] = max(lg_cnt[t_].items(), key=lambda x: x[1])[0]
        else:
            team_lg[t_] = (sorted(cup_cc[t_])[0] + ".low") if cup_cc[t_] else "unk"
    lg_of = lambda t_: team_lg.get(t_, "unk")
    j_avg = joint["g"] if joint["g"] else {"avg_h": 1.45, "avg_a": 1.15}

    def in_lg(t_, kind="g"):
        """Forza della squadra dentro il suo campionato (1 = media del campionato)."""
        sm = (lg_models.get(lg_of(t_)) or {}).get(kind)
        return (sm["att"].get(t_, 1.0), sm["def"].get(t_, 1.0)) if sm else (1.0, 1.0)
    # scostamenti tra campionati dai risultati tra squadre di campionati diversi (coppe nazionali ed europee)
    x_rows = []
    x_dated = []
    for m in soc_all:
        if m["date"] < since_y or m.get("hs") in (None, "") or m.get("as") in (None, ""):
            continue
        lh_, la_ = lg_of(m["hid"]), lg_of(m["aid"])
        if lh_ == la_:
            continue
        ah, dh = in_lg(m["hid"])
        aa, da = in_lg(m["aid"])
        w_ = 0.5 ** ((today - dt.date.fromisoformat(m["date"][:10])).days / 365)
        x_rows.append((lh_, la_, j_avg["avg_h"] * ah * da, j_avg["avg_a"] * aa * dh, float(m["hs"]), float(m["as"]), w_))
        x_dated.append((m["date"][:10], x_rows[-1]))
    # prova su partite "non viste": coefficienti calcolati fino a ~6 mesi fa, verificati sulle partite dopo.
    # Sceglie anche come dividere la differenza di livello tra le due squadre (meta' e meta' o soprattutto sui gol
    # della sfavorita): vince il modo che prevede meglio i gol delle partite non viste, se sono almeno 60
    ho = models.league_holdout(x_dated, iso(today - dt.timedelta(days=180)))
    x_share = ho["v"][ho["best"]]["share"] if ho and ho["n_test"] >= 60 else 0.5
    if ho:
        ho["used"] = x_share
        app["soccer"]["xcheck"] = ho
        app.setdefault("bt", {})["xcheck"] = ho  # anche in backtest.json dell'archivio (leggibile senza password)
        log("Coppe tra campionati: %d partite vecchie, %d recenti, in uso divisione %.2f; totale previsto %.2f reale %.2f" % (
            ho["n_train"], ho["n_test"], x_share, ho["v"]["s%d" % round(x_share * 100)]["tot"][0], ho["v"]["s%d" % round(x_share * 100)]["tot"][1]))
    lg_off, lg_n = models.fit_league_offsets(x_rows, share=x_share)
    # piu' gol nelle coppe tra campionati diversi: stimato sulle partite degli ultimi 150 giorni (le forze delle
    # squadre sono quelle di adesso: su partite vecchie il confronto non regge)
    recent_x = [r for d_, r in x_dated if d_ >= iso(today - dt.timedelta(days=150))]
    x_gf = models.cup_goal_factor(recent_x, lg_off, x_share)
    app["soccer"]["xgf"] = round(x_gf, 3)
    app["soccer"]["lgoff"] = {k: [round(v, 3), round(lg_n.get(k, 0), 1)] for k, v in sorted(lg_off.items(), key=lambda x: -x[1])}
    off_of = lambda lg_: lg_off.get(lg_, models.league_prior(lg_))
    # gol medi segnati da ogni squadra nelle ultime 10 partite (tutte le competizioni)
    goals_hist = defaultdict(list)
    for m in sorted(soc_all, key=lambda m: m["date"]):
        if m.get("hs") not in (None, "") and m.get("as") not in (None, ""):
            goals_hist[m["hid"]].append(float(m["hs"]))
            goals_hist[m["aid"]].append(float(m["as"]))
    goals_avg = {t: (sum(v[-10:]) + 1.35 * 3) / (len(v[-10:]) + 3) for t, v in goals_hist.items()}

    def pair(sm, h, a):
        if sm and h in sm["att"] and a in sm["att"]:
            return sm["avg_h"] * sm["att"][h] * sm["def"][a], sm["avg_a"] * sm["att"][a] * sm["def"][h]
        return None

    by_player = defaultdict(list)
    team_games = defaultdict(list)
    for r in sorted(logs, key=lambda r: r["date"]):
        by_player[r["pid"]].append(r)
        tg = team_games[r["team"]]
        if r["gid"] not in tg[-40:]:
            tg.append(r["gid"])
    for pid in by_player:
        by_player[pid].sort(key=lambda r: r["date"], reverse=True)
    # nazionali: un giocatore resta nella sua squadra di club anche dopo una partita con la nazionale (e viceversa)
    nat_comp = lambda lg: lg.startswith(("fifa.world", "fifa.friendly", "uefa.nations", "uefa.euro", "conmebol.america", "caf.nations", "afc.asian", "concacaf.gold", "concacaf.nations"))
    nat_teams = set()
    for m in soc_all:
        if nat_comp(m.get("league", "")):
            nat_teams.update((m["hid"], m["aid"]))
    for s_, p_, l_, e_ in upcoming:
        if s_ == "soccer" and nat_comp(l_):
            nat_teams.update((e_["home"]["id"], e_["away"]["id"]))
    current = defaultdict(list)
    for pid, games in by_player.items():
        club = next((r for r in games if r["team"] not in nat_teams), None)
        nat = next((r for r in games if r["team"] in nat_teams), None)
        if club and club["date"] >= iso(today - dt.timedelta(days=120)):
            current[club["team"]].append(pid)
        if nat and nat["date"] >= iso(today - dt.timedelta(days=430)):
            current[nat["team"]].append(pid)

    for sport, path, league, ev in upcoming:
        if sport != "soccer":
            continue
        h, a = ev["home"]["id"], ev["away"]["id"]
        pv = previews.get(ev["id"], {})
        ref = pv.get("ref", "")
        mrow = {"id": ev["id"], "lg": league, "t": ev["date"], "h": tname(h), "a": tname(a),
                "ha": tabbr(h), "aa": tabbr(a), "hi": h, "ai": a,
                "fh": models.team_form(matches, "soccer", h, ev["date"][:10]), "fa": models.team_form(matches, "soccer", a, ev["date"][:10])}
        if ev.get("state") == "in":
            mrow["live"] = 1
        hh = models.h2h_rows(soc_all, "soccer", h, a, pv.get("h2h"))
        if hh:
            mrow["hh"] = hh
        Lh, La = lg_of(h), lg_of(a)
        cross = Lh != La
        if not cross and Lh in lg_models:
            LM = lg_models[Lh]  # anche in coppa: due squadre dello stesso campionato -> modello di quel campionato
        else:
            LM = joint if is_cup(league) or league not in lg_models else lg_models[league]
        xd = 0.0
        if cross:
            # campionati diversi: forze dentro il proprio campionato + scostamento tra i due campionati
            xd = off_of(Lh) - off_of(La)
            ah, dh = in_lg(h)
            aa, da = in_lg(a)
            gl = models.apply_offset(j_avg["avg_h"] * ah * da * x_gf, j_avg["avg_a"] * aa * dh * x_gf, xd, x_share)
            low_ = [x for x in (Lh, La) if x.endswith(".low") or x == "unk"]
            few_ = [x for x in (Lh, La) if lg_n.get(x, 0) < 15]
            if low_ or few_:
                # stima grezza: categoria non seguita (squadre di livelli diversi messe insieme) o pochi confronti
                mrow["unrel"] = 1
            mrow["xl"] = [Lh, La, round(xd, 2)]
        else:
            gl = pair(LM["g"], h, a) or pair(joint["g"], h, a)
            if gl and is_cup(league) and Lh not in lg_models:
                # coppa tra squadre di campionati non seguiti (stesso gruppo "unk"/categoria inferiore): modello unico
                # di tutte le partite, con lo stesso fattore gol delle coppe
                gl = (gl[0] * x_gf, gl[1] * x_gf)
        exp_goals = {}
        if gl:
            lh, la = gl
            exp_goals = {h: lh, a: la}
            mrow.update({"lh": round(lh, 3), "la": round(la, 3)})
            mrow.update(models.match_probs(lh, la))
            cpair = pair(LM["c"], h, a) or pair(joint["c"], h, a)
            if cpair and cross:
                cpair = (cpair[0] * math.exp(0.5 * xd), cpair[1] * math.exp(-0.5 * xd))
            kpair = pair(LM["k"], h, a) or pair(joint["k"], h, a)
            corners = (sum(cpair), LM["rc"]) if cpair else None
            cards = None
            if kpair:
                kf = ref_f[ref]["card"] if ref and ref in ref_f else 1.0
                cards = (sum(kpair) * kf, LM["rk"])
                mrow["mk_k"] = round(cards[0], 2)
            if corners:
                mrow["mk_c"] = round(corners[0], 2)
            mrow["f1"] = round(LM["f1"], 3)
            mrow["mk"] = models.soccer_markets(lh, la, LM["f1"], corners, cards)
        oc = odds_cache.get("soccer", {}).get(ev["id"])
        eo = ev.get("odds")
        if oc:
            mrow["odds"] = oc
        elif eo and eo.get("d"):  # quote gratuite pubblicate da ESPN
            mrow["odds"] = [eo["h"], eo["d"], eo["a"], eo["book"]]
        if ref:
            mrow["ref"] = ref
        eo = pick_keys("soccer", pv.get("pick"))
        if eo:
            mrow["eo"] = eo
            mrow["eob"] = pv["pick"].get("book")
        app["soccer"]["matches"].append(mrow)

        props = {}
        for row in odds_cache.get("soccer_props", {}).get(ev["id"], []):
            props.setdefault(name_key(row[0]), {})[row[1]] = row[2:]
        lineup = pv.get("lineup") or set()
        for side, tid, oid in (("home", h, a), ("away", a, h)):
            tg = team_games.get(tid, [])[-6:][::-1]
            cands = []
            for pid in current.get(tid, []):
                games = by_player[pid]
                played = {r["gid"]: r for r in games[:12]}
                ws = models.decay_weights(len(tg), 3)
                starts = [1.0 if g in played and played[g]["starter"] else 0.0 for g in tg]
                apps = [1.0 if g in played else 0.0 for g in tg]
                p_start = models.wmean(starts, ws) if tg else 0.0
                if lineup:
                    p_start = 1.0 if pid in lineup else 0.1
                if p_start < 0.15 and sum(apps) < 2:
                    continue
                st_games = [r for r in games[:10] if r["starter"]]
                if p_start >= 0.5 and st_games:
                    exp_min = sum(float(r["min"]) for r in st_games) / len(st_games)
                else:
                    exp_min = sum(float(r["min"]) for r in games[:10]) / len(games[:10])
                cands.append((p_start, pid, exp_min))
            cands.sort(reverse=True)
            for p_start, pid, exp_min in cands[:22]:
                games = by_player[pid]
                fac = {}
                for m in markets:
                    f = opp_f.get(oid, {}).get(m, 1.0)
                    hf = home_f.get(m, 1.0)
                    f *= hf if side == "home" else max(0.5, 2 - hf)
                    if ref and ref in ref_f and m in ("card", "fc"):
                        f *= ref_f[ref][m]
                    fac[m] = f
                proj = models.project(games, "soccer", markets, priors, exp_min, 0.0, fac, 10, 270)
                for m_, f_ in (calib_f or {}).items():
                    if m_ in proj:
                        proj[m_] = (round(proj[m_][0] * f_, 4), proj[m_][1])
                # coerenza con i gol attesi della squadra in questa partita (modello di squadra)
                if tid in exp_goals and goals_avg.get(tid):
                    # tra campionati diversi i gol attesi della squadra cambiano molto (statistiche raccolte in una
                    # categoria diversa): margine piu' ampio
                    kg = max(0.5, min(2.0, exp_goals[tid] / goals_avg[tid])) if cross else max(0.7, min(1.45, exp_goals[tid] / goals_avg[tid]))
                    for m_, ex in (("g", 1.0), ("a", 1.0), ("ga", 1.0), ("goa", 0.9), ("shots", 0.5), ("sot", 0.6)):
                        if m_ in proj:
                            proj[m_] = (round(proj[m_][0] * kg ** ex, 4), proj[m_][1])
                hist["soccer"][pid] = [[r["date"], tabbr(r["opp"]), round(float(r["min"])), int(r["starter"])] +
                                       [int(float(r[b])) for b in models.SOC_BASE] + [int(float(r.get("home") or 0))] for r in games[:60]]
                od = props.get(name_key(games[0]["name"]))
                app["soccer"]["players"].append({
                    "odds": od,
                    "id": pid, "n": games[0]["name"], "t": tname(tid), "o": tname(oid), "g": ev["id"],
                    "lg": league, "h": 1 if side == "home" else 0, "pos": games[0].get("pos", ""), "oa": tabbr(oid),
                    "ps": round(p_start, 2), "m": round(exp_min), "lu": 1 if lineup else 0,
                    **({"unrel": 1} if mrow.get("unrel") else {}),
                    "mk": {m: list(v) for m, v in proj.items()},
                    "of": {m: round(opp_f.get(oid, {}).get(m, 1.0), 3) for m in markets},
                    "rf": round(ref_f[ref]["card"], 3) if ref and ref in ref_f else None,
                    "a30": {m: round(sum(models.market_value(r, c, m) for r in games[:30]) / len(games[:30]), 3)
                            for m, c in markets.items()},
                    "l": [[r["date"], tabbr(r["opp"]), round(float(r["min"])), int(r["starter"])] +
                          [int(float(r[b])) for b in models.SOC_BASE] + [int(float(r.get("home") or 0))] for r in games[:10]],
                })


# ====================================================================== risultati
def build_results(nba_logs, soc_logs, matches, today, us_logs=None, t_matches=None, eul_logs=None):
    since = iso(today - dt.timedelta(days=21))
    us_logs = us_logs or {}
    out = {"nba": {}, "soccer": {}, "tennis": {}}
    if eul_logs:
        out["eul"] = {}
    for sp in us_logs:
        out[sp] = {}
    for m in matches:
        if m["date"] >= since and m.get("hs") not in (None, "") and m.get("sport") in out:
            sc = [m["hs"], m["as"]]
            if m["sport"] == "soccer":
                sc += [m.get(k) if m.get(k) not in (None, "") else None for k in ("hs1", "as1", "hc", "ac", "hk", "ak")]
            out[m["sport"]].setdefault(m["gid"], {"s": sc, "p": {}, "d": m["date"][:10]})
    for sp_, lg_ in (("nba", nba_logs), ("eul", eul_logs or [])):
        for r in lg_:
            if r["date"] >= since and r["gid"] in out.get(sp_, {}):
                out[sp_][r["gid"]]["p"][r["pid"]] = [round(float(r["min"]))] + [int(float(r[b])) for b in models.NBA_BASE]
    for r in soc_logs:
        if r["date"] >= since and r["gid"] in out["soccer"]:
            out["soccer"][r["gid"]]["p"][r["pid"]] = [round(float(r["min"]))] + [int(float(r[b])) for b in models.SOC_BASE]
    for sp, logs in us_logs.items():
        base = props.SPORTS[sp]["base"]
        for r in logs:
            if r["date"] >= since and r["gid"] in out[sp]:
                out[sp][r["gid"]]["p"][r["pid"]] = [round(float(r["min"]), 1)] + [round(float(r[b]), 1) for b in base]
    for m in t_matches or []:
        if m["date"][:10] >= since and m.get("winner"):
            out["tennis"][m["gid"]] = {"w": m["winner"], "s": [m.get("sets1"), m.get("sets2")], "p": {}}
    # nomi dei giocatori nei risultati: il Bankroll li usa per chiudere da solo le giocate scritte a mano
    names = {}
    for sp_, lg_ in [("nba", nba_logs), ("eul", eul_logs or []), ("soccer", soc_logs)] + list(us_logs.items()):
        for r in lg_:
            if r["date"] >= since and r["gid"] in out.get(sp_, {}):
                names.setdefault(sp_, {})[r["pid"]] = r.get("name", "")
    # "b": 1 se il tabellino e' disponibile (giocatore assente = scommessa annullata)
    for sport in out:
        for g in out[sport].values():
            g["b"] = 1 if g.get("p") else 0
    out["names"] = names
    return out


if __name__ == "__main__":
    sys.exit(main())
