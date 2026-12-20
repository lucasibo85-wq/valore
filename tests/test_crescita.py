"""Prova dell'etichetta "In crescita": si esegue con  python -m tests.test_crescita  (e in coda a run_fake.py)."""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import run  # noqa: E402

TODAY = dt.date(2026, 12, 20)


def G(mins, pras=None):
    pras = pras or [m * 0.8 for m in mins]
    return [{"date": (TODAY - dt.timedelta(days=2 * i + 1)).isoformat(), "min": m, "pts": x * 0.6, "reb": x * 0.25, "ast": x * 0.15}
            for i, (m, x) in enumerate(zip(mins, pras))]


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova In crescita")
    r = run.trend_up(G([30, 31, 29, 30] + [22] * 10), TODAY)
    check(r and "minuti" in r, "minuti da 22 a 30: in crescita (%s)" % r)
    check(run.trend_up(G([25, 24, 26, 25] + [22] * 10), TODAY) is None, "da 22 a 25 minuti: niente")
    r = run.trend_up(G([28] * 14, [30, 32, 29, 31] + [20] * 10), TODAY)
    check(r and "punti+rimbalzi+assist" in r, "stessi minuti, produzione da 20 a 30: in crescita")
    check(run.trend_up(G([28] * 14, [24] * 4 + [20] * 10), TODAY) is None, "produzione da 20 a 24: niente")
    check(run.trend_up(G([16, 17, 15, 16] + [8] * 10), TODAY) is None, "panchinaro sotto i 18 minuti: niente")
    check(run.trend_up(G([30, 31, 5, 30] + [22] * 10), TODAY) is None, "una partita sotto i 10 minuti tra le ultime 4: niente")
    check(run.trend_up(G([30] * 4 + [22] * 5), TODAY) is None, "troppe poche partite: niente")
    old = [dict(g, date=(dt.date.fromisoformat(g["date"]) - dt.timedelta(days=20)).isoformat()) for g in G([30] * 4 + [22] * 10)]
    check(run.trend_up(old, TODAY) is None, "ultima partita di 3 settimane fa: niente")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
