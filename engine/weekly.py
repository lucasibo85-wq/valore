"""Resoconto settimanale su Telegram: come sono andati i consigli della settimana passata.

Si manda il lunedi' dalle 9 (ora italiana), una volta sola; oppure quando nel bot si scrive /resoconto
(ultimi 7 giorni). Dati: lo storico dei consigli (picks.json, chiusi con il risultato vero) e gli avvisi gia'
mandati su Telegram (state["notified"]). Conti a 1 unita' per giocata: vinta = quota - 1, persa = -1, rimborso = 0.
Il Bankroll personale resta nel telefono e non arriva qui.
"""
import datetime as dt

from . import notify, store

CAT = {"soccer": "Calcio", "nba": "NBA", "nfl": "NFL", "mlb": "MLB", "eul": "Eurolega", "nhl": "NHL"}


def _it_off(now):
    return 2 if 3 < now.month < 11 else 1


def _stats(rows):
    w = sum(1 for v in rows if v["o"] == "W")
    lo = sum(1 for v in rows if v["o"] == "L")
    vd = sum(1 for v in rows if v["o"] == "V")
    pl = sum((float(v["q"]) - 1) if v["o"] == "W" else -1.0 if v["o"] == "L" else 0.0 for v in rows)
    st = w + lo
    return {"n": len(rows), "w": w, "l": lo, "v": vd, "pl": pl, "roi": pl / st if st else None}


def _fmt(s):
    t = "%d giocate · ✅ %d ❌ %d" % (s["n"], s["w"], s["l"])
    if s["v"]:
        t += " ↩️ %d" % s["v"]
    if s["roi"] is not None:
        t += " · <b>%+.1f unità</b> (%+.0f%%)" % (s["pl"], s["roi"] * 100)
    return t


def build(picks, notified, swift_log, d0, d1):
    """Testo del resoconto per le partite tra d0 (compreso) e d1 (escluso), date 'YYYY-MM-DD'."""
    rows = [dict(v, k=k) for k, v in picks.items() if v.get("o") and d0 <= v["t"][:10] < d1]
    head = "📊 <b>Resoconto settimanale</b> (%s – %s)" % (
        dt.date.fromisoformat(d0).strftime("%d/%m"), (dt.date.fromisoformat(d1) - dt.timedelta(days=1)).strftime("%d/%m"))
    if not rows:
        return head + "\n\nNessun consiglio chiuso in questi giorni."
    sent = [v for v in rows if v["k"] in notified]
    out = [head, ""]
    out.append("🔔 <b>Avvisi Telegram</b>: " + (_fmt(_stats(sent)) if sent else "nessuno chiuso"))
    out.append("🧠 <b>Tutti i consigli del modello</b>: " + _fmt(_stats(rows)))
    by_sp = {}
    for v in rows:
        by_sp.setdefault(v["s"], []).append(v)
    if len(by_sp) > 1:
        out.append("")
        out.append("<b>Per sport</b>")
        for sp, lst in sorted(by_sp.items(), key=lambda x: -len(x[1])):
            out.append("• %s: %s" % (CAT.get(sp, sp), _fmt(_stats(lst))))
    by_m = {}
    for v in rows:
        lab = CAT.get(v["s"], v["s"]) + " " + ("1X2" if v.get("kd") == "1x2" else notify.MK_IT.get(v.get("m"), v.get("m") or "?"))
        by_m.setdefault(lab, []).append(v)
    ms = [(lab, _stats(lst)) for lab, lst in by_m.items() if len(lst) >= 4]
    if len(ms) >= 2:
        ms.sort(key=lambda x: -x[1]["pl"])
        out.append("")
        out.append("📈 Meglio: %s %+.1f u (%d)" % (ms[0][0], ms[0][1]["pl"], ms[0][1]["n"]))
        out.append("📉 Peggio: %s %+.1f u (%d)" % (ms[-1][0], ms[-1][1]["pl"], ms[-1][1]["n"]))
    won = sorted([v for v in rows if v["o"] == "W"], key=lambda v: -float(v["q"]))[:1]
    if won:
        out.append("🏆 Quota più alta presa: %s @ %.2f" % (notify._esc(won[0].get("lb", "")), float(won[0]["q"])))
    n_sw = sum(1 for d in swift_log if d0 <= d < d1)
    if n_sw:
        out.append("⚡ Allarmi Swift mandati: %d" % n_sw)
    out.append("")
    out.append("<i>Conti a 1 unità per giocata. Una settimana è poca: conta l'andamento su più settimane.</i>")
    return "\n".join(out)


def run(state, now, log=print):
    loc = now + dt.timedelta(hours=_it_off(now))
    req = state.pop("weekly_req", None)
    monday = loc.date() - dt.timedelta(days=loc.weekday())
    due = loc.weekday() == 0 and loc.hour >= 9 and state.get("weekly_last") != monday.isoformat()
    if not (due or req):
        return
    tok, chat = notify._keys()
    if not tok or not chat:
        return
    picks = store.read_json("picks.json", {})
    sw_log = (state.get("swift") or {}).get("log") or []
    if due:
        d0, d1 = (monday - dt.timedelta(days=7)).isoformat(), monday.isoformat()
    else:
        d1 = (loc.date() + dt.timedelta(days=1)).isoformat()
        d0 = (loc.date() - dt.timedelta(days=6)).isoformat()
    if notify._send(build(picks, state.get("notified") or {}, sw_log, d0, d1)):
        if due:
            state["weekly_last"] = monday.isoformat()
        log("Resoconto settimanale inviato (%s – %s)" % (d0, d1))
