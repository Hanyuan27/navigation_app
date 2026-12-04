# CUNY IndoorNav

CUNY IndoorNav is an indoor wayfinding prototype for new students and campus visitors at BMCC. Pick your building, give the room number on the nearest door, choose where to go, and follow a route on 2D floor plans or an interactive 3D model.

> **Demo map** · The indoor floors are fictional, not the real BMCC layout. Fiterman Hall floors 11 and 12 (20 rooms) are mapped to demonstrate routing and elevator transfers. The Main Building is recognized from its room numbers but has no indoor map yet. Use the app only to explore the prototype.

## See how it works

### 1. Pick your building

Select **Use my location** and the app works out whether you are at Fiterman Hall or the Main Building. When the location is too rough to tell, or you are off campus, it suggests a building and you tap the right one. The coordinates stay in the browser and only choose the building. Location needs HTTPS or localhost.

### 2. Give the nearest room number

Type the number on the nearest door sign, or photograph the sign. The letter gives the building (F for Fiterman Hall, N or S for the Main Building) and the digits before the last two give the floor: F1112 is Fiterman Hall, floor 11, and S410 is the Main Building, floor 4. A number typed without its letter uses the building from step 1. Confirm the match before routing.

<img src="docs/images/building-and-room.png" width="400" alt="Fiterman Hall chosen from the device location, and room F1112 matched to floor 11 and waiting for confirmation">

A room on a floor that is not mapped yet, such as S410, still shows its building and floor, with a note that routes are available on Fiterman Hall floors 11 and 12. Reading photos needs OpenAI (see [Turn on photos and the assistant](#turn-on-photos-and-the-assistant)); typing the number always works.

### 3. Plan a step-free route

Try going from **F1112** on floor 11 to **F1207**, the computer lab on floor 12. Turn on **Step-free route** and select **2D plan**. The blue line follows the route on each floor. The steps name the elevator, the destination floor, and rooms to check along the way.

![Two floor plans and turn-by-turn steps for a 52-meter elevator route from F1112 to F1207](docs/images/step-free-route-2d.png)

Tap a corridor on the 2D plan to mark it closed and the route goes around it. **I'm lost** takes you back to step 2 to give a new room number. **Read aloud** plays the steps when browser speech is available.

### 4. View the same route in 3D

Select **3D** to see how the floors connect. Drag to rotate the building, scroll to zoom, or select a single floor. Both views draw from the same floor data and route.

![Interactive 3D view of the same route showing the two demo floors and their elevator connection](docs/images/step-free-route-3d.png)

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

### Turn on photos and the assistant

Door-sign photos and the assistant use OpenAI. Copy [the example configuration](backend/.env.example) to `backend/.env`, set `OPENAI_API_KEY`, and restart the backend. Without a key both stay off and the app says so; typed room numbers, routes, and both map views keep working.

The assistant answers requests such as "Take me to the computer lab without stairs." It only chooses which map tools to call. Every route still comes from the A* planner and is checked before it is shown.

## How it works

- **Map data.** The [floor JSON files](data/floors/) describe rooms, corridor nodes, stairs, elevators, and the connections between them. React renders SVG floor plans and a Three.js model from this data. The [campus file](data/campus.json) lists the buildings with their room-number letters and footprints.
- **Location.** The browser compares the device location with the building footprints to choose a building. The indoor position comes only from the room number you confirm, typed or read from a door-sign photo.
- **Routing.** FastAPI runs A* to minimize estimated travel time, including elevator waits. The planner applies closures and step-free preferences, then builds turn-by-turn steps from the route.

Run the backend checks from `backend/` with `.\.venv\Scripts\python.exe -m pytest` and `.\.venv\Scripts\python.exe scripts/validate_floors.py`. The [project design notes](docs/CUNY_IndoorNav.md) explain the scope and routing examples.
