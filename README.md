# CUNY IndoorNav

CUNY IndoorNav is an indoor wayfinding prototype for new students and campus visitors. Confirm a nearby landmark, choose a classroom, and follow a route on a 2D floor plan or an interactive 3D model.

> **Demo map** · Building F is fictional. The app shows 20 rooms on floors 11 and 12 to demonstrate routing and elevator transfers. It should only be used to explore the prototype.

## See how it works

### 1. Confirm your starting point

Select **Device location** and click **Use my location** to see your approximate geographic position and accuracy. The coordinates stay in the browser. Use HTTPS or localhost to allow the browser to request location permission.

![Browser location and accuracy using simulated coordinates](docs/images/device-location.png)

The fictional floor plans have no geographic coordinates. To start an indoor route, select **Door sign** to type or photograph a nearby sign, or choose a room or landmark from the list or map. Confirm the matched room and floor before routing.

![Location confirmation for room F1112 on floor 11 after entering the door number](docs/images/confirm-location.png)

With OpenAI configured, **Scene photo** accepts a wider photo of your surroundings. Include a room number, street sign, or distinctive public landmark. Matching indoor landmarks show the building, floor, and map coordinates in meters. When a photo points to a public venue or street address, the app looks for a sourced address and links to the evidence. An address describes the place in the photo and may differ from where you are standing.

### 2. Plan a step-free route

Try going from **F1112** on floor 11 to **F1207**, the computer lab on floor 12. Turn on **Step-free route** and select **2D plan**. The blue line follows the route on each floor. The instructions identify the elevator, the destination floor, and landmarks along the way.

![Two floor plans and turn-by-turn instructions for a 52-meter elevator route from F1112 to F1207](docs/images/step-free-route-2d.png)

You can mark a corridor closed on the 2D plan to see the route recalculate. Use **I'm lost, update location** to confirm a new starting point. **Read aloud** plays the steps when browser speech is available.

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

To enable OpenAI for more flexible requests and photo localization, copy [the example configuration](backend/.env.example) to `backend/.env`, set `OPENAI_API_KEY`, and start the backend with `NAV_AGENT_MODE=auto`. If you ran the local commands above in the same PowerShell session, set `$env:NAV_AGENT_MODE = 'auto'` before restarting. Typed door signs and manual location selection remain available in either mode.

## How it works

- **Map data.** The [floor JSON files](data/floors/) describe rooms, corridor nodes, stairs, elevators, and the connections between them. React renders SVG floor plans and a Three.js model from this data.
- **Routing.** FastAPI runs A* to minimize estimated travel time, including elevator waits. The planner applies closures and step-free preferences, then builds turn-by-turn steps from the route.
- **Location.** Door signs and landmark names match indoor map points. The browser provides approximate device location separately.

Run the backend checks from `backend/` with `.\.venv\Scripts\python.exe -m pytest` and `.\.venv\Scripts\python.exe scripts/validate_floors.py`. The [project design notes](docs/CUNY_IndoorNav.md) explain the original scope and routing examples.
