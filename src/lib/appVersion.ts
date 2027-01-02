// The running version, handed down by the preload (window.api.appVersion) like
// the app's name, so it is there from the first render.
export function appVersion(): string {
  return window.api?.appVersion ?? "";
}
