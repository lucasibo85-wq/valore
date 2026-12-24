"""Minuti NBA in tre casi, ognuno stimato su un periodo e provato su quello dopo (partite piu' recenti).

1) Partita a senso unico: margine atteso grande (|handicap| >= SOGLIA). Nello storico non ci sono gli handicap dei
   bookmaker, quindi si usa al loro posto il margine atteso dalle differenze punti delle ultime 15 partite
   delle due squadre (+1.5 in casa): stessa scala dell'handicap. Titolari (28+ minuti) e riserve separati.
2) Back-to-back (la squadra ha giocato il giorno prima): titolari e riserve separati.
3) Rientri dopo 3+ partite di squadra saltate: prima, seconda e terza partita dal rientro (quota dei minuti di prima).

Per ogni caso: fattore stimato sul periodo vecchio, errore (scarto quadratico medio dei minuti) sul periodo nuovo
senza correzione, con la correzione di adesso e con quella stimata. Il caso si usa con il fattore stimato solo se
sbaglia meno di quella di adesso sul periodo di prova; altrimenti resta com'e'.
"""
import collections
import datetime as dt
import math

ATTUALE = {"spread_thr": 10.0, "spread_hi": 0.96, "spread_lo": 1.04, "b2b_hi": 0.97, "b2b_lo": 1.0,
           "ramp0": 0.72, "ramp1": 0.82, "ramp2": 0.9}
SOGLIA = 8.0


def _d(s):
    return dt.date.fromisoformat(s[:10])


def _dmean(rows):
    mins = [float(r["min"]) for r in rows]
    w = [0.5 ** (k / 4) for k in range(len(mins))]
    return sum(a * b for a, b in zip(mins, w)) / sum(w) if mins else 0.0


def records(logs, matches):
    """Una riga per giocatore-partita: minuti di base (media recente pesata, come nell'app), minuti giocati e i casi."""
    tg = collections.defaultdict(set)
    for r in logs:
        tg[r["team"]].add(r["date"][:10])
    tg = {k: sorted(v) for k, v in tg.items()}
    marg = collections.defaultdict(list)
    gm = {}
    for m in sorted((m for m in matches if m.get("sport") == "nba" and m.get("hs") not in (None, "")), key=lambda x: x["date"]):
        d = float(m["hs"]) - float(m["as"])
        marg[m["hid"]].append((m["date"][:10], d))
        marg[m["aid"]].append((m["date"][:10], -d))
        gm[m["gid"]] = m

    def pdiff(team, date):
        xs = [d for dd, d in marg.get(team, []) if dd < date][-15:]
        return sum(xs) / len(xs) if len(xs) >= 8 else None
    byp = collections.defaultdict(list)
    for r in logs:
        byp[r["pid"]].append(r)
    out = []
    for gs in byp.values():
        gs.sort(key=lambda r: r["date"])
        for i in range(5, len(gs)):
            r = gs[i]
            if (_d(r["date"]) - _d(gs[i - 1]["date"])).days > 120 or gs[i - 1]["team"] != r["team"]:
                continue
            dates = tg[r["team"]]
            gap = sum(1 for d in dates if gs[i - 1]["date"][:10] < d < r["date"][:10])
            since = 0 if gap >= 3 else None
            if since is None:
                for j in (1, 2):
                    if i - j - 1 < 0:
                        break
                    a, b = gs[i - j - 1], gs[i - j]
                    if (_d(b["date"]) - _d(a["date"])).days > 120 or a["team"] != b["team"]:
                        break
                    if sum(1 for d in dates if a["date"][:10] < d < b["date"][:10]) >= 3:
                        since = j
                        break
            k0 = i - (since or 0)
            base = _dmean(gs[max(0, k0 - 10):k0][::-1])
            if base < 8:
                continue
            b2b = (_d(r["date"]) - dt.timedelta(days=1)).isoformat() in dates
            em = None
            m = gm.get(r["gid"])
            if m:
                home = m["hid"] == r["team"]
                a, b = pdiff(r["team"], r["date"][:10]), pdiff(m["aid"] if home else m["hid"], r["date"][:10])
                if a is not None and b is not None:
                    em = (a - b) / 2 + (1.5 if home else -1.5)
            out.append((r["date"][:10], base, float(r["min"]), b2b, em, since))
    out.sort(key=lambda x: x[0])
    return out


def _k(rs):
    s = sum(x[1] for x in rs)
    return sum(x[2] for x in rs) / s if s else 1.0


def _rmse(rs, f):
    return math.sqrt(sum((x[2] - f(x)) ** 2 for x in rs) / len(rs)) if rs else None


def backtest(logs, matches, share=0.6):
    recs = records(logs, matches)
    if len(recs) < 5000:
        return None
    cut = recs[int(len(recs) * share)][0]
    tr = [x for x in recs if x[0] < cut]
    te = [x for x in recs if x[0] >= cut]
    hi = lambda x: x[1] >= 28
    res = {"dal": cut, "n_train": len(tr), "n_test": len(te), "casi": {}}

    def case(name, sel, ref, cur, tiers):
        out = {}
        for tn, tc, ck in tiers:
            a = [x for x in tr if sel(x) and tc(x)]
            b = [x for x in te if sel(x) and tc(x)]
            ra = [x for x in tr if ref(x) and tc(x)]
            rb = [x for x in te if ref(x) and tc(x)]
            if len(a) < 150 or len(b) < 100 or not ra:
                continue
            kn = _k(ra)
            k = round(_k(a) / kn, 3)
            e0 = _rmse(b, lambda x: x[1] * kn)
            e1 = _rmse(b, lambda x: x[1] * kn * (cur[ck] if name != "spread" or abs(x[4]) >= cur["spread_thr"] else 1.0))
            e2 = _rmse(b, lambda x: x[1] * kn * k)
            out[tn] = {"k": k, "k_test": round(_k(b) / _k(rb), 3) if rb else None, "n": len(a), "n_test": len(b),
                       "e_no": round(e0, 3), "e_cur": round(e1, 3), "e_fit": round(e2, 3), "cur": cur[ck], "ok": 1 if e2 < e1 - 0.005 else 0}
        res["casi"][name] = out

    plain = lambda x: x[5] is None
    case("spread", lambda x: plain(x) and not x[3] and x[4] is not None and abs(x[4]) >= SOGLIA,
         lambda x: plain(x) and not x[3] and x[4] is not None and abs(x[4]) < 4, ATTUALE,
         [("titolari", hi, "spread_hi"), ("riserve", lambda x: not hi(x), "spread_lo")])
    case("b2b", lambda x: plain(x) and x[3], lambda x: plain(x) and not x[3], ATTUALE,
         [("titolari", hi, "b2b_hi"), ("riserve", lambda x: not hi(x), "b2b_lo")])
    out = {}
    for s in (0, 1, 2):
        a = [x for x in tr if x[5] == s]
        b = [x for x in te if x[5] == s]
        if len(a) < 150 or len(b) < 100:
            continue
        k = round(_k(a), 3)
        cur = ATTUALE["ramp%d" % s]
        e1, e2 = _rmse(b, lambda x: x[1] * cur), _rmse(b, lambda x: x[1] * k)
        out["p%d" % (s + 1)] = {"k": k, "k_test": round(_k(b), 3), "n": len(a), "n_test": len(b), "e_no": round(_rmse(b, lambda x: x[1]), 3),
                                "e_cur": round(e1, 3), "e_fit": round(e2, 3), "cur": cur, "ok": 1 if e2 < e1 - 0.005 else 0}
    res["casi"]["rientri"] = out
    return res


def factors(bt):
    """Fattori da usare: quelli stimati dove battono quelli di adesso sul periodo di prova, altrimenti quelli di adesso."""
    f = dict(ATTUALE)
    if not bt:
        return f
    c = bt.get("casi", {})
    sp = c.get("spread", {})
    if sp.get("titolari", {}).get("ok") or sp.get("riserve", {}).get("ok"):
        f["spread_thr"] = SOGLIA
        for tn, key in (("titolari", "spread_hi"), ("riserve", "spread_lo")):
            if tn in sp:
                f[key] = sp[tn]["k"] if sp[tn]["ok"] else 1.0
    for tn, key in (("titolari", "b2b_hi"), ("riserve", "b2b_lo")):
        x = c.get("b2b", {}).get(tn)
        if x and (x["ok"] or x["e_no"] < x["e_cur"] - 0.005):
            f[key] = x["k"] if x["ok"] else 1.0
    for s in (0, 1, 2):
        x = c.get("rientri", {}).get("p%d" % (s + 1))
        if x and x["ok"]:
            f["ramp%d" % s] = x["k"]
    return f
