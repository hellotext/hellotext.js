"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.PopupLoader = void 0;
var _core = require("../core");
var _page = require("./page");
var _popup = require("./popup");
var _popup_display_rules = require("./popup_display_rules");
var _route_watcher = require("./route_watcher");
var _visit_campaign = require("./visit_campaign");
/**
 * Picks the popup for this page and mounts it.
 *
 * With one popup in play, or one named by a short link or the local config, that popup is
 * loaded by id. With several active popups the server picks one for the current route, and
 * picks again whenever a single-page store moves to another route.
 *
 * The Smart Alert waits for the popup, so the two never ask for Push at the same time.
 */
class PopupLoader {
  static configuredIds(businessData) {
    const entries = businessData && Array.isArray(businessData.popups) && businessData.popups.length > 0 ? businessData.popups : businessData && businessData.popup ? [businessData.popup] : [];
    return [...new Set(entries.map(entry => entry && entry.id).filter(Boolean))];
  }
  static currentPath() {
    if (typeof window === 'undefined' || !window.location) return '/';
    return _page.Page.route(window.location.href) || '/';
  }

  /**
   * @param {Object} options
   * @param {Object} options.config - The merged dashboard and local popup config.
   * @param {Object} options.businessData - The hydrated business, for its active popups.
   * @param {String} [options.explicitId] - A popup named by a short link or the local config.
   * @param {Boolean} [options.linked] - Whether a short link named the popup.
   * @param {Alert} [options.alert] - The Smart Alert held back while the popup is in play.
   * @param {Function} options.isCurrent - False once another initialize has taken over.
   * @param {Function} options.onPopup - Receives each popup once it is mounted.
   * @param {Function} options.onPageView - Called when a route change counts as a new page.
   */
  constructor({
    config,
    businessData,
    explicitId,
    linked,
    alert,
    isCurrent,
    onPopup,
    onPageView
  }) {
    this.config = config;
    this.configuredIds = PopupLoader.configuredIds(businessData);
    this.signalNames = Array.isArray(businessData?.popup_signals) ? businessData.popup_signals : [];
    this.explicitId = explicitId || null;
    this.linked = Boolean(linked);
    this.alert = alert;
    this.isCurrent = isCurrent;
    this.onPopup = onPopup;
    this.onPageView = onPageView;
    this.popup = undefined;
    this.popupOpened = false;
    this.generation = 0;
    this.stopped = false;
  }

  /**
   * @returns {Promise|null} The first load, or null when there is no popup to show.
   */
  start() {
    this.resolveOnServer = !this.explicitId && this.configuredIds.length > 1;
    this.popupId = this.explicitId || this.configuredIds.find(id => !_popup.Popup.finished(id)) || null;
    if (!this.resolveOnServer && !(this.popupId && (this.linked || !_popup.Popup.finished(this.popupId)))) {
      return null;
    }
    const config = {
      container: 'body',
      device: 'auto',
      ...this.config
    };
    if (!this.resolveOnServer) config.id = this.popupId;
    _core.Configuration.popup.assign(config);
    this.container = config.container;
    const load = this.load();
    if (this.resolveOnServer) this.watchRoutes();
    return load;
  }
  stop() {
    this.stopped = true;
    this.stopRouteWatch?.();
    this.stopRouteWatch = undefined;
    this.resolution?.abort();
  }
  load() {
    const request = ++this.generation;
    this.resolution?.abort();
    const shouldMount = () => !this.stopped && this.isCurrent() && this.generation === request;
    this.popup?.unmount?.();
    this.popup = undefined;
    this.onPopup(undefined);
    if (this.popupOpened) this.alert?.dispose();else this.alert?.suspend();
    const onActivity = active => {
      if (shouldMount()) this.popupActivity(active);
    };
    let loader;
    if (this.resolveOnServer) {
      this.resolution = new AbortController();
      loader = _popup.Popup.resolve({
        signal: this.resolution.signal,
        path: PopupLoader.currentPath(),
        signalNames: this.signalNames,
        signals: _popup_display_rules.PopupDisplayRules.pageSignals(),
        finishedIds: this.configuredIds.filter(id => _popup.Popup.finished(id)),
        container: this.container,
        shouldMount,
        onActivity
      });
    } else {
      loader = _popup.Popup.load(this.popupId, {
        container: this.container,
        linked: this.linked,
        shouldMount,
        onActivity
      });
    }
    return loader.then(popup => {
      if (!shouldMount()) return;
      if (!popup.mounted) this.alert?.resume();
      this.popup = popup;
      this.onPopup(popup);
    }).catch(error => {
      if (!shouldMount()) return;
      this.alert?.resume();
      throw error;
    });
  }

  // A popup the visitor never opens releases the Smart Alert. Once the visitor opens the
  // popup, the alert is done for this page; completing or closing the popup marks it
  // finished (a closing only until the popup's pause after closing runs out), so the next
  // page load skips the popup and the alert can show there.
  popupActivity(active) {
    if (active) {
      this.popupOpened = true;
      this.alert?.suspend();
    } else if (this.popupOpened) {
      this.alert?.dispose();
    } else {
      this.alert?.resume();
    }
  }

  // The visit's campaign follows the URL on every navigation. Only a changed route asks the
  // server for the popup again, and that load cancels the one still in flight.
  watchRoutes() {
    let lastPath = PopupLoader.currentPath();
    this.stopRouteWatch = _route_watcher.RouteWatcher.subscribe(() => {
      _visit_campaign.VisitCampaign.current();
      const path = PopupLoader.currentPath();
      if (path === lastPath) return;
      lastPath = path;
      if (!this.isCurrent()) return;
      this.onPageView();
      this.load().catch(() => {});
    });
  }
}
exports.PopupLoader = PopupLoader;