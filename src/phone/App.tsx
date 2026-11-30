import { useCallback, useEffect, useState } from "react";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { I18nProvider, useI18n } from "@/i18n/I18nProvider";
import { ThemeProvider } from "@/themes/ThemeProvider";
import { NotPairedError, NotSharedError, selectedWorkspace } from "./bridge";
import { PairPage } from "./PairPage";
import { NotPaired } from "./NotPaired";
import { LoadFailed, WorkspacePicker } from "./WorkspacePicker";

// Task 5 replaces this with the library view.
function LibraryPlaceholder({ onSwitch }: { onSwitch: () => void }) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
    select: (d) => d.workspaces,
  });
  const current = q.data?.find((w) => w.id === selectedWorkspace.get());

  // workspaces_list is not bound to the workspace, so the host never answers
  // 404 for it: a workspace that is no longer shared is just missing here.
  useEffect(() => {
    if (q.data && !current) onSwitch();
  }, [q.data, current, onSwitch]);

  if (q.isError) return <LoadFailed onRetry={() => void q.refetch()} />;
  if (!current) return null;
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <h1 className="text-lg font-semibold">{current.label}</h1>
      {(q.data?.length ?? 0) > 1 && (
        <button
          type="button"
          onClick={onSwitch}
          className="rounded border px-3 py-2"
        >
          {t("phone.switchWorkspace")}
        </button>
      )}
    </div>
  );
}

export function App() {
  const [pairing, setPairing] = useState(location.pathname === "/pair");
  const [notPaired, setNotPaired] = useState(false);
  const [workspace, setWorkspace] = useState(selectedWorkspace.get());

  const choose = useCallback((id: string | null) => {
    selectedWorkspace.set(id);
    setWorkspace(id);
  }, []);

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: true,
            retry: (count, error) =>
              !(
                error instanceof NotPairedError ||
                error instanceof NotSharedError
              ) && count < 1,
          },
        },
        queryCache: new QueryCache({
          onError: (error) => {
            if (error instanceof NotPairedError) setNotPaired(true);
            // The host no longer shares it: back to the picker.
            else if (error instanceof NotSharedError) choose(null);
          },
        }),
      }),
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
  else view = <LibraryPlaceholder onSwitch={() => choose(null)} />;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>{view}</I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
