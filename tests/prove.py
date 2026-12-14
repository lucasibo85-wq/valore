"""Tutte le prove mirate insieme:  python -m tests.prove

Esegue ogni file tests/test_*.py (la funzione main() di ciascuno), anche se uno fallisce va avanti con gli altri,
e alla fine esce con errore se almeno una prova e' fallita: su GitHub compare la X rossa per qualsiasi regola rotta.
Per aggiungere una prova basta creare un nuovo tests/test_qualcosa.py con una funzione main() che usa assert.
"""
import importlib
import os
import sys
import traceback

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    names = sorted(f[:-3] for f in os.listdir(here) if f.startswith("test_") and f.endswith(".py"))
    failed = []
    for name in names:
        print("\n=== %s ===" % name)
        try:
            importlib.import_module("tests." + name).main()
        except Exception:  # noqa: BLE001 - una prova rotta non deve fermare le altre
            traceback.print_exc()
            failed.append(name)
    print("\n%d prove eseguite, %d fallite%s" % (len(names), len(failed), (": " + ", ".join(failed)) if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
