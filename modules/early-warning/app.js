// Early Warning tab entry. This frame is sandboxed: no Canopi cookies, no localStorage and no
// access to the page. Everything goes through the canopi.tab bridge (tab-bridge.js is added by
// scripts/build-module.mjs).
import { connect } from './tab-bridge.js';
import { configureStorage } from './earlyWarningData.js';
import { EarlyWarningRenderer } from './earlyWarningRenderer.js';

const root = document.getElementById('app');

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}

(async () => {
  try {
    const canopi = await connect();
    setTheme(await canopi.theme.get());
    canopi.theme.onChange(setTheme);
    // Mark safe and demo status changes are kept in Canopi's per-device module storage.
    configureStorage({
      get: (key) => canopi.storage.get(key),
      set: (key, value) => canopi.storage.set(key, value),
    });
    await new EarlyWarningRenderer().render(root);
  } catch (e) {
    root.textContent = 'Early Warning could not start' + (e && e.code ? ' (' + e.code + ')' : '') + '.';
  }
})();
