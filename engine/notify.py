"""Avvisi su Telegram (gratis): le giocate con valore forte delle prossime ore, mandate una volta sola.

Serve un bot Telegram (si crea con @BotFather) e una chat dove mandare i messaggi: meglio un canale o un gruppo,
cosi' chi usa l'app con te puo' unirsi. Segreti su GitHub: TELEGRAM_TOKEN e TELEGRAM_CHAT.
Il valore e' calcolato in modo prudente: probabilita' del modello mescolata 50/50 con quella del bookmaker
(senza margine), come lo stile "Equilibrato" dell'app.
"""
import datetime as dt
import os

import requests

from . import liste, models, x12

MIN_EV, MAX_EV, MAX_ODDS_TEAM, MAX_ODDS_PROP = 0.06, 0.20, 3.5, 2.6
MIN_EV_TG = {"nba": 0.08}  # soglia degli avvisi Telegram per sport (NBA alzata all'8% dopo l'analisi sulle quote mediane)
MWM = {}  # peso per tipo di prop {sport: {mercato: w}} dove misurato a parte (linee vere); altrimenti MW[sport]
CAL = {}  # correzione della sicurezza del modello per sport [a, b] (linearch.calib_test), si applica prima della miscela
MAX_EV_1X2 = 0.12  # calcio 1X2 finche' il peso del modello non e' stimato: sopra e' quasi sempre un errore del modello
LABEL_1X2 = {0: "1", 1: "X", 2: "2"}
MW = {}  # peso del modello rispetto al mercato per sport (stimato sulle linee vere); senza stima 0.5
HI_P = 0.70  # probabilita' finali oltre questa soglia: da verificare, niente avviso
MIN_W = 0.15  # sotto questo peso il modello non aggiunge niente al mercato: niente valore ne' avvisi per quello sport
FOCUS = ("nba", "eul", "nfl")  # modalita' focus: avvisi solo per questi sport (config "focus"); la NFL vale solo con peso >= MIN_W
MY_BOOKS = ()  # i miei bookmaker (config "my_books"): nel messaggio la quota migliore tra questi, se arriva nei dati
BLACK = set()  # giocatori in lista nera (nomi normalizzati, liste.norm): niente avvisi
UNDER_NFL_EXTRA = 0.06  # Under NFL: valore richiesto +6 punti rispetto agli altri (Telegram 12%, track 8%)
MK_IT = {"pts": "punti", "reb": "rimbalzi", "ast": "assist", "fg3m": "triple", "pra": "P+R+A", "pr": "P+R", "pa": "P+A", "ra": "R+A",
         "blk": "stoppate", "stl": "rubate", "sot": "tiri in porta", "shots": "tiri", "rec_yds": "yard ricevute", "rush_yds": "yard corse",
         "pass_yds": "yard passate", "rec": "ricezioni", "h": "valide", "p_k": "strikeout",
         "q1p": "punti 1° quarto", "q1r": "rimbalzi 1° quarto", "q1a": "assist 1° quarto",
         "fc": "falli commessi", "fs": "falli subiti", "g": "gol", "a": "assist", "ga": "gol+assist", "goa": "gol o assist",
         "card": "cartellino", "dd": "doppia doppia", "tdd": "tripla doppia", "td": "touchdown", "hr": "fuoricampo",
         "rush_att": "corse", "pass_td": "TD passati", "pass_cmp": "passaggi completati", "pass_att": "passaggi tentati",
         "rr_yds": "yard corse+ricevute", "pr_yds": "yard passate+corse", "hrr": "valide+punti+RBI", "r": "punti segnati",
         "rbi": "RBI", "tb": "basi totali", "gs": "partente"}
SKIP = {"tov"}  # mercati che in Italia non si giocano


def _keys():
    return os.environ.get("TELEGRAM_TOKEN", "").strip(), os.environ.get("TELEGRAM_CHAT", "").strip()


def _send(text):
    """Manda a tutte le chat in TELEGRAM_CHAT (piu' ID separati da virgola). Riuscito se almeno una riceve."""
    tok, chats = _keys()
    ok = False
    for chat in [c.strip() for c in chats.split(",") if c.strip()]:
        try:
            r = requests.post("https://api.telegram.org/bot%s/sendMessage" % tok, timeout=20,
                              json={"chat_id": chat, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True})
            ok = ok or r.status_code == 200
        except requests.RequestException:
            pass
    return ok


def per_te(per, i):
    """(quota, nome) piu' alta tra i miei bookmaker presenti nei dati; per = {nome: [quote]}."""
    from . import odds
    best = None
    for n, v in (per or {}).items():
        q = v[i] if v and len(v) > i else None
        if q and q > 1 and any(odds.bkey(b) and (odds.bkey(b) in odds.bkey(n) or odds.bkey(n) in odds.bkey(b)) for b in MY_BOOKS):
            if not best or q > best[0]:
                best = (q, n)
    return best


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def candidates(app, now, hours=20, min_ev=MIN_EV, t_from=None, only=None):
    t0 = t_from or now.strftime("%Y-%m-%dT%H:%M")
    t1 = (now + dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M")
    leagues = app.get("leagues", {})
    out = []
    # calcio 1X2
    for m in (app.get("soccer", {}).get("matches", []) if only is None or "soccer" in only else []):
        od = m.get("odds")
        if m.get("unrel"):
            continue  # squadre di campionati diversi con stima grezza: niente valore
        xl_draw = bool(m.get("xl"))  # campionati diversi: totale gol ancora da verificare -> niente pareggio
        if not od or not (t0 < m["t"][:16] <= t1) or m.get("p1") is None or not all(od[:3]):
            continue
        fr = x12.fair(od)
        w12 = MW.get("s1x2")
        if w12 is None:
            continue  # peso del modello sull'1X2 non ancora misurato (servono x12.MIN_N partite): in verifica
        if float(w12) < MIN_W:
            continue  # il modello non aggiunge niente al mercato sull'1X2
        cap = MAX_EV if w12 is not None else MAX_EV_1X2
        w12 = 0.5 if w12 is None else float(w12)
        for i, p in enumerate((m["p1"], m["px"], m["p2"])):
            # quota MEDIANA dei bookmaker (come per le prop), non la migliore; senza mediana la sola quota disponibile
            q = od[12 + i] if len(od) > 14 and od[12 + i] else od[i]
            pb = w12 * p + (1 - w12) * fr[i]
            e = pb * q - 1
            if xl_draw and i == 1:
                continue
            if min_ev <= e <= cap and q <= MAX_ODDS_TEAM:
                out.append({"k": "%s|1x2|%d" % (m["id"], i), "e": e, "t": m["t"], "sport": "soccer", "g": m["id"], "kind": "1x2",
                            "side": LABEL_1X2[i], "q": q, "p": pb, "label": "%s – %s: %s" % (m["h"], m["a"], LABEL_1X2[i]),
                            "txt": "⚽ <b>%s – %s</b> (%s)\n%s @ <b>%.2f</b> (mediana) · modello %d%% · bookmaker %d%% · valore +%d%%%s" % (
                                _esc(m["h"]), _esc(m["a"]), _esc(leagues.get(m["lg"], m["lg"])), LABEL_1X2[i], q, round(p * 100), round(fr[i] * 100), round(e * 100),
                                (lambda b_: (" · per te %.2f %s (%+d%%)" % (b_[0], _esc(b_[1]), round((pb * b_[0] - 1) * 100))) if b_ else "")(
                                    per_te(od[18] if len(od) > 18 and isinstance(od[18], dict) else {}, i)))})
    # prop dei giocatori con quota del bookmaker (solo over: in Italia gli under ci sono solo per la NFL)
    for sp, icon in (("nba", "🏀"), ("eul", "🇪🇺🏀"), ("nfl", "🏈"), ("mlb", "⚾"), ("soccer", "⚽")):
        if only is not None and sp not in only:
            continue
        t_of = {g["id"]: g["t"] for g in app.get(sp, {}).get("games" if sp != "soccer" else "matches", [])}
        for p_ in app.get(sp, {}).get("players", []):
            t = t_of.get(p_["g"], "")
            if float(MW.get(sp, 0.5)) < MIN_W and not any(float(w) >= MIN_W for w in (MWM.get(sp) or {}).values()):
                break  # sport in cui il modello non batte il mercato: le "giocate" sarebbero solo differenze di quota
            if BLACK and liste.norm(p_.get("n")) in BLACK:
                continue  # lista nera
            if p_.get("unrel") or not (t0 < t[:16] <= t1) or (p_.get("st") or "").lower().startswith(("out", "doubt", "assente")):
                continue
            for mk, row in (p_.get("odds") or {}).items():
                if mk in SKIP or mk not in p_.get("mk", {}) or not row or not row[1]:
                    continue
                line, over, under = row[0], row[1], row[2] if len(row) > 2 else None
                g_ = lambda i: row[i] if len(row) > i and row[i] else None
                # valore sempre sulla quota MEDIANA dei bookmaker (non la migliore); "per te" a parte (MY_BOOKS)
                over = g_(6) or over
                under = g_(8) or under
                per = row[10] if len(row) > 10 and isinstance(row[10], dict) else {}
                fair = row[4] if len(row) > 4 else None
                nb = row[5] if len(row) > 5 else 0
                mu, r = p_["mk"][mk]
                if mk in models.BERNOULLI or mk in ("dd", "tdd", "gs", "td", "hr", "goa", "card"):
                    pm = 1 - pow(2.718281828, -mu)
                else:
                    pm = models.prob_over(float(line), mu, r)
                # probabilita' del mercato: quella "giusta" mediana dei bookmaker con over e under;
                # senza almeno un bookmaker con entrambe le quote la giocata non e' affidabile e non si manda
                if not fair or not nb:
                    continue
                # Over sempre; Under dove in Italia si gioca: NFL, non sui touchdown (come nell'app)
                sides = [("over", over, pm, fair)]
                if sp == "nfl" and "td" not in mk and under and mk not in models.BERNOULLI:
                    sides.append(("under", under, 1 - pm, 1 - fair))
                for side, q, pm_s, imp in sides:
                    if CAL.get(sp):
                        from .linearch import cal_apply
                        po_ = cal_apply(pm, CAL[sp], mk)  # correzione sull'Over (come e' stimata), poi il lato
                        pm_s = po_ if side == "over" else 1 - po_
                    if MWM.get(sp) and mk not in MWM[sp]:
                        continue  # sport misurato per tipo di prop, questo tipo non ancora: in verifica
                    w_ = float(MWM.get(sp, {}).get(mk, MW.get(sp, 0.5)))
                    if w_ < MIN_W:
                        continue  # su questo tipo di prop il modello non batte il mercato
                    pb = w_ * pm_s + (1 - w_) * imp
                    if pb > HI_P:
                        continue  # fascia alta: sulle linee vere oltre il 70% e' uscito molto meno del previsto
                    e = pb * q - 1
                    # Under NFL: sulle linee vere il modello era troppo sicuro proprio sugli Under -> soglia piu' alta
                    lo = min_ev + (UNDER_NFL_EXTRA if side == "under" else 0.0)
                    if not (lo <= e <= MAX_EV and q <= MAX_ODDS_PROP):
                        continue
                    sl = "Over" if side == "over" else "Under"
                    pt = per_te(per, 0 if side == "over" else 1)
                    pt_txt = (" · per te %.2f %s (%+d%%)" % (pt[0], _esc(pt[1]), round((pb * pt[0] - 1) * 100))) if pt else ""
                    out.append({"k": "%s|%s|%s%s" % (p_["g"], p_["id"], mk, "" if side == "over" else "|u"), "e": e, "t": t, "sport": sp,
                                "g": p_["g"], "kind": "prop", "side": side,
                                "pid": p_["id"], "m": mk, "line": float(line), "q": q, "p": pb,
                                "label": "%s %s %s %s" % (p_["n"], sl, line, MK_IT.get(mk, mk)),
                                "txt": "%s <b>%s</b> (%s vs %s)\n%s %s %s @ <b>%.2f</b> (mediana) · modello %d%% · bookmaker %d%% · valore +%d%%%s" % (
                                    icon, _esc(p_["n"]), _esc(p_.get("t", "")), _esc(p_.get("o", "")), sl, line, MK_IT.get(mk, mk), q,
                                    round(pm_s * 100), round(imp * 100), round(e * 100), pt_txt)})
    return sorted(out, key=lambda x: -x["e"])


def run(app, state, now, log=print, max_items=5):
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
    old = (now - dt.timedelta(days=10)).strftime("%Y-%m-%d")  # 10 giorni: servono al resoconto settimanale
    for k in [k for k, d in sent.items() if d < old]:
        del sent[k]
    new, per_g, per_p = [], {}, set()
    for c in candidates(app, now, only=FOCUS):
        if c["e"] < MIN_EV_TG.get(c["sport"], 0.0):
            continue  # sotto la soglia Telegram di quello sport (resta tra le giocate dell'app)
        if c["k"] in sent or len(new) >= max_items:
            continue
        pk = (c["g"], c.get("pid"))
        if c.get("pid") and pk in per_p or per_g.get(c["g"], 0) >= 2:
            continue
        per_p.add(pk)
        per_g[c["g"]] = per_g.get(c["g"], 0) + 1
        new.append(c)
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
