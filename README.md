# Every Log Counts

> Weniger Verschnitt bei Winkelsägen: ein Schnittplaner, der aus jedem Stamm den besten Wert holt.

## Problem

Beim Einschnitt von Rundholz mit Winkelsägen entsteht viel Verschnitt. Schnittmuster werden oft nach Erfahrung gewählt, Fehler im Holz (Äste, Fäule, Risse) und die Lage der Markröhre werden kaum systematisch berücksichtigt. Das kostet Ausbeute und Erlös.

## Lösung

**CANTCRAFT** ist ein interaktiver Prototyp (Streamlit), der für einen Stammquerschnitt automatisch mehrere Schnittpläne nach Erlös und Ausbeute berechnet. Der Bediener kann Pläne vergleichen, Teile millimetergenau verschieben und Entscheidungen als Feedback zurückgeben, damit der Optimierer dazulernt.

Details und Anleitung: [prototypes/v1-streamlit](./prototypes/v1-streamlit/README.md)

## Team

- _Name, Rolle_
- _Name, Rolle_
- _Name, Rolle_

## Live-Demo

👉 _Link hier eintragen_

## Projektstatus

- [x] Prototyp V1 (Streamlit) fertig
- [ ] Research und Interviews dokumentiert (`docs/`)
- [ ] Markt- und Finanzplan (`docs/`)
- [ ] Wettbewerbsanalyse (`docs/`)
- [ ] Final Pitch (`pitch/`)

## Repo-Struktur

```text
every-log-counts/
├── README.md              # Diese Startseite
├── prototypes/
│   └── v1-streamlit/      # CANTCRAFT Streamlit-Prototyp (Code, Daten, eigene README)
├── docs/                  # Research, Markt- und Finanzplan, Wettbewerbsanalyse
└── pitch/                 # Pitch-Folien als PDF
```

## Schnellstart

Aus dem Repo-Root (Windows, PowerShell):

```powershell
py -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r prototypes\v1-streamlit\requirements.txt
python -m streamlit run prototypes\v1-streamlit\app.py
```

macOS / Linux:

```bash
python3 -m venv venv
source venv/bin/activate
python -m pip install -r prototypes/v1-streamlit/requirements.txt
python -m streamlit run prototypes/v1-streamlit/app.py
```

Die App findet ihre Daten (`baeume.json`, `preismatrix.json`, `weights.json`) immer in ihrem eigenen Ordner, egal von wo aus sie gestartet wird.
