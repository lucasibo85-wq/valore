"""Avviso Telegram quando si muove la linea di una giocata nei preferiti (❤️ nell'app).

I preferiti di ogni account stanno su Supabase (tabella userdata, chiave "favs"). Il motore li legge con la chiave
segreta di Supabase (secret di GitHub SUPABASE_SECRET_KEY: si legge solo qui, non finisce nell'app) e, per ogni
giocata non ancora iniziata, confronta linea e quota mediana dei bookmaker con l'ultima volta:
- linea cambiata (es. punti 24.5 -> 25.5), oppure
- stessa linea ma quota mediana mossa di almeno SOGLIA_Q (4%)
=> un messaggio, poi il nuovo valore diventa il riferimento (niente doppioni). "A favore" = il mercato e' andato dalla
parte della giocata (Over: linea salita o quota scesa), cioe' adesso costa di piu'.
"""
import json
import os

import requests

from . import notify, usteam

SOGLIA_Q = 0.04
MK_IT = notify.MK_IT


def _key():
    return os.environ.get("SUPABASE_SECRET_KEY", "").strip()


def fetch_favs(url, log=print):
    """Tutti i preferiti di tutti gli account (dedup per chiave)."""
    key = _key()
    if not key or not url:
        return None
    h = {"apikey": key}
    if key.startswith("eyJ"):
        h["Authorization"] = "Bearer " + key  # vecchia chiave service_role (JWT)
    try:
        r = requests.get(url.rstrip("/") + "/rest/v1/userdata?select=data", headers=h, timeout=20)
        if r.status_code != 200:
            log("Preferiti: Supabase ha risposto %s" % r.status_code)
            return None
        out = {}
        for row in r.json():
            try:
                favs = json.loads((row.get("data") or {}).get("favs") or "[]")
            except (ValueError, TypeError):
                continue
            for f in favs if isinstance(favs, list) else []:
                if isinstance(f, dict) and f.get("key") and f.get("g"):
                    out.setdefault(f["key"], f)
        return list(out.values())
    except requests.RequestException as e:
        log("Preferiti: Supabase non raggiungibile (%s)" % e)
        return None


def _num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def now_of(app, f):
    """(linea, quota mediana, data di inizio, etichetta) della giocata adesso, o None se non e' nei dati."""
    sp = f.get("sport")
    A = app.get(sp) or {}
    games = A.get("games" if sp != "soccer" else "matches", [])
    g = next((x for x in games if x.get("id") == f["g"]), None)
    if not g:
        return None
    if f.get("pid") and f.get("m") and f.get("m") != "tm":
        p = next((x for x in A.get("players", []) if str(x.get("id")) == str(f["pid"]) and x.get("g") == f["g"]), None)
        row = ((p or {}).get("odds") or {}).get(f["m"])
        if not row:
            return None
        under = f.get("side") == "under"
        gi = lambda i: row[i] if len(row) > i and row[i] else None
        q = (gi(8) or gi(2)) if under else (gi(6) or gi(1))
        return _num(row[0]), _num(q), g.get("t", ""), "%s %s" % (p.get("n", ""), MK_IT.get(f["m"], f["m"]))
    if f.get("m") == "tm" and f.get("side") and sp != "soccer":
        q = usteam.game_odds(g).get(f["side"])
        return None if not q else (None, _num(q), g.get("t", ""), "%s @ %s" % (g.get("a", ""), g.get("h", "")))
    return None


def check(app, state, now, favs, send=None, log=print):
    send = send or notify._send
    ref = state.setdefault("follow", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    live = set()
    sent = 0
    for f in favs or []:
        x = now_of(app, f)
        if not x:
            continue
        L, q, t, lab = x
        if not t or t[:16] <= t_now:
            continue
        k = f["key"]
        live.add(k)
        r = ref.get(k)
        if r is None:
            # primo sguardo: la linea di riferimento e' quella del momento in cui l'hai messa nei preferiti
            L0 = _num(f.get("line"))
            ref[k] = {"l": L0 if L0 is not None else L, "q": q, "t": t[:16]}
            r = ref[k]
            if L0 is None or L is None or L0 == L:
                continue
        over = f.get("side") != "under"
        msg = None
        if L is not None and r.get("l") is not None and L != r["l"]:
            fav = (L > r["l"]) == over
            msg = "Linea %g → <b>%g</b>%s" % (r["l"], L, (" (quota mediana %.2f)" % q) if q else "")
        elif q and r.get("q") and abs(q / r["q"] - 1) >= SOGLIA_Q:
            fav = q < r["q"]
            msg = "Quota mediana %.2f → <b>%.2f</b>%s" % (r["q"], q, (" (linea %g)" % L) if L is not None else "")
        if not msg:
            continue
        side_txt = ("Over" if over else "Under") if f.get("m") != "tm" else ""
        text = "%s <b>Linea mossa</b>\n%s\n%s%s\n%s" % (
            "📈" if fav else "📉", notify._esc(f.get("label") or lab), msg,
            "" if not side_txt else " · " + side_txt,
            "A favore: il mercato è andato dalla tua parte (adesso costa di più)." if fav else
            "Contro: il mercato è andato dall'altra parte (adesso conviene di più, oppure c'è una notizia).")
        if send(text):
            sent += 1
        ref[k] = {"l": L, "q": q, "t": t[:16]}
    # riferimenti di giocate gia' iniziate o tolte: via
    for k in [k for k, v in ref.items() if k not in live and v.get("t", "") <= t_now]:
        ref.pop(k, None)
    return sent


def run(app, state, now, url, log=print):
    favs = fetch_favs(url, log)
    if favs is None:
        return
    n = check(app, state, now, favs, log=log)
    log("Preferiti: %d giocate seguite, %d avvisi di linea mossa" % (len(favs), n))
