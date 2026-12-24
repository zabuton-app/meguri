import { Toaster } from "sonner";
import { useMutationErrorNotifier } from "@/hooks/useMutationErrorNotifier";

/** The phone's toasts, and the generic one for an edit that fails. */
export function PhoneToaster() {
  useMutationErrorNotifier();
  return (
    <Toaster
      position="top-center"
      toastOptions={{
        classNames: {
          toast: "meguri-toast",
          title: "text-bright-fg",
          // An error's own text, which is English and for developers
          // (./bridge): the title already says what failed.
          description: "hidden",
        },
      }}
    />
  );
}
