import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// No <StrictMode>: its dev-only double mount tears down every drei <Html>
// label in the 3D view while React is rendering, which floods the console
// with "synchronously unmount a root" errors (drei + React 19).
createRoot(document.getElementById("root")!).render(<App />);
