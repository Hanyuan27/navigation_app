# CUNY IndoorNav

AI-powered indoor campus navigation for the CUNY AI Innovation Challenge
(theme: Student Community & Digital Access). The user picks their building
(device location or a tap: Fiterman Hall or the Main Building), types or
photographs the nearest room number (its letter gives the building, its
digits the floor), confirms it, enters a destination (e.g. F1201), and the
app computes a route with A* and shows it on a 3D model and 2D plans.

Design doc: `docs/CUNY_IndoorNav.md`. Read it before making architectural
decisions. `README.md` covers setup, OpenAI configuration and the API.

## Core principles (from the design doc; do not break these)

- **The LLM never computes routes.** Routes come only from the deterministic
  A* in `backend/app/navigation/astar.py`, reached through
  `navigation/planner.py` by both the REST API and the agent tools. The agent
  (OpenAI) only decides which tools to call with which
  arguments. Every route it returns is validated again (`_finish` in
  `agent/__init__.py`), and the API validates every route too.
- **One coordinate source.** The navigation graph, the 3D model and the 2D
  plans all come from the floor JSON in `data/floors/` (the frontend gets it
  from `GET /api/building`). Never hard-code geometry in the frontend.
- **No GPS or Google Maps** for indoor positioning. The indoor position comes
  only from the nearest room number (typed, or read from a door-sign photo),
  and the user always confirms it: `locate()` returns candidates, never a
  silent answer. Device location only suggests the building, in the browser
  (`frontend/src/lib/campus.ts`); the coordinates never reach the server.
- **Accessibility is first-class.** Every edge carries `accessible`. The
  step-free route mode never uses stairs: A* skips non-accessible edges and
  every stairs edge, and `navigation/validation.py` checks again.
- **No offline agent.** The assistant and door-sign photos need OpenAI;
  without `OPENAI_API_KEY` they are off (the API answers 503) and the UI says
  so. Typed room numbers, routing and both map views never need OpenAI and
  must keep working without it.
- Hackathon scope: 2 mapped floors (Fiterman Hall 11-12), 20 rooms, working end
  to end; the Main Building is recognized (room prefixes N/S) but not mapped. The floor data is
  FICTIONAL (not the real BMCC layout); keep saying so in the UI and docs
  until real plans are digitized.

## Layout

```
backend/app/
  main.py          FastAPI routes; serves frontend/dist at /
  schemas.py       API models (keep frontend/src/types.ts in sync)
  config.py        NAV_* settings, minimal backend/.env loader
  llm.py           shared OpenAI client: Responses API, sanitized errors
  campus.py        data/campus.json loader (buildings, room prefixes, footprints)
  navigation/      graph.py (loader), astar.py, planner.py, directions.py,
                   validation.py (route checks), checks.py (floor data checks)
  localization/    signs.py (room number -> building, floor, map position;
                   landmarks; room search), vision.py (door-sign photo -> text
                   with OpenAI), scene.py (scene photos; unused by the UI)
  agent/           tools.py (find_room, locate_user, calculate_route,
                   validate_route), openai_agent.py (tool loop), reply.py
backend/tests/     pytest; fixtures/doc_demo is the design doc's demo floor
backend/scripts/validate_floors.py
frontend/src/
  App.tsx          app state and layout
  api/client.ts    API calls; types.ts mirrors backend/app/schemas.py
  components/      BuildingPicker (step 1), LocationPanel (step 2),
                   DestinationPanel (step 3), RoutePanel, AgentChat,
                   BuildingScene (3D), FloorPlan2D (SVG), Icon
  lib/             campus (building from device location), geometry, media
                   (photo resizing), speech, a11y, useMediaQuery
data/floors/       F_11.json, F_12.json (fictional Fiterman Hall floors)
data/campus.json   campus buildings: names, room prefixes, footprints
docs/              design doc
```

## Commands

Backend (from `backend/`):
- Install: `python -m venv .venv`, then `.venv\Scripts\activate` (Windows) and `pip install -r requirements.txt`
- Run API: `uvicorn app.main:app --reload --port 8000` (docs at `/docs`)
- Tests: `pytest` (never calls OpenAI: `tests/conftest.py` empties `OPENAI_API_KEY`)
- Check floor data: `python scripts/validate_floors.py` (exit code 1 on errors; also
  checks the floors against data/campus.json)

Frontend (from `frontend/`):
- Install: `npm install`
- Dev server: `npm run dev` (proxies `/api` to http://127.0.0.1:8000)
- Type-check + build: `npm run build` (output in `frontend/dist`, served by FastAPI)

`.claude/launch.json` has preview configs `indoornav-api` and `indoornav-web`.

## Floor data format

One JSON file per floor in `data/floors/`; all files are loaded before any
edge is added, so an edge may reference nodes in another floor's file.

- Floor: `building`, `building_name`, `floor`, `elevation` (meters; every
  node on the floor gets z = elevation), `note`, `outline` (`[[x, y], ...]`).
- Rooms: `id`, `name`, `type`, `x`, `y` (south-west corner), `width`
  (along x), `depth` (along y), `entrance` (node id).
- Areas (drawn only; stairs and elevators): `id`, `type`, `label`, `x`, `y`,
  `width`, `depth`, `door`.
- Nodes: `id`, `x`, `y`, `type` (`door`, `junction`, `stairs`, `elevator`),
  optional `label`, `room`.
- Edges (undirected): `from`, `to`, `accessible` (required); optional
  `distance` (defaults to the straight line; must never be shorter, or the
  A* heuristic breaks), `type` (`corridor` default, `stairs`, `elevator`),
  `blocked`, `wait_s`.
- Cross-floor links are `stairs` or `elevator` edges between nodes on
  different floors; stairs are always `accessible: false`. The shipped ones
  live in `F_12.json`.

A* cost is distance + `wait_s` x 1.2 m/s (walking speed), so it minimizes time.

Campus file `data/campus.json`: `buildings[]` with `id` (a floor's
`building` must match one), `name`, `address`, `room_prefixes` (single
letters, unique across buildings), `example_room`, `center` `[lat, lng]`,
and `outline` (`[[lat, lng], ...]`) or `radius_m`. Every room id must start
with a prefix of its building (`check_campus` in `navigation/checks.py`).

## Conventions

- TypeScript strict mode; Python type hints everywhere.
- Add or adjust a pytest case whenever navigation, localization or agent
  logic changes. Run `scripts/validate_floors.py` after editing floor data.
- Keep `frontend/src/types.ts` in sync with `backend/app/schemas.py`.
- Directions are deterministic text built in `directions.py`. They must never
  show raw node ids (`test_no_raw_node_ids_in_steps`): describe places by
  rooms, stairs, elevators, or "the corridor by ...".
- Every OpenAI call goes through `LLM.create` in `llm.py` (model from
  `NAV_OPENAI_MODEL`, error mapping). OpenAI failures raise `LLMUnavailable`,
  which the API turns into a 503 that points to typing the room number; they
  never break the non-AI steps.
- A server-side `OPENAI_API_KEY` enables OpenAI; leave it empty to make no
  cloud calls.
- Room numbers: letter = building (`room_prefixes`), digits without the last
  two = floor, optional suffix letter (F730A -> floor 7). `locate()` returns
  `building` and `floor` even when that floor is not mapped (status `unmapped`).

## 3D scene gotchas (BuildingScene.tsx)

- drei `<Html>` labels under React 19 throw "Attempted to synchronously
  unmount a root" / `removeChild` errors if they mount or unmount while the
  canvas renders. So: every `<Html>` portals into the single `.scene-labels`
  div, labels, floors and pins stay mounted and are hidden with the
  `scene-hidden` class or `visible={false}`, and `main.tsx` does not use
  `StrictMode`. Keep all three.
- Once shown, the canvas stays mounted; while the 2D view is active it runs
  with `frameloop="never"`.
- The scene is a lazy chunk. When checking the browser console, wait until
  the 3D view has actually loaded.

## Roadmap (design doc section 8)

1. Map digitization: real floor plans -> floor JSON, verified with
   `scripts/validate_floors.py` and on site. Replaces the fictional data.
2. Navigation: A*, cross-floor routes, step-free mode and closures done.
   Next: more floors, other buildings.
3. 3D view: extruded rooms and the route done. Next: real wall geometry.
4. AI agent + localization: building from device location, floor from typed
   or photographed room numbers (OpenAI vision), and the tool-calling agent
   done. Next: map the Main Building.
5. Testing: wrong door sign, wrong floor and step-free mode are covered by
   pytest. Next: field tests with students on real floors.
