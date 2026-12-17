"""Prova della calibrazione NFL sulle linee vere:  python -m tests.test_nfl

Dati finti: yard ricevute con varianza vera doppia rispetto a quella del modello (modello troppo sicuro di se').
Controlli: il fattore stimato e' circa 2, e con la correzione le giocate viste "oltre il 65%" escono come previsto;
Under NFL con valore +7% non vanno su Telegram (serve +12%), con +14% si'.
"""
import datetime as dt
import math
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import linearch, models, notify, props  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def nb_sample(rnd, mu, r):
    # gamma-Poisson
    lam = rnd.gammavariate(r, mu / r) if r else mu
    L, p, k = math.exp(-lam), 1.0, 0
    while True:
        p *= rnd.random()
        if p <= L:
            return k
        k += 1


def main():
    print("Prova calibrazione NFL")
    rnd = random.Random(5)
    rows = []
    for i in range(1500):
        mu = rnd.uniform(25, 80)
        r_model = 6.0
        var_true = 2.0 * (mu + mu * mu / r_model)
        r_true = mu * mu / (var_true - mu)
        line = math.floor(mu * rnd.uniform(0.75, 1.25)) + 0.5
        y = 1 if nb_sample(rnd, mu, r_true) > line else 0
        rows.append((line, mu, r_model, 1.0, y))
    f = linearch.fit_variance(rows)
    check(1.5 <= f["c"] <= 3.0, "varianza da allargare stimata intorno a 2 (x%.2f)" % f["c"])
    check(f["prima"][1] - f["prima"][2] > 0.03, "senza correzione: troppo sicuro (previsto %.0f%%, uscito %.0f%%)" % (f["prima"][1] * 100, f["prima"][2] * 100))
    check(f["dopo"][0] and abs(f["dopo"][1] - f["dopo"][2]) < abs(f["prima"][1] - f["prima"][2]),
          "con la correzione: previsto e uscito piu' vicini (%.0f%% -> %.0f%%)" % (f["dopo"][1] * 100, f["dopo"][2] * 100))
    # proiezioni pubblicate gia' allargate: la stima riparte dalla distribuzione grezza (non si somma)
    rows2 = [(L, mu, props.widen(mu, r, 2.0), 2.0, y) for L, mu, r, _, y in rows]
    f2 = linearch.fit_variance(rows2)
    check(f2["c"] == f["c"], "con proiezioni gia' allargate la stima resta la stessa (x%.2f)" % f2["c"])
    # soglia Under NFL piu' alta su Telegram
    t = (dt.datetime(2026, 12, 20, 18, 0)).strftime("%Y-%m-%dT%H:%M")
    def app_with(q_under):
        return {"nfl": {"games": [{"id": "g1", "t": t}], "players": [
            {"id": "p1", "n": "Prova", "g": "g1", "t": "A", "o": "B", "mk": {"rec_yds": [40.0, 4.0]},
             "odds": {"rec_yds": [60.5, 1.9, q_under, "book", 0.40, 3]}}]}}
    now = dt.datetime(2026, 12, 20, 8, 0)
    pm = models.prob_over(60.5, 40.0, 4.0)
    pb = 0.5 * (1 - pm) + 0.5 * 0.60
    for q, want in ((round(1.07 / pb, 3), False), (round(1.14 / pb, 3), True)):
        e = pb * q - 1
        got = [c for c in notify.candidates(app_with(q), now) if c.get("side") == "under"]
        check(bool(got) == want, "Under NFL con valore %+.0f%%: %s" % (e * 100, "avviso" if want else "nessun avviso"))
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
