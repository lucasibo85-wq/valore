"""Prova linea di chiusura di tutte le giocate consigliate e degli allarmi Swift: python -m tests.test_clv"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import linearch, notify, store, swift, track  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova linea di chiusura")
    mem = {}
    r0, w0 = store.read_json, store.write_json
    store.read_json = lambda name, default=None: mem.get(name, default)
    store.write_json = lambda name, data, **kw: mem.__setitem__(name, data)
    notify.MW, notify.CAL = {"nba": 0.5}, {}
    try:
        T = "2026-12-23T01:00"
        def app(line, med, fair):
            return {"nba": {"games": [{"id": "g1", "t": T}], "players": [
                {"id": "7", "n": "Prova", "g": "g1", "t": "A", "o": "B", "mk": {"pts": [20.0, 10.0]},
                 "odds": {"pts": [line, med + 0.05, 1.8, "x", fair, 4, med, None, 1.85, None]}}]}}
        now = dt.datetime(2026, 12, 22, 12, 0)
        a1 = app(17.5, 1.9, 0.5)
        track.update(a1, now, [], {})
        k = next(iter(mem["picks.json"]))
        v = mem["picks.json"][k]
        check(v["ln"] == 17.5 and v["q"] == 1.9 and v["f0"] == 0.5, "prima volta: fissate linea 17.5, quota mediana 1.90, prob. giusta 0.50")
        a2 = app(19.5, 1.9, 0.5)  # la linea sale: il valore sparisce ma la giocata resta, con la chiusura
        track.update(a2, now + dt.timedelta(hours=6), [], {})
        v = mem["picks.json"][k]
        check(v["ln"] == 17.5 and v["cl"][0] == 19.5 and v["x"] == 1, "linea salita a 19.5 e valore sparito: resta, chiusura registrata")
        check(track.clv_of(v) == 1, "Over e linea salita: linea di chiusura a favore")
        logs = {"nba": [{"gid": "g1", "pid": "7", "pts": 18, "reb": 0, "ast": 0}]}
        track.update(a2, dt.datetime(2026, 12, 23, 9, 0), [{"gid": "g1", "hs": 100, "as": 90}], logs)
        v = mem["picks.json"][k]
        check(v["o"] == "W", "risultato: 18 punti, Over 17.5 vinta")
        s_ = mem and a2["bt"]["clv_all"]["sport"]["nba"]
        check(s_["pro"] == 1 and abs(s_["roi"] - 0.9) < 1e-9 and s_["nc"] == 0, "riepilogo: 1 a favore, rendimento +90% alla quota del consiglio")
        # allarme Swift: registrazione, chiusura, risultato, riepilogo
        items = [{"g": "g1", "out": {"n": "Assente"}, "plays": [{"pid": "7", "n": "Prova", "m": "pts", "line": 17.5, "q": 1.9, "e": 0.1, "moved": False}]}]
        swift.record(items, a1, now)
        swift.track_update(app(17.5, 1.8, 0.47), now + dt.timedelta(hours=3), [])
        sv = mem[swift.FILE]["g1|7|pts"]
        check(sv["cl"][2] == 0.47 and track.clv_of(sv) == -1, "Swift: stessa linea, prob. giusta scesa da 0.50 a 0.47: chiusura contro")
        a3 = {"nba": {"games": [{"id": "g1", "t": T}], "players": []}}
        swift.track_update(a3, dt.datetime(2026, 12, 23, 9, 0), logs["nba"])
        check(mem[swift.FILE]["g1|7|pts"]["o"] == "W" and a3["bt"]["swift"]["w"] == 1 and a3["bt"]["swift"]["contro"] == 1, "Swift: risultato e riepilogo nello Stato")
        # correzione del modello: troppo sicuro -> b < 1, errore piu' basso sul periodo dopo
        import random
        rnd = random.Random(1)
        rows = []
        for i in range(3000):
            pt = rnd.uniform(0.3, 0.7)
            pm = min(0.97, max(0.03, 0.5 + (pt - 0.5) * 2.0))  # modello che esagera la distanza da 50%
            rows.append((pm, pt, 1 if rnd.random() < pt else 0, "2026-12-%02d" % (1 + i // 150)))
        ct = linearch.calib_test(rows)
        check(ct and ct["b"] < 0.8 and ct["ll_cal"] < ct["ll_raw"] and ct["ok"] == 1, "correzione: b=%.2f, errore %.4f -> %.4f sul periodo di prova" % (ct["b"], ct["ll_raw"], ct["ll_cal"]))
    finally:
        store.read_json, store.write_json = r0, w0
        notify.MW, notify.CAL = {}, {}
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
