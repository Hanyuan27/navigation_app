# CUNY IndoorNav

AI-powered indoor campus navigation for the CUNY AI Innovation Challenge
(theme: Student Community & Digital Access). The user picks their building
(device location or a tap: Fiterman Hall or the Main Building), types or
photographs the nearest room number (its letter gives the building, its
digits the floor), confirms it, enters a destination (e.g. F1304 or "restroom"), and the
app computes a route with A* and shows it on a 3D model and 2D plans.
Students can also save their class schedule (typed, or read from a photo):
its classrooms are highlighted on the maps and the next class gets one-tap
directions. Scanning a course syllabus (a photo; on the web also a PDF) adds
the professors: their offices are marked on the maps with their office hours,
and the next office hours get directions too. A React Native phone app (`mobile/`, runs in Expo Go) uses the
same backend.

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
  plans all come from the floor JSON in `data/floors/` (the web frontend and
  the phone app get it from `GET /api/building`). Never hard-code geometry in
  either.
- **No GPS or Google Maps** for indoor positioning. The indoor position comes
  only from the nearest room number (typed, or read from a door-sign photo),
  and the user always confirms it: `locate()` returns candidates, never a
  silent answer. Device location only suggests the building, on the device
  (`frontend/src/lib/campus.ts`, `mobile/src/lib/campus.ts`); the
  coordinates never reach the server.
- **Accessibility is first-class.** Every edge carries `accessible`. The
  step-free route mode never uses stairs: A* skips non-accessible edges and
  every stairs edge, and `navigation/validation.py` checks again.
- **No offline agent.** The assistant, door-sign photos, schedule photos and
  syllabi need OpenAI; without `OPENAI_API_KEY` they are off (the API answers
  503) and the UI says so. Typed room numbers, classes and professors added by
  hand, routing and both map views never need OpenAI and must keep working
  without it.
- **The schedule stays on the device.** Classes and professors are saved in
  the web app's localStorage (`indoornav.classes.v1`,
  `indoornav.professors.v1`) or the phone's AsyncStorage. The server only
  checks rooms (`POST /api/schedule/rooms`) and reads schedule photos and
  syllabi (`POST /api/schedule/image`, `POST /api/syllabus/image`), and stores
  nothing. Rooms and offices read from a photo are checked like typed ones
  (`check_room` in `app/schedule.py`), and the user reviews every class and
  professor before it is saved. A class or professor is saved only with a
  checked room: on the map, on a floor not mapped yet, or none. A syllabus
  gives office hours only, never class times; only syllabi accept PDFs.
- Fiterman Hall includes the floor 1 elevator core and floors 4–6, 13 and 14.
  Floors 5 and 6 copy floor 4 with renumbered rooms. Main Building covers
  floors 4–6. The plans use an estimated scale. Keep the approximation
  visible until layouts and vertical connections are checked on site.
- Each building is a separate map: a route never leaves its building
  (`plan_route` raises `no_route` and says to go to the other building), and
  the map shows one building at a time. Picking another building in step 1
  drops the old one's location, destination, closures and selected room
  (`chooseCampus` in App.tsx). A room number from the other building also
  switches the building but keeps the destination, so the route panel can
  say to go there. The old fictional two-floor building (F_11/F_12) lives in
  `backend/tests/fixtures/demo_floors`; most tests run on it, and
  `test_traced_floors.py` covers data/floors and its floor links.

## Layout

```
backend/app/
  main.py          FastAPI routes; serves frontend/dist at /
  schemas.py       API models (keep frontend/src/types.ts in sync)
  config.py        NAV_* settings, minimal backend/.env loader
  llm.py           shared OpenAI client: Responses API, sanitized errors
  campus.py        data/campus.json loader (buildings, room prefixes, footprints)
  schedule.py      class schedules: room checks, schedule photos (OpenAI); stores nothing
  syllabus.py      syllabus photo or PDF -> professors, offices (check_room), office hours (OpenAI)
  navigation/      graph.py (loader), astar.py, planner.py, directions.py,
                   validation.py (route checks), checks.py (floor data checks)
  localization/    signs.py (room number -> building, floor, map position;
                   landmarks; room search), vision.py (door-sign photo -> text
                   with OpenAI), scene.py (scene photos; unused by the UI)
  agent/           tools.py (find_room, locate_user, calculate_route,
                   validate_route), openai_agent.py (tool loop), reply.py
backend/tests/     pytest; conftest points NAV_DATA_DIR at fixtures/demo_floors
                   (fictional 2-floor building); fixtures/doc_demo is the design
                   doc's demo floor; test_traced_floors.py covers data/floors
backend/scripts/validate_floors.py
frontend/src/
  App.tsx          app state and layout
  api/client.ts    API calls; types.ts mirrors backend/app/schemas.py
  components/      BuildingPicker (step 1), LocationPanel (step 2),
                   DestinationPanel (step 3), RoutePanel, AgentChat,
                   BuildingScene (3D), FloorPlan2D (SVG, pan/zoom; in a list
                   of floors only Ctrl/⌘ + wheel zooms), SchedulePanel (My
                   classes: form, photo review, next class), ProfessorsPanel
                   (professors: form, syllabus review, next office hours), Icon
  lib/             campus (building from device location), geometry (outlines,
                   label points, walls, room names), schedule (classes, next
                   class, highlighted rooms), professors (offices, office hours,
                   marked rooms), media (photo resizing, PDFs), speech, a11y,
                   useMediaQuery
mobile/            Expo Go phone app (Expo SDK 58, React Native, expo-router)
  src/app/         screens: (tabs)/ index (Home), map, schedule (classes and
                   professors), assistant, profile; locate, confirm,
                   destination, navigate, class-edit, schedule-import,
                   professor-edit, syllabus-import (photos only)
  src/state/       AppState.tsx: one shared state, the rules of App.tsx
  src/components/  FloorPlan (2D, SVG), Isometric (stacked floors), mapView
                   (pan, pinch, tap), mapParts, NextClass, NextOfficeHours,
                   OfficeHoursFields, Connect, Icon, ui
  src/lib/         api (server address, client), types / schedule / campus /
                   geometry / professors (mirror the web files), photo,
                   device, time
  src/theme.ts     the web app's colour tokens, larger text, high contrast
data/floors/       F_1, F_4, F_5, F_6, F_13, F_14 (Fiterman Hall), MAIN_4, MAIN_5, MAIN_6
                   (Main Building 4–6), traced from plan images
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

Phone app (from the repository root):
- Install: `npm --prefix mobile install`
- Start: `npm --prefix mobile start`, then scan the QR code with Expo Go (or press
  `w` for the web version). A phone reaches the backend only if uvicorn runs with
  `--host 0.0.0.0`.
- Type-check: `npm --prefix mobile run typecheck`
- Bundle check: `npx expo export --platform android --no-bytecode` from `mobile/`
  (output in the ignored `mobile/dist`). On this machine `hermesc.exe` exits with
  code 6, so leave out the bytecode step; Expo Go doesn't need it.

`.claude/launch.json` has preview configs `indoornav-api`, `indoornav-web` and
`indoornav-mobile` (Expo web on port 8081).

## Floor data format

One JSON file per floor in `data/floors/`; all files are loaded before any
edge is added, so an edge may reference nodes in another floor's file.

- Floor: `building`, `building_name`, `floor`, `elevation` (meters; every
  node on the floor gets z = elevation), `note`, `outline` (`[[x, y], ...]`).
- Rooms: `id`, `name`, `type`, `x`, `y` (south-west corner), `width`
  (along x), `depth` (along y), `entrance` (node id); or `polygon`
  (`[[x, y], ...]`, at least 3 points) instead of x/y/width/depth for other
  shapes. Optional `label`: a short map label ("Restroom"). Optional
  `open: true`: no walls (a lounge people walk through); its entrance may be
  anywhere inside it, and directions end in it ("You have arrived at ...").
- A room whose id is its door number (`F1301`, `S531A`) is numbered. Other
  rooms get a descriptive id (`F13-SOUTH-LOUNGE`) and are always shown and
  described by name, never by id (`Room.title` / `graph.describe` in the
  backend, `roomTitle` / `roomLabel` in `frontend/src/lib/geometry.ts`).
- Areas (drawn only): `id`, `type` (`stairs`, `elevator`, `escalator`,
  `lobby`, `space`), `label` (empty: no label), a rectangle or `polygon`,
  `door`, optional `open: true` (no walls: the elevator lobbies).
- Nodes: `id`, `x`, `y`, `type` (`door`, `junction`, `stairs`, `elevator`,
  `escalator`), optional `label`, `room`.
- Edges (undirected): `from`, `to`, `accessible` (required); optional
  `distance` (defaults to the straight line; must never be shorter, or the
  A* heuristic breaks), `type` (`corridor` default, `stairs`, `elevator`,
  `escalator`), `blocked`, `wait_s`. Stairs and escalators are always
  `accessible: false` (checked), and step-free routes never use them.
- Cross-floor links are `stairs`, `elevator` or `escalator` edges between
  nodes on different floors of one building; an edge between buildings is
  an error. Links join aligned landings on successive mapped floors.
  Fiterman 6 to 13 spans 28 m by high-rise elevator. Floors 4–6 share
  stairs and escalators as well as both elevator banks. The first-floor
  core links to floor 4 by elevator only.
- Fiterman's elevator core (from its elevator core plan): 12 cars, numbered
  in the area labels. The high-rise bank 7–12 (rows `ELEV-1`/`ELEV-2`)
  stops on 1, 4–6, 13 and 14. The low-rise bank 1–6 (`ELEV-3`/`ELEV-4`)
  stops on 1 and 4–6. Which floors each
  bank serves is ASSUMED, not drawn; say so until it is checked. Node labels
  name the bank ("high-rise elevators 7–12"), not the row, so directions
  name it once.

A* cost is distance + `wait_s` x 1.2 m/s (walking speed), so it minimizes time.
A continuous elevator ride incurs one wait across all intermediate floors.

Campus file `data/campus.json`: `buildings[]` with `id` (a floor's
`building` must match one), `name`, `address`, `room_prefixes` (single
letters, unique across buildings), `example_room`, `center` `[lat, lng]`,
and `outline` (`[[lat, lng], ...]`) or `radius_m`. Every room id must start
with a prefix of its building (`check_campus` in `navigation/checks.py`).

## Conventions

- TypeScript strict mode; Python type hints everywhere.
- Add or adjust a pytest case whenever navigation, localization, schedule or
  agent logic changes. Run `scripts/validate_floors.py` after editing floor data.
- Keep `frontend/src/types.ts` in sync with `backend/app/schemas.py`, and
  `mobile/src/lib/types.ts` with `frontend/src/types.ts`. The phone app's
  `schedule.ts`, `campus.ts`, `geometry.ts` and `professors.ts` mirror the
  web `lib/` files of the same name: change both. Classes are violet on the
  maps, professors' offices teal (`CLASS_ROOM_COLOR`, `OFFICE_ROOM_COLOR`).
- Directions are deterministic text built in `directions.py`. They must never
  show raw node ids (`test_no_raw_node_ids_in_steps`): describe places by
  rooms, stairs, elevators, or "the corridor by ...". The 2D plan's corridor
  buttons follow the same rule for screen readers (`passageNamer` in
  `frontend/src/lib/geometry.ts`).
- Every OpenAI call goes through `LLM.create` in `llm.py` (model from
  `NAV_OPENAI_MODEL`, error mapping). OpenAI failures raise `LLMUnavailable`,
  which the API turns into a 503 that points to typing the room number; they
  never break the non-AI steps.
- A server-side `OPENAI_API_KEY` enables OpenAI; leave it empty to make no
  cloud calls.
- Room numbers: letter = building (`room_prefixes`), digits without the last
  two = floor, optional suffix letter (F730A -> floor 7). `locate()` returns
  `building` and `floor` even when that floor is not mapped (status `unmapped`).
- Names repeat across floors (the Main Building's floor 4 and 6 images copy
  floor 5's labels, so each floor has a "Writing Center"). Room search puts
  the user's floor first (`find_rooms(floor=...)`), and the destination panel
  lists equally good matches nearest first instead of picking one.

## 3D scene gotchas (BuildingScene.tsx)

- drei `<Html>` labels under React 19 throw "Attempted to synchronously
  unmount a root" / `removeChild` errors if they mount or unmount while the
  canvas renders. So: every `<Html>` portals into the single `.scene-labels`
  div, labels, floors and pins stay mounted and are hidden with the
  `scene-hidden` class or `visible={false}`, and `main.tsx` does not use
  `StrictMode`. Keep all three.
- Once shown, the canvas stays mounted; while the 2D view is active it runs
  with `frameloop="never"`.
- One building at a time: the other building's floors stay mounted but
  hidden (same rule), and the scene is centered on the shown building.
  Far away, room labels are hidden with the `far` class (`LabelDensity`).
- Stacked floors: `floorGapScale` (geometry.ts) stretches the vertical gap
  with the footprint so every floor stays visible, and the camera looks
  lower when floors are stacked (`CameraRig`'s `stack`).
- The scene is a lazy chunk. When checking the browser console, wait until
  the 3D view has actually loaded.
- Floors that skip unmapped ones (Fiterman 4 and 13): `displayElevation`
  (geometry.ts) draws each gap at most twice the smallest one. Go through
  `toScene` / `elevate`, never `elevation * gapScale`.
- Open rooms and areas (`open`) get no walls (`buildWalls`) and a dashed
  outline in the 2D plan.

## Phone app notes (mobile/)

- It must run in Expo Go: no native modules outside the Expo SDK. The maps
  are react-native-svg, not three.js; the "3D" view is an isometric stack of
  the floors (`Isometric.tsx`). Pan, pinch and tap go through a
  PanResponder overlay (`mapView.ts`) that hit-tests taps in map coordinates.
- One state for the app (`state/AppState.tsx`, `useApp()`) with the web
  App's rules: `chooseCampus` drops the other building's location,
  destination and selected room; a room number from the other building
  switches the building and keeps the destination.
- Server address: `EXPO_PUBLIC_API_URL`, else (web) the page's host on port
  8000, else the Expo dev host (`Constants.expoConfig.hostUri`) on port 8000.
  The user can change it on the connect screen or in Profile (saved). The
  backend's default `NAV_CORS_ORIGINS` allows Expo web on port 8081.
- `Alert` does nothing on react-native-web: use `notify` / `confirmAction`
  from `lib/device.ts`, which fall back to `window.alert` / `window.confirm`.
- The React Compiler is on (`app.json`): keep render pure (no ref writes
  during render).

## Roadmap (design doc section 8)

1. Map digitization: Fiterman Hall 4, 13–14 and Main Building 4–6 traced from
   plan images, with their stair, elevator and escalator links, and checked
   with `scripts/validate_floors.py`. Next: verify on site, trace more floors.
2. Navigation: A*, cross-floor routes, step-free mode and closures done.
   Next: more floors, then routes between buildings.
3. 3D view: rooms and walls from the traced outlines (polygons), stacked
   floors and the route done. Next: real wall thickness and door geometry.
4. AI agent + localization: building from device location, floor from typed
   or photographed room numbers (OpenAI vision), and the tool-calling agent
   done; class schedules (typed or read from a photo) bound to rooms and
   highlighted on the maps done; professors' offices and office hours from
   syllabi (photo or PDF) marked on the maps done. Next: more floors of both
   buildings.
5. Testing: wrong door sign, wrong floor and step-free mode are covered by
   pytest. Next: field tests with students on real floors.
6. Phone app: the Expo Go app with the web app's features, the schedule
   and professors' office hours done, checked in Expo web. Next: test on real phones (camera, location,
   speech, gestures).
