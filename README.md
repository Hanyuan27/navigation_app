# CUNY IndoorNav

AI-powered indoor campus navigation, built for the CUNY AI Innovation Challenge
(theme: Student Community & Digital Access).

Type a room number (for example `F1201`), confirm where you are (door sign, QR
sticker or a pick from the list), and get a step-by-step route drawn on a 3D
model and on 2D floor plans of the building. Routes come from a deterministic
A* search; the AI agent only decides which tools to call.

> **The floor data is FICTIONAL.** `data/floors/F_11.json` and `F_12.json`
> describe an invented two-floor layout ("Building F", floors 11 and 12,
> 20 rooms) so the app works end to end. They are not the real BMCC floor
> plans. Replace them once real plans are digitized (see [Floor data](#floor-data)).

Design doc: [docs/CUNY_IndoorNav.md](docs/CUNY_IndoorNav.md).

## Features

- **Where are you?** Type the number on the nearest door sign (with suggestions
  for misread signs and signs that are not on the map), scan a QR sticker, or
  pick from a list. With Claude configured, a photo of the sign works too. The
  user always confirms the position, because a door sign only says you are
  *near* that room.
- **Where to?** A room number, a name ("computer lab", "restroom": when several
  rooms match, the nearest one is chosen), or a quick-pick chip.
- **Route.** A* over the floor graph, turn-by-turn steps with landmarks and
  checkpoints ("You should pass F1106 on your left"), walking time including
  the elevator wait, and "Read aloud" through the browser's speech engine.
- **Step-free mode never uses stairs.** A* skips stairs and non-accessible
  passages, and the route validator checks every returned route again.
- **Closures.** Click a corridor on the 2D plan to close it. The route updates,
  or the app explains why no route is left.
- **3D and 2D views.** React Three Fiber model and SVG plans, both generated
  from the same floor JSON as the navigation graph.
- **Assistant.** Natural-language requests ("get me to the computer lab without
  stairs") are handled by a tool-calling agent on Claude, with an offline
  rule-based fallback. Voice input where the browser supports it.
- **QR stickers.** A printable sheet with a QR code for every room, stairs and
  elevator. Scanning one opens the app at that spot, ready to confirm.
- Keyboard and screen-reader friendly, honors reduced motion, works on phones.

## Quick start (Windows)

Tested with Python 3.12 and Node.js 24.

Backend, from `backend/`:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
pytest
uvicorn app.main:app --reload --port 8000
```

Frontend, from `frontend/` in a second terminal:

```powershell
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server forwards `/api` to port 8000.

To run everything from one server, build the frontend once (`npm run build` in
`frontend/`) and start uvicorn: FastAPI serves `frontend/dist` at
http://localhost:8000. Interactive API docs are at http://localhost:8000/docs.

## Claude (optional)

The app works fully without an API key: the assistant falls back to offline
rules and door-sign numbers can always be typed. With Claude configured:

- the assistant understands free-form requests. It runs a tool-calling loop on
  the Messages API (`backend/app/agent/claude_agent.py`) with four tools:
  `find_room`, `locate_user`, `calculate_route` and `validate_route`. The route
  the app draws is always the one `calculate_route` (A*) returned, validated
  again before it is shown;
- photos of door signs are read with Claude's vision
  (`backend/app/localization/vision.py`). Claude only reads the text; matching
  it to the map stays deterministic.

Setup: copy `backend/.env.example` to `backend/.env` and set
`ANTHROPIC_API_KEY`. Real environment variables take precedence over the file.

| Variable | Default | Meaning |
|---|---|---|
| `NAV_AGENT_MODE` | `auto` | `auto`: use Claude when credentials are found. `claude`: always try Claude. `offline`: never call Claude. |
| `NAV_CLAUDE_MODEL` | `claude-opus-5-5` | Model for the assistant and for reading sign photos. |
| `NAV_AGENT_EFFORT` | `low` | `low`, `medium`, `high`, `xhigh` or `max`. Low keeps the assistant fast; routes come from A* anyway. |
| `NAV_DATA_DIR` | `data/floors` | Folder with the floor JSON files. |
| `NAV_CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Browser origins allowed to call the API. |

**Credentials come from the environment, not only from `.env`.** The Anthropic
SDK also reads `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and `ant auth login`
profiles. If any of them is set for your user account, `auto` mode uses it
(and sends requests to `ANTHROPIC_BASE_URL` when that is set). Set
`NAV_AGENT_MODE=offline` to keep the app off the network. `GET /api/health` and
the assistant's badge show which mode is active. The tests always run offline.

Every Claude call uses the server-side refusal fallback (`fallbacks: "default"`):
if the model declines a request, the API re-runs it on a fallback model within
the same call.

The design doc suggests Gemini for reading signs. `vision.py` is the only place
that reads photos: to use another vision model, replace `read_door_sign()` and
keep its return type. Matching and confirmation stay the same.

## QR stickers

Open **Print QR stickers** on the QR code tab of step 1, "Where are you?". Each code holds a
URL such as `http://<host>:5173/?at=F1106`, which opens the app at that spot for
the user to confirm. The app also accepts the plain payload `CUNYNAV:F1106`.

The codes point at the address you opened the sheet from, and a phone cannot
reach `localhost`. Before printing, start the dev server with
`npm run dev -- --host` and open the app through your computer's network
address (or serve the built app from a real host).

## API

| Method | Path | Body or query | Returns |
|---|---|---|---|
| GET | `/api/health` | | Status, agent mode and model, floors, data-check counts |
| GET | `/api/building` | | Floors, rooms, nodes and edges (drives the 3D and 2D views) |
| GET | `/api/rooms` | | All rooms |
| GET | `/api/rooms/search` | `q` | Rooms matching a number or a name, best first |
| POST | `/api/route` | `start`, `goal`, `accessible`, `blocked_edges` | A* route with steps and validation; 404 with a reason when there is no route |
| POST | `/api/locate` | `text`, `floor_hint` | Candidate positions for a door sign, QR payload or landmark |
| POST | `/api/locate/image` | `image_base64`, `media_type`, `floor_hint` | Same, from a photo of a door sign (503 without Claude) |
| POST | `/api/agent` | `message`, `history`, `current_location`, `accessible`, `blocked_edges` | Assistant reply, route, tool trace |

`blocked_edges` is a list of `[from, to]` node pairs. Example:

```powershell
Invoke-RestMethod -Method Post http://localhost:8000/api/route -ContentType application/json -Body '{"start":"F1205","goal":"F1201","accessible":true}'
```

## Floor data

One JSON file per floor in `data/floors/`. The same files build the navigation
graph and the 3D and 2D views, so the route and the model always agree.

- **Floor:** `building`, `building_name`, `floor`, `elevation` (meters),
  `note`, `outline` (footprint polygon `[[x, y], ...]`).
- **Rooms:** `id`, `name`, `type`, `x`, `y` (south-west corner), `width`
  (along x), `depth` (along y), `entrance` (a node id).
- **Areas** (drawn, not destinations; stairs and elevators): `id`, `type`,
  `label`, `x`, `y`, `width`, `depth`, `door`.
- **Nodes:** `id`, `x`, `y`, `type` (`door`, `junction`, `stairs`,
  `elevator`), optional `label` and `room`. Every node's z is the floor's
  `elevation`.
- **Edges** (undirected): `from`, `to`, `accessible` (required), optional
  `distance` (defaults to the straight-line distance), `type` (`corridor`,
  `stairs` or `elevator`), `blocked`, `wait_s` (for example the elevator wait).

Cross-floor edges join stairs or elevator nodes on different floors and may
live in either floor's file. Stairs are always `"accessible": false`.

After editing, check the data from `backend/`:

```powershell
python scripts/validate_floors.py
```

It exits with code 1 on errors (parts of the building that cannot be reached,
distances shorter than the straight line, stairs marked accessible, floor links
that are not stairs or elevators, ...) and also lists warnings, such as a room
with no step-free route. The tests run the same checks on the shipped data.

## Tests

`pytest` in `backend/` covers:

- A* reproducing the results table in the design doc (`tests/fixtures/doc_demo`);
- the shipped building data, and step-free mode never using stairs for any pair of rooms;
- turn-by-turn directions;
- door-sign, QR and landmark matching;
- the agent: offline rules, and the Claude loop against a scripted fake client;
- the HTTP API.

`npm run build` in `frontend/` type-checks (TypeScript strict) and builds.

## Project layout

```
backend/
  app/
    main.py           FastAPI routes; serves frontend/dist at /
    schemas.py        API models (mirrored in frontend/src/types.ts)
    config.py         NAV_* settings and the backend/.env loader
    llm.py            shared Claude client (Messages API, refusal fallback)
    navigation/       graph loader, A*, planner, directions, validation, data checks
    localization/     door-sign / QR / landmark matching, sign photos
    agent/            the four tools, Claude tool loop, offline rules
  tests/
  scripts/validate_floors.py
frontend/
  src/
    App.tsx           app state and layout
    components/       3D scene, 2D plan, location, destination, route, assistant, QR sheet
    lib/              geometry, QR and photo helpers, speech, accessibility
data/floors/          floor JSON (fictional demo building)
docs/                 design doc
```
#   n a v i g a t i o n _ a p p  
 