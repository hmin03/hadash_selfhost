# HADash Self-Host

Custom Home Assistant dashboards for wall tablets and a Frame TV. They're served from one Docker container that runs next to Home Assistant.

The dashboards are standalone web pages. They don't use HA's Lovelace dashboards. Each one talks to HA over its WebSocket API through this container, so **HA and Vikunja tokens stay on the server** and never reach a tablet's browser.

## Displays

| Display | Device | URL |
|---|---|---|
| kidS | Samsung S6 Lite | `/d/kidS` |
| kidL | Samsung S6 Lite | `/d/kidL` |
| ParentS | Samsung S9 FE | `/d/parentS` |
| ParentH | Samsung S9 FE | `/d/parentH` |
| Frame TV | Raspberry Pi 5 + TouchKio | `/d/frame` |

You can add more displays from the admin page.

## Run it

```sh
docker compose up -d --build
```

Then open `http://<host>:8080/admin`:

1. Choose an admin password on the first visit, or set `ADMIN_PASSWORD` in `docker-compose.yml`.
2. Under **Connections**, add your Home Assistant URL and a long-lived access token, then press **Test connection**. Add Vikunja, go2rtc and Immich Kiosk the same way.
3. Under **Displays**, choose each display's HA area, room-control entities, calendars, weather entities, Vikunja project and doorbell settings.
4. Under **Alerts**, add smart home alert rules and tick which displays show each one.
5. Point each tablet's kiosk browser at its `/d/<id>` URL.

### Vikunja API token

In Vikunja, go to **Settings > API Tokens**, create a token, and tick only these permissions:

| Group | Permissions | Used for |
| --- | --- | --- |
| projects | `read_all` | Listing projects in the admin page, and **Test connection** |
| projects_views | `read_all` | Finding each project's list view |
| tasks | `read_all` | Loading today's open tasks and the ones finished today |
| tasks | `read_one`, `update` | Ticking a task done or undone from a tablet |

Nothing else is needed. The server only ever reads or updates tasks in the project chosen for each display. If a Vikunja upgrade renames a permission and you get a 401 or 403, compare the list above with the checkboxes on the API token page. Set the token to expire far in the future, or remember to replace it in **Connections** when it expires.

### Doorbell, Frame TV and backups

Doorbell: enable it per display under **Displays**, pick Frigate's person sensor and the go2rtc stream. Open `/d/<id>?doorbell=test` to preview the pop-up. Stream format defaults to MJPEG, which passes go2rtc's `/api/stream.mjpeg` straight through so the display never decodes video; pick MSE for H.264/H.265 streams. Either way, if the live view fails it falls back to a snapshot each second and retries a minute later.

Frame TV: set the display's theme to `frame` and add the Immich Kiosk URL under **Connections**. The radar uses RainViewer's free API (personal use only) and CARTO base map tiles, so the TV's browser needs internet access to `api.rainviewer.com`, `tilecache.rainviewer.com` and `basemaps.cartocdn.com`. The map centres on the home location set in HA.

Settings live in `./data/config.json` (mode 600). Back up that folder.

## How the HA proxy protects your token

`/api/ha/ws?display=<id>` opens a WebSocket to HA and does the auth handshake with the stored token. After that it relays traffic in both directions, and it filters what the dashboard sends:

- Reads are allowed (states, entity subscriptions, config, templates, forecasts).
- `call_service` is only allowed on entities configured for that display: its room controls, calendars, weather, doorbell sensor and alert entities. Targeting areas, devices or `all` is refused.
- Anything else is refused, including registry and config edits and `execute_script`.

Admin API writes need a session cookie (`HttpOnly`, `SameSite=Strict`), and requests from another site are refused. Five wrong passwords lock logins from that address for a minute.

## Develop

```sh
npm install
npm run dev:server   # API on :8080 (data in ./data)
npm run dev:web      # Vite on :5173, proxies /api to :8080
npm test             # unit tests + integration tests against a fake HA
npm run typecheck
```

Layout:

- `server/` is the Fastify server: config store, admin auth, HA proxy, and Vikunja and go2rtc clients.
- `web/` is the Preact frontend: landing page, admin page, and display pages.
- `shared/` holds the config types and the alert rule engine, used by both the server and the frontend.
- `tests/` has the Vitest tests, including a fake HA WebSocket server.

## Roadmap

1. ~~Foundation and admin page~~
2. ~~kidS reference dashboard (RPG theme): weather and alerts, calendar, Vikunja tasks, room controls~~
3. ~~kidL (beetle theme), then ParentS and ParentH (Material 3 with sun-based light and dark, Frigate doorbell pop-up)~~
4. ~~Frame TV: Immich Kiosk background with weather, radar, calendar and alert overlays~~
