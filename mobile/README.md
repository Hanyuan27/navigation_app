# CUNY IndoorNav — phone app (Expo Go)

A React Native version of CUNY IndoorNav built with Expo SDK 58 and Expo Router. It uses the same FastAPI backend as the web app, so the route always comes from the server's A* planner and the maps are drawn from the same floor JSON (`GET /api/building`).

> **Map coverage** · Fiterman Hall includes the elevator lobbies on floor 1 and floors 4–6, 13 and 14. Main Building covers floors 4–6. Fiterman floors 5 and 6 reuse floor 4 with updated room numbers. Layouts, distances and elevator service are approximate. Check routes on site.

## Run it in Expo Go

1. Start the backend so the phone can reach it (from the repository root). `--host 0.0.0.0` makes it reachable from your local network, so use it on a network you trust:

   ```powershell
   .\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
   ```

2. Start Expo:

   ```powershell
   npm --prefix mobile install
   npm --prefix mobile start
   ```

3. Install **Expo Go** on the phone, join the same Wi-Fi as the computer, and scan the QR code (Expo Go on Android, the Camera app on iOS).

The app looks for the backend on the computer that runs Expo, port 8000. If it can't connect, type the address on the start screen or in **Profile → Server** (for example `http://192.168.1.20:8000`), or set `EXPO_PUBLIC_API_URL` before `npm start`. On Windows, allow Python through the firewall when asked. Press `w` in the Expo terminal to open the web version in a browser; the backend allows it from `http://localhost:8081`.

Door-sign photos, schedule photos, syllabus photos and the assistant need `OPENAI_API_KEY` on the server (see the root README). Without it they are turned off, and typed room numbers, routes, the schedule, professors added by hand and both map views still work.

Open **Classes → Import schedule** to take a photo or choose a screenshot. Compare the photo with the detected course codes, titles, weekdays, times and classrooms, and correct them before saving. If you have a confirmed starting point in the same building as the next imported class, the app plans its route automatically. Each mapped classroom also has its own directions button.

Open **Classes → Scan syllabus** to photograph the syllabus page with your professor's office and office hours. Check each professor's name, email, office hours and office, fix what needs it, then add them. Offices are teal on the map, and the next office hours appear on **Home** and **Classes** with **Directions**. The phone app reads photos only; scan a PDF syllabus in the web app.

## What's in the app

| Tab or screen | What it does |
| --- | --- |
| **Home** | Where you are, your destination with the route summary, your next class, your next office hours, and the named places in the building. |
| **Where are you?** (`locate`) | Step 1 picks the building: from the phone's location, or tap one. Location only picks the building and never leaves the phone. Step 2 takes the nearest room number, typed or read from a door-sign photo. |
| **Confirm location** | The candidates for that room number with a plan preview. Nothing is used until you confirm. |
| **Where to?** (`destination`) | Search rooms and places. Your classes, your professors' offices and the building's named places are one tap away. Includes the step-free switch. |
| **Directions** (`navigate`) | Steps with progress, the current step's floor plan or the floors stacked in 3D, read aloud, **Recalculate** and **I'm lost**. |
| **Map** | One building at a time: a 2D plan per floor or all floors stacked. Tap a room for directions. Your classrooms are violet, your professors' offices teal; tap an office to see whose it is and the office hours. |
| **Classes** (`schedule`, `class-edit`, `schedule-import`) | Your week by day. Add classes by hand, or import a photo of your schedule and review every class (fix rooms, pick between rooms that share a number) before it is saved. **Show on map** and **Directions** go to the classroom. |
| **Professors** (in **Classes**; `professor-edit`, `syllabus-import`) | Your professors with their offices and office hours. Add one by hand, or scan a syllabus photo and review every professor (fix offices and times) before it is saved. The next office hours get **Directions** and **Show on map**. |
| **Assistant** | Chat with the OpenAI assistant. It only chooses tools; routes come from A* and are checked again. |
| **Profile** | Step-free by default, read aloud, larger text, high contrast, building, server address, privacy notes, and removing your saved classes or professors. |

The schedule, professors and settings are saved on the phone only (AsyncStorage). The server checks room numbers and reads photos, and stores nothing.

## Code

```
src/app/            Expo Router screens: (tabs)/ index, map, schedule, assistant, profile;
                    locate, confirm, destination, navigate, class-edit, schedule-import,
                    professor-edit, syllabus-import
src/components/     FloorPlan (2D plan), Isometric (stacked floors), mapView (pan, pinch, tap),
                    mapParts (markers, labels, zoom buttons), NextClass, NextOfficeHours,
                    OfficeHoursFields, Connect, Icon, ui (UI kit)
src/state/          AppState: one shared state, the same rules as frontend/src/App.tsx
src/lib/            api (backend client), types / schedule / campus / geometry / professors
                    (mirrors of the web app's files), photo (pick and downscale), device (storage, speech,
                    location, dialogs), time (typed class times)
src/theme.ts        colors and type sizes (the web app's tokens), larger text, high contrast
```

`src/lib/types.ts` mirrors `frontend/src/types.ts`, which mirrors `backend/app/schemas.py`; keep the three in step. `schedule.ts`, `campus.ts`, `geometry.ts` and `professors.ts` follow the web app's files of the same name.

The maps are drawn with `react-native-svg` and moved with React Native's `PanResponder`, so the app runs in Expo Go with no extra native modules.

## Checks

```powershell
npm --prefix mobile run typecheck
```

To check that the app bundles, run `npx expo export --platform android --no-bytecode` from `mobile/`. Expo Go loads JavaScript from the dev server, so it doesn't need the Hermes bytecode step.

## Differences from the mockups

- Device location only picks the building. The floor and position always come from a room number you confirm, so the app makes no claim of meter-level indoor accuracy.
- The buildings, floors and rooms are the real traced data (Fiterman Hall 13–14, Main Building 4–6), not sample content.
- The 3D view is an isometric stack of the floors drawn from the floor data, rather than a three.js model.
