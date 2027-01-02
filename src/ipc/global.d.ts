// Type of window.api exposed by the preload.
export {};

declare global {
  interface Window {
    api: {
      /** The app's name, as passed to startApp() in the main process. */
      appName: string;
      /** The app's one-character mark, from the same options. */
      appGlyph: string;
      /** The running version (app.getVersion()). */
      appVersion: string;
      /** The media server's origin (http://127.0.0.1:<port>), or "" if it failed to start. */
      mediaOrigin: string;
      /** When the main process started (its performance.timeOrigin, epoch ms); 0 if not passed. */
      startupOrigin: number;
      /** The OS (process.platform: "darwin", "win32", "linux", …). */
      platform: string;
      invoke<T = unknown>(channel: string, args?: unknown): Promise<T>;
      on(channel: string, cb: (payload: unknown) => void): () => void;
      setZoomFactor(factor: number): void;
      getZoomFactor(): number;
      addDroppedWorkspace(file: File): Promise<unknown>;
    };
  }
}
