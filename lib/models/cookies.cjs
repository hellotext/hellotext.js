"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.Cookies = void 0;
var _hellotext = _interopRequireDefault(require("../hellotext"));
var _page = require("./page");
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
const TEN_YEARS = 10 * 365 * 24 * 60 * 60; // in seconds

class Cookies {
  /**
   * @param {String} name
   * @param {String} value
   * @param {Object} [options]
   * @param {Number|null} [options.maxAge] - Lifetime in seconds; null makes a session cookie.
   */
  static set(name, value, {
    maxAge = TEN_YEARS
  } = {}) {
    if (typeof document !== 'undefined') {
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      const domain = _page.Page.getRootDomain();
      const lifetime = maxAge === null ? '' : `; max-age=${maxAge}`;
      if (domain) {
        document.cookie = `${name}=${value}; path=/${secure}; domain=${domain}${lifetime}; SameSite=Lax`;
      } else {
        document.cookie = `${name}=${value}; path=/${secure}${lifetime}; SameSite=Lax`;
      }
    }
    if (name === 'hello_session') {
      _hellotext.default.eventEmitter.dispatch('session-set', value);
    }
    if (name === 'hello_utm') {
      _hellotext.default.eventEmitter.dispatch('utm-set', value);
    }
    return value;
  }
  static get(name) {
    if (typeof document !== 'undefined') {
      return document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)')?.pop();
    } else {
      return undefined;
    }
  }
  static delete(name) {
    if (typeof document !== 'undefined') {
      const domain = _page.Page.getRootDomain();
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      if (domain) {
        document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}; domain=${domain}; SameSite=Lax`;
      } else {
        document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}; SameSite=Lax`;
      }
    }
  }
}
exports.Cookies = Cookies;