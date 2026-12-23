# Unternehmensplattform – Gesprächsgrundlage für das Erstgespräch

## Ziel des Gesprächs

Wir möchten die Machbarkeit, den groben Kostenrahmen, die infrastrukturellen Voraussetzungen und ein sinnvolles Vorgehen für die Entwicklung einer neuen, privaten Unternehmensplattform besprechen.

Im Erstgespräch sollen noch nicht alle Bildschirmansichten definiert oder ein verbindliches Gesamtangebot erstellt werden. Zunächst möchten wir klären, ob die grundsätzliche Richtung realistisch ist und welche Vorarbeit für eine belastbare Planung und Kalkulation erforderlich ist.

## Wichtiger Kontext

Das bestehende MiniCRM ist eine interaktive Testumgebung. Wir verwenden es, um Abläufe auszuprobieren, fehlende Anforderungen zu erkennen und Ideen anschaulich zu demonstrieren.

Es ist **nicht** als späteres Produktivsystem vorgesehen. Bei diesem Projekt handelt es sich um eine vollständige Neuentwicklung auf der grünen Wiese. Die endgültige Anwendung kann eine vollständig andere Architektur, Datenbank und Benutzeroberfläche verwenden. Der Prototyp und der Backlog dienen ausschließlich als Referenz für die Anforderungen; die Übernahme des vorhandenen Codes ist kein Projektziel.

## Aktueller technischer Stand der Testumgebung

Der MiniCRM-Prototyp verwendet derzeit:

- React und TypeScript für die Browseroberfläche
- Hono/Node.js und TypeScript für die Server-API
- SQLite mit Drizzle ORM als lokale Datenbank
- Docker und Docker Compose für die lokale Bereitstellung
- Tesseract.js für OCR direkt im Browser
- Ollama mit Qwen auf einem separaten Ubuntu-Rechner für lokale KI-Funktionen
- Lokale Dateiablage sowie einfache skriptbasierte Datensicherung
- Automatisierte TypeScript-, Build- und Anwendungstests

Diese Auflistung beschreibt ausschließlich die Testumgebung. Sie ist keine Vorgabe für den Technologiestack der Neuentwicklung. Insbesondere Mehrbenutzerbetrieb, Identitätsverwaltung, Berechtigungskonzept, zentrale Dokumentenablage, Auditierung, Hochverfügbarkeit und professioneller Produktivbetrieb müssen für die neue Plattform eigenständig konzipiert werden.

## Was langfristig ersetzt oder zusammengeführt werden soll

Die neue Plattform soll nicht einfach das MiniCRM ersetzen – dieses ist kein Produktivsystem. Sie soll schrittweise die heute verteilten betrieblichen Werkzeuge und manuellen Übergaben in einer gemeinsamen Lösung zusammenführen.

Unser langfristiges Ziel ist eine möglichst weitgehende Zusammenführung. Dabei soll ausdrücklich geprüft werden, welche Systeme sinnvoll ersetzt werden können und bei welchen eine Integration wirtschaftlicher, sicherer oder realistischer ist als eine Eigenentwicklung.

| Heutige Lösung beziehungsweise Arbeitsweise | Angestrebtes Ziel | Erste Einschätzung |
| --- | --- | --- |
| **myfactory CRM** – derzeitiges CRM, wird als überladen, langsam und träge wahrgenommen | Neues, auf unsere tatsächlichen Abläufe zugeschnittenes CRM mit gemeinsamem Kundenstamm, schneller Bedienung und klaren Rollen | Kernziel der Ablösung; Datenexport, Datenqualität, Historie und Migrationsmöglichkeiten müssen früh geprüft werden |
| **WhatsApp-Gruppe für Messe-Leads** | Schnelle mobile Lead-Erfassung direkt in eine zentrale Eingangsbox, inklusive Foto/Visitenkarte, Messe, Erfasser und Nachbearbeitungsstatus | Gut ersetzbar; WhatsApp sollte langfristig nicht als führender Speicher für Kundendaten und Aufgaben dienen |
| **Kontaktformular-Unterseite für Messe-Leads** | Direkt angebundenes, mobiles  Erfassungsformular | Gut ersetzbar beziehungsweise in die neue Plattform integrierbar |
| **Anfragen per E-Mail aus verschiedenen Website-Kanälen** | Zentraler Lead-Eingang, der Quelle, Website/Formular, Originalnachricht und Anhänge erhält und daraus einen prüfbaren Lead-Entwurf erstellt | Gut integrierbar; Zustellung, Spam-Schutz, Einwilligung, Dubletten und Fehlerfälle müssen definiert werden |
| **Adobe zur Bearbeitung von PDF-Dateien** | Angebote und Standarddokumente möglichst strukturiert aus Vorlagen erzeugen, versionieren und freigeben | Geschäftsspezifische PDF-Bearbeitung kann stark reduziert werden; ein vollständiger Ersatz allgemeiner PDF-Werkzeuge ist wahrscheinlich nicht sinnvoll |
| **Word für Dokumente** | Wiederkehrende Geschäftsdokumente automatisch aus geprüften Daten und Vorlagen erstellen | Standarddokumente sind gut ersetzbar; Word sollte für allgemeine freie Textarbeit und Sonderfälle voraussichtlich bestehen bleiben |
| **Excel für Listen und Kalkulationen** | Wiederkehrende Listen, Preise, Kalkulationen und Statusübersichten als strukturierte Funktionen der Plattform | Fachliche Excel-Lösungen sind schrittweise ersetzbar; Excel als universelles Analysewerkzeug vollständig nachzubauen wäre nicht sinnvoll |
| **Power BI für Vertriebsberichte** | Rollenbasierte operative Auswertungen direkt in der Plattform und eine einheitliche Datenbasis | Zunächst anbinden oder mit sauberen Daten versorgen; erst danach entscheiden, welche Berichte intern ersetzt werden und wofür Power BI bestehen bleibt |
| **Microsoft Teams für Gespräche und Besprechungen** | Termine und relevante Gesprächsbezüge mit Kunden und Vorgängen verbinden | Teams-Anrufe und Videokonferenzen nicht nachbauen; Microsoft-Integration, Verknüpfungen und gegebenenfalls Metadaten nutzen |
| **Circular für Ausgaben und Belege** | Integrierte Ausgaben-, Beleg-, Fahrt- und Freigabeprozesse mit Buchhaltungsexport | Grundsätzlich ersetzbar, aber erst nach Klärung von Steuerregeln, Buchhaltungsschnittstelle, Belegaufbewahrung und Freigaben |
| **Timo für Zeiterfassung** | Integrierte Arbeitszeit, Pausen, Korrekturen, Zeitkonten, Abwesenheiten, Freigaben und Lohnexport | Technisch ersetzbar, aber rechtlich und organisatorisch sensibel; Parallelbetrieb und fachliche Abnahme sind erforderlich |
| **Microsoft-Exchange-Umgebung für E-Mail und Kalender** | E-Mails, Kalender und Kontakte mit Kunden, Vorgängen und Aufgaben der Plattform verbinden | Exchange nicht selbst nachbauen; als führende Kommunikationsplattform beibehalten und über geeignete Microsoft-Schnittstellen integrieren |

### Realistische Zielgrenze

- **Vorrangig ersetzen:** myfactory CRM, WhatsApp-basierte Messeerfassung, getrennte Kontaktformulare, manuelle Lead-Übergaben sowie fachliche Excel-/PDF-Abläufe, die eindeutig zur neuen Plattform gehören.
- **Nach fachlicher und rechtlicher Prüfung ersetzbar:** Circular sowie Timo und die dazugehörigen Freigabe-, Abrechnungs- und Exportprozesse.
- **Eher integrieren als nachbauen:** Exchange, Teams, allgemeine Word-/Excel-/PDF-Funktionen und gegebenenfalls Power BI.
- **Später entscheiden:** Systeme, deren Ablösung keinen klaren wirtschaftlichen oder funktionalen Vorteil bringt.

In der Analysephase müssen konkrete Versionen, Verträge, Kosten, Exporte, APIs, Datenbestände, Aufbewahrungspflichten und Abhängigkeiten dieser Systeme erfasst werden. Erst danach kann je System verbindlich zwischen Ablösung, Integration und Beibehaltung entschieden werden.

## Was wir entwickeln möchten

Eine private, modular aufgebaute Webanwendung für zunächst ungefähr 20 Mitarbeitende, deren gemeinsamer Mittelpunkt die Kunden- und Kontaktdaten sind.

Die Plattform soll langfristig mehrere voneinander getrennte Werkzeuge ersetzen und eine einheitliche Anmeldung, Benutzeroberfläche, Rechteverwaltung und Historie der betrieblichen Vorgänge bereitstellen.

### Zentrale Bereiche

- Kunden- und Kontaktverwaltung
- Vertriebs-CRM mit Leads, Pipeline, Aufgaben, Terminen und Gebietszuordnung
- Produkte, zentral gepflegte Preise, Kalkulationen, Leasing und Rabatte
- Versionierte Angebote, aus denen eindeutig hervorgeht, was dem Kunden mitgeteilt wurde
- Installierte Geräte, Servicefälle, Wartungen und Reparaturen
- Geräte- und Ersatzteilbestand, Probestellungsgeräte, Warenbewegungen und Logistik
- Persönliche und gemeinsame Kalender mit optionaler externer Synchronisation
- Operative Auswertungen und Berichte für die Geschäftsleitung
- Zeiterfassung, Abwesenheiten, Freigaben und Lohnabrechnungsexport
- Ausgaben, Belege, Fahrten, Freigaben und Buchhaltungsexport
- Optionale lokale KI-Unterstützung für OCR, Zusammenfassungen, Transkription und Datenvorschläge

Diese Bereiche müssen nicht alle gleichzeitig umgesetzt werden. Wir erwarten eine schrittweise Einführung.

## Grundlegende Erwartungen

- Von Beginn an für den unternehmensweiten Mehrbenutzerbetrieb ausgelegt
- Persönliche Benutzerkonten, Rollen und serverseitig durchgesetzte Berechtigungen
- Ein gemeinsamer Kundenstamm mit klar getrennten Vertriebs-, Service-, Lager- und Mitarbeiterdaten
- Lückenlose Änderungshistorie für wichtige Vorgänge und Freigaben
- Historische Datenstände für Angebote, Preise und kommunizierte Informationen
- Mobil nutzbare Browseranwendung ohne getrennte Geschäftslogik für Mobilgeräte
- Menschliche Freigabe von Preisen, Dokumenten, externer Kommunikation und KI-Vorschlägen
- Vollständige Nutzbarkeit der Anwendung auch bei Ausfall der lokalen KI
- Sichere Datensicherung, getestete Wiederherstellung, Überwachung und wartbare Bereitstellung
- Modulare Architektur, die erweitert werden kann, ohne parallele oder doppelte Arbeitsabläufe zu erzeugen

## Ausrichtung der lokalen KI

Aktuell steht ein Ubuntu-Rechner mit Ryzen 5800X3D, 32 GB RAM, RTX 2070 Super, Ollama und Qwen zur Verfügung.

Die lokale KI soll als optionale Unterstützung dienen und nicht über Geschäftsregeln entscheiden. Denkbare Einsatzbereiche sind:

- Erkennung von Visitenkarten und Dokumenten
- Belegerkennung
- Zusammenfassungen von Leads und Kunden
- Sprachtranskription und strukturierte Datenerfassung
- Vorschläge zur Zuordnung von Kontakten oder Folgeaktionen

Validierung, Preise, Berechtigungen, Berechnungen und Statusübergänge müssen weiterhin durch die Anwendung gesteuert werden. Wesentliche KI-Vorschläge werden von einem Menschen geprüft, bevor Daten geändert werden.

Der vorhandene KI-Rechner könnte für eine anfängliche, geringe Nutzung ausreichen. Kapazität, gleichzeitige Nutzung, Modellqualität und ein möglicher späterer Hardwarebedarf sollen geprüft und nicht vorausgesetzt werden.

## Zu bewertende Infrastruktur

Für das Produktivsystem erwarten wir voraussichtlich folgende Voraussetzungen:

- Dedizierter Linux-Server, verwaltete Hosting-Umgebung oder vergleichbare Unternehmensinfrastruktur
- Produktiv geeignete relationale Datenbank wie PostgreSQL
- Kontrollierte Dokumenten- und Dateiablage
- Automatisierte, verschlüsselte Datensicherungen mit getesteter Wiederherstellung
- HTTPS, Firewall, sichere Verwaltung von Zugangsdaten und geschützter Fernzugriff
- Vom Unternehmen verwaltetes VPN oder eine vergleichbare private Zugriffslösung
- Getrennte Entwicklungs-, Test-/Staging- und Produktivumgebungen
- Überwachung, Updates, Störungsbehandlung und klar geregelte Supportverantwortung
- Bei Bedarf Anbindungen an Identitätsverwaltung, E-Mail, Kalender, Buchhaltung, Lohnabrechnung und Berichtssysteme

Wir wünschen eine Empfehlung des Entwicklers, welche Bestandteile selbst betrieben, als Managed Service genutzt oder als externe Lösung eingekauft werden sollten.

## Vorgeschlagene Vorgehensweise

### 1. Anforderungsanalyse und Architektur

- Arbeitsabläufe, Rollen, Berechtigungen, Datenverantwortung, Schnittstellen und rechtliche Rahmenbedingungen prüfen
- Prototyp und Backlog als Nachweis und Diskussionsgrundlage für Anforderungen betrachten
- Bestehende Systeme und Daten erfassen, die migriert oder angebunden werden müssen
- Zielarchitektur, Datenmodell, Sicherheitskonzept, Projektphasen und eine belastbare Kostenschätzung erarbeiten

### 2. Erste Produktivversion

Ein neuer Plattformkern mit Anmeldung, Berechtigungen, Kunden- und Kontaktdaten, Änderungshistorie, Bereitstellung, Datensicherung und den wichtigsten Vertriebsabläufen.

### 3. Spätere Module

Preise und Angebote, Service, Lager, Schnittstellen, Berichte, Zeiterfassung und Ausgaben werden in geprüften Ausbaustufen ergänzt, anstatt alle Altsysteme in einer einzigen großen Einführung abzulösen.

Der genaue Umfang der ersten Produktivversion ist eine der Fragen, bei deren Beantwortung wir Unterstützung benötigen.

## Erste Einschätzung der Machbarkeit

Die Plattform erscheint technisch umsetzbar. Ungefähr 20 Benutzer erfordern keine außergewöhnlich große Infrastruktur.

Die wesentliche Komplexität wird voraussichtlich durch folgende Punkte entstehen:

- Abstimmung unternehmensweiter Abläufe und Berechtigungen
- Historisch korrekte Preise und Angebotsversionen
- Datenmigration und Erkennung von Dubletten
- Schnittstellen zu E-Mail, Kalender, Buchhaltung, Lohnabrechnung und Berichtssystemen
- Verantwortlichkeiten und Regeln für Service und Lager
- Anforderungen an Mitarbeiterdaten, Aufbewahrung, Steuern und Arbeitsrecht
- Tests, Einführung, Schulung, Support und sichere Ablösung bestehender Werkzeuge

KI und einzelne Benutzeroberflächen werden voraussichtlich nicht die hauptsächlichen Kostentreiber sein.

## Grobe Budgeterwartung

Uns ist bewusst, dass eine belastbare Kalkulation zunächst eine Anforderungs- und Planungsphase benötigt. Für die erste Orientierung erwarten wir:

- Eine vergütete Analyse- und Architekturphase
- Eine separate Kalkulation der ersten Produktivversion
- Eine schrittweise Kalkulation und Freigabe späterer Module
- Eine getrennte Darstellung von Entwicklungskosten, Infrastruktur, externen Lizenzen, Migration sowie laufender Wartung und Betreuung

Eine vollständige Plattform mit allen oben genannten Bereichen ist voraussichtlich ein umfangreiches, mehrstufiges Softwareprojekt und keine kleine CRM-Einführung. Wir wünschen ausdrücklich eine kritische Bewertung des Umfangs und realistische Größenordnungen.

## Fragen an den Entwickler

1. Sind die Gesamtplattform und die Ausrichtung auf private beziehungsweise lokale KI technisch realistisch?
2. Welche Architektur und welches Betriebsmodell würden Sie empfehlen und warum?
3. Welche Funktionen sollten in der ersten Produktivversion enthalten sein?
4. Welche Anforderungen müssen vor einer Kalkulation dieser Version noch geklärt werden?
5. Welche Infrastruktur, externen Dienste und internen IT-Verantwortlichkeiten sind Voraussetzung?
6. Welche Schnittstellen oder Compliance-Themen stellen die größten Risiken dar?
7. Welche Ergebnisse würde Ihre Analyse- und Architekturphase liefern, wie lange würde sie dauern und was würde sie kosten?
8. Welche groben Aufwands- und Kostenrahmen erwarten Sie für die erste Version und für die langfristige Gesamtplattform?
9. Welche Teamzusammensetzung, Mitarbeit unsererseits und Verfügbarkeit von Entscheidungsträgern wären erforderlich?
10. Wie würden Sie Datenmigration, Pilotbetrieb, Support und die schrittweise Ablösung bestehender Werkzeuge gestalten?

## Gewünschtes Ergebnis des Erstgesprächs

- Gemeinsames Verständnis der Vision und der vollständigen Neuentwicklung
- Erste Einschätzung der Machbarkeit
- Empfehlung für den nächsten Schritt und den Umfang der Analysephase
- Liste fehlender Entscheidungen, Systeme, Daten und beteiligter Personen
- Erste Richtung für die Infrastruktur
- Grobe Kosten- und Zeiteinschätzung mit klar benannten Annahmen
- Einigkeit darüber, welche Informationen für ein belastbares Angebot zur ersten Projektphase benötigt werden

Detaillierte Abläufe und Funktionsanforderungen sind separat in `BACKLOG.md` dokumentiert und können während der Analysephase geprüft werden, anstatt sie im Erstgespräch einzeln zu behandeln.
