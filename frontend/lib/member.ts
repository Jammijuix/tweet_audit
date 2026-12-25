/** Remembers that someone logged in on this browser, so the home page does not flash before their work. */
const KEY = "tweetaudit_member";

/** Runs before the first paint. Hides the home page from people who are going somewhere else. */
export const SKIP_HOME_SCRIPT = `(function(){try{if(localStorage.getItem('${KEY}')||/^#(signup|login|reset=)/.test(location.hash))document.documentElement.classList.add('skip-home');}catch(e){}})();`;

export function isMember(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function rememberMember(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // Private browsing can refuse. They only see the home page for a moment.
  }
}

export function forgetMember(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was saved then.
  }
}
