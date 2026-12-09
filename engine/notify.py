"""Avvisi su Telegram (gratis): le giocate con valore forte delle prossime ore, mandate una volta sola.

Serve un bot Telegram (si crea con @BotFather) e una chat dove mandare i messaggi: meglio un canale o un gruppo,
cosi' chi usa l'app con te puo' unirsi. Segreti su GitHub: TELEGRAM_TOKEN e TELEGRAM_CHAT.
Il valore e' calcolato in modo prudente: probabilita' del modello mescolata 50/50 con quella del bookmaker
(senza margine), come lo stile "Equilibrato" dell'app.
"""
import datetime as dt
import os

import requests

from . import models

MIN_EV, MAX_ODDS_TEAM, MAX_ODDS_PROP = 0.06, 3.5, 2.6
LABEL_1X2 = {0: "1", 1: "X", 2: "2"}
MK_IT = {"pts": "punti", "reb": "rimbalzi", "ast": "assist", "fg3m": "triple", "pra": "P+R+A", "pr": "P+R", "pa": "P+A", "ra": "R+A",
         "blk": "stoppate", "stl": "rubate", "sot": "tiri in porta", "shots": "tiri", "rec_yds": "yard ricevute", "rush_yds": "yard corse",
         "pass_yds": "yard passate", "rec": "ricezioni", "h": "valide", "p_k": "strikeout"}


def _keys():
    return os.environ.get("TELEGRAM_TOKEN", "").strip(), os.environ.get("TELEGRAM_CHAT", "").strip()


def _send(text):
    tok, chat = _keys()
    try:
        r = requests.post("https://api.telegram.org/bot%s/sendMessage" % tok, timeout=20,
                          json={"chat_id": chat, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True})
        return r.status_code == 200
    except requests.RequestException:
        return False


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def candidates(app, now, hours=20, min_ev=MIN_EV, t_from=None):
    t0 = t_from or now.strftime("%Y-%m-%dT%H:%M")
    t1 = (now + dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M")
    leagues = app.get("leagues", {})
    out = []
    # calcio 1X2
    for m in app.get("soccer", {}).get("matches", []):
        od = m.get("odds")
        if not od or not (t0 < m["t"][:16] <= t1) or m.get("p1") is None or not all(od[:3]):
            continue
        inv = [1 / od[i] for i in range(3)]
        tot = sum(inv)
        for i, p in enumerate((m["p1"], m["px"], m["p2"])):
            q = od[i]
            pb = 0.5 * p + 0.5 * inv[i] / tot
            e = pb * q - 1
            if e >= min_ev and q <= MAX_ODDS_TEAM:
                out.append({"k": "%s|1x2|%d" % (m["id"], i), "e": e, "t": m["t"], "sport": "soccer", "g": m["id"], "kind": "1x2",
                            "side": LABEL_1X2[i], "q": q, "p": pb, "label": "%s – %s: %s" % (m["h"], m["a"], LABEL_1X2[i]),
                            "txt": "⚽ <b>%s – %s</b> (%s)\n%s @ <b>%.2f</b> · modello %d%% · valore +%d%%" % (
                                _esc(m["h"]), _esc(m["a"]), _esc(leagues.get(m["lg"], m["lg"])), LABEL_1X2[i], q, round(p * 100), round(e * 100))})
    # prop dei giocatori con quota del bookmaker (solo over: in Italia gli under ci sono solo per la NFL)
    for sp, icon in (("nba", "🏀"), ("nfl", "🏈"), ("mlb", "⚾"), ("soccer", "⚽")):
        t_of = {g["id"]: g["t"] for g in app.get(sp, {}).get("games" if sp != "soccer" else "matches", [])}
        for p_ in app.get(sp, {}).get("players", []):
            t = t_of.get(p_["g"], "")
            if not (t0 < t[:16] <= t1) or (p_.get("st") or "").lower().startswith(("out", "doubt", "assente")):
                continue
            for mk, row in (p_.get("odds") or {}).items():
                if mk not in p_.get("mk", {}) or not row or not row[1]:
                    continue
                line, over, under = row[0], row[1], row[2] if len(row) > 2 else None
                mu, r = p_["mk"][mk]
                if mk in models.BERNOULLI or mk in ("dd", "tdd", "gs", "td", "hr", "goa", "card"):
                    pm = 1 - pow(2.718281828, -mu)
                else:
                    pm = models.prob_over(float(line), mu, r)
                imp = (1 / over) / ((1 / over) + (1 / under)) if under else 1 / over / 1.05
                pb = 0.5 * pm + 0.5 * imp
                e = pb * over - 1
                if e >= min_ev and over <= MAX_ODDS_PROP:
                    out.append({"k": "%s|%s|%s" % (p_["g"], p_["id"], mk), "e": e, "t": t, "sport": sp, "g": p_["g"], "kind": "prop",
                                "pid": p_["id"], "m": mk, "line": float(line), "q": over, "p": pb,
                                "label": "%s Over %s %s" % (p_["n"], line, MK_IT.get(mk, mk)),
                                "txt": "%s <b>%s</b> (%s vs %s)\nOver %s %s @ <b>%.2f</b> · modello %d%% · valore +%d%%" % (
                                    icon, _esc(p_["n"]), _esc(p_.get("t", "")), _esc(p_.get("o", "")), line, MK_IT.get(mk, mk), over,
                                    round(pm * 100), round(e * 100))})
    return sorted(out, key=lambda x: -x["e"])


def run(app, state, now, log=print, max_items=8):
    tok, chat = _keys()
    if not tok or not chat:
        log("Telegram: segreti non impostati, avvisi spenti")
        return
    if not state.get("tg_ok"):
        if _send("✅ <b>Valore collegato!</b>\nDa ora ti scrivo qui quando trovo giocate con valore nelle prossime ore."):
            state["tg_ok"] = now.strftime("%Y-%m-%d")
            log("Telegram: messaggio di prova inviato")
        else:
            log("Telegram: invio non riuscito (controlla TELEGRAM_TOKEN e TELEGRAM_CHAT, e premi Avvia nel bot)")
            return
    sent = state.setdefault("notified", {})
    old = (now - dt.timedelta(days=3)).strftime("%Y-%m-%d")
    for k in [k for k, d in sent.items() if d < old]:
        del sent[k]
    new = [c for c in candidates(app, now) if c["k"] not in sent][:max_items]
    if not new:
        log("Telegram: nessuna giocata nuova da avvisare")
        return
    # ora italiana approssimata (UTC+1 d'inverno, +2 d'estate)
    off = 2 if 3 < now.month < 11 else 1
    lines = []
    for c in new:
        try:
            hh = (dt.datetime.fromisoformat(c["t"][:16]) + dt.timedelta(hours=off)).strftime("%d/%m %H:%M")
        except ValueError:
            hh = ""
        lines.append("%s\n🕒 %s" % (c["txt"], hh))
    text = "🔥 <b>Nuove giocate con valore</b>\n\n" + "\n\n".join(lines) + \
        "\n\n<i>Controlla quota e formazioni prima di giocare. Gioco vietato ai minori, può causare dipendenza.</i>"
    if _send(text):
        for c in new:
            sent[c["k"]] = now.strftime("%Y-%m-%d")
        log("Telegram: inviate %d giocate" % len(new))
    else:
        log("Telegram: invio non riuscito (controlla TELEGRAM_TOKEN e TELEGRAM_CHAT)")
