#!/usr/bin/env python3
"""Legge il sonno da Garmin Connect e lo manda a Filo (funzione salute_ricevi).

Uso:
  garmin_sonno.py --login        una volta sola, chiede mail, password e codice (non salva la password)
  garmin_sonno.py --prova        legge e stampa cosa manderebbe, senza mandare nulla
  garmin_sonno.py                legge e manda (lo lancia il timer)
"""
import argparse
import getpass
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROMA = ZoneInfo("Europe/Rome")
TOKEN = Path(os.getenv("GARMINTOKENS", "~/.garminconnect")).expanduser()
STATO = Path(os.getenv("GARMIN_STATO", "~/.garmin_sonno_stato.json")).expanduser()


def _iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).astimezone(ROMA).isoformat()


def _ore(secondi):
    return None if secondi is None else round(secondi / 3600, 4)


def componi(risposta, giorno):
    """Dalla risposta di Garmin al formato che salute_ricevi già legge. None se la notte non c'è."""
    r = risposta or {}
    n = r.get("dailySleepDTO") or {}
    totale = n.get("sleepTimeSeconds")
    inizio = n.get("sleepStartTimestampGMT")
    fine = n.get("sleepEndTimestampGMT")
    if not totale or not inizio or not fine:
        return None
    g = giorno.isoformat()
    notte = {
        "date": g,
        "totalSleep": _ore(totale),
        "deep": _ore(n.get("deepSleepSeconds")),
        "rem": _ore(n.get("remSleepSeconds")),
        "core": _ore(n.get("lightSleepSeconds")),
        "awake": _ore(n.get("awakeSleepSeconds")),
        "sleepStart": _iso(inizio),
        "sleepEnd": _iso(fine),
        "source": "Garmin",
    }
    metriche = [{"name": "sleep_analysis", "data": [notte]}]
    for nome, valore in (("resting_heart_rate", r.get("restingHeartRate")),
                         ("heart_rate_variability", r.get("avgOvernightHrv"))):
        if valore:
            metriche.append({"name": nome, "data": [{"date": g, "qty": valore}]})
    return {"data": {"metrics": metriche}}


def gia_mandato(stato, giorno, impronta):
    """Salta solo se lo stesso dato è già partito dopo le 6 (Filo considera solo gli arrivi dopo le 6)."""
    v = stato.get(giorno.isoformat())
    return bool(v and v["impronta"] == impronta and v["ora"] >= 6)


def leggi_stato(percorso=None):
    """Stato degli invii; se il file è rovinato (scrittura interrotta) si riparte da zero invece di fermarsi."""
    percorso = percorso or STATO
    try:
        stato = json.loads(percorso.read_text())
        return stato if isinstance(stato, dict) else {}
    except (FileNotFoundError, ValueError):
        return {}


def scrivi_stato(stato, percorso=None):
    """Scrive su un file temporaneo e lo sostituisce in un colpo: mai un file a metà."""
    percorso = percorso or STATO
    temporaneo = percorso.with_name(percorso.name + ".tmp")
    temporaneo.write_text(json.dumps(dict(sorted(stato.items())[-14:])))
    os.replace(temporaneo, percorso)


def manda(corpo):
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/salute_ricevi"
    richiesta = urllib.request.Request(url, data=json.dumps(corpo).encode(), method="POST", headers={
        "Content-Type": "application/json",
        "apikey": os.environ["SUPABASE_KEY"],
        "x-salute-chiave": os.environ["SALUTE_CHIAVE"],
        "automation-name": "garmin-server",
    })
    with urllib.request.urlopen(richiesta, timeout=30) as risposta:
        return json.load(risposta)


def accedi():
    from garminconnect import Garmin
    email = input("Mail Garmin: ").strip()
    password = getpass.getpass("Password Garmin (non viene salvata): ")
    Garmin(email, password, prompt_mfa=lambda: input("Codice di verifica: ").strip()).login(str(TOKEN))
    if not TOKEN.exists():
        sys.exit("Accesso riuscito ma il token non è stato salvato.")
    print("Accesso salvato in", TOKEN)


def main():
    argomenti = argparse.ArgumentParser(description=__doc__)
    argomenti.add_argument("--login", action="store_true")
    argomenti.add_argument("--prova", action="store_true")
    argomenti.add_argument("--giorni", type=int, default=1, help="quanti giorni recenti leggere (per recuperare)")
    a = argomenti.parse_args()
    os.umask(0o077)
    if a.login:
        return accedi()

    from garminconnect import Garmin
    garmin = Garmin()
    garmin.login(str(TOKEN))
    adesso = datetime.now(ROMA)
    stato = leggi_stato()
    for indietro in range(a.giorni):
        giorno: date = adesso.date() - timedelta(days=indietro)
        corpo = componi(garmin.get_sleep_data(giorno.isoformat()), giorno)
        if corpo is None:
            print(giorno, "sonno non ancora su Garmin")
            continue
        if a.prova:
            print(json.dumps(corpo, indent=2))
            continue
        impronta = hashlib.sha256(json.dumps(corpo, sort_keys=True).encode()).hexdigest()
        if gia_mandato(stato, giorno, impronta):
            print(giorno, "invariato")
            continue
        print(giorno, "mandato:", manda(corpo))
        stato[giorno.isoformat()] = {"impronta": impronta, "ora": adesso.hour}
        scrivi_stato(stato)


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as errore:
        sys.exit(f"Filo ha rifiutato l'invio: {errore.code} {errore.read().decode(errors='replace')[:300]}")
    except Exception as errore:
        sys.exit(f"Errore: {type(errore).__name__}: {errore}")
