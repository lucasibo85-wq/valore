"""Prova calcio 1X2 con il mercato: si esegue con  python -m tests.test_x12  (e in coda a run_fake.py)."""
import datetime as dt
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import notify, x12  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def norm(v):
    s = sum(v)
    return [x / s for x in v]


def main():
    print("Prova calcio 1X2 con il mercato")
    check(x12.fair([2.0, 3.5, 4.0, "b", 0.5, 0.27, 0.23]) == [0.5, 0.27, 0.23], "probabilita' giuste dal fornitore")
    f = x12.fair([2.0, 3.4, 3.8, "espn"])
    check(abs(sum(f) - 1) < 1e-3 and f[0] > f[2] > f[1] - 0.05, "solo quote ESPN: le tre quote senza margine %s" % f)
    rnd = random.Random(3)
    rws = []
    for _ in range(3000):
        pk = norm([rnd.uniform(0.2, 0.6), rnd.uniform(0.2, 0.3), rnd.uniform(0.15, 0.5)])
        pm = norm([max(0.03, x + rnd.gauss(0, 0.12)) for x in pk])
        pt = [0.3 * a + 0.7 * b for a, b in zip(pm, pk)]
        u = rnd.random()
        y = 0 if u < pt[0] else 1 if u < pt[0] + pt[1] else 2
        rws.append((pm, pk, y))
    r = x12.fit(rws)
    check(0.15 <= r["w"] <= 0.45, "peso stimato %.2f (vero 0.30)" % r["w"])
    check(r["ll_w"] <= r["ll_mkt"] and r["ll_w"] < r["ll_mod"], "la miscela sbaglia meno del solo modello")
    # Telegram: 1X2 con EV enorme (modello impazzito) -> niente avviso finche' il peso non e' stimato
    t = "2026-12-20T18:00"
    now = dt.datetime(2026, 12, 20, 8, 0)
    app = {"soccer": {"matches": [{"id": "s1", "t": t, "lg": "ned.1", "h": "Feyenoord", "a": "Twente", "p1": 0.70, "px": 0.17, "p2": 0.13,
                                   "odds": [1.9, 3.8, 4.0, "x", 0.50, 0.26, 0.24]}]}}
    notify.MW = {}
    try:
        check(not notify.candidates(app, now), "EV +%d%% con miscela 50%%: oltre il tetto del 12%%, nessun avviso" % round(((0.5 * 0.7 + 0.5 * 0.5) * 1.9 - 1) * 100))
        notify.MW = {"s1x2": 0.5}
        check(notify.candidates(app, now), "con il peso stimato il tetto torna al 20%: avviso")
        notify.MW = {"s1x2": 0.1}
        check(not notify.candidates(app, now), "peso stimato sotto il 15%: niente avvisi 1X2")
    finally:
        notify.MW = {}
    # quota mediana, non la migliore: migliore 2.30 (un solo bookmaker generoso), mediana 1.95, bet365 1.90
    app2 = {"soccer": {"matches": [dict(app["soccer"]["matches"][0], p1=0.62, px=0.21, p2=0.17,
                                        odds=[2.30, 3.8, 4.0, "x", 0.50, 0.26, 0.24, "x", "x", "x", "Pinnacle", 8, 1.95, 3.5, 3.7, 1.90, 3.4, 3.6,
                                              {"Sisal": [2.00, 3.4, 3.6], "Snai": [2.10, 3.3, 3.5]}])]}}
    notify.MY_BOOKS = ("bet365", "Betwin369", "Sisal")
    try:
        c = notify.candidates(app2, now)
        pb = 0.5 * 0.62 + 0.5 * 0.50
        check(c and c[0]["q"] == 1.95 and abs(c[0]["e"] - (pb * 1.95 - 1)) < 1e-9, "valore sulla mediana 1.95 (+%d%%), non sulla migliore 2.30 (+%d%%)" % (
            round((pb * 1.95 - 1) * 100), round((pb * 2.3 - 1) * 100)))
        check("per te 2.00 Sisal" in c[0]["txt"] and "Snai" not in c[0]["txt"], "nel messaggio la migliore tra i miei bookmaker (Sisal, non Snai)")
    finally:
        notify.MW = {}
        notify.MY_BOOKS = ()
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
