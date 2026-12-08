"""python3 -m pytest -q tests/test_mark_tabellone.py"""
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server-mark"))
os.environ.setdefault("MARK_STATO", "/tmp/mark-test-stato")
import mark_telegram as M  # noqa: E402


def test_la_domenica_vale_la_settimana_dopo():
    assert M.settimana_del_tabellone(datetime(2026, 12, 13, 19, 40, tzinfo=M.ROMA)) == "2026-12-14"
    assert M.settimana_del_tabellone(datetime(2026, 12, 9, 10, 0, tzinfo=M.ROMA)) == "2026-12-07"
    assert M.settimana_del_tabellone(datetime(2026, 12, 7, 0, 5, tzinfo=M.ROMA)) == "2026-12-07"


def test_intervallo_a_cavallo_del_mese():
    assert M.intervallo("2026-12-07") == "7–13 dicembre"
    assert M.intervallo("2026-12-28") == "28 dicembre – 3 gennaio"


def test_promemoria_una_volta_sola_se_il_menu_manca(monkeypatch, tmp_path):
    monkeypatch.setattr(M, "FILE_TABELLONE", str(tmp_path / "t.json"))
    monkeypatch.setattr(M, "chat_abbinata", lambda: 1)
    monkeypatch.setattr(M, "chiama_funzione", lambda *a, **k: {"trovato": False})

    class Ora(M.datetime):
        @classmethod
        def now(cls, tz=None):
            return M.datetime(2026, 12, 13, 19, 45, tzinfo=M.ROMA)
    monkeypatch.setattr(M, "datetime", Ora)
    scritti = []

    class TG:
        def scrivi(self, chat_id, testo, **k):
            scritti.append(testo)
    M.giro_tabellone(TG(), "k")
    M.giro_tabellone(TG(), "k")
    assert len(scritti) == 1 and "14–20 dicembre" in scritti[0]


def test_fuori_orario_non_manda_nulla(monkeypatch):
    monkeypatch.setattr(M, "chat_abbinata", lambda: 1)
    chiamate = []
    monkeypatch.setattr(M, "chiama_funzione", lambda *a, **k: chiamate.append(1) or {"trovato": False})

    class Ora(M.datetime):
        @classmethod
        def now(cls, tz=None):
            return M.datetime(2026, 12, 13, 18, 0, tzinfo=M.ROMA)
    monkeypatch.setattr(M, "datetime", Ora)
    M.giro_tabellone(object(), "k")
    assert chiamate == []
