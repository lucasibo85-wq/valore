"""Prova dei rientri da infortunio (NBA): si esegue con  python -m tests.test_rientro  (e in coda a run_fake.py).

Dati finti: 4 squadre, una partita ogni 2 giorni per 30 giorni, 9 giocatori a squadra con minuti fissi.
Il titolare "Rientro Prova" (36 minuti) della squadra 1 ha saltato le ultime 5 partite e non e' nel referto.
  A) c'e' una sua linea del bookmaker per stasera -> conta come rientro: ~72% dei minuti (26), nota nella scheda,
     e i compagni hanno meno minuti che nel caso B;
  B) nessuna sua linea -> resta fuori (non compare tra i giocatori, compare tra gli assenti), compagni con piu' minuti.
  D) scambiato mentre era infortunato: la squadra nuova arriva dal referto infortuni ESPN.
  C) caso "Tobias Harris": infortunato dall'estate, nuovo in squadra, appena rientrato -> minuti limitati.
Piu' i casi base della rampa (rientro dopo 3 partite, dopo 1 e 2 partite giocate, nessuna assenza).
"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import run  # noqa: E402

TODAY = dt.date(2026, 12, 15)
MINS = [36, 34, 33, 31, 28, 24, 20, 18, 16]  # somma 240
POS = ["G", "G", "F", "F", "C", "G", "F", "F", "C"]
X_PID = "1000"


def make_logs():
    logs = []
    start = TODAY - dt.timedelta(days=60)
    pairs = [("1", "2"), ("3", "4"), ("1", "3"), ("2", "4"), ("1", "4"), ("2", "3")]
    for k in range(30):
        d = (start + dt.timedelta(days=2 * k)).isoformat()
        h, a = pairs[k % len(pairs)]
        h2, a2 = [t for t in "1234" if t not in (h, a)]
        for gi, (th, ta) in enumerate(((h, a), (h2, a2))):
            gid = "9%03d%d" % (k, gi)
            for team, opp, home in ((th, ta, 1), (ta, th, 0)):
                for i, mn in enumerate(MINS):
                    pid = X_PID if (team == "1" and i == 0) else "%s%02d" % (team, i)
                    out_x = pid == X_PID and d > (TODAY - dt.timedelta(days=12)).isoformat()
                    if out_x:
                        continue
                    # se manca il titolare, i suoi minuti vanno ai compagni (cosi' la squadra resta a 240)
                    m_ = mn
                    if team == "1" and d > (TODAY - dt.timedelta(days=12)).isoformat() and i > 0:
                        m_ = mn + 36 / 8
                    logs.append({"gid": gid, "date": d, "team": team, "opp": opp, "home": home, "pid": pid,
                                 "name": "Rientro Prova" if pid == X_PID else "Giocatore %s" % pid, "pos": POS[i],
                                 "starter": 1 if i < 5 else 0, "min": round(m_, 1), "pts": round(m_ * 0.5),
                                 "reb": round(m_ * 0.2), "ast": round(m_ * 0.12), "stl": 1, "blk": 0,
                                 "fg3m": round(m_ * 0.05), "tov": 1})
    return logs


def make_logs_estate():
    """Caso "Tobias Harris": infortunato dall'estate, nuovo in squadra. L'anno scorso giocava 32 minuti con la
    squadra 3; in questa stagione la squadra 1 ha giocato senza di lui fino all'ultima partita, in cui ha esordito
    con 22 minuti."""
    logs = [r for r in make_logs() if r["pid"] != X_PID]
    last_t1 = max(r["date"] for r in logs if r["team"] == "1")
    for k in range(10):
        d = (dt.date(2026, 4, 1) + dt.timedelta(days=2 * k)).isoformat()
        logs.append({"gid": "8%03d" % k, "date": d, "team": "3", "opp": "4", "home": 1, "pid": X_PID, "name": "Rientro Prova",
                     "pos": "F", "starter": 1, "min": 32, "pts": 16, "reb": 6, "ast": 3, "stl": 1, "blk": 0, "fg3m": 1, "tov": 1})
    g1 = next(r for r in logs if r["team"] == "1" and r["date"] == last_t1)
    logs.append(dict(g1, pid=X_PID, name="Rientro Prova", pos="F", starter=1, min=22, pts=10, reb=4, ast=2, fg3m=1))
    return logs


def make_logs_scambio():
    """Infortunato scambiato mentre era fermo: giocava 36 minuti nella squadra 3, e' fermo da 12 giorni e nel
    frattempo e' passato alla squadra 1, con cui non ha ancora giocato. Nei tabellini risulta ancora della squadra 3;
    il referto infortuni ESPN di stasera (squadra 1 contro 2) lo mette sotto la squadra 1."""
    cut = (TODAY - dt.timedelta(days=12)).isoformat()
    logs = [r for r in make_logs() if r["pid"] != X_PID]
    for r in [r for r in logs if r["pid"] == "300" and r["date"] <= cut]:
        logs.append(dict(r, pid=X_PID, name="Rientro Prova"))
    return logs


def make_logs_ceduto():
    """Ceduto sano (caso Hachimura/Dunn): giocava 36 minuti nella squadra 3 fino a 2 giorni fa, oggi e' nella rosa
    della squadra 1 e non ci ha ancora giocato. Nei tabellini risulta della squadra 3, nessun referto infortuni."""
    cut = (TODAY - dt.timedelta(days=2)).isoformat()
    logs = [r for r in make_logs() if r["pid"] != X_PID]
    for r in [r for r in logs if r["pid"] == "300" and r["date"] <= cut]:
        logs.append(dict(r, pid=X_PID, name="Rientro Prova"))
    return logs


def run_case(with_line, logs=None, previews=None, rosters=None):
    logs = logs or make_logs()
    teams = {"nba": {t: {"abbr": "T" + t, "name": "Squadra " + t} for t in "1234"}}
    ev = {"id": "evX", "date": TODAY.isoformat() + "T01:00Z", "home": {"id": "1", "name": "Squadra 1"},
          "away": {"id": "2", "name": "Squadra 2"}, "odds": None}
    upcoming = [("nba", "basketball/nba", "nba", ev)]
    odds_cache = {"nba": {}}
    if with_line:
        odds_cache["nba"]["evX"] = [["Rientro Prova", "pts", 14.5, 1.9, 1.9, "bet365", 0.5, 2, 1.9, 1.9, 1.9, 1.9]]
    app = {"nba": {"games": [], "players": []}}
    hist = {"nba": {}}
    run.build_nba(app, logs, upcoming, previews or {}, teams, TODAY, odds_cache, hist, {}, [], {}, rosters=rosters)
    return app


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova rientri da infortunio")
    # rampa: casi base
    D = lambda i: (dt.date(2026, 11, 1) + dt.timedelta(days=2 * i)).isoformat()
    tg = [(str(i), D(i)) for i in range(20)]
    G = lambda idx, mins: [{"date": D(i), "min": m, "team": "1"} for i, m in zip(idx, mins)][::-1]
    r = run.return_ramp(G(range(10), [36] * 10), tg, 3, dt.date(2026, 11, 27))
    check(r and abs(r[0] - 36 * 0.72) < 0.1, "rientro dopo 3 partite: 72%% dei minuti (%.1f)" % (r[0] if r else -1))
    r = run.return_ramp(G(list(range(10)) + [13], [36] * 10 + [24]), tg, 0, dt.date(2026, 11, 28))
    check(r and abs(r[0] - 36 * 0.82) < 0.1, "1 partita dopo il rientro: 82%% (%.1f)" % (r[0] if r else -1))
    r = run.return_ramp(G(list(range(10)) + [13, 14], [36] * 10 + [34, 35]), tg, 0, dt.date(2026, 11, 30))
    check(r and abs(r[0] - 34.5) < 0.1, "2 partite dopo, gia' a 34-35 minuti: vale il dato reale (%.1f)" % (r[0] if r else -1))
    r = run.return_ramp(G(list(range(10)) + [13, 14], [36] * 10 + [24, 26]), tg, 0, dt.date(2026, 11, 30))
    check(r and abs(r[0] - 36 * 0.9) < 0.1, "2 partite dopo, ancora a 24-26 minuti: 90%% (%.1f)" % (r[0] if r else -1))
    check(run.return_ramp(G(range(12), [36] * 12), tg, 0, dt.date(2026, 11, 25)) is None, "nessuna assenza: nessuna rampa")

    # inizio stagione: assente dalle prime partite (infortunio estivo) e nel frattempo cambiato squadra
    SS = "2026-10-01"
    tg2 = [(str(i), (dt.date(2026, 10, 21) + dt.timedelta(days=2 * i)).isoformat()) for i in range(12)]
    old_ = [{"date": (dt.date(2026, 4, 1) + dt.timedelta(days=2 * i)).isoformat(), "min": 32, "team": "9"} for i in range(10)][::-1]
    deb = [{"date": tg2[8][1], "min": 22, "team": "1"}]
    r = run.return_ramp(deb + old_, tg2, 0, dt.date(2026, 11, 8), SS)
    check(r and abs(r[0] - 32 * 0.82) < 0.1, "estate + nuova squadra, esordio dopo 8 partite: 82%% dei minuti di prima (%.1f)" % (r[0] if r else -1))
    deb0 = [{"date": tg2[0][1], "min": 30, "team": "1"}]
    check(run.return_ramp(deb0 + old_, tg2[:1], 0, dt.date(2026, 10, 22), SS) is None, "esordio alla prima di stagione: nessuna rampa")
    e = run_case(False, make_logs_estate())
    xe = {p["id"]: p for p in e["nba"]["players"]}.get(X_PID, {})
    check(xe and abs(xe.get("m0", 0) - 32 * 0.82) < 0.6, "scheda: rientrato dall'estate con minuti limitati (%.1f invece di ~30)" % xe.get("m0", 0))
    check(any("Rientrato" in n for n in xe.get("adj", [])), "scheda: nota di rientro")

    # scambiato mentre era infortunato: la squadra giusta arriva dal referto infortuni ESPN
    from engine import espn
    summ = {"injuries": [{"team": {"id": "24", "abbreviation": "SA"}, "injuries": [{"athlete": {"id": "123"}, "status": "Out"}]}]}
    check(espn.parse_injury_teams(summ) == {"123": "24"}, "referto ESPN: squadra attuale letta dal formato vero")
    sc = make_logs_scambio()
    s1 = run_case(True, sc, {"evX": {"inj": {X_PID: "Day-To-Day"}, "injt": {X_PID: "1"}}})
    xs = {p["id"]: p for p in s1["nba"]["players"]}.get(X_PID, {})
    check(xs.get("t") == "T1", "scambiato, rientra con una sua linea: e' nella squadra nuova (%s)" % xs.get("t"))
    check(xs and abs(xs.get("m0", 0) - 36 * 0.72) < 0.6, "scambiato: minuti da rientro ~72%% (%.1f)" % xs.get("m0", 0))
    s2 = run_case(False, sc, {"evX": {"inj": {X_PID: "Out"}, "injt": {X_PID: "1"}}})
    check(X_PID not in {p["id"] for p in s2["nba"]["players"]}, "scambiato e Out: non gioca")
    check(any("Rientro Prova" in n for p in s2["nba"]["players"] if p["t"] == "T1" for n in p.get("adj", [])),
          "scambiato e Out: compare tra gli assenti della squadra nuova")
    s0 = run_case(True, sc, {"evX": {"inj": {X_PID: "Day-To-Day"}}})
    check(X_PID not in {p["id"] for p in s0["nba"]["players"]}, "controllo: senza la squadra dal referto resterebbe fuori")

    # ceduto sano, non ancora sceso in campo con la squadra nuova: la squadra giusta arriva dalla rosa ESPN
    r1 = ["1%02d" % i for i in range(1, 9)] + [X_PID]
    r2 = ["2%02d" % i for i in range(9)]
    cd = make_logs_ceduto()
    c0 = run_case(False, cd)
    check(X_PID not in {p["id"] for p in c0["nba"]["players"]}, "controllo: senza la rosa ESPN il ceduto non e' nella partita di stasera")
    c1 = run_case(False, cd, rosters={"1": r1, "2": r2})
    xc = {p["id"]: p for p in c1["nba"]["players"]}.get(X_PID, {})
    check(xc.get("t") == "T1", "ceduto sano: con la rosa ESPN e' nella squadra nuova (%s)" % xc.get("t"))
    check(xc and xc.get("m0", 0) > 25, "ceduto sano: minuti pieni, non da rientro (%.1f)" % xc.get("m0", 0))
    r1b = [x for x in r1 if x != "105"]
    c2 = run_case(False, make_logs(), rosters={"1": r1b, "2": r2})
    ids2 = {p["id"] for p in c2["nba"]["players"]}
    check("105" not in ids2 and "104" in ids2, "tagliato/ceduto altrove: non e' piu' nella rosa -> non compare")
    tot2 = sum(p["m"] for p in c2["nba"]["players"] if p["t"] == "T1")
    check(225 <= tot2 <= 252, "squadra senza il tagliato: minuti di squadra nella norma (%.0f)" % tot2)
    c3 = run_case(False, make_logs(), rosters={"2": r2})
    check("105" in {p["id"] for p in c3["nba"]["players"]}, "rosa non scaricata per una squadra: nessun cambio")

    a = run_case(True)
    b = run_case(False)
    pa = {p["id"]: p for p in a["nba"]["players"]}
    pb = {p["id"]: p for p in b["nba"]["players"]}
    check(X_PID in pa, "A) con la sua linea: il giocatore assente da 5 partite c'e'")
    x = pa.get(X_PID, {})
    check(abs(x.get("m0", 0) - 36 * 0.72) < 0.6, "A) minuti di partenza ~72%% di 36 (%.1f)" % x.get("m0", 0))
    check(any("c'è una sua linea" in n for n in x.get("adj", [])), "A) nota di rientro nella scheda")
    check(X_PID not in pb, "B) senza linee: resta fuori")
    check(any("Rientro Prova" in n for p in b["nba"]["players"] if p["t"] == "T1" for n in p.get("adj", [])),
          "B) compare tra gli assenti")
    mate = "101"
    check(pa[mate]["m"] < pb[mate]["m"], "compagni: meno minuti con il rientro (%.1f) che senza (%.1f)" % (pa[mate]["m"], pb[mate]["m"]))
    tot_a = sum(p["m"] for p in a["nba"]["players"] if p["t"] == "T1")
    check(225 <= tot_a <= 252, "A) minuti di squadra nella norma (%.0f), nessun taglio ai titolari" % tot_a)
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
