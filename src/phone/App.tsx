import { useCallback, useEffect, useState } from "react";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { I18nProvider } from "@/i18n/I18nProvider";
import { ThemeProvider } from "@/themes/ThemeProvider";
import { NotPairedError, NotSharedError, selectedWorkspace } from "./bridge";
import { PairPage } from "./PairPage";
import { NotPaired } from "./NotPaired";
import { LibraryPage } from "./LibraryPage";
import { FileView } from "./FileView";
import { ScreenPanel } from "./Frame";
import { applyRemoteTheme, loadCachedTheme, useHostTheme } from "./theme";
import { Loading, LoadFailed, WorkspacePicker } from "./WorkspacePicker";

function openFromUrl(): number | null {
  const f = Number(new URLSearchParams(location.search).get("f"));
  return Number.isInteger(f) && f > 0 ? f : null;
}

// workspaces_list is not bound to the workspace, so the host never answers
// 404 for it: a workspace that is no longer shared is just missing here.
// Runs whichever view is shown.
function Library({
  workspace,
  onSwitch,
}: {
  workspace: string;
  onSwitch: () => void;
}) {
  const [openId, setOpenId] = useState(openFromUrl);
  const q = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
    select: (d) => d.workspaces,
  });
  const current = q.data?.find((w) => w.id === workspace);

  useEffect(() => {
    if (q.data && !current) onSwitch();
  }, [q.data, current, onSwitch]);

  // The phone's back button returns from a file to the grid.
  useEffect(() => {
    const onPop = () => setOpenId(openFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // A failed recheck (on return to the page) keeps what is on screen.
  if (q.isError && !q.data)
    return (
      <ScreenPanel>
        <LoadFailed onRetry={() => void q.refetch()} />
      </ScreenPanel>
    );
  if (!current)
    return (
      <ScreenPanel>
        <Loading />
      </ScreenPanel>
    );
  const back = () => {
    // Opened by a link, so there is no grid entry to go back to.
    if ((history.state as { f?: number } | null)?.f) history.back();
    else {
      history.replaceState(null, "", location.pathname);
      setOpenId(null);
    }
  };
  return (
    <>
      {/* Kept mounted and laid out under the file, so the search and the
          results' scroll position survive: a display: none scroll container
          loses its position. Inert so focus and screen readers stay in the
          file. */}
      <div
        data-library
        inert={openId !== null}
        aria-hidden={openId !== null || undefined}
      >
        <LibraryPage
          key={workspace}
          workspaceId={workspace}
          label={current.label}
          onOpen={setOpenId}
          onSwitchWorkspace={(q.data?.length ?? 0) > 1 ? onSwitch : undefined}
        />
      </div>
      {openId !== null && (
        // The phone page is a browser tab with no title bar to leave room for.
        // eslint-disable-next-line no-restricted-syntax -- see above
        <div className="fixed inset-0 z-10 overflow-y-auto bg-chrome text-fg">
          <FileView workspaceId={workspace} fileId={openId} onBack={back} />
        </div>
      )}
    </>
  );
}

// Under the providers, since the query needs the client.
function HostTheme({ enabled }: { enabled: boolean }) {
  useHostTheme(enabled);
  return null;
}

export function App() {
  // ThemeProvider's effect paints <html> with its scheme's bg after ours ran
  // in main.tsx; a parent's effect runs after its children's, so redo it here.
  useEffect(() => {
    const cached = loadCachedTheme();
    if (cached) applyRemoteTheme(cached);
  }, []);

  const [pairing, setPairing] = useState(location.pathname === "/pair");
  const [notPaired, setNotPaired] = useState(false);
  const [workspace, setWorkspace] = useState(selectedWorkspace.get());

  const choose = useCallback((id: string | null) => {
    // A file id means nothing in another workspace. Not when there was none
    // before: a link opened on a fresh phone picks its workspace first.
    if (selectedWorkspace.get() && location.search)
      history.replaceState(null, "", location.pathname);
    selectedWorkspace.set(id);
    setWorkspace(id);
  }, []);

  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          refetchOnWindowFocus: false,
          retry: (count, error) =>
            !(
              error instanceof NotPairedError || error instanceof NotSharedError
            ) && count < 1,
        },
      },
      queryCache: new QueryCache({
        onError: (error) => {
          if (error instanceof NotPairedError) setNotPaired(true);
          // Recheck the list: Library leaves a workspace that is no longer on
          // it. One still listed (shared but the host cannot open it, such as
          // an unplugged drive) keeps its retry instead of bouncing through
          // the picker and back.
          else if (error instanceof NotSharedError)
            void client.invalidateQueries({ queryKey: ["workspaces_list"] });
        },
      }),
    });
    // The one query worth rechecking on return to the page: it is how an
    // unshared workspace shows up. Refetching every loaded grid page would not be.
    client.setQueryDefaults(["workspaces_list"], {
      refetchOnWindowFocus: true,
    });
    return client;
  });

  // The same scheme family as the host's appearance until its colors arrive.
  const [initialTheme] = useState(() =>
    loadCachedTheme()?.appearance === "light"
      ? "gruvbox-light"
      : "gruvbox-dark",
  );

  let view;
  if (pairing) {
    view = (
      <PairPage
        onPaired={() => {
          setPairing(false);
          setNotPaired(false);
          void queryClient.resetQueries();
        }}
      />
    );
  } else if (notPaired) view = <NotPaired />;
  else if (!workspace) view = <WorkspacePicker onSelect={choose} />;
  else view = <Library workspace={workspace} onSwitch={() => choose(null)} />;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initialTheme={initialTheme}>
        <HostTheme enabled={!pairing && !notPaired} />
        <I18nProvider>{view}</I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
