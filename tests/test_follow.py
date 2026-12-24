"""Prova avviso linea mossa sui preferiti:  python -m tests.test_follow"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import follow  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova linea mossa sui preferiti")
    now = dt.datetime(2026, 12, 24, 12, 0)
    row = [24.5, 1.95, 1.9, "x", 0.5, 4, 1.90, None, 1.88, None]
    app = {"nba": {"games": [{"id": "g1", "t": "2026-12-25T01:00", "h": "LAL", "a": "BOS", "odds": {"h": 1.7, "a": 2.2}}],
                   "players": [{"id": 7, "g": "g1", "n": "Mario Rossi", "odds": {"pts": row}}]}}
    fav = {"key": "k1", "sport": "nba", "g": "g1", "pid": "7", "m": "pts", "side": "over", "line": 24.5, "label": "Mario Rossi Over 24.5 punti"}
    tm = {"key": "k2", "sport": "nba", "g": "g1", "pid": None, "m": "tm", "side": "ml1", "line": None, "label": "LAL vincente"}
    out = []
    send = lambda t: out.append(t) or True
    st = {}
    check(follow.check(app, st, now, [fav, tm], send) == 0 and st["follow"]["k1"]["l"] == 24.5, "primo giro: solo riferimento, nessun avviso")
    row[0] = 25.5
    check(follow.check(app, st, now, [fav, tm], send) == 1 and "📈" in out[-1] and "25.5" in out[-1], "linea salita su un Over: avviso a favore")
    check(follow.check(app, st, now, [fav, tm], send) == 0, "stessa linea: niente doppioni")
    row[6] = 1.80
    app["nba"]["games"][0]["odds"]["h"] = 1.80
    n = follow.check(app, st, now, [fav, tm], send)
    check(n == 2 and any("Quota mediana 1.90" in t and "📈" in t for t in out[-2:]) and any("📉" in t for t in out[-2:]),
          "quota mediana mossa del 4%+: Over a favore, vincente a quota salita contro")
    fav2 = dict(fav, key="k3", line=23.5)
    check(follow.check(app, st, now, [fav2], send) == 1 and "23.5 → <b>25.5</b>" in out[-1], "messa nei preferiti a 23.5, ora 25.5: avviso subito")
    later = dt.datetime(2026, 12, 25, 2, 0)
    follow.check(app, st, later, [fav, tm], send)
    check(not st["follow"], "partita iniziata: riferimenti tolti")


if __name__ == "__main__":
    main()
