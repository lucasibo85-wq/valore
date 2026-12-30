"""Prova dell'allarme Swift: si esegue con  python -m tests.test_swift  (e in coda a run_fake.py).

Partita NBA tra 3 ore. Al giro precedente nel referto c'era solo un giocatore marginale; adesso il titolare
"Mikal Prova" (ala, 34 minuti) e' Out. Compagni: un'ala con linea ferma e valore, un'ala con linea gia' spostata,
una guardia (altro ruolo) con valore. Deve uscire solo la prima, e una sola volta.
"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import notify, swift  # noqa: E402

NOW = dt.datetime(2026, 12, 20, 21, 0)
EV = {"id": "e1", "date": "2026-12-21T00:00Z", "home": {"id": "7"}, "away": {"id": "9"}}
UP = [("nba", "basketball/nba", "nba", EV)]
TEAMS = {"nba": {"7": {"abbr": "DEN"}, "9": {"abbr": "LAL"}}}


def logs():
    out = []
    for k in range(10):
        d = (NOW.date() - dt.timedelta(days=2 * k + 1)).isoformat()
        out.append({"pid": "1", "name": "Mikal Prova", "team": "7", "pos": "SF", "date": d, "min": "34"})
        out.append({"pid": "9", "name": "Panchina Prova", "team": "7", "pos": "SF", "date": d, "min": "12"})
    return out


def row(line, med=1.9, fair=0.5):
    return [line, 1.95, 1.9, "x", fair, 4, med, None, 1.9, None]


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova allarme Swift")
    notify.MW = {"nba": 0.35}
    state = {}
    pv0 = {"e1": {"inj": {"9": "Out"}, "injt": {}}}
    check(swift.detect(pv0, UP, state, NOW - dt.timedelta(hours=1), logs(), log=lambda *a: None) == {},
          "prima volta che si vede la partita: si memorizza e basta")
    pv1 = {"e1": {"inj": {"9": "Out", "1": "Out"}, "injt": {"1": "7"}}}
    new = swift.detect(pv1, UP, state, NOW, logs(), log=lambda *a: None)
    check(list(new) == ["e1"] and [o["pid"] for o in new["e1"]] == ["1"], "nuovo Out importante trovato (il marginale no)")
    check(new["e1"][0]["pg"] == "F", "ruolo dell'assente: ala")
    cache = {"nba": {"e1": [["Ala Ferma", "pts", 14.5, 1.95, 1.9, "x", 0.5, 4, 1.9],
                            ["Ala Mossa", "pts", 12.5, 1.95, 1.9, "x", 0.5, 4, 1.9],
                            ["Guardia Altra", "pts", 10.5, 1.95, 1.9, "x", 0.5, 4, 1.9]]}}
    state["propline_events"] = {"e1": {"t": NOW.isoformat(), "n": 3}}
    snap = swift.snapshot(cache, new, state)
    check("e1" not in state["propline_events"], "partita con nuovo Out: linee riscaricate subito")
    app = {"nba": {"players": [
        {"id": "2", "n": "Ala Ferma", "t": "DEN", "g": "e1", "pos": "PF", "st": "", "m": 32, "m0": 26,
         "mk": {"pts": [18.0, 12]}, "odds": {"pts": row(14.5)}},
        {"id": "3", "n": "Ala Mossa", "t": "DEN", "g": "e1", "pos": "SF", "st": "", "m": 30, "m0": 25,
         "mk": {"pts": [20.0, 12]}, "odds": {"pts": row(15.5)}},
        {"id": "4", "n": "Guardia Altra", "t": "DEN", "g": "e1", "pos": "PG", "st": "", "m": 30, "m0": 29,
         "mk": {"pts": [15.0, 12]}, "odds": {"pts": row(10.5)}},
    ]}}
    res = swift.plays(app, new, snap, TEAMS)
    ids = [(c["pid"], c["moved"]) for c in res[0]["plays"]]
    check(ids == [("2", False)], "valore solo sulla linea ferma (spostamento dovuto all'assenza); la linea gia' mossa e la guardia (altro ruolo) no: %s" % ids)
    check(res[0]["plays"][0]["sh"] > 0, "spostamento di probabilita' dovuto all'assenza (%+.3f)" % res[0]["plays"][0]["sh"])
    check(res[0]["plays"][0]["dm"] == 6, "nel messaggio i minuti in piu' (+6)")
    txt = swift.text(res)
    check("Mikal Prova" in txt and "Ala Ferma Over 14.5 punti" in txt and "linea ferma" in txt, "testo del messaggio")
    check("Ala Mossa pts 12.5 → 15.5" in txt or "Ala Mossa punti 12.5 → 15.5" in txt, "nel messaggio: linea del compagno gia' mossa dopo la notizia (senza piu' valore)")
    # matchup: difesa avversaria contro il ruolo e over delle linee nelle ultime partite
    app["nba"]["dvpp"] = {"F": {"pts": dict({"LAL": 1.12}, **{"T%d" % i: 1.0 - i * 0.01 for i in range(12)})}}
    for pl in app["nba"]["players"]:
        pl["o"] = "LAL"
    hist = {"nba_dvph": {"LAL": [["2026-12-1%d" % i, "X", 1, {}, {"F": [["A. B", 30, 1, 20, 5, 3, 1, 0, 2, 1, [], {"pts": [15.5, 1.9]}]]}] for i in range(6)]}}
    mx = swift.matchup(app, hist, app["nba"]["players"][0], "pts")
    check("1ª difesa più generosa su 13 (+12%)" in mx and "over 6 su 6" in mx, "riga matchup: %s" % mx)
    sent = []
    notify._send, keys0 = (lambda t: sent.append(t) or True), notify._keys
    notify._keys = lambda: ("tok", "chat")
    try:
        swift.alert(app, new, snap, state, NOW, TEAMS, log=lambda *a: None)
        swift.alert(app, new, snap, state, NOW, TEAMS, log=lambda *a: None)
    finally:
        notify._keys = keys0
    check(len(sent) == 1, "mandato una volta sola")
    again = swift.detect(pv1, UP, state, NOW + dt.timedelta(minutes=20), logs(), log=lambda *a: None)
    check(again == {}, "giro dopo: gia' Out, nessun nuovo allarme")
    far = dict(EV, date="2026-12-22T00:00Z")
    st2 = {}
    swift.detect(pv0, [("nba", "", "", far)], st2, NOW, logs(), log=lambda *a: None)
    check(swift.detect(pv1, [("nba", "", "", far)], st2, NOW, logs(), log=lambda *a: None) == {}, "partita tra piu' di 12 ore: niente allarme")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
