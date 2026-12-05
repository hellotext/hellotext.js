"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.RouteWatcher = void 0;
const EVENTS = ['popstate', 'hashchange', 'turbo:load', 'turbo:render'];

/**
 * Tells subscribers when the page may have changed without a new document: a single-page
 * store's History API call, back and forward, a hash route, or a Turbo visit.
 *
 * `pushState` and `replaceState` emit no event, so they have to be wrapped. This is the only
 * place in the SDK that wraps them. When the popup loader and a popup each wrapped them on
 * their own, every popup swapped in on navigation left a dead wrapper behind it, and none of
 * them could put the browser's functions back.
 *
 * Subscribers are called after the history call, in the order they subscribed, so the popup
 * loader picks the popup for the new route before the mounted popup re-checks its rules.
 * The wrappers come off with the last subscriber. A wrapper another script has since wrapped
 * stays in place, passing calls straight through, so that script keeps working.
 */
class RouteWatcher {
  static listeners = new Set();
  static uninstall = null;

  /**
   * @param {Function} listener - called with no arguments on every possible route change.
   * @returns {Function} stops calling the listener.
   */
  static subscribe(listener) {
    if (typeof window === 'undefined' || !window.history) return () => {};
    this.listeners.add(listener);
    if (!this.uninstall) this.install();
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) this.stop();
    };
  }
  static notify() {
    // A listener may unsubscribe another one, as a route change that swaps the popup does.
    // The one removed is not called.
    Array.from(this.listeners).forEach(listener => {
      if (this.listeners.has(listener)) listener();
    });
  }
  static install() {
    const notify = () => this.notify();
    const originalPushState = window.history.pushState;
    const originalReplaceState = window.history.replaceState;
    let active = true;
    const wrap = original => function (...args) {
      const result = original.apply(window.history, args);
      if (active) notify();
      return result;
    };
    const pushState = wrap(originalPushState);
    const replaceState = wrap(originalReplaceState);
    EVENTS.forEach(event => window.addEventListener(event, notify));
    window.history.pushState = pushState;
    window.history.replaceState = replaceState;
    this.uninstall = () => {
      active = false;
      EVENTS.forEach(event => window.removeEventListener(event, notify));
      if (window.history.pushState === pushState) window.history.pushState = originalPushState;
      if (window.history.replaceState === replaceState) {
        window.history.replaceState = originalReplaceState;
      }
    };
  }
  static stop() {
    this.uninstall?.();
    this.uninstall = null;
  }
}
exports.RouteWatcher = RouteWatcher;