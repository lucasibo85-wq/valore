"""Notizie infortuni da canali Telegram PUBBLICI (config "tg_news", es. ["nba_injurynews"]).

Ogni canale pubblico ha una pagina web con gli ultimi messaggi: https://t.me/s/<canale> (niente account, niente
password). A ogni aggiornamento si leggono i messaggi nuovi, si cercano i nomi completi dei giocatori NBA delle partite
delle prossime 40 ore e lo stato scritto nella notizia:
  Out ("ruled out", "will not play", "out for"...)  -> il giocatore conta come Out nelle proiezioni e parte l'allarme Swift
  In dubbio ("questionable", "doubtful", "game-time") -> stato "Questionable" nelle proiezioni, niente allarme
  Gioca ("will play", "available", "cleared", "starting", "returns") -> tolto dagli assenti
Lo stato letto resta valido fino all'inizio della partita (anche se il referto ESPN non e' ancora aggiornato).
La prima volta si memorizza l'ultimo messaggio e basta (niente raffica di vecchie notizie).
"""
import datetime as dt
import html
import re

import requests

from . import store

URL = "https://t.me/s/%s"
# formazioni: "#Heat starters (Sunday): #Mitchell · Thompson · ..." (anche "listed starters"); solo cognomi
LINEUP = re.compile(r"#?([a-z0-9 .'-]+?)\s+(?:listed\s+|projected\s+|confirmed\s+)?starters?\s*(?:\(([a-z]+)\))?\s*:\s*([^\n]+)", re.I)
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"}
MAX_AGE_H = 6  # notizie piu' vecchie di cosi' non contano (es. canale riletto dopo una pausa lunga)

OUT = re.compile(r"\b(ruled out|will not play|won'?\s?t play|wont play|will miss|to miss|is out|are out|remains? out|be out|out for|"
                 r"out \(|\bout\b.{0,20}\b(tonight|vs\.?|against|game)|has been downgraded to out|downgraded to out|"
                 r"sidelined|inactive|not playing|not available|unavailable|dnp|season-ending|out indefinitely|- out\b|done for the (night|game)|rest of (the )?season)", re.I)
DOUBT = re.compile(r"\b(questionable|doubtful|game[- ]time|gtd|uncertain|day[- ]to[- ]day)\b", re.I)
PROB = re.compile(r"\bprobable\b", re.I)
PLAY = re.compile(r"\b(will play|expected to play|available|cleared to play|will start|"
                  r"starting|in the starting lineup|will return|returns?|returning|active tonight|is active|good to go|no restrictions)\b", re.I)


def _norm(s):
    import unicodedata
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    s = "".join(c if c.isalnum() else " " for c in s)
    return " ".join(w for w in s.split() if w not in ("jr", "sr", "ii", "iii", "iv"))


def _ascii(s):
    import unicodedata
    s = str(s or "").replace("\u2019", "'").replace("\u2018", "'")
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()


def parse(page, channel=""):
    """[{id, t (UTC iso), text}] dalla pagina t.me/s/<canale>."""
    out = []
    for b in str(page or "").split("tgme_widget_message_wrap")[1:]:
        p = re.search(r'data-post="([^"/]+)/(\d+)"', b)
        t = re.search(r'tgme_widget_message_text[^>]*>(.*?)</div>', b, re.S)
        d = re.search(r'<time[^>]*datetime="([^"]+)"', b)
        if not p or not t:
            continue
        txt = re.sub(r"<br\s*/?>", "\n", t.group(1))
        txt = html.unescape(re.sub(r"<[^>]+>", "", txt)).strip()
        ts = ""
        if d:
            try:
                ts = dt.datetime.fromisoformat(d.group(1).replace("Z", "+00:00")).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M")
            except ValueError:
                ts = ""
        out.append({"id": int(p.group(2)), "t": ts, "text": txt, "ch": p.group(1) or channel})
    return out


def fetch(channel):
    try:
        r = requests.get(URL % channel, headers=UA, timeout=20)
        if r.status_code == 200:
            return parse(r.text, channel)
    except requests.RequestException:
        pass
    return None


def status_of(sentence):
    """'Out' / 'Questionable' / 'play' / None per una frase (o un messaggio)."""
    if OUT.search(sentence):
        return "Out"
    if DOUBT.search(sentence):
        return "Questionable"
    if PROB.search(sentence):
        return "Probable"
    if PLAY.search(sentence):
        return "play"
    return None


def players_index(upcoming, logs, rosters, now, hours=40):
    """{nome normalizzato: (pid, nome, id squadra, id partita)} dei giocatori NBA delle partite delle prossime ore."""
    soon = (now + dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M")
    ev_of = {}  # squadra -> [(id partita, giorno della settimana negli USA)], dalla piu' vicina
    for sport, _, _, ev in sorted(upcoming, key=lambda u: u[3]["date"]):
        if sport != "nba" or ev["date"][:16] > soon or ev["date"][:16] <= now.strftime("%Y-%m-%dT%H:%M"):
            continue
        try:
            wd = (dt.datetime.fromisoformat(ev["date"][:16]) - dt.timedelta(hours=5)).weekday()  # ora di New York
        except ValueError:
            wd = None
        for side in ("home", "away"):
            ev_of.setdefault(str(ev[side]["id"]), []).append((ev["id"], wd))
    last = {}
    for r in logs:
        if r["pid"] not in last or r["date"] > last[r["pid"]]["date"]:
            last[r["pid"]] = r
    ros_of = {str(pid): tid for tid, ids in (rosters or {}).items() for pid in ids}
    idx = {}
    for pid, r in last.items():
        tid = ros_of.get(pid) or str(r["team"])
        if tid in ev_of:
            idx[_norm(r.get("name"))] = (pid, r.get("name"), tid, ev_of[tid])  # lista di partite: si sceglie col giorno
    return idx


def lineup_hits(text, idx, teams):
    """Formazioni titolari (solo cognomi): [(pid, nome, id squadra, partite, giorno)] dei titolari riconosciuti."""
    nick = {}
    for tid, t in (teams or {}).get("nba", {}).items():
        nm = _norm(t.get("name", ""))
        if nm:
            nick[nm.split()[-1]] = str(tid)
            nick[nm] = str(tid)
    out = []
    for mt in LINEUP.finditer(_ascii(str(text or "").replace("\u00b7", "|").replace("\u2022", "|").replace("\u2013", "|"))):
        team_txt = _norm(mt.group(1))
        tid = next((nick[w] for w in (team_txt, team_txt.split()[-1] if team_txt else "") if w in nick), None)
        if not tid:
            continue
        day = DAYS.index(mt.group(2).lower()) if mt.group(2) and mt.group(2).lower() in DAYS else None
        squad = [(nk, v) for nk, v in idx.items() if v[2] == tid]
        for tok in re.split(r"[·•,|/]", mt.group(3)):
            tk = _norm(tok)
            if not tk:
                continue
            c = [v for nk, v in squad if nk == tk or nk.endswith(" " + tk)]
            if len(c) == 1:
                out.append(c[0] + (day,))
    return out


def read(channels, state, now, upcoming, logs, rosters, log=print, teams=None):
    """Legge i canali e aggiorna state["tgnews"]["st"] = {pid: [stato, id partita, ora, testo, canale/id]}.
    Ritorna le notizie nuove riconosciute [{pid, n, st, g, txt}]."""
    tn = state.setdefault("tgnews", {})
    last_id = tn.setdefault("last", {})
    st = tn.setdefault("st", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    # stati scaduti (partita iniziata) via
    starts = {ev["id"]: ev["date"][:16] for s_, _, _, ev in upcoming if s_ == "nba"}
    for pid in [p for p, v in st.items() if starts.get(v[1], "") <= t_now]:
        del st[pid]
    idx = players_index(upcoming, logs, rosters, now)
    found, debug = [], []
    old = (now - dt.timedelta(hours=MAX_AGE_H)).strftime("%Y-%m-%dT%H:%M")
    for ch in channels:
        posts = fetch(ch)
        if posts is None:
            log("Notizie Telegram %s: pagina non leggibile" % ch)
            continue
        if not posts:
            continue
        first = ch not in last_id
        new = [p for p in posts if p["id"] > int(last_id.get(ch, 0))]
        last_id[ch] = max(p["id"] for p in posts)
        if first:
            log("Notizie Telegram %s: collegato (%d messaggi letti, si parte dal prossimo)" % (ch, len(posts)))
            debug += [{"id": p["id"], "t": p["t"], "txt": p["text"][:200], "chi": []} for p in posts[-10:]]
            continue
        for p in new:
            if p["t"] and p["t"] < old:
                continue
            low = _ascii(p["text"])
            # posizione di ogni nome nel testo (parole del nome separate da spazi o punteggiatura)
            hits = []
            for nk, (pid, name, tid, eid) in idx.items():
                if not nk:
                    continue
                mt = re.search(r"\b" + r"[^a-z0-9]+".join(map(re.escape, nk.split())) + r"(?:[^a-z0-9]+(?:jr|sr|ii|iii|iv))?\b", low)
                if mt:
                    hits.append((mt.start(), mt.end(), pid, name, tid, eid))
            hits.sort()
            for i, (a_, b_, pid, name, tid, eid) in enumerate(hits):
                # stato: dal nome fino al nome successivo o alla fine della frase ("X out, Y starting": X Out, Y gioca)
                end = hits[i + 1][0] if i + 1 < len(hits) else len(low)
                stop = re.search(r"[.!?\n]", low[b_:end])
                seg = low[a_:b_ + stop.start()] if stop else low[a_:end]
                s_ = status_of(seg)
                if not s_ and len(hits) == 1:
                    s_ = status_of(low)
                if not s_:
                    continue
                # partita: quella del giorno scritto nella notizia ("for Sunday"), altrimenti la prossima della squadra
                day = next((i_ for i_, w_ in enumerate(DAYS) if re.search(r"\b" + w_ + r"\b", seg)), None)
                eid = next((e_ for e_, w_ in eid if day is not None and w_ == day), eid[0][0])
                st[pid] = [s_, eid, p["t"] or t_now, p["text"][:280], "%s/%d" % (ch, p["id"])]
                found.append({"pid": pid, "n": name, "st": s_, "g": eid, "tid": tid, "txt": p["text"][:280]})
            # titolari annunciati: giocano (tolti dagli assenti), niente messaggio salvo chi ESPN dava fuori
            for pid, name, tid, evs, day in lineup_hits(p["text"], idx, teams):
                if any(f_["pid"] == pid and f_["txt"] == p["text"][:280] for f_ in found):
                    continue  # stato gia' letto dalla riga col nome completo
                eid = next((e_ for e_, w_ in evs if day is not None and w_ == day), evs[0][0])
                st[pid] = ["play", eid, p["t"] or t_now, p["text"][:280], "%s/%d" % (ch, p["id"])]
                found.append({"pid": pid, "n": name, "st": "play", "g": eid, "tid": tid, "txt": p["text"][:280], "lu": 1})
                hits.append((0, 0, pid, name, tid, evs))
            hits = [(h[2], h[3]) for h in hits]
            debug.append({"id": p["id"], "t": p["t"], "txt": p["text"][:200], "chi": [[h[1], st.get(h[0], [None])[0]] for h in hits]})
    if debug:
        dbg = store.read_json("tg_news_debug.json", {"posts": []})
        dbg["posts"] = (dbg.get("posts", []) + debug)[-60:]
        dbg["t"] = t_now
        store.write_json("tg_news_debug.json", dbg)
    if found:
        log("Notizie Telegram: %s" % ", ".join("%s %s" % (f["n"], f["st"]) for f in found))
    return found


def back_in(found, espn_inj, state, now, teams, log=print):
    """Messaggio breve quando una notizia dice che gioca un giocatore che il referto ESPN dava Out o in dubbio."""
    from . import notify
    sent = state.setdefault("tgnews", {}).setdefault("sent", {})
    items = []
    for f in found:
        if f["st"] != "play":
            continue
        was = str((espn_inj.get(f["g"]) or {}).get(f["pid"], "")).lower()
        k = "%s|%s|play" % (f["g"], f["pid"])
        if not was.startswith(("out", "doubt", "question")) or k in sent:
            continue
        sent[k] = now.strftime("%Y-%m-%d")
        ab = (teams.get("nba", {}).get(f["tid"]) or {}).get("abbr", "")
        items.append("✅ <b>%s</b> (%s) dovrebbe giocare (ESPN: %s)\n📰 <i>%s</i>" % (notify._esc(f["n"]), notify._esc(ab), notify._esc(was), notify._esc(f["txt"][:200])))
    old = (now - dt.timedelta(days=3)).strftime("%Y-%m-%d")
    for k in [k for k, d in sent.items() if d < old]:
        del sent[k]
    if items and notify._send("📰 <b>Notizie</b>\n\n" + "\n\n".join(items) + "\n\n<i>Proiezioni dei compagni ricalcolate: le linee potrebbero non essere ancora aggiornate.</i>"):
        log("Notizie Telegram: inviati %d rientri" % len(items))


def apply(previews, state):
    """Gli stati letti dalle notizie passano nel referto usato dalle proiezioni e dall'allarme Swift."""
    for pid, (s_, eid, _, _, _) in (state.get("tgnews") or {}).get("st", {}).items():
        pv = previews.get(eid)
        if pv is None:
            continue
        inj = pv.setdefault("inj", {})
        if s_ == "play":
            inj.pop(pid, None)
        elif s_ == "Out" or not str(inj.get(pid, "")).lower().startswith("out"):
            inj[pid] = s_
