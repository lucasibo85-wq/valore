"""Prova notizie da canale Telegram pubblico: si esegue con  python -m tests.test_tgnews  (e in coda a run_fake.py)."""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import swift, tgnews  # noqa: E402

NOW = dt.datetime(2026, 12, 21, 21, 0)
EV = {"id": "e1", "date": "2026-12-22T00:30Z", "home": {"id": "7"}, "away": {"id": "9"}}
UP = [("nba", "basketball/nba", "nba", EV)]


def page(posts):
    out = '<html><body>'
    for i, t, txt in posts:
        out += ('<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" '
                'data-post="nba_injurynews/%d" data-view="x"><div class="tgme_widget_message_text js-message_text" dir="auto">%s</div>'
                '<a class="tgme_widget_message_date" href="#"><time datetime="%s+00:00" class="time">20:31</time></a></div></div>') % (i, txt, t)
    return out + '</body></html>'


def logs():
    out = []
    for k in range(10):
        d = (NOW.date() - dt.timedelta(days=2 * k + 1)).isoformat()
        for pid, nm, pos, mn in (("1", "Jamal Murray", "PG", "34"), ("2", "Christian Braun", "SG", "28"), ("3", "Aaron Gordon", "PF", "31"),
                                 ("4", "LeBron James", "SF", "35")):
            out.append({"pid": pid, "name": nm, "team": "7" if pid != "4" else "9", "pos": pos, "date": d, "min": mn})
    return out


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova notizie Telegram")
    f0 = tgnews.fetch
    ps = tgnews.parse(page([(101, "2026-12-21T20:30:00", "Jamal Murray (ankle) has been <b>ruled out</b> tonight vs. LAL.<br/>More soon")]))
    check(ps and ps[0]["id"] == 101 and ps[0]["t"] == "2026-12-21T20:30" and "ruled out" in ps[0]["text"], "lettura della pagina t.me/s")
    for txt, want in (("Jamal Murray won’t play tonight", "Out"), ("Murray is OUT vs. Lakers", "Out"), ("Jamal Murray is questionable (ankle)", "Questionable"),
                      ("Jamal Murray will play tonight", "play"), ("Jamal Murray upgraded to available", "play"), ("Nuggets practice report", None)):
        check(tgnews.status_of(tgnews._ascii(txt)) == want, "«%s» -> %s" % (txt, want))
    # formato vero del canale (un messaggio con piu' righe, pubblicita' in mezzo, hashtag nel nome)
    real = ("Hoops Injury &amp; Lineup News:<br/>🚫 Jamal Murray (back) - OUT for Monday (injury report).<br/><br/>"
            "#Ad | 72% win rate across 120+ live NBA signals since Nov 23. Count them yourself 👀<br/><br/>"
            "✅ Aaron #Gordon (ankle) - AVAILABLE for Monday (injury report).<br/><br/>"
            "⚠️ Christian Braun (knee) - QUESTIONABLE for Tuesday (injury report).<br/><br/>"
            "✅ LeBron James (injury management) - PROBABLE for Monday (injury report).")
    EV2 = {"id": "e2", "date": "2026-12-23T00:30Z", "home": {"id": "7"}, "away": {"id": "5"}}
    st_r = {"tgnews": {"last": {"nba_injurynews": 1}}}
    tgnews.fetch = lambda ch: tgnews.parse(page([(2, "2026-12-21T20:30:00", real)]), ch)
    try:
        rr = tgnews.read(["nba_injurynews"], st_r, NOW, UP + [("nba", "", "", EV2)], logs(), {}, log=lambda *a: None)
    finally:
        tgnews.fetch = f0
    got = {f["n"]: (f["st"], f["g"]) for f in rr}
    check(got == {"Jamal Murray": ("Out", "e1"), "Aaron Gordon": ("play", "e1"), "Christian Braun": ("Questionable", "e2"), "LeBron James": ("Probable", "e1")},
          "formato del canale: OUT / AVAILABLE / QUESTIONABLE / PROBABLE, partita scelta dal giorno (Monday = stanotte, Tuesday = la successiva) %s" % got)
    # altri esempi veri: day-to-day, fuori per la stagione, formazioni con i soli cognomi
    lg2 = logs() + [{"pid": "8", "name": "Shai Gilgeous-Alexander", "team": "9", "pos": "PG", "date": "2026-12-20", "min": "34"},
                    {"pid": "9", "name": "Kenrich Williams", "team": "9", "pos": "F", "date": "2026-12-20", "min": "18"},
                    {"pid": "10", "name": "Jaylen Williams", "team": "9", "pos": "F", "date": "2026-12-20", "min": "20"},
                    {"pid": "11", "name": "Kevin Porter Jr.", "team": "7", "pos": "G", "date": "2026-12-20", "min": "22"}]
    more = ("🚫 Christian Braun to miss rest of season with ruptured left pectoral tendon, per therealBeede.<br/><br/>"
            "❓ Ott: Aaron Gordon (knee) considered day-to-day.<br/><br/>No structural damage.<br/><br/>"
            "#Ad | Dec 18: 10 of 12 live NBA signals hit.<br/><br/>"
            "✅ 5️⃣ #Thunder starters (Monday): #Gilgeous-Alexander · McCain · Kenrich Williams · Hartenstein<br/><br/>"
            "5️⃣ #Nuggets listed starters (Monday): #Murray · Porter Jr. · Jokic")
    TEAMS = {"nba": {"7": {"name": "Denver Nuggets"}, "9": {"name": "Oklahoma City Thunder"}}}
    st_m = {"tgnews": {"last": {"nba_injurynews": 1}}}
    tgnews.fetch = lambda ch: tgnews.parse(page([(3, "2026-12-21T20:30:00", more)]), ch)
    try:
        rm = tgnews.read(["nba_injurynews"], st_m, NOW, UP, lg2, {}, log=lambda *a: None, teams=TEAMS)
    finally:
        tgnews.fetch = f0
    got = {f["n"]: f["st"] for f in rm}
    want = {"Christian Braun": "Out", "Aaron Gordon": "Questionable", "Shai Gilgeous-Alexander": "play", "Kenrich Williams": "play",
            "Jamal Murray": "play", "Kevin Porter Jr.": "play"}
    check(got == want, "stagione finita = Out, day-to-day = in dubbio, titolari dai soli cognomi (Williams: solo Kenrich) %s" % got)
    state = {}
    pages = [page([(100, "2026-12-21T19:00:00", "Old news")]),
             page([(100, "2026-12-21T19:00:00", "Old news"),
                   (101, "2026-12-21T20:30:00", "Jamal Murray (ankle) is out tonight, Christian Braun starting in his place."),
                   (102, "2026-12-21T20:40:00", "LeBron James will play vs. DEN."),
                   (103, "2026-12-21T20:45:00", "Aaron Gordon (hamstring) is questionable.")])]
    tgnews.fetch = lambda ch: tgnews.parse(pages.pop(0), ch)
    try:
        r0 = tgnews.read(["nba_injurynews"], state, NOW, UP, logs(), {}, log=lambda *a: None)
        check(r0 == [] and state["tgnews"]["last"]["nba_injurynews"] == 100, "prima lettura: si memorizza l'ultimo messaggio, nessun avviso")
        r1 = tgnews.read(["nba_injurynews"], state, NOW, UP, logs(), {}, log=lambda *a: None)
    finally:
        tgnews.fetch = f0
    got = {f["n"]: f["st"] for f in r1}
    check(got == {"Jamal Murray": "Out", "Christian Braun": "play", "LeBron James": "play", "Aaron Gordon": "Questionable"},
          "stessa frase con due giocatori: Murray Out, Braun gioca; LeBron gioca; Gordon in dubbio (%s)" % got)
    prev = {"e1": {"inj": {"3": "Out", "4": "Out"}, "injt": {}}}
    tgnews.apply(prev, state)
    inj = prev["e1"]["inj"]
    check(inj.get("1") == "Out" and "4" not in inj and inj.get("3") == "Out", "nel referto: Murray Out, LeBron tolto dagli assenti, Gordon resta Out (ESPN piu' grave)")
    # allarme Swift dalla notizia, prima di ESPN
    st_sw = {"tgnews": state["tgnews"]}
    swift.detect({"e1": {"inj": {}, "injt": {}}}, UP, st_sw, NOW - dt.timedelta(minutes=20), logs(), log=lambda *a: None)
    pv = {"e1": {"inj": {}, "injt": {}}}
    tgnews.apply(pv, st_sw)
    new = swift.detect(pv, UP, st_sw, NOW, logs(), log=lambda *a: None)
    check(new.get("e1") and new["e1"][0]["n"] == "Jamal Murray" and "ruled" not in new["e1"][0]["news"] and "is out" in new["e1"][0]["news"],
          "allarme Swift partito dalla notizia, con il testo")
    check("📰" in swift.text([{"g": "e1", "out": new["e1"][0], "abbr": "DEN", "plays": []}]), "nel messaggio la notizia originale")
    st2 = {"tgnews": {"st": dict(state["tgnews"]["st"]), "last": {}}}
    tgnews.fetch = lambda ch: []
    try:
        tgnews.read(["nba_injurynews"], st2, dt.datetime(2026, 12, 22, 1, 0), UP, logs(), {}, log=lambda *a: None)
    finally:
        tgnews.fetch = f0
    check(not st2["tgnews"]["st"], "a partita iniziata gli stati delle notizie scadono")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
