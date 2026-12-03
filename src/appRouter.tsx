// Routing. List / detail / settings.
import { createHashRouter, type RouteObject } from "react-router";
import Home from "@/routes/Home";
import MediaDetail from "@/routes/MediaDetail";
import Discover from "@/routes/Discover";
import Player from "@/routes/Player";
import History from "@/routes/History";
import Duplicates from "@/routes/Duplicates";
import Missing from "@/routes/Missing";
import OnThisDay from "@/routes/OnThisDay";
import Tags from "@/routes/Tags";
import { registerRouterNavigate } from "@/lib/routerBridge";
import { RemoteStateGate } from "@/components/RemoteStateScreen";

// In a webview, a hash router is more stable than a file-path-style history.
// /file/:id, /play and /settings are child routes of Home so a modal overlays on top while the list stays mounted
// (the player also inherits the list order through MediaNavContext).
// The library's pages over the list stay closed while a paired PC's workspace
// can't be used: the list under them explains why (RemoteStateGate).
// `extraRoutes` are an app's own routes (renderApp's `routes`), added after
// Meguri's under the same shell.
export function createAppRouter(extraRoutes: readonly RouteObject[] = []) {
  const router = createHashRouter([
    {
      path: "/",
      element: <Home />,
      children: [
        { path: "file/:id", element: <MediaDetail /> },
        {
          path: "discover",
          element: (
            <RemoteStateGate quiet>
              <Discover />
            </RemoteStateGate>
          ),
        },
        { path: "play", element: <Player /> },
        // Every local workspace, whichever is active, so no RemoteStateGate.
        { path: "on-this-day", element: <OnThisDay /> },
        {
          path: "history",
          element: (
            <RemoteStateGate quiet>
              <History />
            </RemoteStateGate>
          ),
        },
        {
          path: "duplicates",
          element: (
            <RemoteStateGate quiet>
              <Duplicates />
            </RemoteStateGate>
          ),
        },
        {
          path: "missing",
          element: (
            <RemoteStateGate quiet>
              <Missing />
            </RemoteStateGate>
          ),
        },
        {
          path: "tags",
          element: (
            <RemoteStateGate quiet>
              <Tags />
            </RemoteStateGate>
          ),
        },
        // Rarely opened, so loaded on first visit rather than at startup (#369).
        // The router waits for the module before it navigates, so no Suspense.
        {
          path: "auto-tag",
          lazy: async () => ({
            Component: (await import("@/routes/AutoTag")).default,
          }),
        },
        {
          path: "settings",
          lazy: async () => ({
            Component: (await import("@/routes/Settings")).default,
          }),
        },
        ...extraRoutes,
      ],
    },
  ]);
  // Lets the player bar (mounted beside the router in App.tsx) navigate through the
  // router rather than by rewriting the hash behind its back.
  registerRouterNavigate((to, opts) => void router.navigate(to, opts));
  return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;
