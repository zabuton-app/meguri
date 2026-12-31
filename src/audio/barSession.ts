// Whether the bar leaves the OS media controls (useMediaSession) to another
// player. The playlist player plays its audio items through the bar's element
// but owns the session, since only it knows the queue the OS "next" and
// "previous" move through. Both see the same track start in the same moment,
// so rather than racing for the session the bar steps aside while the player
// is open. Lives outside React for the reason barVisibility.ts does.
import { createHoldStore } from "@/hooks/createFlagStore";

const store = createHoldStore();

/** Keep the bar out of the media session until the returned function is called. */
export const holdBarSession: () => () => void = store.hold;

/** Read once, outside React. */
export const barSessionHeld: () => boolean = store.get;

export const useBarSessionHeld: () => boolean = store.use;
