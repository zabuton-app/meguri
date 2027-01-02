// Whether the page was just opened, rather than loaded again: phones drop a tab
// in the background and reload it. A visit lasts as long as the tab, or the
// installed app, is open.
const KEY = "meguri-phone-visit";

// Where storage is blocked, a visit lasts until the page is loaded again.
let begun = false;

export const visit = {
  isNew(): boolean {
    try {
      return sessionStorage.getItem(KEY) === null;
    } catch {
      return !begun;
    }
  },
  begin(): void {
    begun = true;
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      // See above.
    }
  },
};
