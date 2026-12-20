"""Quote automatiche da The Odds API (facoltative, piano gratuito 500 crediti/mese)."""
import os
import re
import unicodedata
from collections import defaultdict

from .net import get_json

BASE = "https://api.the-odds-api.com/v4/sports/"
SOCCER_KEYS = {
    "ita.1": "soccer_italy_serie_a", "ita.2": "soccer_italy_serie_b", "eng.1": "soccer_epl",
    "eng.2": "soccer_efl_champ", "esp.1": "soccer_spain_la_liga", "esp.2": "soccer_spain_segunda_division", "eng.3": "soccer_england_league1", "ger.1": "soccer_germany_bundesliga",
    "fra.1": "soccer_france_ligue_one", "por.1": "soccer_portugal_primeira_liga",
    "ned.1": "soccer_netherlands_eredivisie", "bel.1": "soccer_belgium_first_div",
    "tur.1": "soccer_turkey_super_league", "sco.1": "soccer_spl",
    "uefa.champions": "soccer_uefa_champs_league", "uefa.europa": "soccer_uefa_europa_league",
    "uefa.europa.conf": "soccer_uefa_europa_conference_league", "usa.1": "soccer_usa_mls",
    "bra.1": "soccer_brazil_campeonato", "arg.1": "soccer_argentina_primera_division",
    "mex.1": "soccer_mexico_ligamx",
}
NBA_MARKET_MAP = {
    "player_points": "pts", "player_rebounds": "reb", "player_assists": "ast",
    "player_steals": "stl", "player_blocks": "blk", "player_threes": "fg3m",
    "player_points_rebounds_assists": "pra",
    "player_points_rebounds": "pr", "player_points_assists": "pa",
    "player_rebounds_assists": "ra",
    "player_double_double": "dd", "player_triple_double": "tdd",
}
STOP = {"fc", "cf", "ac", "as", "ssc", "afc", "sc", "calcio", "club", "de", "the", "cd", "sd",
        "ud", "rc", "rcd", "fk", "sk", "bk", "if", "us", "1"}


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return [t for t in s.split() if t and t not in STOP]


def similar(a, b):
    ta, tb = set(norm(a)), set(norm(b))
    if not ta or not tb:
        return 0.0
    inter = len(ta & tb)
    if inter == 0:
        # prefissi (es. "inter" / "internazionale")
        inter = sum(1 for x in ta for y in tb if len(x) >= 4 and (x.startswith(y) or y.startswith(x)))
    return inter / max(len(ta), len(tb))


def key():
    return os.environ.get("ODDS_API_KEY", "").strip()


LAST = {"cost": None}


def _remaining(headers):
    """Crediti rimasti nel mese; salva anche il costo vero dell'ultima richiesta (x-requests-last):
    The Odds API non fa pagare le richieste che non trovano quote."""
    try:
        LAST["cost"] = int(float((headers or {}).get("x-requests-last", "")))
    except (TypeError, ValueError, AttributeError):
        LAST["cost"] = None
    try:
        return int(float(headers.get("x-requests-remaining", "")))
    except (TypeError, ValueError):
        return None


# bookmaker utili in Italia: di questi l'app riceve le quote una per una ("Migliore per te"); per gli altri solo
# migliore e mediana. Confronto sul nome in minuscolo senza spazi/punteggiatura.
IT_BOOKS = ("bet365", "sisal", "betwin", "bet360", "snai", "eurobet", "goldbet", "lottomatica", "williamhill", "betflag",
            "planetwin", "better", "starcasino", "netbet", "admiral", "leovegas", "unibet", "betfair", "pinnacle", "888")
SEEN = {}  # bookmaker visti in questo giro: nome -> fornitore (si salva in books_seen.json)


def bkey(name):
    return "".join(c for c in str(name or "").lower() if c.isalnum())


def is_it(name):
    k = bkey(name)
    return any(x in k for x in IT_BOOKS)


def _median(xs):
    xs = sorted(xs)
    n = len(xs)
    if not n:
        return None
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def soccer_h2h(league, region):
    """Quote 1X2 di una lega con migliore quota per esito e probabilita' "giuste".

    La probabilita' giusta e' la quota di Pinnacle senza margine (se presente),
    altrimenti la mediana senza margine di tutti i bookmaker. Costo: 1 credito per regione.
    """
    sk = SOCCER_KEYS.get(league)
    if not sk or not key():
        return [], None
    data, h = get_json(BASE + sk + "/odds", params={
        "apiKey": key(), "regions": region, "markets": "h2h", "oddsFormat": "decimal"})
    out = []
    for ev in data or []:
        best = {"1": (0, ""), "X": (0, ""), "2": (0, "")}
        allp = {"1": [], "X": [], "2": []}  # tutte le quote per esito: la mediana e' quella che si prende davvero
        b365 = {}
        novig = []
        pin = None
        per = {}
        for bk in ev.get("bookmakers", []):
            prices = {}
            SEEN[bk.get("title") or bk.get("key") or "?"] = "The Odds API (calcio 1X2)"
            for mk in bk.get("markets", []):
                if mk.get("key") != "h2h":
                    continue
                for o in mk.get("outcomes", []):
                    side = "X" if o["name"] == "Draw" else ("1" if o["name"] == ev["home_team"] else "2")
                    prices[side] = o["price"]
                    if o["price"] > 1:
                        allp[side].append(float(o["price"]))
                        if "bet365" in (bk.get("key", "") + bk.get("title", "")).lower():
                            b365[side] = float(o["price"])
                    if o["price"] > best[side][0]:
                        best[side] = (o["price"], bk.get("title", ""))
            if len(prices) == 3 and all(v > 1 for v in prices.values()) and is_it(bk.get("title") or bk.get("key")):
                per[bk.get("title") or bk.get("key")] = [prices["1"], prices["X"], prices["2"]]
            if len(prices) == 3 and all(v > 1 for v in prices.values()):
                inv = {k: 1 / v for k, v in prices.items()}
                tot = sum(inv.values())
                nv = {k: v / tot for k, v in inv.items()}
                novig.append(nv)
                if bk.get("key") == "pinnacle":
                    pin = nv
        fair = pin or ({k: _median([n[k] for n in novig]) for k in ("1", "X", "2")} if novig else None)
        row = {"home": ev["home_team"], "away": ev["away_team"], "time": ev.get("commence_time", ""),
               "o1": best["1"][0], "ox": best["X"][0], "o2": best["2"][0], "book": best["1"][1],
               "b1": best["1"][1], "bx": best["X"][1], "b2": best["2"][1], "nb": len(novig),
               "ref": "Pinnacle" if pin else ("media" if novig else ""),
               "m1": _median(allp["1"]), "mx": _median(allp["X"]), "m2": _median(allp["2"]),
               "k1": b365.get("1"), "kx": b365.get("X"), "k2": b365.get("2"), "per": per}
        if fair:
            s_ = sum(fair.values())
            row.update({"f1": round(fair["1"] / s_, 4), "fx": round(fair["X"] / s_, 4), "f2": round(fair["2"] / s_, 4)})
        out.append(row)
    return out, _remaining(h)


def basket_lines(sport_key, region):
    """Vincente, handicap e totale di una lega di basket (es. basketball_euroleague).
    Migliore quota per il vincente, handicap e totale mediani. Costo: 3 crediti per regione."""
    if not key():
        return [], None
    data, h = get_json(BASE + sport_key + "/odds", params={
        "apiKey": key(), "regions": region, "markets": "h2h,spreads,totals", "oddsFormat": "decimal"})
    out = []
    for ev in data or []:
        mh = ma = (0, "")
        sps, tots = [], []
        for bk in ev.get("bookmakers", []):
            for mk in bk.get("markets", []):
                for o in mk.get("outcomes", []):
                    if mk.get("key") == "h2h":
                        if o["name"] == ev["home_team"] and o["price"] > mh[0]:
                            mh = (o["price"], bk.get("title", ""))
                        elif o["name"] == ev["away_team"] and o["price"] > ma[0]:
                            ma = (o["price"], bk.get("title", ""))
                    elif mk.get("key") == "spreads" and o["name"] == ev["home_team"] and o.get("point") is not None:
                        sps.append(float(o["point"]))
                    elif mk.get("key") == "totals" and str(o["name"]).lower() == "over" and o.get("point") is not None:
                        tots.append(float(o["point"]))
        out.append({"home_team": ev["home_team"], "away_team": ev["away_team"], "time": ev.get("commence_time", ""),
                    "h": mh[0] or None, "a": ma[0] or None, "book": mh[1] or ma[1],
                    "spread": _median(sps), "ou": _median(tots)})
    return out, _remaining(h)


SOCCER_PROP_MAP = {
    "player_shots_on_target": "sot", "player_shots": "shots", "player_assists": "a",
    "player_goal_scorer_anytime": "g", "player_to_receive_card": "card",
}


def events(sport_key):
    """Elenco eventi (gratuito, non consuma crediti)."""
    if not key():
        return []
    data, _ = get_json(BASE + sport_key + "/events", params={"apiKey": key()})
    return data or []


def nba_events():
    return events("basketball_nba")


def event_props(sport_key, event_id, markets, region, market_map):
    """Linee e migliori quote per giocatore. Costo: mercati x regioni.

    Gestisce sia i mercati over/under (con "point") sia quelli si'/no
    (marcatore, cartellino), che diventano linea 0.5.
    """
    data, h = get_json(BASE + "%s/events/%s/odds" % (sport_key, event_id), params={
        "apiKey": key(), "regions": region, "markets": ",".join(markets), "oddsFormat": "decimal"})
    if not data:
        return [], _remaining(h)
    lines = defaultdict(lambda: {"over": (0, ""), "under": (0, ""), "books": 0, "pairs": defaultdict(dict)})
    for bk in data.get("bookmakers", []):
        for mk in bk.get("markets", []):
            m = market_map.get(mk.get("key"))
            if not m:
                continue
            for o in mk.get("outcomes", []):
                name = (o.get("name") or "").lower()
                player = o.get("description") or ""
                if not player and name not in ("over", "under", "yes", "no"):
                    player, name = o.get("name", ""), "yes"
                point = o.get("point")
                point = 0.5 if point is None else float(point)
                if not player:
                    continue
                d = lines[(player, m, point)]
                side = "under" if name in ("under", "no") else "over"
                if o.get("price", 0) > d[side][0]:
                    d[side] = (o["price"], bk.get("title", ""))
                d["pairs"][bk.get("key") or bk.get("title", "")][side] = o.get("price", 0)
                if side == "over":
                    d["books"] += 1
    best = {}
    for (player, m, point), d in lines.items():
        k = (player, m)
        if k not in best or d["books"] > best[k][1]["books"]:
            best[k] = (point, d)
    out = []
    for (player, m), (point, d) in best.items():
        if d["over"][0]:
            nv = []
            pin = None
            for bkey, pr in d["pairs"].items():
                if pr.get("over", 0) > 1 and pr.get("under", 0) > 1:
                    a, b = 1 / pr["over"], 1 / pr["under"]
                    nv.append(a / (a + b))
                    if bkey == "pinnacle":
                        pin = a / (a + b)
            fair = pin if pin is not None else _median(nv)
            out.append({"player": player, "m": m, "line": point, "over": d["over"][0],
                        "under": d["under"][0] or None, "book": d["over"][1],
                        "fair": round(fair, 4) if fair is not None else None, "nb": len(nv)})
    return out, _remaining(h)


def nba_props(event_id, markets, region):
    return event_props("basketball_nba", event_id, markets, region, NBA_MARKET_MAP)
