"""Eurolega: calendario e tabellini dall'API pubblica ufficiale (api-live.euroleague.net, gratis, senza chiave).

Le righe dei tabellini hanno lo stesso formato dell'NBA (store.NBA_COLS), cosi' il modello dei giocatori e'
lo stesso: tasso per minuto pesato sulle partite recenti, minuti attesi, difesa avversaria, casa/trasferta.
Differenze: partite da 40 minuti (200 minuti di squadra), niente dati del 1° quarto.

Identificativi:
- partita: "E2026_123" (stagione + numero partita)
- squadra: codice del club (es. "BAR", "OLY")
- giocatore: "el" + codice persona (es. "el011286"), per non confondersi con gli id ESPN
"""
import datetime as dt

from .net import get_json

BASE = "https://api-live.euroleague.net/v2/competitions/E/seasons/%s"
POS = {"guard": "G", "forward": "F", "center": "C"}


def season_code(day):
    """Stagione in corso: da luglio parte la nuova (E2026 = 2026-27)."""
    return "E%d" % (day.year if day.month >= 7 else day.year - 1)


def _name(person):
    """'BACON, DWAYNE' -> 'Dwayne Bacon'."""
    raw = (person or {}).get("name") or (person or {}).get("alias") or "?"
    if "," in raw:
        last, first = [x.strip() for x in raw.split(",", 1)]
        raw = (first + " " + last).strip()
    out = " ".join(w.capitalize() for w in raw.lower().split())
    return out.replace(" Ii", " II").replace(" Iii", " III").replace(" Jr.", " Jr")


def _club(side):
    c = (side or {}).get("club") or {}
    return {"id": c.get("code") or "?", "abbr": c.get("code") or "?", "name": c.get("name") or c.get("abbreviatedName") or "?",
            "short": c.get("editorialName") or c.get("abbreviatedName") or c.get("name") or "?",
            "logo": ((c.get("images") or {}).get("crest")) or ""}


def games(season):
    """Calendario di una stagione: partite giocate e da giocare."""
    data, _ = get_json(BASE % season + "/games")
    out = []
    for g in (data or {}).get("data", []) if isinstance(data, dict) else (data or []):
        try:
            h, a = _club(g.get("local")), _club(g.get("road"))
            t = g.get("utcDate") or g.get("date") or ""
            played = bool(g.get("played"))
            hs = (g.get("local") or {}).get("score")
            as_ = (g.get("road") or {}).get("score")
            out.append({"id": "%s_%s" % (season, g["gameCode"]), "code": g["gameCode"], "season": season,
                        "date": t.replace("Z", "")[:19], "home": h, "away": a, "completed": played,
                        "state": "post" if played else "pre", "hs": hs, "as": as_,
                        "phase": ((g.get("phaseType") or {}).get("code") or ""), "round": g.get("round")})
        except (KeyError, TypeError):
            continue
    return out


def box(season, code):
    """Tabellino: righe giocatore nel formato NBA. None se non disponibile."""
    data, _ = get_json(BASE % season + "/games/%s/stats" % code)
    if not isinstance(data, dict) or "local" not in data:
        return None
    rows = []
    for side in ("local", "road"):
        for it in (data.get(side) or {}).get("players") or []:
            pl = it.get("player") or {}
            st = it.get("stats") or {}
            secs = float(st.get("timePlayed") or 0)
            if secs <= 0:
                continue  # non entrato
            club = (pl.get("club") or {}).get("code") or "?"
            person = pl.get("person") or {}
            rows.append({
                "team": club, "pid": "el" + str(person.get("code") or "?"), "name": _name(person),
                "pos": POS.get(str(pl.get("positionName") or "").lower(), ""),
                "starter": 1 if st.get("startFive") else 0, "min": round(secs / 60.0, 2),
                "pts": int(st.get("points") or 0), "reb": int(st.get("totalRebounds") or 0),
                "ast": int(st.get("assistances") or 0), "stl": int(st.get("steals") or 0),
                "blk": int(st.get("blocksFavour") or 0), "fg3m": int(st.get("fieldGoalsMade3") or 0),
                "tov": int(st.get("turnovers") or 0),
                "img": ((pl.get("images") or {}).get("headshot")) or "",
            })
    return rows


def update(state, today, ahead, teams, logs, matches, match_by_gid, done, cfg, log=print):
    """Aggiorna l'archivio Eurolega (done = insieme delle partite gia' lette, aggiornato qui).
    Restituisce la lista delle partite in programma (formato 'upcoming')."""
    teams.setdefault("eul", {})
    cur = season_code(today)
    n_seasons = int(cfg.get("seasons", 3))
    yr = int(cur[1:])
    seasons = ["E%d" % (yr - i) for i in range(n_seasons)]
    full = set(state.setdefault("eul_full", []))  # stagioni passate gia' lette per intero
    budget = int(cfg.get("boxes_per_run", 400))
    upcoming = []
    photos = state.setdefault("eul_photos", {})
    for s in seasons:
        if s != cur and s in full:
            continue
        evs = games(s)
        if not evs:
            log("Eurolega %s: calendario non disponibile" % s)
            continue
        missing = 0
        for ev in evs:
            for side in ("home", "away"):
                t = ev[side]
                if t["id"] != "?":
                    teams["eul"][t["id"]] = {"abbr": t["abbr"], "name": t["name"], "short": t["short"], "logo": t["logo"]}
            if ev["completed"]:
                row = match_by_gid.get(ev["id"])
                if row is None and ev["hs"] is not None:
                    row = {"sport": "eul", "league": "eul", "gid": ev["id"], "date": ev["date"][:10], "hid": ev["home"]["id"],
                           "aid": ev["away"]["id"], "hs": ev["hs"], "as": ev["as"], "referee": ""}
                    matches.append(row)
                    match_by_gid[ev["id"]] = row
                if ev["id"] not in done:
                    if budget <= 0:
                        missing += 1
                        continue
                    rows = box(s, ev["code"])
                    budget -= 1
                    if rows is None:
                        missing += 1
                        continue
                    for r in rows:
                        r.update({"gid": ev["id"], "date": ev["date"][:10], "home": 1 if r["team"] == ev["home"]["id"] else 0,
                                  "opp": ev["away"]["id"] if r["team"] == ev["home"]["id"] else ev["home"]["id"]})
                        if r.get("img"):
                            photos[r["pid"]] = r["img"]
                        r.pop("img", None)
                    logs.extend(rows)
                    done.add(ev["id"])
            elif s == cur:
                d = ev["date"][:10]
                if (today - dt.timedelta(days=1)).isoformat() <= d <= (today + dt.timedelta(days=ahead)).isoformat():
                    upcoming.append(("eul", "eul", "eul", {"id": ev["id"], "date": ev["date"] + "Z", "home": ev["home"], "away": ev["away"],
                                                          "completed": False, "state": "pre", "odds": {}}))
        if s != cur and not missing:
            full.add(s)
        log("Eurolega %s: %d partite, tabellini mancanti %d" % (s, len(evs), missing))
    state["eul_full"] = sorted(full)
    return upcoming
