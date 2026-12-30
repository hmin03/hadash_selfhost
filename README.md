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

You can add more displays from the admin page, including a **Smart display (ThinkSmart View)** for a Lenovo ThinkSmart View (see [Lenovo ThinkSmart View](#lenovo-thinksmart-view) below).

## Install

### 1. What you need first

- A Linux host with Docker Engine and the Docker Compose plugin. It can be the same host that runs Home Assistant.
- Home Assistant, reachable from that host. You also need a long-lived access token: in HA, open your **profile > Security > Long-lived access tokens > Create token**. Use an admin user's token, because the admin page reads HA's area, device and entity registries to fill its pickers.
- The HA integrations whose entities you want on the displays:
  - **Weather:** any weather integration (for example Met.no or NWS) for the forecast.
  - **Weather alerts:** the **NWS Alerts** custom integration from HACS, which provides the alerts sensor.
  - **Calendars:** the Google Calendar integration, with the shared family calendar added.
  - **Doorbell:** the Frigate integration, which provides the person sensor that opens the pop-up.
  - **Smart home alerts:** any entity you want to watch, such as a Roborock vacuum's error sensor.
  - **Music:** a **Music Assistant** server (2.7 or later), reached directly rather than through Home Assistant. Each tablet uses its own long-lived Music Assistant token.
- Optional services:
  - **Vikunja**, for the kids' tasks.
  - **Frigate with go2rtc**, for the doorbell camera. go2rtc's API is on port 1984, so publish that port in Frigate's compose file (`"1984:1984"`).
  - **Immich Kiosk**, for the Frame TV photos.
  - **Uptime Kuma** (1.21 or later), for alerts when a service or device it monitors goes down.
  - **A CARTO basemaps API key**, for the street map under the Frame TV rain radar. It is free for non-commercial use (up to 5M tiles a month): sign up at [carto.com/basemaps/apikey](https://carto.com/basemaps/apikey). Since September 2026 CARTO shows "API KEY REQUIRED" tiles without one.

### 2. Get the code and create the data folder

```sh
git clone https://github.com/hmin03/hadash_selfhost.git
cd hadash_selfhost
mkdir -p data
sudo chown 1000:1000 data   # the container runs as the "node" user (uid 1000)
```

`./data` holds `config.json`, which includes your tokens (mode 600). Keep it out of git and back it up.

### 3. Check docker-compose.yml

The defaults work for most setups:

- **Port:** the container listens on 8080. Change the left side of `"8080:8080"` to use another host port.
- **`TZ`:** set this to your time zone. It decides what "today" means for calendars and tasks.
- **`ADMIN_PASSWORD`:** optional. Without it, the admin page asks you to choose a password on your first visit.
- **`LOG_LEVEL`:** optional starting log level (`trace`, `debug`, `info`, `warn`, `error` or `fatal`; default `info`). Once you pick a level on the admin page's Logging tab, that choice wins and is kept in `data/logging.json`.
- **`SECURE_COOKIES: "true"`:** set this only if you serve the site over HTTPS behind a reverse proxy.
- **`TRUST_PROXY`:** set this only behind a reverse proxy, to the proxy's IP address (see [Behind a reverse proxy](#behind-a-reverse-proxy-optional)).
- **Reaching HA from the container:** if HA runs with `network_mode: host`, use the host's LAN IP in the admin page (for example `http://192.168.1.10:8123`). Don't use `localhost`, because inside the container that means the container itself. To use a name instead, add this under the `hadash` service and use `http://host.docker.internal:8123`:

  ```yaml
  extra_hosts:
    - "host.docker.internal:host-gateway"
  ```

### 4. Build and start

```sh
docker compose up -d --build
docker compose ps        # should show "healthy" after about 10 seconds
docker compose logs -f   # optional: watch the logs
```

The admin page's **Logging** tab shows the same logs live, with a level picker, filters, pause and download. It keeps the last 2,000 lines in memory.

Logs are also saved to files in `data/logs/`, one per day (`hadash-2026-12-19.log`), with a new part (`.1.log`, `.2.log`) when a file reaches its size limit. On the Logging tab you can turn this off, choose how many days to keep (default 14), the size per file (10 MB) and the most to keep in all (200 MB), and download any file.

### 5. Configure it in the admin page

Open `http://<host>:8080/admin`.

1. Choose an admin password, unless you set `ADMIN_PASSWORD`.
2. Under **Connections**, add each service and press **Test connection** after each one:
   - **Home Assistant:** URL (for example `http://192.168.1.10:8123`) and the long-lived token.
   - **Vikunja:** its URL. The API tokens go on each display (next step).
   - **go2rtc:** Frigate's go2rtc URL, for example `http://192.168.1.10:1984`.
   - **Immich Kiosk:** the full kiosk URL the Frame TV should show, including any query options you use.
   - **Uptime Kuma:** its URL, for example `http://192.168.1.10:3001`, and an API key (see [Uptime Kuma alerts](#uptime-kuma-alerts)).
   - **Music Assistant:** its URL, for example `http://192.168.1.10:8095`. The tokens go on each display (next step).
   - **Drive times:** Waze or Google Maps (see [Drive times to events](#drive-times-to-events)).
   - **CARTO basemaps:** your CARTO API key. Like the tokens, it stays on the server and shows as "Saved" once stored.
3. Under **Displays**, set each display's dashboard title (blank keeps the theme's default), HA area, room-control entities, calendars and how far ahead they look, weather and weather alerts entities (and whether to show the hourly forecast, on by default), Vikunja projects and task look-ahead by due date, doorbell settings and theme schedule.
   - **Multi-day events:** an event longer than a day shows once at the top of the calendar panel with its dates, such as "Dec 30 – Jan 3". All-day entries with the same title on back-to-back days are joined the same way.
   - **Event filters:** under **Calendars**, each ticked calendar has its own **Show only events matching** and **Hide events matching** lists, one pattern per line. A plain word or phrase matches anywhere in an event's title; `/pattern/` is a regular expression, for example `/^(swim|piano) lesson/`. Both ignore case. With any show-only patterns, only matching events from that calendar appear, and a hide pattern always wins. An event hidden on one calendar still shows if another ticked calendar has it.
   - **Drive times:** under **Calendars**, tick a calendar to show the drive to its events (see [Drive times to events](#drive-times-to-events)).
   - **Tasks:** on a kid display, paste the tablet's own Vikunja API token (permissions below) under **Tasks (Vikunja)** and press **Test connection**. The projects that token can see then appear under **Task lists**; tick as many as you like, and their tasks show together on the dashboard. Upgrading from a single shared token? It's copied onto each display that already had a task list, so nothing stops working; replace it there with a token per tablet when you're ready.
   - **Media players:** paste the tablet's own Music Assistant token under **Music Assistant** and press **Test connection**. Music Assistant's players then appear under **Room controls** to add like any other control. (Home Assistant `media_player` entities are no longer offered there; one that's already on a display keeps working with basic playback controls.) Tapping a player opens cover art, playback, volume, shuffle and repeat, plus the queue, your playlists, albums, artists and radio stations (with a favorites filter), and search across your library and music services. Tap an item to play it now, or **+** to add it to the end of the queue. While a player is playing (or paused mid-track), its button grows into a mini player with cover art, the track and artist, a progress bar and previous / play-pause / next; the other buttons shrink to make room, and tapping the art or title opens the full player.
   - **Names and attributes:** each control under **Room controls** has two optional boxes. The first renames it on this dashboard. The second picks a Home Assistant attribute to show in place of its usual value, for example `current_humidity` on a thermostat or `battery_level` on a vacuum; the suggestions list what that entity has, `state` shows its plain state, and `last_changed` shows how long ago that state last changed, such as "5 min ago". Common units (%, °, K) are added, and an unavailable entity still says "Offline". Music Assistant players only have the name box.
   - **Lights:** tapping a light's button turns it on or off. Press and hold it (or right-click with a mouse) for a sheet with more controls, showing only what that light supports: brightness, warmth (colour temperature) with Warm / Neutral / Daylight presets, a colour wheel with quick colours, pure white for RGBW lights with a white channel, and the light's effects.
4. Under **Alerts**, add smart home alert rules, for example "Roborock error is not `none`", and tick which displays show each one. Each rule can play a sound (chime, ding-dong, bell, marimba, beep, triple beep, sonar, two-tone alarm, siren or klaxon) with its own volume, once or repeating until someone taps **Silence** on the display. Setting a rule to **Critical** turns on the alarm sound, repeating every 30 seconds, unless you already picked a sound. **Preview** plays the sound in your browser. The sounds are generated in the browser, so there are no audio files.
   - **Uptime Kuma:** press **+ Add Uptime Kuma alert** to show an alert while a monitor is down, with the same severity, sound and display choices. See [Uptime Kuma alerts](#uptime-kuma-alerts).
5. Press **Save**. Displays pick up the changes within a minute, without a reload.

### 6. Set up the tablets

Install a kiosk browser on each Samsung tablet. Fully Kiosk Browser is a common choice. Set it up like this:

- **Start URL:** that display's URL, for example `http://<host>:8080/d/kidS`. The URL for each display is in the table above.
- **Keep the screen on:** turn this on, and set the browser to start when the tablet boots.
- **Alert sounds:** browsers block sound until someone touches the page. In Fully Kiosk, turn on **Autoplay Audio** under Web Content Settings so alert sounds work right after a reboot. Otherwise the display shows "Tap the screen to turn on alert sounds" until the first tap.

To try a display from any browser first, open its URL. Add `?doorbell=test` to preview the doorbell pop-up.

### 7. Set up the Frame TV (Raspberry Pi 5 with TouchKio)

On the Pi, as a normal user (not root):

```sh
bash <(wget -qO- https://raw.githubusercontent.com/leukipp/touchkio/main/install.sh)
```

When setup asks for the web URL, enter `http://<host>:8080/d/frame`. To change it later, run `touchkio --setup` again, or edit `web_url` in `~/.config/touchkio/Arguments.json`. The TV has no touchscreen, so you can add `--app-disable=web_touch`. The Pi's browser also needs internet access for the radar map (details below).

### Lenovo ThinkSmart View

The **Smart display (ThinkSmart View)** type uses the same Material theme as the parent tablets, with its light/dark and gradient settings, laid out in one column for the ThinkSmart View's 8" 800×1280 portrait screen. It shows only weather, room controls and alerts, and pops up the doorbell camera when a person is detected. There's no calendar, tasks or music.

1. On the admin page, under **Displays**, press **+ Add display**, give it an id such as `kitchen`, and set **Type** to **Smart display (ThinkSmart View)**. The theme switches to `material`; pick a **Gradient** as for the parent tablets.
2. Pick the weather and weather alerts entities, the room controls, and the alert rules that should show on it (under **Alerts**). Smart home alerts and NWS weather alerts both show as banners across the top.
3. Under **Doorbell camera**, the pop-up is on by default for this type: pick the go2rtc stream and Frigate's person sensor, as for the parent tablets.
4. On the device, run Fully Kiosk Browser (or another kiosk browser) with the start URL `http://<host>:8080/d/<id>`, as in step 6 above. Keep Android System WebView up to date, since the kiosk browser draws the page with it.

### Updating

```sh
cd hadash_selfhost
git pull
docker compose up -d --build
```

Your settings in `./data` are kept. Reload each tablet afterwards so it gets the new version.

### Behind a reverse proxy (optional)

Proxy everything to port 8080, and make sure WebSocket upgrades are passed through, because `/api/ha/ws` and `/api/go2rtc/ws` need them. If the site is served over HTTPS, set `SECURE_COOKIES: "true"`. Don't expose the admin page to the internet.

Five wrong passwords lock admin logins from that address for a minute. Behind a proxy, every visitor appears to come from the proxy's address, so one person's wrong passwords lock everyone out. To tell visitors apart, set `TRUST_PROXY` to the proxy's IP address as HADash sees it, for example `TRUST_PROXY: "172.18.0.5"`, or to a range such as `"172.18.0.0/16"`. Separate several with commas. HADash then believes the `X-Forwarded-For` header on requests from those addresses only, so your proxy must send it. To find the address, open HADash through the proxy without `TRUST_PROXY` set and look for `remoteAddress` in the logs. HADash won't start if the value isn't an address or range.

Keep the range as small as you can: any device inside it can fake its address and get around the lockout.

### Vikunja API token

Each kid display has its own token. In Vikunja, go to **Settings > API Tokens**, create a token for each tablet, and tick only these permissions:

| Group | Permissions | Used for |
| --- | --- | --- |
| projects | `read_all` | Listing projects in the admin page, and **Test connection** |
| projects_views | `read_all` | Finding each project's list view |
| tasks | `read_all` | Loading open tasks (filtered by the display's due-date look-ahead) and the ones finished today, with their notes and labels for the details panel |
| tasks | `read_one`, `update` | Ticking a task done or undone from its details on a tablet |

Nothing else is needed. The server only ever reads or updates tasks in the projects chosen for each display. If a Vikunja upgrade renames a permission and you get a 401 or 403, compare the list above with the checkboxes on the API token page. Set the token to expire far in the future, or remember to replace it on that display's page under **Displays** when it expires. Tokens from separate Vikunja users let each child see only their own projects.

### Uptime Kuma alerts

1. In Uptime Kuma, go to **Settings > API Keys** and add a key. From the first key on, Uptime Kuma's `/metrics` page accepts only API keys, so update anything that reads it with your login, such as Prometheus.
2. On Uptime Kuma 3 (in beta as of December 2026), also turn on **Prometheus API** under **Settings > General**.
3. On the HADash admin page, add the URL and key under **Connections** and press **Test connection**.
4. Under **Alerts**, press **+ Add Uptime Kuma alert**. Choose any monitor or only some, and tick the displays that should show it.

Each monitor that is down gets its own banner, such as "NAS is down", which clears when Uptime Kuma sees it up again. If more than three are down under one rule, the rest share a banner. Pending, paused and maintenance monitors don't alert, so use a monitor's **Retries** in Uptime Kuma to ignore short blips. "Any monitor" skips monitor groups, because a group is down whenever something in it is; you can still pick a group by name.

HADash checks about every 20 seconds while a display is open. If Uptime Kuma doesn't answer for 90 seconds, the displays say so (you can turn this off per rule) and keep the last known alerts. The key stays on the server.

### Drive times to events

An event with a location can show how long the drive there takes, such as "25 min drive", in its block on the calendar. Turn it on for each calendar on each display, under **Displays > Calendars > Drive times**. Choose who works it out under **Connections > Drive times**:

- **Waze** (the default) needs no key. Add the **Waze Travel Time** integration in Home Assistant, then pick your region.
- **Google Maps** needs an API key from the [Google Cloud console](https://console.cloud.google.com/), in a project with billing and the **Routes API** turned on. Limit the key to that API. Google includes 5,000 traffic-aware lookups a month free (as of December 2026); past that they cost money, so set a quota in the console if you want a hard stop.

Enter an address and press **Test drive time** to check it.

Nothing is looked up until 2 hours before an event. From then until it starts, the drive is refreshed about every 10 minutes, for leaving at that moment in current traffic. That is at most about 12 lookups per event, shared by all displays. The drive starts at the home location set in Home Assistant.

The text is colored by traffic on the route: green for light, amber for moderate (at least 15% longer than usual for that route) and red for heavy (at least 40% longer). A delay under 3 minutes stays green. When there is nothing to compare with, the text keeps the theme's color. Tap the event to see the level in words.

All-day events and video call links are skipped. A result over 4 hours is hidden, because it usually means a short location such as "Gym" matched a place in another city; use a full address in the event. Only the locations of events on ticked calendars are sent to Waze or Google.

### Doorbell, Frame TV and backups

Doorbell: enable it per display under **Displays**, pick Frigate's person sensor and the go2rtc stream. Open `/d/<id>?doorbell=test` to preview the pop-up. Stream format defaults to MJPEG, which passes go2rtc's `/api/stream.mjpeg` straight through so the display never decodes video; pick MSE for H.264/H.265 streams. Either way, if the live view fails it falls back to a snapshot each second and retries a minute later.

Kid themes: `cats` (cartoon cats, the default for kidS), `rpg` (pixel-art RPG) and `beetle`. An existing install keeps whatever theme a display already has, so switch kidS to `cats` under **Displays** to try it.

New tasks: when a task joins a kid theme's list, a full-screen animation announces it: a cat in a delivery box, a treasure chest of quests, or the beetle of the day flying in. It stays, even through a reload, until someone taps the button. Repeating tasks and tasks that come into the due-date look-ahead count as new when they appear. What has been confirmed is remembered by each tablet's browser, and the first load after installing announces nothing. Open `/d/<id>?newtasks=test` to preview it with the first few open tasks.

Frame TV: set the display's theme to `frame` and add the Immich Kiosk URL under **Connections**. The radar uses RainViewer's free API (personal use only) and CARTO base map tiles. The TV's browser needs internet access to `api.rainviewer.com` and `tilecache.rainviewer.com`. The base map tiles go through the HADash server, which adds your CARTO API key, so the server needs internet access to `basemaps.cartocdn.com` and keeps recent tiles in memory. The map centres on the home location set in HA.

Backups: settings live in `./data/config.json` (mode 600). Back up that folder.

## How the HA proxy protects your token

`/api/ha/ws?display=<id>` opens a WebSocket to HA and does the auth handshake with the stored token. After that it relays traffic in both directions, and it filters what the dashboard sends:

- Reads are allowed (states, entity subscriptions, config, templates, forecasts).
- `call_service` is only allowed on entities configured for that display: its room controls, calendars, weather, doorbell sensor and alert entities. Targeting areas, devices or `all` is refused. A thermostat `climate.<name>` also brings `select.<name>_current_mode` and `button.<name>_clear_hold`, which an ecobee added through HomeKit Device uses for its comfort setting and to resume its schedule. A cover marked as a garage door also brings its ratgdo's `light.<device>_light` and `lock.<device>_lock_remotes` (for `cover.<device>_door`).
- Anything else is refused, including registry and config edits and `execute_script`.

Music Assistant players don't go through this proxy. The server talks to Music Assistant's own WebSocket API, with one connection per display signed in with that display's token. `/api/displays/<id>/media/players` streams the live state of the display's players (server-sent events). `/media/{library,search,queue}?entity=ma:<player id>` read Music Assistant, and `POST /media/command` sends playback, volume and play commands. All of them only accept players configured for that display. Library and search images go through `/api/media/image/<key>`, which only fetches images Music Assistant returned, so tablets never need to reach Music Assistant themselves and the tokens stay on the server.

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

- `server/` is the Fastify server: config store, admin auth, HA proxy, and Vikunja, go2rtc and Uptime Kuma clients.
- `web/` is the Preact frontend: landing page, admin page, and display pages.
- `shared/` holds the config types and the alert rule engine, used by both the server and the frontend.
- `tests/` has the Vitest tests, including a fake HA WebSocket server.

## Roadmap

1. ~~Foundation and admin page~~
2. ~~kidS reference dashboard (RPG theme): weather and alerts, calendar, Vikunja tasks, room controls~~
3. ~~kidL (beetle theme), then ParentS and ParentH (Material 3 with sun-based light and dark, Frigate doorbell pop-up)~~
4. ~~Frame TV: Immich Kiosk background with weather, radar, calendar and alert overlays~~
