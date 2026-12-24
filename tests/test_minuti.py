"""Prova minuti NBA (tre casi):  python -m tests.test_minuti"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import minuti  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova minuti NBA")
    check(minuti.factors(None) == minuti.ATTUALE, "senza prova restano i fattori di adesso")
    x = lambda k, ok, e_no=6.0, e_cur=6.0: {"k": k, "ok": ok, "e_no": e_no, "e_cur": e_cur}
    bt = {"casi": {"spread": {"titolari": x(0.98, 1), "riserve": x(1.02, 0)},
                   "b2b": {"titolari": x(0.997, 0, 5.46, 5.49), "riserve": x(1.04, 0, 7.0, 7.0)},
                   "rientri": {"p1": x(0.86, 1), "p2": x(0.93, 0)}}}
    f = minuti.factors(bt)
    check(f["spread_thr"] == minuti.SOGLIA and f["spread_hi"] == 0.98 and f["spread_lo"] == 1.0, "senso unico: stimato dove migliora, niente dove no")
    check(f["b2b_hi"] == 1.0 and f["b2b_lo"] == 1.0, "back-to-back: tolta la correzione di adesso se senza sbaglia meno")
    check(f["ramp0"] == 0.86 and f["ramp1"] == minuti.ATTUALE["ramp1"], "rientri: solo le partite dove migliora")


if __name__ == "__main__":
    main()
