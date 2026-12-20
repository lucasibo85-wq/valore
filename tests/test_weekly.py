"""Prova del resoconto settimanale: si esegue con  python -m tests.test_weekly  (e in coda a run_fake.py)."""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import liste, notify, store, weekly  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


PICKS = {
    "a": {"t": "2026-12-15T01:00", "s": "nba", "kd": "prop", "m": "pts", "q": 2.0, "o": "W", "lb": "A Over 20.5 punti"},
    "b": {"t": "2026-12-16T01:00", "s": "nba", "kd": "prop", "m": "pts", "q": 1.9, "o": "L", "lb": "B"},
    "c": {"t": "2026-12-17T01:00", "s": "nba", "kd": "prop", "m": "reb", "q": 1.8, "o": "W", "lb": "C"},
    "d": {"t": "2026-12-18T20:00", "s": "soccer", "kd": "1x2", "m": None, "q": 2.5, "o": "L", "lb": "D"},
    "e": {"t": "2026-12-19T01:00", "s": "nba", "kd": "prop", "m": "pts", "q": 1.9, "o": "V", "lb": "E"},
    "old": {"t": "2026-12-10T01:00", "s": "nba", "kd": "prop", "m": "pts", "q": 5.0, "o": "W", "lb": "vecchia"},
    "open": {"t": "2026-12-21T01:00", "s": "nba", "kd": "prop", "m": "pts", "q": 1.9, "lb": "aperta"},
}


def main():
    print("Prova resoconto settimanale")
    s = weekly._stats([v for k, v in PICKS.items() if k in "abcde"])
    check((s["w"], s["l"], s["v"]) == (2, 2, 1), "vinte 2, perse 2, rimborso 1")
    check(abs(s["pl"] - (1.0 - 1 + 0.8 - 1)) < 1e-9 and abs(s["roi"] - (-0.2 / 4)) < 1e-9, "unita' e ROI (%.2f, %.3f)" % (s["pl"], s["roi"]))
    txt = weekly.build(PICKS, {"a": "2026-12-14", "b": "2026-12-15"}, ["2026-12-16", "2026-11-01"], "2026-12-14", "2026-12-21")
    check("14/12 – 20/12" in txt, "periodo lunedi'-domenica")
    check("Avvisi Telegram</b>: 2 giocate · ✅ 1 ❌ 1 · <b>+0.0 unità" in txt, "riga avvisi Telegram")
    check("Tutti i consigli del modello</b>: 5 giocate" in txt and "vecchia" not in txt, "solo la settimana, giocate chiuse")
    check("Per sport" in txt and "Calcio" in txt, "per sport")
    check("Quota più alta presa: A Over 20.5 punti @ 2.00" in txt, "quota piu' alta vinta")
    check("Allarmi Swift mandati: 1" in txt, "allarmi Swift della settimana")
    check("Nessun consiglio" in weekly.build({}, {}, [], "2026-12-14", "2026-12-21"), "settimana vuota")

    sent = []
    send0, keys0, read0 = notify._send, notify._keys, store.read_json
    notify._send = lambda t: sent.append(t) or True
    notify._keys = lambda: ("tok", "chat")
    store.read_json = lambda name, default=None: PICKS if name == "picks.json" else default
    try:
        st = {}
        weekly.run(st, dt.datetime(2026, 12, 20, 12, 0), log=lambda *a: None)  # domenica
        check(not sent, "domenica: niente")
        weekly.run(st, dt.datetime(2026, 12, 21, 7, 0), log=lambda *a: None)  # lunedi' 8:00 in Italia
        check(not sent, "lunedi' prima delle 9: niente")
        weekly.run(st, dt.datetime(2026, 12, 21, 8, 30), log=lambda *a: None)
        check(len(sent) == 1 and "14/12 – 20/12" in sent[0], "lunedi' dalle 9: settimana passata")
        weekly.run(st, dt.datetime(2026, 12, 21, 10, 30), log=lambda *a: None)
        check(len(sent) == 1, "una volta sola")
        st["weekly_req"] = 1
        weekly.run(st, dt.datetime(2026, 12, 23, 10, 0), log=lambda *a: None)
        check(len(sent) == 2 and "17/12 – 23/12" in sent[1] and "weekly_req" not in st, "/resoconto: ultimi 7 giorni, subito")
    finally:
        notify._send, notify._keys, store.read_json = send0, keys0, read0
    check(liste.parse("/resoconto") == ("resoconto", ""), "comando /resoconto riconosciuto")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
