"""Lista nera e lista "in forma" dei giocatori, uguali su tutti i dispositivi.

Le liste stanno nell'archivio (state.json) e si cambiano scrivendo al bot Telegram di Valore dalle chat autorizzate
(quelle in TELEGRAM_CHAT), cosi' valgono su ogni telefono e computer e anche per gli avvisi:
    /nera Kevin Porter Jr.     -> lista nera (niente valore, Chicche, multipla, Telegram)
    /forma Tre Jones           -> lista "in forma" (etichetta e filtro nell'app)
    /togli Kevin Porter Jr.    -> tolto da entrambe
    /liste                     -> il bot risponde con le liste
    /resoconto                 -> resoconto degli ultimi 7 giorni (di solito arriva da solo il lunedi')
I comandi si leggono a ogni esecuzione (getUpdates): valgono dall'aggiornamento successivo, entro circa un'ora.
Punto di partenza (solo la prima volta): "liste" in config.json.
"""
import os
import unicodedata

import requests

API = "https://api.telegram.org/bot%s/%s"
CMDS = {"nera": "nera", "blacklist": "nera", "forma": "forma", "informa": "forma", "togli": "togli", "rimuovi": "togli", "liste": "liste", "resoconto": "resoconto", "report": "resoconto"}


def norm(name):
    """Nome confrontabile: minuscolo, senza accenti, punteggiatura e suffissi (Jr., III...)."""
    s = unicodedata.normalize("NFD", str(name or "")).encode("ascii", "ignore").decode().lower()
    s = "".join(c if c.isalnum() else " " for c in s)
    return " ".join(w for w in s.split() if w not in ("jr", "sr", "ii", "iii", "iv"))


def init(state, cfg):
    L = state.get("liste")
    if not isinstance(L, dict):
        base = (cfg or {}).get("liste") or {}
        L = {"nera": list(base.get("nera") or []), "forma": list(base.get("forma") or [])}
        state["liste"] = L
    L.setdefault("nera", [])
    L.setdefault("forma", [])
    return L


def keys(state, which):
    return {norm(n) for n in (state.get("liste") or {}).get(which, [])}


def apply(L, cmd, name):
    """Cambia le liste; ritorna il testo di conferma."""
    k = norm(name)
    if not k:
        return "Scrivi anche il nome, es. /%s Kevin Porter Jr." % cmd
    for w in ("nera", "forma"):
        L[w] = [n for n in L[w] if norm(n) != k]
    if cmd == "togli":
        return "✅ %s tolto dalle liste (dal prossimo aggiornamento)" % name
    L[cmd].append(name)
    return "✅ %s %s (dal prossimo aggiornamento)" % (name, "in lista nera" if cmd == "nera" else "in forma 🔥")


def summary(L):
    f = lambda xs: ", ".join(xs) if xs else "nessuno"
    return "⛔ <b>Lista nera</b>: %s\n🔥 <b>In forma</b>: %s" % (f(L["nera"]), f(L["forma"]))


def parse(text):
    t = (text or "").strip()
    if not t:
        return None, ""
    first, _, rest = t.partition(" ")
    word = first.lstrip("/").split("@")[0].lower()
    if word not in CMDS:
        return None, ""
    return CMDS[word], rest.strip()


def read_telegram(state, log=print):
    """Legge i comandi arrivati al bot dalle chat autorizzate e aggiorna le liste. Ritorna quanti ne ha applicati."""
    tok = os.environ.get("TELEGRAM_TOKEN", "").strip()
    chats = {c.strip() for c in os.environ.get("TELEGRAM_CHAT", "").split(",") if c.strip()}
    if not tok or not chats:
        return 0
    L = state["liste"]
    try:
        if not state.get("tg_bot"):
            me = requests.get(API % (tok, "getMe"), timeout=15).json()
            state["tg_bot"] = ((me or {}).get("result") or {}).get("username") or ""
        r = requests.get(API % (tok, "getUpdates"), timeout=20,
                         params={"offset": int(state.get("tg_offset", 0)), "timeout": 0, "allowed_updates": '["message","channel_post"]'}).json()
    except (requests.RequestException, ValueError):
        return 0
    n = 0
    for u in (r or {}).get("result") or []:
        state["tg_offset"] = int(u.get("update_id", 0)) + 1
        msg = u.get("message") or u.get("channel_post") or {}
        chat = str((msg.get("chat") or {}).get("id", ""))
        if chat not in chats:
            continue  # solo le chat autorizzate possono cambiare le liste
        cmd, name = parse(msg.get("text"))
        if not cmd:
            continue
        if cmd == "resoconto":
            state["weekly_req"] = 1  # lo manda weekly.run in questo stesso aggiornamento
            continue
        reply = summary(L) if cmd == "liste" else apply(L, cmd, name)
        if cmd != "liste":
            n += 1
            log("Liste: %s %s" % (cmd, name))
        try:
            requests.post(API % (tok, "sendMessage"), timeout=15, json={"chat_id": chat, "text": reply, "parse_mode": "HTML"})
        except requests.RequestException:
            pass
    return n
