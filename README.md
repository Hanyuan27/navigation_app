# CUNY IndoorNav

CUNY IndoorNav is an indoor wayfinding prototype for new students and campus visitors at BMCC. Pick your building, give the room number on the nearest door, choose where to go, and follow a route on 2D floor plans or an interactive 3D model. Add your class schedule to see your classrooms highlighted on the map and get directions to your next class, and scan a syllabus to mark your professors' offices with their office hours. The web app and a phone app for Expo Go share one backend.

[Run locally](#run-locally) · [Open on a phone](#run-the-phone-app-in-expo-go) · [Import a schedule](#5-add-your-class-schedule) · [Scan a syllabus](#6-find-your-professors-office-hours) · [中文设计说明](docs/CUNY_IndoorNav.md)

## Map coverage

The web and mobile apps share nine floor maps with 208 destinations, including classrooms, lounges, restrooms and lobbies.

| Building | Floors | What you can try |
| --- | --- | --- |
| Fiterman Hall | 1 (elevator lobbies only), 4–6, 13–14 | Navigate from F401 to F512 or F601. Switch on **Step-free route** to use an elevator. |
| Main Building | 4–6 | Find N552 or follow the route through S510 to the Writing Center. |

> **Approximate maps.** Fiterman floors 5 and 6 reuse the floor 4 layout with rooms F501–F512 and F601–F612. The model assumes both elevator banks serve floors 1 and 4–6, with cars 7–12 continuing to 13 and 14. Verify layouts, elevator stops and accessibility on site before relying on a route.

## See how it works

### 1. Pick your building

Select **Use my location** and the app works out whether you are at Fiterman Hall or the Main Building. When the location is too rough to tell, or you are off campus, it suggests a building and you tap the right one. The coordinates stay in the browser and only choose the building. Location needs HTTPS or localhost. Switching to the other building clears the room, destination and route you had in the first one.

### 2. Give the nearest room number

Type the number on the nearest door sign, or photograph the sign. The letter gives the building (F for Fiterman Hall, N or S for the Main Building) and the digits before the last two give the floor: F1301 is Fiterman Hall, floor 13, and S535 is the Main Building, floor 5. A number typed without its letter uses the building from step 1. Confirm the match before routing.

<img src="docs/images/building-and-room.png" width="400" alt="Fiterman Hall chosen from the device location, and room F1301 matched to floor 13 and waiting for confirmation">

A room on a floor that is not mapped yet, such as S710, still shows its building and floor, with a note naming the mapped floors. Reading photos needs OpenAI (see [Turn on photos and the assistant](#turn-on-photos-and-the-assistant)); typing the number always works.

### 3. Plan a route

Try going from **S531A** to the **Writing Center** on Main Building floor 5. The plans show a Writing Center on every floor, so pick the nearest one, on floor 5. The only way in is through S510, the Learning Resource Center, and the steps say so. When several rooms match, such as "restroom", the list favors rooms on your floor and puts the nearest first. **Step-free route** never uses stairs or escalators. Select **2D plan** and the plan zooms to your route: drag to pan, scroll or pinch to zoom, and select **Fit** to come back to the route.

![Main Building floor 5 plan zoomed to a 60-meter step-free route from S531A through the Learning Resource Center to the Writing Center, with turn-by-turn steps](docs/images/step-free-route-2d.png)

Routes can change floors. From **S431A** on floor 4 to **N653** on floor 6 the steps take the stairs, and each floor's plan marks where the route leaves the floor and where it arrives. The step-free route takes an elevator instead. With **All floors** selected, the 2D view lists the floors from the top and scrolls to the one you are on. Scrolling then moves through the list, and Ctrl + scroll zooms a plan (⌘ + scroll on a Mac). Select a floor above the map to see it alone.

Tap a corridor on the 2D plan to mark it closed and the route goes around it. **I'm lost** takes you back to step 2 to give a new room number. **Read aloud** plays the steps when browser speech is available.

### 4. See the building in 3D

Select **3D** for a model of the building you are in, drawn from the same floor data as the plan. Drag to rotate and scroll to zoom; room labels appear as you come closer. The map shows one building at a time, with its floors stacked far enough apart to see each one, and the long, narrow Main Building is seen from its side. Here is Fiterman Hall with a step-free route from F1404 on floor 14 down to F1306 on floor 13 by elevator.

![3D model of Fiterman Hall floors 13 and 14 with a step-free route from F1404 on floor 14 down to F1306 on floor 13 by elevator](docs/images/step-free-route-3d.png)

### 5. Add your class schedule

You can enter classes by hand without an API key. To import a timetable, [enable photo reading](#turn-on-photos-and-the-assistant) and follow these steps.

1. On the web, open **My classes** and take a photo, choose an image or paste a screenshot into the paste area. In Expo Go, open **Classes → Import schedule**.
2. Compare the results with the photo. Correct the course, title, weekdays, times and room before saving. Keep separate meetings when the same course has different rooms or times.
3. Check the room match. For example, `F-501` maps to F501. If a number matches multiple rooms, choose the right one. Leave the room blank for an online class. A room on an unmapped floor, such as S710, can still be saved.
4. Select the meetings to keep and tap **Add**. The app skips duplicates. For schedules longer than 30 meetings, import smaller screenshots.

Photos are sent through the backend to OpenAI for reading. Crop out personal information you do not need to share. Review the results even when a room matches the map.

Your classrooms are violet on the 2D plans and in 3D, and the plan names the course in the room. The next class, or the one in progress, appears with **Directions** and **Show on map**, and the destination step offers your classrooms in that building as one-tap choices. The schedule is saved in this browser only (the phone app saves it on the phone). The server checks rooms and reads photos, and stores nothing.

### 6. Find your professors' office hours

You can add a professor by hand without an API key. To read a syllabus, [enable photo reading](#turn-on-photos-and-the-assistant) and follow these steps.

1. On the web, open **Professors & office hours**, then use **Scan syllabus**, choose a photo or a PDF with **Photo or PDF**, or paste a screenshot of the page with the office hours. In Expo Go, open **Classes → Scan syllabus**; the phone app takes photos only, so scan a PDF in the web app.
2. Compare each professor's name, email and office hours with the syllabus, and correct them before saving. Only office hours are read: class meeting times and the classroom are left out.
3. Check the office. It is matched like a class room: `F-1205` maps to F1205, several matches need a pick, and an office on an unmapped floor, such as S710, can still be saved. Leave the office blank when office hours are online only.
4. Select the professors to keep and tap **Add**. A newer syllabus of the same course updates its professors instead of adding them twice.

Offices are teal on the 2D plans and in 3D, and the plan names the professor in the room. The office hours on now, or the next ones, appear with **Directions** and **Show on map**. Tap an office on the map to see whose it is and when the office hours are; the destination step offers your professors' offices as one-tap choices. Like the schedule, the list stays on your device, and the server stores nothing.

## Run locally

The project uses Python 3.12 and Node.js 24. From the repository root, run the following in PowerShell to build the frontend and serve the app and API together.

```powershell
npm --prefix frontend ci
npm --prefix frontend run build
python -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open [the local app](http://127.0.0.1:8000/) or [the interactive API docs](http://127.0.0.1:8000/docs). For frontend development with hot reload, run `npm --prefix frontend run dev` with the backend still running, then open [the Vite dev server](http://localhost:5173/).

### Run the phone app in Expo Go

Connect your phone and computer to the same trusted network. The backend exposes its API to other devices on that network, including any enabled OpenAI features. Keep your API key in the backend.

**Terminal 1** — replace the localhost-only server above with this command.

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

**Terminal 2** — start the [Expo app](mobile/README.md) from the repository root.

```powershell
npm --prefix mobile ci
npm --prefix mobile start
```

Scan the QR code printed by Expo using the iPhone Camera or Expo Go on Android. Generate a fresh code if your computer changes networks.

For the browser version, build the frontend as described above and open `http://<computer-LAN-IP>:8000/` on the phone. Find the active adapter's IPv4 address with `ipconfig`. Over plain HTTP, choose the building manually if browser location is unavailable.

The app looks for the backend on port 8000 of the computer running Expo. To use another address, set `EXPO_PUBLIC_API_URL` before starting Expo, or type it in the app (on the start screen or under **Profile**). On Windows, allow Python through the firewall when asked. Check the app's types with `npm --prefix mobile run typecheck`.

### Turn on photos and the assistant

Door-sign photos, schedule photos, syllabi and the assistant use OpenAI. Copy [the example configuration](backend/.env.example) to `backend/.env`, set `OPENAI_API_KEY`, and restart the backend. Without a key they stay off and the app says so; typed room numbers, classes and professors added by hand, routes, and both map views keep working.

The assistant answers requests such as "Take me to the computer lab without stairs." It only chooses which map tools to call. Every route still comes from the A* planner and is checked before it is shown.

## How it works

- **Map data.** The [floor JSON files](data/floors/) describe rooms (rectangles, or polygons where the plan has other shapes; lounges and elevator lobbies without walls are marked open), corridor nodes, stairs, escalators, elevators, and the connections between them, including the links between floors. Each file records its source and modeling assumptions. React renders SVG floor plans and a Three.js model from this data. The [campus file](data/campus.json) lists the buildings with their room-number letters and footprints.
- **Location.** The browser, or the phone app, compares the device location with the building footprints to choose a building; the coordinates never reach the server. The indoor position comes only from the room number you confirm, typed or read from a door-sign photo.
- **Routing.** FastAPI runs A* to minimize estimated travel time, counting one wait for a continuous elevator ride across multiple floors. The planner applies closures and step-free preferences, then builds turn-by-turn steps from the route. Each building is its own map, so a route never leaves the building you are in.
- **Class schedule.** `POST /api/schedule/rooms` checks class rooms against the map with the same room-number rules as step 2, and `POST /api/schedule/image` asks OpenAI to read a schedule photo, then checks every room it read. OpenAI only reads the text, and neither endpoint stores anything: the schedule stays on your device.
- **Professors.** `POST /api/syllabus/image` asks OpenAI to read a syllabus photo or PDF (PDFs from the web app only): each instructor's name, email, office and office hours. The server checks every office with the same rules as class rooms and stores nothing; the professors stay on your device.
- **Phone app.** The [Expo app](mobile/) gets the same floor data from `GET /api/building` and draws the plans and stacked floors with SVG; routes come from the same A* planner.

## Verify changes

Run these commands from the repository root after installing the dependencies above.

```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend/tests
.\backend\.venv\Scripts\python.exe backend/scripts/validate_floors.py
npm --prefix frontend run build
npm --prefix mobile run typecheck
```

The validator checks the campus map and routing graph. The tests cover room matching, step-free routes, floor alignment, and schedule and syllabus imports with simulated readings. Test real photos and phone permissions separately on your device.
