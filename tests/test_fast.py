"""Prova giro veloce Swift:  python -m tests.test_fast"""
import datetime as dt
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import espn, fast, notify, odds, propline, store, swift  # noqa: E402
from engine import run as R  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova giro veloce Swift")
    tmp = tempfile.mkdtemp()
    old_data = store.DATA
    store.DATA = tmp
    now = dt.datetime.utcnow()
    t_ev = (now + dt.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%MZ")
    t_far = (now + dt.timedelta(hours=30)).strftime("%Y-%m-%dT%H:%MZ")
    ev = {"id": "e1", "date": t_ev, "completed": False, "state": "pre", "stype": 2, "name": "A at B", "slug": "",
          "home": {"id": "7", "abbr": "DEN", "name": "Den"}, "away": {"id": "8", "abbr": "LAL", "name": "Lal"}}
    ev2 = dict(ev, id="e2", date=t_far)
    logs = [{"gid": "g%d" % i, "date": (now.date() - dt.timedelta(days=i + 1)).isoformat(), "team": "7", "opp": "8", "home": "1",
             "pid": "1", "name": "Star Out", "pos": "F", "starter": "1", "min": "34", "pts": "25", "reb": "8", "ast": "4",
             "stl": "1", "blk": "1", "fg3m": "2", "tov": "2"} for i in range(10)]
    store.write_csv("nba_logs.csv", logs, store.NBA_COLS)
    store.write_json("state.json", {"swift": {"inj": {"e1": {}}}, "mkt_w": {"nba": 0.2}, "odds_cache": {"nba": {"e1": []}}})
    calls = {"summary": [], "build": 0, "alert": 0, "odds_up": None}
    saved = (R.scan_days, espn.summary, espn.parse_injuries, espn.parse_injury_teams, espn.parse_pickcenter, espn.team_roster,
             R.build_nba, swift.alert, R.fetch_odds, odds.key, propline.key)
    nsaved = (notify.MW, notify.MWM, notify.CAL, notify.BLACK, notify.MY_BOOKS, swift.K_SHIFT)
    inj = {"e1": {"1": "Out"}}
    R.scan_days = lambda *a, **k: [ev, ev2]
    espn.summary = lambda path, gid: (calls["summary"].append(gid) or {"gid": gid})
    espn.parse_injuries = lambda s: inj.get(s["gid"], {})
    espn.parse_injury_teams = lambda s: {"1": "7"} if s["gid"] == "e1" else {}
    espn.parse_pickcenter = lambda s: None
    espn.team_roster = lambda path, tid: None
    R.build_nba = lambda *a, **k: calls.__setitem__("build", calls["build"] + 1)
    swift.alert = lambda *a, **k: calls.__setitem__("alert", calls["alert"] + 1)
    R.fetch_odds = lambda cfg, state, today, up, teams, cache: (calls.__setitem__("odds_up", [u[3]["id"] for u in up]) or {"nba": {"e1": [["x"]]}})
    odds.key = lambda: "k"
    propline.key = lambda: ""
    cfg_path = os.path.join(tmp, "cfg.json")
    with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    cfg["tg_news"] = []
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f)
    os.environ["VALORE_CONFIG"] = cfg_path
    try:
        fast.main()
        check(calls["summary"] == ["e1"], "referto solo per le partite entro 12 ore (%s)" % calls["summary"])
        check(calls["build"] == 1 and calls["alert"] == 1, "nuovo Out: proiezioni NBA e allarme")
        check(calls["odds_up"] == ["e1"], "linee riscaricate solo per la partita del nuovo Out")
        st = store.read_json("state.json", {})
        check(st["odds_cache"]["nba"]["e1"] == [["x"]] and st.get("last_fast"), "linee nuove salvate nell'archivio")
        calls.update({"build": 0, "alert": 0})
        fast.main()
        check(calls["build"] == 0 and calls["alert"] == 0, "giro dopo, nessun nuovo Out: niente proiezioni ne' messaggi")
    finally:
        (R.scan_days, espn.summary, espn.parse_injuries, espn.parse_injury_teams, espn.parse_pickcenter, espn.team_roster,
         R.build_nba, swift.alert, R.fetch_odds, odds.key, propline.key) = saved
        store.DATA = old_data
        notify.MW, notify.MWM, notify.CAL, notify.BLACK, notify.MY_BOOKS, swift.K_SHIFT = nsaved
        os.environ.pop("VALORE_CONFIG", None)


if __name__ == "__main__":
    main()
