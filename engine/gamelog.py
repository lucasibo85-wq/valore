"""NFL: partite giocate a zero.

Nel tabellino ESPN un giocatore compare solo nelle sezioni in cui ha fatto qualcosa: un running back con 0 corse e
0 bersagli non c'e' proprio, e per il motore e' come se non avesse giocato. Cosi' medie e percentuali risultano
gonfiate (spariscono gli zeri). La scheda partite del giocatore su ESPN ("game log") invece elenca ogni partita in cui
e' sceso in campo, anche quelle a zero: le partite che mancano nell'archivio vengono aggiunte con le statistiche del
game log (di solito tutte a 0). Le partite in cui non ha giocato non sono nel game log, quindi non si inventa nulla.
"""
import datetime as dt

from .net import get_json

URL = "https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/%s/gamelog"
NAMES = {"rushingAttempts": "rush_att", "rushingYards": "rush_yds", "rushingTouchdowns": "rush_td",
         "receptions": "rec", "receivingTargets": "tgt", "receivingYards": "rec_yds", "receivingTouchdowns": "rec_td",
         "passingYards": "pass_yds", "passingTouchdowns": "pass_td", "completions": "pass_cmp",
         "passingAttempts": "pass_att", "interceptions": "int"}


def _num(x):
    try:
        return float(str(x).replace(",", ""))
    except (TypeError, ValueError):
        return 0.0


def fetch(pid, season=None):
    """Partite giocate (stagione regolare e playoff): [[gid, data, casa, ospite, {statistica: valore}], ...].
    None se la richiesta non riesce."""
    data, _ = get_json(URL % pid, params={"season": season} if season else None)
    if not isinstance(data, dict):
        return None
    names = data.get("names") or []
    evs = data.get("events") or {}
    out = []
    for stype in data.get("seasonTypes") or []:
        if "preseason" in str(stype.get("displayName", "")).lower():
            continue
        seen = set()
        for cat in stype.get("categories") or []:
            for e in cat.get("events") or []:
                gid = str(e.get("eventId") or "")
                if not gid or gid in seen:
                    continue
                seen.add(gid)
                info = evs.get(gid) or {}
                st = {}
                for i, v in enumerate(e.get("stats") or []):
                    if i < len(names) and names[i] in NAMES:
                        st[NAMES[names[i]]] = _num(v)
                out.append([gid, str(info.get("gameDate", ""))[:10], str(info.get("homeTeamId", "")),
                            str(info.get("awayTeamId", "")), st])
    return out


def fill(logs, base, team_ids, cache, today, budget=150, log=print):
    """Aggiunge all'archivio NFL le partite giocate che mancano (di solito a zero), per i giocatori delle squadre in
    programma. cache = {pid: {"d": giorno controllo, "cur": [...], "prev": [...]}}, aggiornato qui."""
    yr = today.year if today.month >= 8 else today.year - 1
    by_pid = {}
    for r in logs:
        by_pid.setdefault(str(r["pid"]), []).append(r)
    recent = (today - dt.timedelta(days=70)).isoformat()
    added = asked = 0
    todo = []
    for pid, rows in by_pid.items():
        if pid.endswith("p"):
            continue
        rows.sort(key=lambda r: r["date"], reverse=True)
        if rows[0]["date"] >= recent and str(rows[0]["team"]) in team_ids:
            todo.append(pid)
    # prima la stagione in corso per tutti (le partite recenti sono quelle che contano), poi la precedente
    for pid in todo:
        c = cache.setdefault(pid, {})
        if c.get("d") != today.isoformat() and budget > 0:
            cur = fetch(pid)
            budget -= 1
            asked += 1
            if cur is not None:
                c["cur"], c["d"] = cur, today.isoformat()
    for pid in todo:
        c = cache[pid]
        if "prev" not in c and budget > 0:
            prev = fetch(pid, yr - 1)
            budget -= 1
            asked += 1
            if prev is not None:
                c["prev"] = prev
    for pid in todo:
        rows = by_pid[pid]
        last = rows[0]
        c = cache[pid]
        have = {str(r["gid"]) for r in rows}
        for gid, date, hid, aid, st in (c.get("cur") or []) + (c.get("prev") or []):
            if gid in have or not date or not hid or not aid:
                continue
            team = str(last["team"]) if str(last["team"]) in (hid, aid) else None
            if team is None:
                # cambiato squadra: quella di allora e' la squadra con cui compare nelle righe vicine
                near = [r for r in rows if abs((dt.date.fromisoformat(r["date"]) - dt.date.fromisoformat(date)).days) <= 60]
                team = next((str(r["team"]) for r in near if str(r["team"]) in (hid, aid)), None)
            if team is None:
                continue
            row = {"gid": gid, "date": date, "team": team, "opp": aid if team == hid else hid, "home": 1 if team == hid else 0,
                   "pid": pid, "name": last.get("name", "?"), "pos": last.get("pos", ""), "starter": 0, "min": 1.0}
            for b in base:
                row[b] = float(st.get(b, 0.0))
            logs.append(row)
            have.add(gid)
            added += 1
    if asked or added:
        log("NFL partite a zero: %d schede giocatore controllate, %d partite aggiunte" % (asked, added))
    return added
