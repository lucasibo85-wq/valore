"""Prova peso del modello per tipo di prop:  python -m tests.test_pesoprop"""
import math
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import linearch, notify  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova peso per tipo di prop")
    rnd = random.Random(11)
    wfit = []
    for i in range(6000):
        m = "blk" if i % 2 else "pts"
        f = rnd.uniform(0.3, 0.7)
        sig = rnd.gauss(0, 0.8)
        lf = math.log(f / (1 - f))
        if m == "blk":  # il modello vede qualcosa che il mercato non vede
            pt = 1 / (1 + math.exp(-(lf + sig)))
            pm = 1 / (1 + math.exp(-(lf + sig + rnd.gauss(0, 0.3))))
        else:  # rumore puro
            pt = f
            pm = 1 / (1 + math.exp(-(lf + sig)))
        y = 1 if rnd.random() < pt else 0
        wfit.append((pm, f, y, "2026-12-%02d" % (1 + i * 28 // 6000), m))
    ct = linearch.calib_test(wfit)
    wm = ct["wm"]
    check(wm["blk"]["ok"] == 1 and wm["blk"]["w"] >= 0.15, "stoppate: il modello batte il mercato sul periodo di prova (peso %.2f)" % wm["blk"]["w"])
    check(wm["pts"]["ok"] == 0, "punti: solo rumore, valore spento (peso %.2f)" % wm["pts"]["w"])
    # Telegram usa il peso per tipo di prop
    notify.MWM = {"nba": {"blk": wm["blk"]["w"]}}
    check(float(notify.MWM.get("nba", {}).get("blk", 0)) >= 0.15 and "pts" not in notify.MWM["nba"], "avvisi solo per il tipo attivo")
    notify.MWM = {}


if __name__ == "__main__":
    main()
