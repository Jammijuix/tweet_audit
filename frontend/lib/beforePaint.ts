/** Small scripts that run before the page is first drawn, so nothing flashes. Kept apart because layout.tsx cannot load hooks. */
export const THEME_KEY = "tweetaudit_theme";
export const MEMBER_KEY = "tweetaudit_member";

/** The saved theme, or the device's own. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_KEY}')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

/** Hides the home page from people who are going somewhere else. */
export const SKIP_HOME_SCRIPT = `(function(){try{if(localStorage.getItem('${MEMBER_KEY}')||/^#(signup|login|google=|reset=)/.test(location.hash))document.documentElement.classList.add('skip-home');}catch(e){}})();`;
