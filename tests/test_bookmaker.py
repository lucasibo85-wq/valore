"""Prova quote una per una dei bookmaker italiani: si esegue con  python -m tests.test_bookmaker  (e in coda a run_fake.py)."""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import odds, propline  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def bk(key, title, over, under):
    return {"key": key, "title": title, "markets": [{"key": "player_points", "outcomes": [
        {"name": "Over", "description": "Tre Jones", "point": 14.5, "price": over},
        {"name": "Under", "description": "Tre Jones", "point": 14.5, "price": under}]}]}


def main():
    print("Prova bookmaker italiani")
    odds.SEEN.clear()
    resp = {"bookmakers": [bk("bet365_it", "Bet365", 1.90, 1.90), bk("sisal", "Sisal", 1.85, 1.95), bk("snai", "Snai", 1.95, 1.85),
                           bk("draftkings", "DraftKings", 2.05, 1.80), bk("fanduel", "FanDuel", 1.87, 1.93)]}
    g0, k0 = propline._get, propline.key
    propline._get = lambda path, params=None: resp
    propline.key = lambda: "x"
    try:
        rows = propline.event_props("e1")
    finally:
        propline._get, propline.key = g0, k0
    r = rows[0]
    check(set(r["per"]) == {"Bet365", "Sisal", "Snai"}, "quote una per una solo dei bookmaker italiani: %s" % sorted(r["per"]))
    check(r["per"]["Sisal"] == [1.85, 1.95], "Sisal: over 1.85, under 1.95")
    check(r["med"] == 1.9, "mediana over 1.90 (%s)" % r["med"])
    check({"Bet365", "Sisal", "Snai", "DraftKings", "FanDuel"} <= set(odds.SEEN), "bookmaker visti registrati (anche quelli non italiani)")
    check(odds.is_it("Betwin360") and odds.is_it("Betwin369") and odds.is_it("bet360win") and odds.is_it("William Hill IT") and not odds.is_it("DraftKings"), "riconoscimento nomi")
    # calcio 1X2 (The Odds API)
    ev = {"home_team": "A", "away_team": "B", "commence_time": "", "bookmakers": [
        {"key": k, "title": t, "markets": [{"key": "h2h", "outcomes": [{"name": "A", "price": a}, {"name": "Draw", "price": d}, {"name": "B", "price": b}]}]}
        for k, t, a, d, b in (("pinnacle", "Pinnacle", 2.0, 3.6, 4.0), ("unibet_eu", "Unibet", 1.95, 3.5, 3.9), ("onexbet", "1xBet", 2.1, 3.7, 4.1))]}
    gj, key0 = odds.get_json, odds.key
    odds.get_json = lambda url, params=None, **kw: ([ev], {})
    odds.key = lambda: "x"
    try:
        out, _ = odds.soccer_h2h(list(odds.SOCCER_KEYS)[0], "eu")
    finally:
        odds.get_json, odds.key = gj, key0
    check(out and set(out[0]["per"]) == {"Pinnacle", "Unibet"}, "1X2: quote una per una dei bookmaker utili (%s)" % sorted(out[0]["per"]))
    check(out[0]["m1"] == 2.0 and out[0]["o1"] == 2.1, "1X2: mediana 2.00, migliore 2.10")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
