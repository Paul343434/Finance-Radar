# Finance Radar

Deutschsprachige Web-App für Marktübersichten, Pump.fun- und PumpSwap-Analysen und Handelssimulationen. Die Simulation verwendet echte Kursdaten und virtuelles Kapital.

## Bauen

Installiere Node.js und führe im Projektordner diesen Befehl aus.

```sh
node scripts/build-radar.mjs
```

Der Befehl erstellt den Cloudflare Worker in `dist/server/index.js`. Die Oberfläche liegt in `public/` und die API in `worker/`.

## Auf Cloudflare betreiben

Kopiere `wrangler.example.jsonc` zu `wrangler.jsonc`. Erstelle eine eigene Cloudflare-D1-Datenbank und trage ihren Namen und ihre ID in die lokale Datei ein. Wende anschließend die SQL-Migrationen aus `drizzle/` über Wrangler an und veröffentliche den Worker. Konfiguriere Cloudflare Access für den Worker, da die App die dort bestätigte Identität für den Login verwendet. Die Admin-Adresse wird in Cloudflare als `RADAR_ADMIN_EMAIL` gesetzt.
