"""Prova squadre USA con il mercato:  python -m tests.test_usteam"""
import datetime as dt
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import store, usteam  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova squadre USA con il mercato")
    check(usteam.partner("ml1") == "ml2" and usteam.partner("hsp:-3.5") == "asp:3.5" and usteam.partner("o:220.5") == "u:220.5"
          and usteam.partner("ao:110.5") == "au:110.5", "lato opposto dei mercati")
    # fotografia: solo mercati con entrambe le quote, solo partite non iniziate
    rd, wr = store.read_json, store.write_json
    mem = {}
    store.read_json = lambda f, d=None: mem.get(f, d)
    store.write_json = lambda f, v, compact=False: mem.__setitem__(f, v)
    try:
        now = dt.datetime(2026, 12, 20, 12, 0)
        app = {"nfl": {"games": [
            {"id": "g1", "t": "2026-12-21T18:00", "odds": {"h": 1.6, "a": 2.4}, "eo": {"hsp:-3.5": 1.9, "asp:3.5": 1.95, "o:44.5": 1.9},
             "mk": [["ml1", "V", "1", 0.7], ["ml2", "V", "2", 0.3], ["hsp:-3.5", "H", "c", 0.6], ["asp:3.5", "H", "o", 0.4], ["o:44.5", "T", "o", 0.5], ["u:44.5", "T", "u", 0.5]]},
            {"id": "g0", "t": "2026-12-19T18:00", "odds": {"h": 1.6, "a": 2.4}, "mk": [["ml1", "V", "1", 0.7]]}]}}
        arch = usteam.snapshot(app, now)
        ks = [r[0] for r in arch["g1"]["r"]]
        check("g0" not in arch and ks == ["ml1", "ml2", "hsp:-3.5", "asp:3.5"], "fotografati solo i mercati con due quote: %s" % ks)
        f = arch["g1"]["r"][0][2]
        check(abs(f - (1 / 1.6) / (1 / 1.6 + 1 / 2.4)) < 1e-3, "probabilita' giusta senza margine")
        # stima del peso su dati simulati (vero 0.3)
        rnd = random.Random(5)
        arch, matches = {}, []
        for i in range(400):
            pk = rnd.uniform(0.25, 0.75)
            pm = min(0.97, max(0.03, pk + rnd.gauss(0, 0.12)))
            pt = 0.3 * pm + 0.7 * pk
            hw = rnd.random() < pt
            d = (dt.date(2026, 9, 1) + dt.timedelta(days=i // 4)).isoformat()
            arch["x%d" % i] = {"s": "nfl", "t": d + "T18:00", "r": [["ml1", pm, pk, round(1 / pk, 2)]]}
            matches.append({"sport": "nfl", "gid": "x%d" % i, "hs": 24 if hw else 17, "as": 17 if hw else 24})
        r = usteam.fit(usteam.rows(arch, matches, "nfl"))
        check(r["g"] == 400 and 0.1 <= r["w"] <= 0.5, "peso stimato %.2f (vero 0.30) su %d partite" % (r["w"], r["g"]))
        check("w_train" in r and r["ll_test_w"] <= r["ll_test_mkt"] + 0.01, "provato su un periodo diverso da quello della stima")
        st, ap = {}, {"nfl": {"games": []}}
        mem[usteam.FILE] = arch
        usteam.update(ap, st, now, matches, log=lambda *a: None)
        check(ap["mw"]["tm_nfl"] == r["w"] and st["mkt_w"]["tm_nfl"] == r["w"], "peso pubblicato per l'app con 150+ partite")
        mem[usteam.FILE] = {k: v for k, v in list(arch.items())[:100]}
        ap2 = {"nfl": {"games": []}}
        usteam.update(ap2, {}, now, matches, log=lambda *a: None)
        check("tm_nfl" not in ap2.get("mw", {}), "sotto 150 partite: peso non pubblicato (in verifica)")
    finally:
        store.read_json, store.write_json = rd, wr


if __name__ == "__main__":
    main()
