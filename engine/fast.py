"""Giro veloce per l'allarme Swift (1-2 minuti):  python -m engine.fast

Solo quello che serve per accorgersi in fretta di un'assenza NBA:
1. calendario NBA di oggi e domani (ESPN) e referto infortuni delle partite che iniziano entro 12 ore;
2. canale Telegram delle notizie (config "tg_news");
3. nuovi Out importanti (swift.detect, stesso stato del giro completo);
4. solo se c'e' un nuovo Out: linee riscaricate per QUELLA partita, proiezioni NBA (con i minuti dell'assente ai
   compagni) e messaggio Telegram con i compagni a linea ferma.
Non ricalcola correzioni, pesi, statistiche e non pubblica il sito: quello lo fa il giro completo (engine.run).
I due giri usano lo stesso archivio e non devono girare insieme (stesso gruppo "concurrency" su GitHub).
"""
import datetime as dt
import json
import os
import sys
import time

from . import espn, liste, minuti, net, notify, propline, odds, store, swift, tgnews
from . import run as R


def main():
    t0 = time.time()
    with open(os.environ.get("VALORE_CONFIG") or os.path.join(R.ROOT, "config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    net.PAUSE = float(cfg.get("request_pause_seconds", 0.3))
    now = dt.datetime.utcnow()
    today = now.date()
    state = store.read_json("state.json", {})
    if not state:
        R.log("Giro veloce: archivio vuoto, salto")
        return 0
    teams = store.read_json("teams.json", {"nba": {}, "soccer": {}})
    nba_logs = store.read_csv("nba_logs.csv")

    # 1. partite NBA in arrivo e referto infortuni (solo quelle entro 12 ore)
    upcoming = []
    for ev in R.scan_days("basketball/nba", today - dt.timedelta(days=1), today + dt.timedelta(days=1), per_day=True):
        if not espn.nba_counts(ev) or ev["completed"] or ev.get("state") == "post":
            continue
        for side in ("home", "away"):
            t = ev[side]
            teams.setdefault("nba", {})[t["id"]] = {"abbr": t["abbr"], "name": t["name"]}
        upcoming.append(("nba", "basketball/nba", "nba", ev))
    soon = (now + dt.timedelta(hours=swift.HOURS + 1)).isoformat()
    previews = {}
    for sport, path, league, ev in upcoming:
        if ev["date"][:19] <= soon:
            summ = espn.summary(path, ev["id"])
            if summ:
                previews[ev["id"]] = {"inj": espn.parse_injuries(summ), "injt": espn.parse_injury_teams(summ),
                                      "lineup": set(), "ref": "", "probables": {}, "pick": espn.parse_pickcenter(summ), "h2h": []}
    # rose (memoria di 6 ore del giro completo; aggiornate qui solo se scadute)
    rosters = {}
    ros_c = state.setdefault("nba_ros", {})
    for sport, path, league, ev in upcoming:
        if ev["id"] not in previews:
            continue
        for side in ("home", "away"):
            tid = str((ev.get(side) or {}).get("id") or "")
            c_ = ros_c.get(tid)
            if c_ and c_.get("t", "") >= (now - dt.timedelta(hours=6)).isoformat():
                rosters[tid] = c_["ids"]
            elif tid and tid not in rosters:
                ids_ = espn.team_roster(path, tid)
                if ids_ and len(ids_) >= 8:
                    ros_c[tid] = {"t": now.isoformat(), "ids": ids_}
                    rosters[tid] = ids_
                elif c_:
                    rosters[tid] = c_["ids"]

    # 2-3. notizie Telegram e nuovi Out
    tg_found, espn_inj = [], {k: dict(v.get("inj") or {}) for k, v in previews.items()}
    if cfg.get("tg_news"):
        tg_found = R.safe("notizie Telegram", tgnews.read, cfg["tg_news"], state, now, upcoming, nba_logs, rosters, R.log, teams) or []
        tgnews.apply(previews, state)
    if ((state.get("swift") or {}).get("k") or {}).get("k"):
        swift.K_SHIFT = float(state["swift"]["k"]["k"])
    notify.MW = dict(state.get("mkt_w") or {})
    notify.MWM = dict(state.get("mkt_wm") or {})
    notify.CAL = dict(state.get("pcal") or {})
    notify.BLACK = liste.keys(state, "nera")
    notify.MY_BOOKS = tuple(cfg.get("my_books") or ())
    sw_new = R.safe("allarme Swift", swift.detect, previews, upcoming, state, now, nba_logs, R.log) or {}

    # 4. solo con un nuovo Out: linee di quella partita, proiezioni e messaggio
    if sw_new:
        odds_cache = state.get("odds_cache", {})
        sw_snap = swift.snapshot(odds_cache, sw_new, state)
        if cfg.get("odds", {}).get("enabled") and (odds.key() or propline.key()):
            cfg_f = json.loads(json.dumps(cfg))
            o_ = cfg_f.setdefault("odds", {})
            o_.update({"soccer_h2h": False, "eul_lines": False, "soccer_prop_markets": []})
            up_f = [u for u in upcoming if u[3]["id"] in sw_new]
            new_c = R.safe("quote (giro veloce)", R.fetch_odds, cfg_f, state, today, up_f, teams, odds_cache) or {}
            for gid in sw_new:
                rows = (new_c.get("nba") or {}).get(gid)
                if rows:
                    odds_cache.setdefault("nba", {})[gid] = rows
            state["odds_cache"] = odds_cache
        if state.get("minuti_bt"):
            R.MINF = minuti.factors(state["minuti_bt"]["r"])
        R.ASSENZE_V2 = bool(cfg.get("assenze_v2"))
        app = {"generated": now.replace(microsecond=0).isoformat() + "Z", "nba": {"games": [], "players": []}}
        hist = {"nba": {}}
        matches = store.read_csv("matches.csv")
        R.safe("NBA (giro veloce)", R.build_nba, app, nba_logs, upcoming, previews, teams, today, odds_cache, hist,
               R.calib_factors(state, "nba"), matches, store.read_json("lines_hist.json", {}), rosters=rosters)
        R.safe("allarme Swift (invio)", swift.alert, app, sw_new, sw_snap, state, now, teams, R.log, hist)
    if cfg.get("tg_news") and tg_found:
        R.safe("notizie Telegram (rientri)", tgnews.back_in, tg_found, espn_inj, state, now, teams, R.log)

    state["last_fast"] = now.replace(microsecond=0).isoformat() + "Z"
    store.write_json("state.json", state)
    store.write_json("teams.json", teams)
    R.log("Giro veloce fatto in %.0fs: %d partite controllate, %d con nuovi Out. Richieste: %d" % (
        time.time() - t0, len(previews), len(sw_new), net.STATS["requests"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
