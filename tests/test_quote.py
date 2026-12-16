"""Prova dell'abbinamento delle partite con l'elenco dei fornitori di quote:  python -m tests.test_quote

Caso vero (16/12/2026): l'Eurolega chiama il Barcellona "Barca" (nome breve) e "FC Barcelona" (completo); PropLine
"Barcelona". Con il solo nome breve la partita Baskonia-Barcellona non veniva trovata e mancavano tutte le quote.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import run  # noqa: E402


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def main():
    print("Prova abbinamento quote")
    pevs = [{"id": "1", "home_team": "Baskonia", "away_team": "Barcelona"},
            {"id": "2", "home_team": "Besiktas", "away_team": "Olimpia Milano"},
            {"id": "3", "home_team": "Barcelona", "away_team": "Virtus Bologna"},
            {"id": "4", "home_team": "Real Madrid", "away_team": "Valencia"}]
    m = run._match_event(pevs, ["Baskonia", "Kosner Baskonia Vitoria-Gasteiz"], ["Barca", "FC Barcelona"], 0.34)
    check(m and m["id"] == "1", "Baskonia-Barca trovata come Baskonia-Barcelona")
    m = run._match_event(pevs, ["Barca", "FC Barcelona"], ["Virtus", "Virtus Bologna"], 0.34)
    check(m and m["id"] == "3", "Barca-Virtus trovata (Barcellona in casa)")
    m = run._match_event(pevs, "Barca", "Virtus", 0.34)
    check(m and m["id"] == "3", "anche con il solo nome breve, grazie all'alias")
    check(run._match_event(pevs, ["Real", "Real Madrid"], ["Barca", "FC Barcelona"], 0.34) is None,
          "nessun abbinamento sbagliato: Real-Barca non e' Real-Valencia")
    m = run._match_event(pevs, "Besiktas", "Milan", 0.34)
    check(m and m["id"] == "2", "Besiktas-Milan trovata come Besiktas-Olimpia Milano")
    print("Tutto a posto.")


if __name__ == "__main__":
    main()
