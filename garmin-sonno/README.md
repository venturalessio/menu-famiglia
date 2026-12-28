# Sonno da Garmin a Filo, senza iPhone

Il server legge la notte da Garmin Connect e la passa a `salute_ricevi`, la stessa funzione usata da Health Auto Export.
Database e Filo non cambiano. Health Auto Export può restare acceso: per il sonno vince il dato più lungo (migrazione 0008).

**Da sapere**
- La libreria `garminconnect` non è ufficiale: Garmin può cambiare l'accesso e fermarla.
- Il token salvato sul server dà accesso all'account Garmin.
- Da provare: che il braccialetto arrivi su Garmin Connect senza aprire l'app.
- Battito a riposo e HRV vengono da Garmin e, quando ci sono, sostituiscono quelli del giorno. L'HRV di Garmin e quella di Apple Salute non si calcolano allo stesso modo e vince l'ultimo invio del giorno: con Health Auto Export acceso la fonte può cambiare da un giorno all'altro e la media dei 14 giorni mescola le due misure. Se serve un confronto pulito, mandare da qui solo il sonno.

## Installazione (Debian/Ubuntu)

Serve Python 3.12 o più recente (`python3 --version`): Ubuntu 24.04 va bene, Debian 12 no.

```sh
sudo useradd --system --create-home garminsonno
sudo mkdir -p /opt/garmin-sonno && sudo cp garmin_sonno.py requirements.txt /opt/garmin-sonno/
sudo python3 -m venv /opt/garmin-sonno/venv
sudo /opt/garmin-sonno/venv/bin/pip install -r /opt/garmin-sonno/requirements.txt
sudo install -m 600 env.esempio /etc/garmin-sonno.env      # poi compila i due valori
sudo -u garminsonno -H /opt/garmin-sonno/venv/bin/python /opt/garmin-sonno/garmin_sonno.py --login
sudo -u garminsonno -H /opt/garmin-sonno/venv/bin/python /opt/garmin-sonno/garmin_sonno.py --prova
sudo cp garmin-sonno.service garmin-sonno.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now garmin-sonno.timer
```

Controllo: `journalctl -u garmin-sonno -n 30`. In `salute_arrivi` gli invii si chiamano `garmin-server`.

## Per spegnere

```sh
sudo systemctl disable --now garmin-sonno.timer
sudo rm -f /etc/systemd/system/garmin-sonno.service /etc/systemd/system/garmin-sonno.timer /etc/garmin-sonno.env
sudo userdel -r garminsonno        # toglie anche token (~/.garminconnect) e stato (~/.garmin_sonno_stato.json)
sudo rm -rf /opt/garmin-sonno
```

Cancellare il token sul server non revoca l'accesso: entra in Garmin Connect, Impostazioni account > Sicurezza, e chiudi le sessioni attive. `/etc/garmin-sonno.env` contiene la chiave salute: se la togli dal server, cambiala anche in Filo.
