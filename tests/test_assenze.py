"""Prova del metodo nuovo delle assenze: si esegue con  python -m tests.test_assenze  (e in coda a run_fake.py)."""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import assenze as A  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def C(pid, pg, exp, pts=0.5):
    return {"pid": pid, "pg": pg, "exp": exp, "av": 1.0, "rate": {"pts": pts, "reb": 0.2, "ast": 0.1, "fg3m": 0.05}}


def main():
    print("Prova assenze")
    cands = [C("g1", "G", 30, 0.7), C("g2", "G", 18, 0.4), C("f1", "F", 30), C("f2", "F", 18), C("c1", "C", 28), C("c2", "C", 16)]
    absent = [{"pid": "g0", "pg": "G", "exp": 34, "rate": {"pts": 0.8, "reb": 0.15, "ast": 0.25, "fg3m": 0.1}}]
    add, bon, note = A.plan(cands, absent, 180)
    old = A.old_minutes(cands, 180)
    check(abs(sum(add.values()) - sum(old.values())) < 1e-6, "stessi minuti liberi in totale (%.1f)" % sum(add.values()))
    check(add["g2"] > old["g2"] and add["c2"] < old["c2"], "guardia assente: piu' minuti alle guardie, meno ai centri (g2 %+.1f contro %+.1f, c2 %+.1f contro %+.1f)" % (
        add["g2"], old["g2"], add["c2"], old["c2"]))
    check(bon["g1"]["pts"] > bon["c2"]["pts"] and bon["g1"]["ast"] > 0, "tiri e assist rimasti: di piu' a chi usa gia' la palla")
    # storico "senza di lui": nelle partite senza g0, g2 ha giocato 34 minuti (con lui 18)
    logs = []
    d0 = dt.date(2026, 10, 25)
    for k in range(24):
        d = (d0 + dt.timedelta(days=2 * k)).isoformat()
        without = k in (10, 11, 12, 13)
        for pid, pos, mn in (("g0", "G", 34), ("g1", "G", 30), ("g2", "G", 34 if without else 18), ("f1", "F", 30), ("f2", "F", 18 if not without else 14),
                             ("c1", "C", 28), ("c2", "C", 16 if not without else 12), ("b1", "F", 14)):
            if pid == "g0" and without:
                continue
            logs.append({"gid": "x%d" % k, "date": d, "team": "1", "opp": "2", "pid": pid, "pos": pos, "starter": 1 if pid in ("g0", "g1", "f1", "c1", "f2") else 0,
                         "min": mn, "pts": round(mn * 0.5), "reb": 4, "ast": 2, "fg3m": 1})
            logs.append({"gid": "x%d" % k, "date": d, "team": "2", "opp": "1", "pid": "o" + pid, "pos": pos, "starter": 0, "min": mn,
                         "pts": round(mn * 0.5), "reb": 4, "ast": 2, "fg3m": 1})
    idx = A.TeamIndex(logs)
    date = (d0 + dt.timedelta(days=50)).isoformat()
    n, h = A.history(idx, "1", date, "g0", A.starters_of(idx, "1", date) - {"g0"}, ["g1", "g2", "f1", "f2", "c1", "c2"])
    check(n == 4 and h["g2"][0] > 12, "storico: 4 partite senza di lui, g2 +%.0f minuti" % h["g2"][0])
    add2, _, note2 = A.plan(cands, absent, 180, idx, "1", date)
    check(add2["g2"] > add["g2"] and "storico" in note2, "con lo storico g2 prende ancora piu' minuti (%+.1f contro %+.1f con il solo ruolo)" % (add2["g2"], add["g2"]))
    r = A.backtest(logs, dt.date(2026, 12, 30), 120, 180)
    check(r is None or ("vecchio" in r and "nuovo" in r), "prova sulle partite passate: risultato con metodo attuale e nuovo")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
