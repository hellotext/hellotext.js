"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.Popup = void 0;
var _core = require("../core");
var _api = _interopRequireDefault(require("../api"));
var _cookies = require("./cookies");
var _navigation = require("./navigation");
var _query = require("./query");
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
// Public popup ids are path segments of the popups endpoint; anything else in
// `hello_popup` could point the request at another endpoint.
const POPUP_ID = /^[A-Za-z0-9_-]{1,64}$/;

// Cookie value of a submission the visitor cancelled to change their email or phone.
const CANCELLED = '0';
const DAY_IN_SECONDS = 24 * 60 * 60;
class Popup {
  /**
   * The popup a Hellotext short link asked to open, from `hello_popup`.
   *
   * It counts only when the visitor followed the link: a reload or a back
   * navigation that restores the address does not open it again, nor does
   * another page of the store whose links kept the query (pagination,
   * filters). A link opened from inside the store, such as the webchat, still
   * opens it, because the page the visitor came from did not ask for it.
   *
   * @returns {String|null}
   */
  static get linkedId() {
    const id = new _query.Query().popup;
    if (!id || !POPUP_ID.test(id)) return null;
    if (_navigation.Navigation.restored && Popup.idIn(_navigation.Navigation.documentSearch) === id) return null;
    const referrer = _navigation.Navigation.sameSiteReferrer;
    if (referrer && Popup.idIn(referrer.search) === id) return null;
    return id;
  }

  /**
   * The browser whose notification settings the visitor has to change: android,
   * edge, firefox, chrome, safari or other. Order matters: Edge and Android
   * Chrome also report Chrome, and Chrome also reports Safari.
   *
   * @param {String} [userAgent]
   * @returns {String}
   */
  static browser(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
    if (/Android/i.test(userAgent)) return 'android';
    if (/Edg\//.test(userAgent)) return 'edge';
    if (/Firefox\//.test(userAgent)) return 'firefox';
    if (/Chrome\//.test(userAgent)) return 'chrome';
    if (/Safari\//.test(userAgent)) return 'safari';
    return 'other';
  }
  static idIn(search) {
    return new URLSearchParams(search || '').get('hello_popup');
  }

  /**
   * Whether this browser skips the popup: the visitor sent it, or closed it and the
   * popup's pause after closing has not run out yet.
   *
   * @param {String} id - The popup's public id.
   * @returns {Boolean}
   */
  static finished(id) {
    // The id becomes part of a cookie name, so only public popup ids are stored.
    if (!POPUP_ID.test(id || '')) return false;
    return Popup.sent(id) || Popup.dismissed(id);
  }

  /**
   * Whether the visitor sent the popup.
   *
   * A long-lived cookie and localStorage both keep the mark, so clearing one of
   * them does not show the popup again. Reading it writes both back, which also
   * renews the cookie's lifetime on every visit.
   *
   * @param {String} id - The popup's public id.
   * @returns {Boolean}
   */
  static sent(id) {
    const key = Popup.finishedKey(id);
    const cookie = _cookies.Cookies.get(key);

    // A cancelled submission leaves CANCELLED in the cookie, which is shared by the root
    // domain's hosts. It wins over a mark another host copied into its own localStorage.
    if (cookie === CANCELLED) {
      try {
        localStorage.removeItem(key);
      } catch (_) {}
      return false;
    }
    let stored = null;
    try {
      stored = localStorage.getItem(key);
    } catch (_) {}
    const sent = Boolean(cookie || stored);
    if (sent) Popup.markFinished(id);
    return sent;
  }

  /**
   * Whether the visitor closed the popup without sending it, recently enough that it still
   * stays away.
   *
   * The cookie expires on its own. localStorage keeps the time it runs out, so clearing
   * cookies does not show the popup early; reading it restores the cookie for the time
   * left. A closing that lasts only the browser session lives in the cookie alone.
   *
   * @param {String} id - The popup's public id.
   * @returns {Boolean}
   */
  static dismissed(id) {
    const key = Popup.dismissedKey(id);
    if (_cookies.Cookies.get(key)) return true;
    let until = null;
    try {
      until = Number(localStorage.getItem(key));
    } catch (_) {}
    const secondsLeft = Math.floor((until - Date.now()) / 1000);
    if (!(secondsLeft > 0)) {
      try {
        localStorage.removeItem(key);
      } catch (_) {}
      return false;
    }
    _cookies.Cookies.set(key, '1', {
      maxAge: secondsLeft
    });
    return true;
  }

  /**
   * Remember that the visitor closed the popup without sending it, so it stays away for
   * `days`. 0 keeps it away for the browser session, so it shows again on the next visit.
   *
   * @param {String} id - The popup's public id.
   * @param {Number} days - The popup's `reshow_after_days`.
   * @returns {void}
   */
  static markDismissed(id, days) {
    if (!POPUP_ID.test(id || '')) return;
    const key = Popup.dismissedKey(id);
    if (!(days > 0)) {
      _cookies.Cookies.set(key, '1', {
        maxAge: null
      });
      return;
    }
    const maxAge = days * DAY_IN_SECONDS;
    _cookies.Cookies.set(key, '1', {
      maxAge
    });
    try {
      localStorage.setItem(key, String(Date.now() + maxAge * 1000));
    } catch (_) {}
  }

  /**
   * Remember that the visitor sent the popup, so later page loads skip it.
   *
   * @param {String} id - The popup's public id.
   * @returns {void}
   */
  static markFinished(id) {
    if (!POPUP_ID.test(id || '')) return;
    const key = Popup.finishedKey(id);
    _cookies.Cookies.set(key, '1');
    try {
      localStorage.setItem(key, '1');
    } catch (_) {}
  }

  /**
   * Forget a submission the visitor cancelled to change their email or phone.
   *
   * @param {String} id - The popup's public id.
   * @returns {void}
   */
  static forgetFinished(id) {
    if (!POPUP_ID.test(id || '')) return;
    const key = Popup.finishedKey(id);
    _cookies.Cookies.set(key, CANCELLED);
    try {
      localStorage.removeItem(key);
    } catch (_) {}
  }

  // Not `hello_popup_submitted_`: SDKs before the pause after closing wrote that key for
  // closings too, and those visitors get the popup back.
  static finishedKey(id) {
    return `hello_popup_sent_${id}`;
  }
  static dismissedKey(id) {
    return `hello_popup_dismissed_${id}`;
  }
  static async load(id, options = {}) {
    const popup = new Popup({
      id,
      html: await _api.default.popups.get(id, {
        linked: options.linked
      })
    }, options);
    popup.rendered = popup.render();
    return popup;
  }
  static async resolve({
    path,
    signalNames,
    signals,
    finishedIds = [],
    signal,
    ...options
  } = {}) {
    const resolved = await _api.default.popups.resolve({
      path,
      signalNames,
      signals,
      finishedIds,
      signal
    });
    const popup = new Popup({
      id: resolved?.id || null,
      html: resolved?.html || null
    }, options);
    popup.rendered = popup.render();
    return popup;
  }

  /**
   * @param {Object} data - The popup id and its server-rendered root.
   * @param {Object} [options]
   * @param {String} [options.container] - Selector of the element to append the popup to.
   * @param {Boolean} [options.linked] - Opened from a short link: the dialog opens
   * immediately on any device instead of following the bubble, device settings and display
   * rules.
   * @param {() => Boolean} [options.shouldMount] - Whether this popup still belongs to
   * the current initialization.
   * @param {(active: Boolean) => void} [options.onActivity] - Called when the visitor starts
   * or stops going through the mounted popup, as its controller reports.
   */
  constructor(data, {
    container = _core.Configuration.popup.container,
    linked = false,
    shouldMount = () => true,
    onActivity = () => {}
  } = {}) {
    this.data = data;
    this.container = container;
    this.linked = linked;
    this.mounted = false;
    this.rendered = Promise.resolve(false);
    this.shouldMount = shouldMount;
    this.onActivity = onActivity;
  }
  async render() {
    if (!this.data.html || !this.shouldMount()) return false;
    const container = this.containerToAppendTo;
    if (!container) {
      console.warn(`Hellotext popup was not mounted because the container ${this.container} was not found.`);
      return false;
    }
    if (!this.shouldMount()) return false;
    if (this.linked) this.data.html.setAttribute('data-hellotext--popup-linked-value', 'true');

    // Listen before mounting: the controller reports as soon as it connects.
    this.data.html.addEventListener('hellotext--popup:activity', event => {
      this.onActivity(event.detail.active);
    });
    container.appendChild(this.data.html);
    this.mounted = true;
    if (!this.shouldMount()) this.unmount();
    return this.mounted;
  }

  /**
   * Remove this popup's server-rendered surface when a later initialization
   * replaces or disables it. Removing the root also disconnects Stimulus.
   *
   * @returns {void}
   */
  unmount() {
    this.data.html?.remove();
    this.mounted = false;
  }
  get containerToAppendTo() {
    try {
      return document.querySelector(this.container);
    } catch (_) {
      return null;
    }
  }
}
exports.Popup = Popup;