"""Archivio delle linee vere dei bookmaker (prop dei giocatori) con la proiezione del modello di quel momento.

Per ogni partita si tiene l'ULTIMA fotografia prima del via: linea, quota Over, quota Under, probabilita' "giusta"
del mercato (senza margine) e proiezione del modello (media e dispersione). Quando arriva il tabellino si confronta
con quello che e' successo: e' l'unico controllo che dice davvero se le probabilita' e l'EV dell'app valgono qualcosa,
perche' usa le linee vere e non una linea stimata. Tenuto 75 giorni."""
import datetime as dt
from collections import defaultdict

from . import models, props, store

SPORTS = ("nba", "eul", "nfl", "mlb", "soccer")
BUCKETS = [(0.0, 0.35), (0.35, 0.45), (0.45, 0.55), (0.55, 0.65), (0.65, 0.75), (0.75, 1.01)]


def _markets(sp):
    if sp in ("nba", "eul"):
        mk = dict(models.NBA_MARKETS)
        mk.update({"q1p": ["q1p"], "q1r": ["q1r"], "q1a": ["q1a"]})
        return mk
    if sp == "soccer":
        return models.SOC_MARKETS
    return props.SPORTS.get(sp, {}).get("markets", {})


def snapshot(app, now):
    """Per ogni prop con quota: la PRIMA linea vista ("f", di solito 1-2 giorni prima: quella che si puo' giocare quando
    l'app la segnala) e l'ULTIMA prima del via ("p", la linea di chiusura). Il confronto tra le due misura il CLV."""
    arch = store.read_json("lines_arch.json", {})
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    for sp in SPORTS:
        A = app.get(sp) or {}
        t_of = {g["id"]: g.get("t", "") for g in A.get("games" if sp != "soccer" else "matches", [])}
        for p in A.get("players", []):
            t = t_of.get(p.get("g"), "")
            if not t or t[:16] <= t_now or not p.get("odds") or p.get("unrel"):
                continue  # gia' iniziata (resta l'ultima fotografia prima del via) o stima non affidabile
            rows = {}
            for m, row in p["odds"].items():
                if not row or not row[1] or m not in (p.get("mk") or {}):
                    continue
                mu, r = p["mk"][m]
                g_ = lambda i: row[i] if len(row) > i else None
                # [linea, over migliore, under migliore, prob. giusta Over, media modello, dispersione,
                #  over mediana, over bet365, under mediana, under bet365]
                # ... + fattore di varianza gia' applicato alla proiezione (NFL), per ricostruire quella "grezza"
                rows[m] = [row[0], row[1], g_(2), g_(4), mu, r, g_(6), g_(7), g_(8), g_(9), p.get("vk", 1.0)]
            if rows:
                g = arch.setdefault(p["g"], {"s": sp, "t": t[:16], "p": {}, "f": {}})
                g["t"] = t[:16]
                pid = str(p["id"])
                g["p"][pid] = rows
                first = g.setdefault("f", {}).setdefault(pid, {})
                for m, v in rows.items():
                    if m not in first:
                        first[m] = v + [t_now]
    old = (now - dt.timedelta(days=75)).strftime("%Y-%m-%d")
    arch = {k: v for k, v in arch.items() if v.get("t", "") >= old}
    store.write_json("lines_arch.json", arch, compact=True)
    return arch


def closing_to_results(arch, results, now, days=7):
    """results[sp][gid]["cl"][pid][m] = [linea, over mediana, under mediana] all'ultima fotografia prima del via."""
    t_now = now.strftime("%Y-%m-%dT%H:%M")
    lo = (now - dt.timedelta(days=days)).strftime("%Y-%m-%d")
    n = 0
    for gid, g in arch.items():
        sp, t = g.get("s"), g.get("t", "")
        if not (lo <= t <= t_now) or sp not in results or gid not in results[sp]:
            continue
        cl = {}
        for pid, ms in (g.get("p") or {}).items():
            row = {}
            for m, v in ms.items():
                med = v[6] if len(v) > 6 and v[6] else v[1]
                med_u = v[8] if len(v) > 8 and v[8] else v[2]
                row[m] = [v[0], med, med_u]
            if row:
                cl[pid] = row
        if cl:
            results[sp][gid]["cl"] = cl
            n += 1
    return n


def _p_over(m, L, mu, rr):
    if m in models.BERNOULLI or m in ("dd", "tdd"):
        return 1 - 2.718281828 ** (-float(mu))
    return models.prob_over(float(L), float(mu), rr)


VK_GRID = (1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0)


def fit_variance(rows):
    """NFL: di quanto allargare le distribuzioni (varianza x c) perche' le probabilita' alle linee vere tornino
    giuste. rows: (linea, media, dispersione pubblicata, fattore gia' applicato, uscito 1/0). Si ricostruisce la
    distribuzione grezza e si sceglie il c con la log-verosimiglianza migliore. Ritorna {c, n, prima, dopo}
    (prima/dopo = probabilita' media prevista sopra il 65% e quanto e' uscito)."""
    import math

    def p_of(L, mu, rr, vk, c):
        var = (mu + (mu * mu / rr if rr else 0.0)) / vk  # grezza
        var *= c
        r2 = mu * mu / (var - mu) if var > mu * 1.02 else None
        return min(max(models.prob_over(L, mu, r2), 1e-4), 1 - 1e-4)
    best, bll = 1.0, None
    for c in VK_GRID:
        ll = 0.0
        for L, mu, rr, vk, y in rows:
            p = p_of(L, mu, rr, vk, c)
            ll += math.log(p if y else 1 - p)
        if bll is None or ll > bll:
            best, bll = c, ll

    def conf(c):
        sel = []
        for L, mu, rr, vk, y in rows:
            p = p_of(L, mu, rr, vk, c)
            q, yy = (p, y) if p >= 0.5 else (1 - p, 1 - y)  # lato che il modello vede piu' probabile
            if q >= 0.65:
                sel.append((q, yy))
        return [len(sel), round(sum(x[0] for x in sel) / len(sel), 3), round(sum(x[1] for x in sel) / len(sel), 3)] if sel else [0, None, None]
    return {"c": best, "n": len(rows), "prima": conf(1.0), "dopo": conf(best)}


def under_ok(sp, m):
    """Under sui giocatori: in Italia c'e' per la NFL (non sui touchdown), come nell'app."""
    return sp == "nfl" and "td" not in m


def _ev(p_model, fair, odds, w=0.5):
    """EV con la probabilita' mescolata: w * modello + (1 - w) * mercato senza margine (w stimato per sport)."""
    imp = fair if fair else (1 / odds) / 1.05
    pb = w * p_model + (1 - w) * imp
    return pb * odds - 1, pb


W_GRID = tuple(round(x * 0.05, 2) for x in range(21))


def fit_weight(rows):
    """Peso del modello rispetto al mercato: p = w * modello + (1 - w) * probabilita' giusta dei bookmaker.
    rows: (p_modello, p_mercato, uscito 1/0). Si sceglie il w con la log-verosimiglianza migliore sulle linee vere.
    Ritorna {w, n, b0 (fasce solo modello), b1 (fasce con il w scelto)}: fasce = [n, previsto, uscito]."""
    import math
    best, bll = 0.5, None
    for w in W_GRID:
        ll = 0.0
        for pm, pk, y in rows:
            p = min(max(w * pm + (1 - w) * pk, 1e-4), 1 - 1e-4)
            ll += math.log(p if y else 1 - p)
        if bll is None or ll > bll:
            best, bll = w, ll

    def bands(w):
        out = []
        for lo, hi in BUCKETS:
            sel = [(w * pm + (1 - w) * pk, y) for pm, pk, y in rows if lo <= w * pm + (1 - w) * pk < hi]
            if sel:
                out.append([len(sel), round(sum(x[0] for x in sel) / len(sel), 3), round(sum(x[1] for x in sel) / len(sel), 3)])
        return out
    return {"w": best, "n": len(rows), "b0": bands(1.0), "b1": bands(best)}


def _logit(p):
    import math
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def cal_apply(p, ab, m=None):
    """Correzione della sicurezza del modello: p' = sigmoide(a + b * logit(p)). b < 1 = probabilita' estreme avvicinate a 50%.
    ab: [a, b] oppure {mercato: [a, b], "_": [a, b] per gli altri} (correzione per mercato). p = probabilita' dell'Over."""
    import math
    if isinstance(ab, dict):
        ab = ab.get(m) or ab.get("_")
    if not ab:
        return p
    z = ab[0] + ab[1] * _logit(p)
    return 1 / (1 + math.exp(-z))


def fit_calib(rows):
    """(a, b) che minimizzano la log-loss di sigmoide(a + b*logit(p)) contro gli esiti (metodo di Newton)."""
    import math
    a, b = 0.0, 1.0
    xs = [(_logit(p), y) for p, y in rows]
    for _ in range(30):
        ga = gb = haa = hab = hbb = 0.0
        for x, y in xs:
            q = 1 / (1 + math.exp(-(a + b * x)))
            d = q - y
            w = q * (1 - q)
            ga += d
            gb += d * x
            haa += w
            hab += w * x
            hbb += w * x * x
        det = haa * hbb - hab * hab
        if det <= 1e-9:
            break
        da = (hbb * ga - hab * gb) / det
        db = (haa * gb - hab * ga) / det
        a, b = a - da, b - db
        if abs(da) < 1e-6 and abs(db) < 1e-6:
            break
    return round(a, 4), round(b, 4)


def _ll(rows):
    import math
    return sum(-math.log(max(1e-6, p if y else 1 - p)) for p, y in rows) / max(1, len(rows))


MIN_B = 0.3


def calib_test(wfit, min_n=1000, share=0.6, min_m=200, min_wm=300):
    """Correzione stimata su un periodo (le partite piu' vecchie, share) e provata su quello dopo; poi il peso rispetto al
    mercato ricalcolato con le probabilita' corrette (sul periodo di prova e su tutto). wfit: (p, giusta, esito, data, mercato).
    Si prova anche una correzione per mercato (punti, rimbalzi, ...; quelli con meno di min_m linee usano quella generale):
    si tiene quella che sbaglia meno sul periodo di prova."""
    if len(wfit) < min_n:
        return None
    rows = sorted(wfit, key=lambda x: x[3])
    cut = rows[int(len(rows) * share)][3]
    tr = [x for x in rows if x[3] < cut]
    te = [x for x in rows if x[3] >= cut]
    if len(tr) < 400 or len(te) < 300:
        return None
    mk_of = lambda x: x[4] if len(x) > 4 else None
    ab = fit_calib([(x[0], x[2]) for x in tr])
    raw = [(x[0], x[2]) for x in te]
    cal_g = [(cal_apply(x[0], ab), x[2]) for x in te]
    by = defaultdict(list)
    for x in tr:
        by[mk_of(x)].append((x[0], x[2]))
    abm = {"_": list(ab)}
    for m, rr in by.items():
        if m and len(rr) >= min_m:
            abm[m] = list(fit_calib(rr))
    cal_m = [(cal_apply(x[0], abm, mk_of(x)), x[2]) for x in te]
    per_m = len(abm) > 1 and _ll(cal_m) < _ll(cal_g) - 0.001
    use = abm if per_m else ab
    cal = cal_m if per_m else cal_g

    def bands(rr):
        out = []
        for lo, hi in BUCKETS:
            sel = [x for x in rr if lo <= x[0] < hi]
            if sel:
                out.append([len(sel), round(sum(x[0] for x in sel) / len(sel), 3), round(sum(x[1] for x in sel) / len(sel), 3)])
        return out
    w_raw = fit_weight([(x[0], x[1], x[2]) for x in te])["w"]
    w_cal = fit_weight([(cal_apply(x[0], use, mk_of(x)), x[1], x[2]) for x in te])["w"]
    w_all = fit_weight([(cal_apply(x[0], use, mk_of(x)), x[1], x[2]) for x in rows])["w"]
    # peso rispetto al mercato per tipo di prop (solo con abbastanza linee di prova): prudente, come quello generale
    wm = {}
    # stimato sul periodo vecchio (con la correzione stimata li'), provato su quello nuovo: vale solo se li' batte il mercato
    by_te, by_tr = defaultdict(list), defaultdict(list)
    for x in te:
        by_te[mk_of(x)].append(x)
    for x in tr:
        by_tr[mk_of(x)].append(x)
    for m, rr in by_te.items():
        if not m or len(rr) < min_wm or len(by_tr[m]) < min_wm:
            continue
        w_tr = fit_weight([(cal_apply(x[0], use, m), x[1], x[2]) for x in by_tr[m]])["w"]
        w_t = fit_weight([(cal_apply(x[0], use, m), x[1], x[2]) for x in rr])["w"]
        llm = lambda w: _ll([(w * cal_apply(x[0], use, m) + (1 - w) * x[1], x[2]) for x in rr])
        w = min(w_tr, w_t)
        l0, l1 = llm(0.0), llm(w_tr)
        # pendenza della correzione: sotto MIN_B il modello quasi non distingue (probabilita' tutte vicine al 50%):
        # il "valore" verrebbe solo dalle quote alte, non dal modello -> niente valore anche se l'errore scende
        b_m = (use.get(m) or use.get("_"))[1] if isinstance(use, dict) else use[1]
        wm[m] = {"w": w, "w_train": w_tr, "w_test": w_t, "n_train": len(by_tr[m]), "n_test": len(rr), "b": b_m,
                 "ll_mkt": round(l0, 4), "ll_w": round(l1, 4), "ok": 1 if (w >= 0.15 and l1 < l0 - 0.001 and b_m >= MIN_B) else 0}
    return {"a": ab[0], "b": ab[1], "pm": abm if per_m else None, "wm": wm, "ll_glob": round(_ll(cal_g), 4), "ll_pm": round(_ll(cal_m), 4),
            "n_train": len(tr), "n_test": len(te), "dal": cut[:10],
            "ll_raw": round(_ll(raw), 4), "ll_cal": round(_ll(cal), 4), "b_raw": bands(raw), "b_cal": bands(cal),
            "w_test_raw": w_raw, "w_test_cal": w_cal, "w_cal": w_all,
            "ok": 1 if _ll(cal) < _ll(raw) - 0.002 else 0}


def evaluate(arch, logs_by_sport, min_ev=0.05, mw=None):
    mw = mw or {}
    """1) probabilita' del modello alle linee di chiusura contro i risultati (per fascia);
    2) giocate con valore (>= min_ev; Over, e Under dove si giocano: NFL tranne i touchdown): rendimento con la quota migliore, con la quota mediana
       dei bookmaker (piu' vicina a quella che si prende davvero) e con bet365 quando c'e';
    3) CLV: per le giocate con valore alla PRIMA linea vista, il mercato si e' poi spostato verso il modello?
       (linea salita, oppure stessa linea ma probabilita' giusta dell'Over salita). Non serve il risultato: bastano
       poche decine di giocate per capire se il valore e' vero."""
    rows_by = {}
    for sp, logs in logs_by_sport.items():
        for r in logs:
            rows_by[(sp, str(r["gid"]), str(r["pid"]))] = r
    games_done = defaultdict(set)
    for (sp, gid, _pid) in rows_by:
        games_done[sp].add(gid)
    out = {}
    for sp in SPORTS:
        mk = _markets(sp)
        test, picks, clv = [], [], []
        wfit = []
        W = float(mw.get(sp, 0.5))
        for gid, g in arch.items():
            if g.get("s") != sp:
                continue
            # CLV: non serve che la partita sia finita, basta che sia iniziata (chiusura nota)
            for pid, ms in (g.get("f") or {}).items():
                last = g.get("p", {}).get(pid, {})
                for m, f in ms.items():
                    c = last.get(m)
                    if not c or f[-1] >= g["t"]:
                        continue
                    L0, fair0, mu0, r0 = float(f[0]), f[3], f[4], f[5]
                    L1, fair1 = float(c[0]), c[3]
                    po = _p_over(m, L0, mu0, r0)
                    sides = [("over", f[6] if len(f) > 7 and f[6] else f[1], po, fair0)]
                    if under_ok(sp, m) and f[2]:
                        sides.append(("under", (f[8] if len(f) > 9 and f[8] else f[2]), 1 - po, (1 - fair0) if fair0 else None))
                    for side, odds0, p_side, fair_side in sides:
                        e0, _ = _ev(p_side, fair_side, odds0, W)
                        if e0 < min_ev or odds0 > 3.5:
                            continue
                        sgn = 1 if side == "over" else -1  # Over: a favore se la linea sale; Under: se scende
                        if L1 != L0:
                            mv = 1 if (L1 - L0) * sgn > 0 else -1
                        elif fair0 and fair1:
                            d = (fair1 - fair0) * sgn
                            mv = 1 if d > 0.01 else (-1 if d < -0.01 else 0)
                        else:
                            continue
                        clv.append((mv, (L1 - L0) * sgn, side))
            if gid not in games_done[sp]:
                continue
            for pid, ms in g.get("p", {}).items():
                r = rows_by.get((sp, gid, pid))
                if r is None:
                    continue  # non ha giocato: scommessa annullata
                for m, v_ in ms.items():
                    line, over, under, fair, mu, rr = v_[:6]
                    med = v_[6] if len(v_) > 6 else None
                    b365 = v_[7] if len(v_) > 7 else None
                    comps = mk.get(m)
                    if not comps or any(c not in r or r[c] in (None, "") for c in comps):
                        continue
                    v = models.market_value(r, comps, m)
                    L = float(line)
                    if L.is_integer() and v == L:
                        continue  # rimborso
                    p = _p_over(m, L, mu, rr)
                    y = 1 if v > L else 0
                    test.append((p, y))
                    q_med = med or over
                    if fair:
                        wfit.append((p, float(fair), y, g.get("t", ""), m))
                    e, pb = _ev(p, fair, q_med, W)
                    if e >= min_ev and q_med <= 3.5:
                        picks.append((over, q_med, b365, y, pb, "over"))
                    if under_ok(sp, m) and under:
                        med_u = v_[8] if len(v_) > 8 and v_[8] else under
                        b365_u = v_[9] if len(v_) > 9 else None
                        e, pb = _ev(1 - p, (1 - fair) if fair else None, med_u, W)
                        if e >= min_ev and med_u <= 3.5:
                            picks.append((under, med_u, b365_u, 1 - y, pb, "under"))
        if not test and not clv:
            continue
        res = {}
        if test:
            b = []
            for lo, hi in BUCKETS:
                sel = [x for x in test if lo <= x[0] < hi]
                if sel:
                    b.append([len(sel), round(sum(x[0] for x in sel) / len(sel), 3), round(sum(x[1] for x in sel) / len(sel), 3)])
            res.update({"n": len(test), "p": round(sum(x[0] for x in test) / len(test), 3),
                        "y": round(sum(x[1] for x in test) / len(test), 3), "b": b})
        if picks:
            roi = lambda k: round(sum((x[k] - 1) if x[3] else -1 for x in picks) / len(picks), 3)
            bp = [x for x in picks if x[2]]
            res["picks"] = {"n": len(picks), "w": sum(x[3] for x in picks), "exp": round(sum(x[4] for x in picks), 1),
                            "under": sum(1 for x in picks if x[5] == "under"),
                            "roi": roi(0), "roi_med": roi(1),
                            "roi_b365": round(sum((x[2] - 1) if x[3] else -1 for x in bp) / len(bp), 3) if bp else None,
                            "n_b365": len(bp)}
        if len(wfit) >= 150:
            res["wfit"] = fit_weight([x[:3] for x in wfit])
            ct = calib_test(wfit)
            if ct:
                res["calib"] = ct
        res["w_used"] = W
        if clv:
            n = len(clv)
            dl = [x[1] for x in clv if x[1] != 0]
            res["clv"] = {"n": n, "pro": round(sum(1 for x in clv if x[0] > 0) / n, 3), "contro": round(sum(1 for x in clv if x[0] < 0) / n, 3),
                          "linea": round(sum(dl) / len(dl), 2) if dl else 0.0,
                          "under": sum(1 for x in clv if x[2] == "under")}
        out[sp] = res
    return out
