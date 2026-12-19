"""Prova di lista nera / in forma:  python -m tests.test_liste

Comandi al bot (solo dalle chat autorizzate), nomi scritti in modi diversi, e lista nera che blocca gli avvisi.
"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import liste, notify  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


class FakeResp:
    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data


def main():
    print("Prova liste giocatori")
    check(liste.norm("Kevin Porter Jr.") == liste.norm("kevin porter") == "kevin porter", "nomi uguali anche senza Jr. e maiuscole")
    check(liste.norm("Nikola Jokić") == "nikola jokic", "accenti ignorati")
    state = {}
    L = liste.init(state, {"liste": {"nera": ["Kevin Porter Jr."], "forma": ["Meleek Thomas", "Tre Jones", "Khaman Maluach"]}})
    check(L["nera"] == ["Kevin Porter Jr."] and len(L["forma"]) == 3, "liste iniziali da config.json")
    liste.init(state, {"liste": {"nera": [], "forma": []}})
    check(state["liste"]["nera"] == ["Kevin Porter Jr."], "config letto solo la prima volta (poi valgono le modifiche)")
    # comandi Telegram finti
    sent = []
    updates = [
        {"update_id": 10, "message": {"chat": {"id": 111}, "text": "/forma Kevin Porter Jr."}},
        {"update_id": 11, "message": {"chat": {"id": 999}, "text": "/nera Tre Jones"}},          # chat non autorizzata
        {"update_id": 12, "message": {"chat": {"id": 111}, "text": "/nera@ValoreBot Tre Jones"}},
        {"update_id": 13, "message": {"chat": {"id": 111}, "text": "/togli khaman maluach"}},
        {"update_id": 14, "message": {"chat": {"id": 111}, "text": "ciao"}},
    ]
    orig_get, orig_post = liste.requests.get, liste.requests.post
    liste.requests.get = lambda url, **k: FakeResp({"result": {"username": "ValoreBot"}} if url.endswith("getMe") else {"result": updates})
    liste.requests.post = lambda url, **k: sent.append(k.get("json")) or FakeResp({})
    os.environ["TELEGRAM_TOKEN"], os.environ["TELEGRAM_CHAT"] = "x", "111"
    try:
        n = liste.read_telegram(state, log=lambda *a: None)
    finally:
        liste.requests.get, liste.requests.post = orig_get, orig_post
        os.environ.pop("TELEGRAM_TOKEN"); os.environ.pop("TELEGRAM_CHAT")
    L = state["liste"]
    check(n == 3, "3 comandi validi applicati (%d)" % n)
    check("Kevin Porter Jr." in L["forma"] and "Kevin Porter Jr." not in L["nera"], "/forma sposta dalla lista nera a in forma")
    check("Tre Jones" in L["nera"] and "Tre Jones" not in L["forma"], "/nera@bot funziona (con il nome del bot)")
    check(not any(liste.norm(x) == "khaman maluach" for x in L["forma"]), "/togli con nome in minuscolo")
    check(state["tg_offset"] == 15 and state["tg_bot"] == "ValoreBot", "messaggi letti una volta sola (offset) e nome del bot salvato")
    check(len(sent) == 3 and all(s["chat_id"] == "111" for s in sent), "conferma mandata solo alla chat autorizzata")
    # lista nera: niente avvisi
    t = "2026-12-20T18:00"
    app = {"nba": {"games": [{"id": "g1", "t": t}], "players": [
        {"id": "p1", "n": "Tre Jones", "g": "g1", "t": "CHI", "o": "MIL", "mk": {"pts": [16.0, 8.0]},
         "odds": {"pts": [11.5, 1.95, 1.85, "book", 0.45, 3]}}]}}
    now = dt.datetime(2026, 12, 20, 8, 0)
    notify.BLACK = set()
    check([c for c in notify.candidates(app, now) if c.get("pid") == "p1"], "senza lista nera l'avviso partirebbe")
    notify.BLACK = liste.keys(state, "nera")
    try:
        check(not [c for c in notify.candidates(app, now) if c.get("pid") == "p1"], "in lista nera: nessun avviso")
    finally:
        notify.BLACK = set()
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
