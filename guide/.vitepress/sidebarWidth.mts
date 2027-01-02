/** The width of the sidebar, which the reader can drag (SidebarResizer.vue). */
export const DEFAULT_WIDTH = 232;
export const MIN_WIDTH = 180;
/** Leaves the page about 490px in the narrowest window that has the sidebar. */
export const MAX_WIDTH = 400;
export const WIDTH_KEY = "meguri-guide.sidebarWidth";
/** Read by custom.css, and set on <html>. */
export const WIDTH_VAR = "--m-list-width";

/** Runs in <head>, so that the first paint already has the remembered width. */
export const restoreWidthScript = `try {
  const width = Number(localStorage.getItem("${WIDTH_KEY}"));
  if (width >= ${MIN_WIDTH} && width <= ${MAX_WIDTH})
    document.documentElement.style.setProperty("${WIDTH_VAR}", width + "px");
} catch {}`;
