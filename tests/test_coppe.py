"""Prova delle partite di coppa tra squadre di campionati diversi (calcio):  python -m tests.test_coppe

Dati finti: una Premier League (eng.1) da 10 squadre con la squadra "City" molto forte, una LaLiga (esp.1) da 10
squadre, una squadra "Bradford" che nei dati gioca solo FA Cup (categoria inferiore non seguita -> eng.low),
partite di Champions tra squadre inglesi e spagnole e di FA Cup tra Premier e categorie inferiori.
Controlli:
  - lo scostamento della Premier e' sopra quello delle categorie inferiori inglesi;
  - City-Bradford in FA Cup: City nettamente favorito (prima il modello unico lo dava al 38%), partita segnata
    "non affidabile" e senza avvisi Telegram nonostante la quota con valore apparente;
  - FA Cup tra due squadre di Premier: modello della Premier, nessun avviso;
  - Champions tra inglesi e spagnole (molti confronti): correzione applicata, partita affidabile;
  - prova su partite non viste: se i gol veri hanno la differenza di livello soprattutto sulla sfavorita, il
    controllo se ne accorge e sceglie quella divisione (totali piu' vicini al reale).
"""
import datetime as dt
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import models, notify, run  # noqa: E402

TODAY = dt.date(2026, 12, 15)


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def make_matches():
    rnd = random.Random(7)
    ms = []
    k = [0]

    def add(lg, h, a, lh, la, day):
        k[0] += 1
        ms.append({"sport": "soccer", "league": lg, "gid": "s%05d" % k[0], "date": (TODAY - dt.timedelta(days=day)).isoformat(),
                   "hid": h, "aid": a, "hs": poisson(rnd, lh), "as": poisson(rnd, la)})
    eng = ["city"] + ["e%d" % i for i in range(1, 10)]
    esp = ["s%d" % i for i in range(10)]
    strength = {t: 1.0 for t in eng + esp}
    strength["city"] = 1.9
    for day in range(5, 300, 7):
        for lg, ts, base in (("eng.1", eng, 1.0), ("esp.1", esp, 0.95)):
            sh = ts[:]
            rnd.shuffle(sh)
            for i in range(0, len(sh), 2):
                h, a = sh[i], sh[i + 1]
                add(lg, h, a, 1.45 * base * strength[h] / strength[a] ** 0.5, 1.15 * base * strength[a] / strength[h] ** 0.5, day)
    # Champions: inglesi un po' piu' forti delle spagnole
    for day in range(10, 300, 9):
        h, a = rnd.choice(eng[1:]), rnd.choice(esp)
        if rnd.random() < 0.5:
            add("uefa.champions", h, a, 1.6, 1.0, day)
        else:
            add("uefa.champions", a, h, 1.3, 1.25, day)
    # FA Cup: Premier contro squadre di categoria inferiore (che nei dati compaiono solo qui)
    for i, day in enumerate(range(12, 300, 15)):
        low = "low%d" % (i % 6)
        add("eng.fa", rnd.choice(eng[1:]), low, 2.3, 0.6, day)
    add("eng.fa", "bradford", "low1", 1.3, 1.1, 40)
    add("eng.fa", "low2", "bradford", 1.2, 1.2, 70)
    return ms


def poisson(rnd, lam):
    import math
    L, p, n = math.exp(-lam), 1.0, 0
    while True:
        p *= rnd.random()
        if p <= L:
            return n
        n += 1


def build(ev_list):
    ms = make_matches()
    names = {t: t.capitalize() for m in ms for t in (m["hid"], m["aid"])}
    teams = {"soccer": {t: {"name": n, "abbr": n[:3].upper()} for t, n in names.items()}}
    upcoming = []
    odds_cache = {"soccer": {}}
    for i, (lg, h, a, od) in enumerate(ev_list):
        ev = {"id": "ev%d" % i, "date": (TODAY + dt.timedelta(days=1)).isoformat() + "T20:00Z",
              "home": {"id": h, "name": names.get(h, h)}, "away": {"id": a, "name": names.get(a, a)}}
        upcoming.append(("soccer", "soccer/" + lg, lg, ev))
        if od:
            odds_cache["soccer"][ev["id"]] = od
    app = {"soccer": {"matches": [], "players": []}, "leagues": {}}
    run.build_soccer(app, [], ms, upcoming, {}, teams, TODAY, odds_cache, {"soccer": {}})
    return app


def main():
    print("Prova coppe tra campionati diversi")
    app = build([("eng.fa", "city", "bradford", [1.20, 6.5, 12.0, "bet365"]),
                 ("eng.fa", "city", "e3", None),
                 ("uefa.champions", "e2", "s4", None)])
    M = {m["id"]: m for m in app["soccer"]["matches"]}
    off = {k: v[0] for k, v in app["soccer"]["lgoff"].items()}
    check(off.get("eng.1", 0) > off.get("eng.low", 0) + 0.2, "Premier sopra le categorie inferiori (%.2f vs %.2f)" % (off.get("eng.1", 0), off.get("eng.low", 0)))
    cb = M["ev0"]
    check(cb.get("p1", 0) >= 0.7, "City-Bradford: City favorito (%.0f%%, prima 38%%)" % (cb.get("p1", 0) * 100))
    check(cb.get("unrel") == 1, "City-Bradford: segnata come non affidabile (Bradford in categoria non seguita)")
    check(cb.get("xl", [None])[1] == "eng.low", "City-Bradford: Bradford riconosciuto come categoria inferiore inglese")
    now = dt.datetime.combine(TODAY, dt.time(12, 0))
    check(not [c for c in notify.candidates(app, now, hours=72, min_ev=0.0) if c["g"] == "ev0"],
          "City-Bradford: nessun avviso Telegram anche con quota 12 su Bradford")
    ce = M["ev1"]
    check("xl" not in ce and not ce.get("unrel"), "FA Cup tra due squadre di Premier: modello della Premier, nessun avviso")
    ch = M["ev2"]
    check(ch.get("xl") and not ch.get("unrel"), "Champions inglese-spagnola con molti confronti: correzione applicata, affidabile")
    # prova su partite non viste: dati costruiti con la differenza di livello quasi tutta sui gol della sfavorita
    rnd = random.Random(3)
    rows = []
    for i in range(400):
        d0 = (TODAY - dt.timedelta(days=360 - i * 0.9)).isoformat()
        lh, la = ("A", "B") if i % 2 else ("B", "A")
        d = 0.35 if lh == "A" else -0.35
        eh, ea = models.apply_offset(1.45, 1.15, d, 0.8)
        rows.append((d0, (lh, la, 1.45, 1.15, poisson(rnd, eh), poisson(rnd, ea), 1.0)))
    saved = dict(models.LEAGUE_PRIOR)
    models.LEAGUE_PRIOR.update({"A": 0.3, "B": -0.3})
    try:
        ho = models.league_holdout(rows, (TODAY - dt.timedelta(days=180)).isoformat())
    finally:
        models.LEAGUE_PRIOR.clear()
        models.LEAGUE_PRIOR.update(saved)
    check(ho and ho["n_test"] >= 80 and ho["n_gf"] >= 80 and ho["n_train"] >= 150, "prova divisa nel tempo (%d vecchie per i campionati, %d per il fattore gol, %d recenti per la verifica)" % (ho["n_train"], ho["n_gf"], ho["n_test"]))
    err = lambda k: abs(ho["v"][k]["tot"][0] - ho["v"][k]["tot"][1])
    check(ho["best"] != "s50", "totali gonfiati con la divisione meta'-meta': scelta la divisione %s" % ho["best"])
    check(err(ho["best"]) < err("s50"), "gol totali piu' vicini al reale (%.2f contro %.2f di scarto)" % (err(ho["best"]), err("s50")))
    check(ho["v"]["s50"]["ll"] > ho["v"]["none"]["ll"], "la correzione per campionato batte nessuna correzione sulle partite non viste")
    # coppe con piu' gol della media generale (+12%): il fattore gol delle coppe lo recupera
    rows2 = []
    for i in range(800):
        d0 = (TODAY - dt.timedelta(days=360 - i * 0.45)).isoformat()
        lh, la = ("A", "B") if i % 2 else ("B", "A")
        d = 0.2 if lh == "A" else -0.2
        # caso vero di dicembre: le partite vecchie hanno meno gol del previsto (x0.92), quelle recenti di piu' (x1.15)
        k_ = 0.92 if d0 < (TODAY - dt.timedelta(days=180)).isoformat() else 1.15
        eh, ea = models.apply_offset(1.45 * k_, 1.15 * k_, d, 0.5)
        rows2.append((d0, (lh, la, 1.45, 1.15, poisson(rnd, eh), poisson(rnd, ea), 1.0)))
    models.LEAGUE_PRIOR.update({"A": 0.1, "B": -0.1})
    try:
        ho2 = models.league_holdout(rows2, (TODAY - dt.timedelta(days=180)).isoformat())
    finally:
        models.LEAGUE_PRIOR.clear()
        models.LEAGUE_PRIOR.update(saved)
    v2 = ho2["v"]["s50"]
    check(v2["gf"] > 1.05, "fattore gol stimato sulle partite recenti, non sulle vecchie (%.2f)" % v2["gf"])
    check(v2["tot0"] < v2["tot"][0], "senza fattore i totali recenti sarebbero piu' bassi (%.2f)" % v2["tot0"])
    check(abs(v2["tot"][0] - v2["tot"][1]) < abs(v2["tot0"] - v2["tot"][1]) - 0.15, "totali delle partite non viste piu vicini al reale con il fattore (%.2f contro %.2f, senza %.2f)" % (v2["tot"][0], v2["tot"][1], v2["tot0"]))
    terr = lambda k: abs(ho["v"][k]["tot"][0] - ho["v"][k]["tot"][1])
    check(terr(ho["best"]) <= terr("s50") + 0.02, "la divisione scelta non sbaglia il totale piu' della meta'-meta'")
    # campionati diversi: niente avvisi sul pareggio finche' il totale dei gol e' in verifica
    app2 = {"soccer": {"matches": [{"id": "x1", "t": (TODAY + dt.timedelta(days=1)).isoformat() + "T20:00", "h": "Ajax", "a": "Getafe",
                                    "lg": "uefa.europa", "p1": 0.40, "px": 0.31, "p2": 0.29, "odds": [2.3, 4.2, 3.2, "bet365"],
                                    "xl": ["ned.1", "esp.1", -0.05]}], "players": []}, "leagues": {}}
    c2 = notify.candidates(app2, dt.datetime.combine(TODAY, dt.time(12, 0)), hours=72, min_ev=0.0)
    check(not [c for c in c2 if c["side"] == "X"], "Ajax-Getafe (campionati diversi): nessun avviso sul pareggio con EV alto")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
