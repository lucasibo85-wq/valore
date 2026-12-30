"""Prova della calibrazione NFL sulle linee vere:  python -m tests.test_nfl

Dati finti: yard ricevute con varianza vera doppia rispetto a quella del modello (modello troppo sicuro di se').
Controlli: il fattore stimato e' circa 2, e con la correzione le giocate viste "oltre il 65%" escono come previsto;
Under NFL con valore +7% non vanno su Telegram (serve +12%), con +14% si'; peso modello/mercato stimato bene
e usato da Telegram.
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
            {"id": "p1", "n": "Prova", "g": "g1", "t": "A", "o": "B", "mk": {"rec_yds": [48.0, 4.0]},
             "odds": {"rec_yds": [60.5, 1.9, q_under, "book", 0.40, 3]}}]}}
    now = dt.datetime(2026, 12, 20, 8, 0)
    pm = models.prob_over(60.5, 48.0, 4.0)  # finale sotto il 70% (oltre: da verificare)
    pb = 0.5 * (1 - pm) + 0.5 * 0.60
    for q, want in ((round(1.07 / pb, 3), False), (round(1.14 / pb, 3), True)):
        e = pb * q - 1
        got = [c for c in notify.candidates(app_with(q), now) if c.get("side") == "under"]
        check(bool(got) == want, "Under NFL con valore %+.0f%%: %s" % (e * 100, "avviso" if want else "nessun avviso"))
    # peso modello/mercato: verita' = 30% modello + 70% mercato (NFL) e 85% modello (NBA)
    for w_true, lo, hi, lab in ((0.3, 0.15, 0.45, "NFL"), (0.85, 0.7, 1.0, "NBA")):
        rw = []
        for i in range(3000):
            pk = rnd.uniform(0.3, 0.7)
            pmod = min(0.97, max(0.03, pk + rnd.gauss(0, 0.18)))
            pt = w_true * pmod + (1 - w_true) * pk
            rw.append((pmod, pk, 1 if rnd.random() < pt else 0))
        fw = linearch.fit_weight(rw)
        check(lo <= fw["w"] <= hi, "%s: peso del modello stimato %.2f (vero %.2f)" % (lab, fw["w"], w_true))
        if lab == "NFL":
            hi0 = [b for b in fw["b0"] if b[1] >= 0.75]
            check(hi0 and hi0[-1][1] - hi0[-1][2] > 0.1, "solo modello: fascia alta troppo sicura (%.0f%% -> %.0f%%)" % (hi0[-1][1] * 100, hi0[-1][2] * 100))
            err = lambda bs: sum(n * abs(p_ - y_) for n, p_, y_ in bs) / sum(n for n, _, _ in bs)
            check(err(fw["b1"]) < err(fw["b0"]) / 2, "con il mercato: fasce in linea (scarto medio %.1f punti contro %.1f)" % (err(fw["b1"]) * 100, err(fw["b0"]) * 100))
    # Telegram usa il peso stimato
    notify.MW = {"nfl": 0.2}
    try:
        pb2 = 0.2 * (1 - pm) + 0.8 * 0.6
        got = [c for c in notify.candidates(app_with(round(1.15 / pb2, 3)), now) if c.get("side") == "under"]
        check(got and abs(got[0]["p"] - pb2) < 1e-6, "Telegram usa il peso del modello stimato (20%%): probabilita' %.3f" % (got[0]["p"] if got else -1))
    finally:
        notify.MW = {}
    # peso del modello sotto il 15%: per quello sport nessuna giocata su Telegram (nemmeno con valore apparente alto)
    notify.MW = {"nfl": 0.0}
    try:
        got = [c for c in notify.candidates(app_with(1.9), now) if c["sport"] == "nfl"]  # +14% con il solo mercato
        check(not got, "NFL con peso del modello 0%: nessun avviso, anche con quota molto alta")
    finally:
        notify.MW = {}
    # modalita' focus: con only=("nba", "eul") la stessa giocata NFL non passa; il calcio 1X2 resta fuori
    q14 = round(1.14 / pb, 3)
    check([c for c in notify.candidates(app_with(q14), now, only=("nfl",)) if c.get("side") == "under"], "focus con NFL: avviso")
    check(not notify.candidates(app_with(q14), now, only=("nba", "eul")), "focus senza NFL: nessun avviso")
    soc = {"soccer": {"matches": [{"id": "s1", "t": t, "lg": "x", "h": "A", "a": "B", "p1": 0.6, "px": 0.25, "p2": 0.15,
                                   "odds": [1.95, 3.5, 6.0]}]}}
    check(not notify.candidates(soc, now), "calcio 1X2 con peso non misurato: in verifica")
    notify.MW = {"s1x2": 0.5}
    try:
        check(notify.candidates(soc, now) and not notify.candidates(soc, now, only=notify.FOCUS), "calcio 1X2: fuori dal focus")
    finally:
        notify.MW = {}
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
