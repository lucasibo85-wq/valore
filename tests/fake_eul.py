"""Server Eurolega finto per i test: 18 squadre, calendario di 3 stagioni, tabellini con 10 giocatori a squadra."""
import datetime as dt
import random
import re

CLUBS = [("BAR", "FC Barcelona", "Barca"), ("RMB", "Real Madrid", "Real Madrid"), ("OLY", "Olympiacos Piraeus", "Olympiacos"),
         ("PAN", "Panathinaikos AKTOR Athens", "Panathinaikos"), ("MIL", "EA7 Emporio Armani Milan", "Milan"),
         ("IST", "Anadolu Efes Istanbul", "Anadolu Efes"), ("ULK", "Fenerbahce Beko Istanbul", "Fenerbahce"),
         ("MCO", "AS Monaco", "Monaco"), ("PAR", "Partizan Mozzart Bet Belgrade", "Partizan"), ("RED", "Crvena Zvezda Meridianbet Belgrade", "Crvena Zvezda"),
         ("TEL", "Maccabi Playtika Tel Aviv", "Maccabi"), ("BAS", "Baskonia Vitoria-Gasteiz", "Baskonia"), ("MUN", "FC Bayern Munich", "Bayern"),
         ("VIR", "Virtus Segafredo Bologna", "Virtus"), ("ASV", "LDLC ASVEL Villeurbanne", "ASVEL"), ("ZAL", "Zalgiris Kaunas", "Zalgiris"),
         ("PAM", "Valencia Basket", "Valencia"), ("DUB", "Dubai Basketball", "Dubai")]
POSN = ["Guard", "Guard", "Forward", "Forward", "Center", "Guard", "Forward", "Center", "Guard", "Forward"]
TODAY = None  # impostato dal test


def _season_games(season):
    yr = int(season[1:])
    rnd = random.Random(yr)
    start = dt.datetime(yr, 10, 1, 18, 30)
    out, code = [], 1
    n = len(CLUBS)
    for r in range(34):
        idx = list(range(n))
        rnd.shuffle(idx)
        day = start + dt.timedelta(days=7 * r + (r % 2) * 2)
        for i in range(0, n, 2):
            h, a = CLUBS[idx[i]], CLUBS[idx[i + 1]]
            t = day + dt.timedelta(hours=i % 3)
            played = TODAY is None or t.date() < TODAY
            hs = 70 + rnd.randint(0, 25) if played else 0
            as_ = 68 + rnd.randint(0, 25) if played else 0
            out.append({"gameCode": code, "played": played, "utcDate": t.isoformat() + "Z", "phaseType": {"code": "RS"}, "round": r + 1,
                        "local": {"club": {"code": h[0], "name": h[1], "editorialName": h[2], "images": {"crest": "https://x/%s.png" % h[0]}}, "score": hs},
                        "road": {"club": {"code": a[0], "name": a[1], "editorialName": a[2], "images": {"crest": "https://x/%s.png" % a[0]}}, "score": as_}})
            code += 1
    return out


def _box(season, code):
    g = next((x for x in _season_games(season) if x["gameCode"] == code), None)
    if not g or not g["played"]:
        return None
    rnd = random.Random(hash((season, code)) & 0xffff)
    res = {}
    for side in ("local", "road"):
        club = g[side]["club"]
        pl = []
        for k in range(10):
            star = 1.6 if k < 3 else 1.0
            mins = max(0, int((30 if k < 5 else 15) * 60 * rnd.uniform(0.7, 1.2)))
            pl.append({"player": {"person": {"code": "%s%02d" % (club["code"], k), "name": "PLAYER%d, %s" % (k, club["code"])},
                                  "positionName": POSN[k], "club": {"code": club["code"]}, "images": {"headshot": "https://x/p.png"}},
                       "stats": {"timePlayed": mins, "points": int(rnd.gauss(9 * star, 3)) if mins else 0, "totalRebounds": rnd.randint(0, 8),
                                 "assistances": rnd.randint(0, 6), "steals": rnd.randint(0, 2), "blocksFavour": rnd.randint(0, 2),
                                 "fieldGoalsMade3": rnd.randint(0, 3), "turnovers": rnd.randint(0, 3), "startFive": k < 5}})
        res[side] = {"players": pl}
    return res


def fake_get_json(url, params=None, headers=None, tries=3, pause=None):
    m = re.search(r"/seasons/(E\d{4})/games/(\d+)/stats$", url)
    if m:
        b = _box(m.group(1), int(m.group(2)))
        return (b, {}) if b else (None, {})
    m = re.search(r"/seasons/(E\d{4})/games$", url)
    if m:
        return {"data": _season_games(m.group(1)), "total": 306}, {}
    return None, {}
