# CUNY IndoorNav

AI-powered indoor campus navigation for the CUNY AI Innovation Challenge
(theme: Student Community & Digital Access). A user enters a room number
(e.g. F1201), confirms where they are (door sign / QR / pick from a list),
and the app computes a route with A* and shows it on a 3D model and 2D plans.

Design doc: `docs/CUNY_IndoorNav.md`. Read it before making architectural
decisions. `README.md` covers setup, Claude configuration and the API.

## Core principles (from the design doc; do not break these)

- **The LLM never computes routes.** Routes come only from the deterministic
  A* in `backend/app/navigation/astar.py`, reached through
  `navigation/planner.py` by both the REST API and the agent tools. The agent
  (Claude or the offline rules) only decides which tools to call with which
  arguments. Every route it returns is validated again (`_finish` in
  `agent/__init__.py`), and the API validates every route too.
- **One coordinate source.** The navigation graph, the 3D model and the 2D
  plans all come from the floor JSON in `data/floors/` (the frontend gets it
  from `GET /api/building`). Never hard-code geometry in the frontend.
- **No GPS or Google Maps** for indoor positioning. Location comes from
  door-sign text or photos, QR codes, or a manual pick, and the user always
  confirms it: `locate()` returns candidates, never a silent answer.
- **Accessibility is first-class.** Every edge carries `accessible`. The
  step-free route mode never uses stairs: A* skips non-accessible edges and
  every stairs edge, and `navigation/validation.py` checks again.
- **Claude is optional.** Without credentials the app must still work end to
  end (offline agent rules, typed door-sign numbers). Any new Claude feature
  needs an offline path.
- Hackathon scope: 2 floors, 20 rooms, working end to end. The floor data is
  FICTIONAL (not the real BMCC layout); keep saying so in the UI and docs
  until real plans are digitized.

## Layout

```
backend/app/
  main.py          FastAPI routes; serves frontend/dist at /
  schemas.py       API models (keep frontend/src/types.ts in sync)
  config.py        NAV_* settings, minimal backend/.env loader
  llm.py           shared Claude client: Messages API, refusal fallback, error mapping
  navigation/      graph.py (loader), astar.py, planner.py, directions.py,
                   validation.py (route checks), checks.py (floor data checks)
  localization/    signs.py (door sign / QR / landmark matching, room search),
                   vision.py (door-sign photo -> text with Claude)
  agent/           tools.py (find_room, locate_user, calculate_route,
                   validate_route), claude_agent.py (tool loop),
                   offline_agent.py (rules), reply.py
backend/tests/     pytest; fixtures/doc_demo is the design doc's demo floor
backend/scripts/validate_floors.py
frontend/src/
  App.tsx          app state, layout, ?at= deep links from QR stickers
  api/client.ts    API calls; types.ts mirrors backend/app/schemas.py
  components/      BuildingScene (3D), FloorPlan2D (SVG), LocationPanel,
                   DestinationPanel, RoutePanel, AgentChat, QrSheet
  lib/             geometry, media (QR decode, photo resize), speech, a11y,
                   useMediaQuery
data/floors/       F_11.json, F_12.json (fictional demo building)
docs/              design doc
```

## Commands

Backend (from `backend/`):
- Install: `python -m venv .venv`, then `.venv\Scripts\activate` (Windows) and `pip install -r requirements.txt`
- Run API: `uvicorn app.main:app --reload --port 8000` (docs at `/docs`)
- Tests: `pytest` (always offline: `tests/conftest.py` sets `NAV_AGENT_MODE=offline`)
- Check floor data: `python scripts/validate_floors.py` (exit code 1 on errors)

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

## Conventions

- TypeScript strict mode; Python type hints everywhere.
- Add or adjust a pytest case whenever navigation, localization or agent
  logic changes. Run `scripts/validate_floors.py` after editing floor data.
- Keep `frontend/src/types.ts` in sync with `backend/app/schemas.py`.
- Directions are deterministic text built in `directions.py`. They must never
  show raw node ids (`test_no_raw_node_ids_in_steps`): describe places by
  rooms, stairs, elevators, or "the corridor by ...".
- Every Claude call goes through `LLM.create` in `llm.py` (model from
  `NAV_CLAUDE_MODEL`, refusal fallback, error mapping). Claude failures fall
  back to the offline path; they never break a request.
- In `auto` mode the Anthropic SDK uses whatever credentials it finds in the
  environment (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
  `ANTHROPIC_BASE_URL`, profiles), not only `backend/.env`. Use
  `NAV_AGENT_MODE=offline` when a run must not call Claude.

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
4. AI agent + localization: typed signs, sign photos (Claude vision), QR
   stickers and the tool-calling agent done.
5. Testing: wrong door sign, wrong floor and step-free mode are covered by
   pytest. Next: field tests with students on real floors.
