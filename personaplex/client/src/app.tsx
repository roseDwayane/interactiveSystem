import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
} from "react-router-dom";
import "./index.css";
import { nexusBus } from "./nexus/bus";
import { NexusShell } from "./nexus/NexusShell";
import { systemStatus } from "./nexus/systemStatus";

// speech commands start in the browser's language
const chinese = (navigator.language || "en-US").toLowerCase().startsWith("zh");
nexusBus.setInputs({ speechLang: chinese ? "zh-TW" : "en-US" });

// debugging aid: inspect the shell state from the devtools console
(window as unknown as { __nexus?: typeof nexusBus }).__nexus = nexusBus;

const router = createBrowserRouter([
  {
    path: "/",
    element: <NexusShell systemStatus={systemStatus} />,
  },
]);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <RouterProvider router={router}/>
);
