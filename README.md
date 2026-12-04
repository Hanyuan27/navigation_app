# CUNY IndoorNav

CUNY IndoorNav is an indoor wayfinding prototype for new students and campus visitors. Confirm a nearby landmark, choose a classroom, and follow a route on a 2D floor plan or an interactive 3D model.

> **Demo map** · Building F is fictional. The app shows 20 rooms on floors 11 and 12 to demonstrate routing and elevator transfers. It should only be used to explore the prototype.

## See how it works

### 1. Confirm your starting point

Enter a door number, choose a known location from the list or map, or scan a QR sticker. A QR link opens the app with a suggested location. Check the room and floor before confirming.

![Location confirmation for room F1112 on floor 11 after opening a QR link](docs/images/confirm-location.png)

### 2. Plan a step-free route

Try going from **F1112** on floor 11 to **F1207**, the computer lab on floor 12. Turn on **Step-free route** and select **2D plan**. The blue line follows the route on each floor. The instructions identify the elevator, the destination floor, and landmarks along the way.

![Two floor plans and turn-by-turn instructions for a 52-meter elevator route from F1112 to F1207](docs/images/step-free-route-2d.png)

You can mark a corridor closed on the 2D plan to see the route recalculate. Use **I'm lost, rescan** to confirm a new starting point. **Read aloud** plays the steps when browser speech is available.

### 3. View the same route in 3D

Select **3D** to see how the floors connect. Drag to rotate the building, zoom in, or select a single floor to inspect it. Both views draw from the same floor data and route.

![Interactive 3D view of the same route showing the two demo floors and their elevator connection](docs/images/step-free-route-3d.png)

## Run locally

The project uses Python 3.12 and Node.js 24. From the repository root, run the following in PowerShell to build the frontend and serve the app and API together.

```powershell
npm --prefix frontend ci
npm --prefix frontend run build
python -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
$env:NAV_AGENT_MODE = 'offline'
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open [the local app](http://127.0.0.1:8000/) or [the interactive API docs](http://127.0.0.1:8000/docs). For frontend development with hot reload, run `npm --prefix frontend run dev` with the backend still running, then open [the Vite dev server](http://localhost:5173/).

### Use the assistant

The offline assistant understands common requests such as “Take me to the computer lab without stairs.” Offline mode runs the rules on the local backend, so the app still needs to reach that backend.

To enable Claude for more flexible requests and door-sign photos, copy [the example configuration](backend/.env.example) to `backend/.env`, set `ANTHROPIC_API_KEY`, and start the backend with `NAV_AGENT_MODE=auto`. If you ran the local commands above in the same PowerShell session, set `$env:NAV_AGENT_MODE = 'auto'` before restarting. Typed door signs and manual location selection remain available in either mode.

## How it works

- **Map data.** The [floor JSON files](data/floors/) describe rooms, corridor nodes, stairs, elevators, and the connections between them. React renders SVG floor plans and a Three.js model from this data.
- **Routing.** FastAPI runs A* to minimize estimated travel time, including elevator waits. The planner applies closures and step-free preferences, then builds turn-by-turn steps from the route.
- **Location.** Door signs, QR stickers, and landmark names match map points. The app uses these points as starting anchors.

Run the backend checks from `backend/` with `.\.venv\Scripts\python.exe -m pytest` and `.\.venv\Scripts\python.exe scripts/validate_floors.py`. The [project design notes](docs/CUNY_IndoorNav.md) explain the original scope and routing examples.
