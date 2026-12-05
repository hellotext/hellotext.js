"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
var _core = require("../core");
var _hellotext = _interopRequireDefault(require("../hellotext"));
var _response = require("./response");
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
class PopupsAPI {
  static get endpoint() {
    return _core.Configuration.endpoint('public/popups');
  }

  /**
   * @param {String} id
   * @param {Object} [options]
   * @param {Boolean} [options.linked] - Opened from a short link, so the server renders it
   * whatever its display rules say.
   */
  static async get(id, {
    linked = false
  } = {}) {
    const url = this.buildUrl(`${this.endpoint}/${id}`);
    if (linked) url.searchParams.append('linked', 'true');
    const result = await this.fetchAndParse(url);
    return result ? result.html : null;
  }

  /**
   * Ask the server to select the first eligible popup for the current page,
   * skipping popups already finished in this browser.
   *
   * @param {Object} [options]
   * @param {String} [options.path]
   * @param {Array<String>} [options.signalNames] - The business's `popup_signals`.
   * @param {Object} [options.signals] - PopupDisplayRules.pageSignals(), so the server can
   *   decide campaign, referrer and visit rules instead of leaving them to the browser.
   * @param {Array<String>} [options.finishedIds]
   * @returns {Promise<{ id: String|null, html: Element }|null>}
   */
  static async resolve({
    path = '',
    signalNames = [],
    signals = {},
    finishedIds = [],
    signal
  } = {}) {
    const url = this.buildUrl(`${this.endpoint}/resolve`);
    url.searchParams.append('viewport', this.viewportDevice);
    if (path) url.searchParams.append('path', path);
    this.appendPageSignals(url, signalNames, signals);
    finishedIds.forEach(id => {
      if (id) url.searchParams.append('finished_ids[]', id);
    });
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const reportFailure = reason => {
      if (!signal?.aborted) console.warn('Hellotext popup resolution failed:', reason);
    };
    if (signal?.aborted) return null;
    signal?.addEventListener('abort', cancel, {
      once: true
    });
    const timeout = setTimeout(() => {
      reportFailure('timeout');
      cancel();
    }, 10_000);
    try {
      return await this.fetchAndParse(url, {
        signal: controller.signal,
        reportFailure
      });
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
    }
  }

  // Only the signals the installed popups' rules read (the business's `popup_signals`), so
  // visitors whose other signals differ still share a cached resolution. One the browser does
  // not have is sent empty, and the server reads it as missing, as the browser's own
  // evaluation does. One left out entirely stays for the browser to decide.
  static appendPageSignals(url, names, {
    referrer,
    pageViews,
    language,
    visitorType,
    browser,
    utm = {}
  }) {
    const values = {
      referrer,
      page_views: pageViews,
      language,
      visitor_type: visitorType,
      browser,
      utm_source: utm.source,
      utm_medium: utm.medium,
      utm_campaign: utm.campaign
    };
    names.forEach(name => {
      if (Object.prototype.hasOwnProperty.call(values, name)) {
        url.searchParams.append(name, values[name] ?? '');
      }
    });
  }
  static buildUrl(endpointUrl) {
    const url = new URL(endpointUrl);
    url.searchParams.append('session', _hellotext.default.session);
    url.searchParams.append('locale', _core.Locale.toString());
    url.searchParams.append('device', this.runtimeDevice);
    return url;
  }
  static async fetchAndParse(url, {
    signal,
    reportFailure
  } = {}) {
    const fail = reason => {
      if (!signal?.aborted) reportFailure?.(reason);
      return null;
    };
    const response = await this.fetchPopup(url, signal);
    if (signal?.aborted) return null;
    if (!response.ok) return fail(response.status ? `HTTP ${response.status}` : 'network error');
    const data = await this.parsePopupResponse(response);
    if (signal?.aborted) return null;
    if (!data || typeof data !== 'object') return fail('invalid response');

    // The server evaluates the profile half of the display rules and answers
    // `eligible: false` with no markup when this visitor does not qualify. That is a
    // deliberate outcome rather than an error, so it is treated the same as "nothing to
    // render" instead of surfacing as a failure.
    if (data.eligible === false) return null;
    if (typeof data.html !== 'string') return fail('missing markup');
    const html = new DOMParser().parseFromString(data.html, 'text/html').querySelector('article');
    if (!html) return fail('missing popup article');
    const articleId = html.getAttribute('data-hellotext--popup-id-value');
    if (reportFailure && (data.eligible !== true || !articleId || data.popup?.id !== articleId)) {
      return fail('invalid popup identity');
    }
    if (!_hellotext.default.business.data) {
      _hellotext.default.business.setData(data.business);
      _hellotext.default.business.setLocale(data.locale);
    }
    return {
      id: data.popup?.id || articleId || null,
      html
    };
  }
  static async submit(id, data, idempotencyKey = this.idempotencyKey()) {
    const response = await fetch(`${this.endpoint}/${id}/submissions`, {
      method: 'POST',
      headers: {
        ..._hellotext.default.headers,
        'Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify({
        session: _hellotext.default.session,
        popup_submission: data
      })
    });
    return new _response.Response(response.ok, response);
  }
  static async resend(id, submissionId, token) {
    const response = await fetch(`${this.endpoint}/${id}/submissions/${submissionId}/resend`, {
      method: 'POST',
      headers: _hellotext.default.headers,
      body: JSON.stringify({
        token
      })
    });
    return new _response.Response(response.ok, response);
  }
  static async cancel(id, submissionId, token) {
    const response = await fetch(`${this.endpoint}/${id}/submissions/${submissionId}/cancel`, {
      method: 'POST',
      headers: _hellotext.default.headers,
      body: JSON.stringify({
        token
      })
    });
    return new _response.Response(response.ok, response);
  }
  static idempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
  static async fetchPopup(url, signal) {
    try {
      return await fetch(url, {
        method: 'GET',
        headers: _hellotext.default.headers,
        ...(signal && {
          signal
        })
      });
    } catch (_) {
      return {
        ok: false
      };
    }
  }
  static get runtimeDevice() {
    if (_core.Configuration.popup.device !== 'auto') return _core.Configuration.popup.device;
    return this.viewportDevice;
  }
  static get viewportDevice() {
    return window.innerWidth < 768 ? 'mobile' : 'desktop';
  }
  static async parsePopupResponse(response) {
    try {
      return await response.json();
    } catch (_) {
      return null;
    }
  }
}
var _default = PopupsAPI;
exports.default = _default;