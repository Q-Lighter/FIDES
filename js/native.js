/**
 * Bridge to the Capacitor native runtime.
 *
 * The web app has no bundler. In the Android app, the build copies Capacitor
 * core to www/vendor/capacitor-core.js. This module loads it only when
 * Capacitor says it runs on a native platform. In a normal browser (GitHub
 * Pages) nothing native is loaded and callers use their web behaviour.
 */

let pluginsPromise = null;

/** True only inside the packaged Android app. */
export function isNativePlatform() {
  return Boolean(
    typeof window !== "undefined" &&
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === "function" &&
      window.Capacitor.isNativePlatform() === true,
  );
}

/**
 * Loads the official Capacitor plugin proxies once.
 * @returns {Promise<null | {
 *   SystemBars: object,
 *   SystemBarsStyle: object,
 *   App: object,
 *   Preferences: object,
 *   LocalNotifications: object,
 *   Filesystem: object,
 *   Share: object,
 *   Fides: object
 * }>} null in a normal browser or when loading failed.
 */
export function loadNativePlugins() {
  if (!isNativePlatform()) return Promise.resolve(null);
  if (!pluginsPromise) {
    pluginsPromise = import("../vendor/capacitor-core.js")
      .then((core) => {
        const register = core.registerPlugin;
        return {
          SystemBars: core.SystemBars,
          SystemBarsStyle: core.SystemBarsStyle,
          App: register("App"),
          Preferences: register("Preferences"),
          LocalNotifications: register("LocalNotifications"),
          Filesystem: register("Filesystem"),
          Share: register("Share"),
          Fides: register("Fides"),
        };
      })
      .catch((error) => {
        pluginsPromise = null;
        console.warn("FIDES: native plugins could not be loaded.", error);
        return null;
      });
  }
  return pluginsPromise;
}
