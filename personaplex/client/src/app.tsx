import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
} from "react-router-dom";
import "./index.css";
import { NexusShell } from "./nexus/NexusShell";

const router = createBrowserRouter([
  {
    path: "/",
    element: <NexusShell />,
  },
]);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <RouterProvider router={router}/>
);
