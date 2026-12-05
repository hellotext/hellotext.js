"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.Page = void 0;
var _utm = require("./utm");
const SECTIONS = ['homepage', 'product_collection', 'product_details'];
class Page {
  /**
   * The route a URL is on: its path, plus its hash route (`#/…` or `#!/…`) on hash-routed
   * sites. A query string or a plain anchor stays on the same route.
   * @param {string} value - The URL, the current one by default
   * @returns {string} The route
   */
  static route(value = window.location.href) {
    const url = new URL(value || window.location.href, window.location.href);
    const hashRoute = url.hash.match(/^#!?\/[^?]*/)?.[0];
    return `${url.pathname}${hashRoute?.replace(/^#!/, '#') || ''}`;
  }
  constructor(url = null) {
    this.utm = new _utm.UTM();
    this._url = url;
    this._section = null;
  }

  /**
   * The kind of page this is, as the store's integration reports it. It belongs to the
   * route it was set on, so it clears itself once the visitor navigates to another page.
   * @returns {('homepage'|'product_collection'|'product_details'|null)} The page section
   */
  get section() {
    if (!this._section || this._section.route !== Page.route(this.url)) return null;
    return this._section.value;
  }

  /**
   * Sets the page section. Anything other than a known section clears it.
   * @param {('homepage'|'product_collection'|'product_details'|null)} value - The page section
   */
  set section(value) {
    this._section = SECTIONS.includes(value) ? {
      value,
      route: Page.route(this.url)
    } : null;
  }

  /**
   * Get the current page URL
   * @returns {string} The page URL
   */
  get url() {
    return this._url !== null && this._url !== undefined ? this._url : window.location.href;
  }

  /**
   * Get the current page title
   * @returns {string} The page title
   */
  get title() {
    return document.title;
  }

  /**
   * Get the current page path
   * @returns {string} The page path
   */
  get path() {
    if (this._url) {
      try {
        return new URL(this._url).pathname;
      } catch (e) {
        return '/';
      }
    }
    return window.location.pathname;
  }

  /**
   * The site the visitor came from, as the origin browsers report across sites
   * (`https://www.instagram.com/`), so no path or query of another site is sent.
   * Another page of this store, compared by root domain, is not a referring site.
   * @returns {string|undefined} The referring origin, or undefined when there is none
   */
  get referrer() {
    try {
      if (typeof document === 'undefined' || !document.referrer) return undefined;
      const referrer = new URL(document.referrer);
      if (!referrer.host) return undefined;
      const sameSite = Page.getRootDomain(referrer.hostname) === Page.getRootDomain(new URL(this.url).hostname);
      return sameSite ? undefined : `${referrer.protocol}//${referrer.host}/`;
    } catch (e) {
      return undefined;
    }
  }

  /**
   * Get current UTM parameters
   * @returns {Object} The UTM parameters
   */
  get utmParams() {
    return this.utm.current;
  }

  /**
   * Get page data for tracking
   * @returns {Object} Object containing page object (with its section, when one is set),
   * utm_params and, when the visitor clicked one of the site's own UTM links,
   * internal_utm_params
   */
  get trackingData() {
    const internalUtmParams = this.utm.internal || {};
    const section = this.section;
    return {
      page: {
        url: this.url,
        title: this.title,
        path: this.path,
        referrer: this.referrer,
        ...(section && {
          section
        })
      },
      utm_params: this.utmParams,
      ...(Object.keys(internalUtmParams).length && {
        internal_utm_params: internalUtmParams
      })
    };
  }

  /**
   * Get the current page domain (root domain for cookie sharing)
   * @returns {string} The root domain with leading dot, or null if no valid URL
   */
  get domain() {
    try {
      const url = this.url;
      if (!url) {
        return null;
      }
      const hostname = new URL(url).hostname;
      return Page.getRootDomain(hostname);
    } catch (e) {
      return null;
    }
  }

  /**
   * Get the root domain from a hostname (static method, no instance needed)
   * @param {string} hostname - The hostname to parse
   * @returns {string} The root domain with leading dot, or null if invalid
   */
  static getRootDomain(hostname = null) {
    try {
      if (!hostname) {
        if (typeof window === 'undefined' || !window.location?.hostname) {
          return null;
        }
        hostname = window.location.hostname;
      }
      const parts = hostname.split('.');

      // Handle localhost or single-part domains
      if (parts.length <= 1) {
        return hostname;
      }

      // Handle e-commerce platform domains where store identifier must be preserved
      // Examples:
      //   storename.myshopify.com -> .storename.myshopify.com
      //   storename.vtexcommercestable.com.br -> .storename.vtexcommercestable.com.br
      //   storename.wixsite.com -> .storename.wixsite.com
      const platformSuffixes = ['myshopify.com', 'vtexcommercestable.com.br', 'myvtex.com', 'wixsite.com'];
      for (const suffix of platformSuffixes) {
        const suffixParts = suffix.split('.');
        // Get the last N parts of the hostname (e.g., last 2 parts for 'myshopify.com')
        const domainTail = parts.slice(-suffixParts.length).join('.');

        // Check if the tail exactly matches the platform suffix
        // and there are additional parts for the store identifier
        if (domainTail === suffix && parts.length > suffixParts.length) {
          // Include store identifier + platform suffix
          // e.g., ['secure', 'mystore', 'myshopify', 'com'] -> '.mystore.myshopify.com'
          return `.${parts.slice(-(suffixParts.length + 1)).join('.')}`;
        }
      }

      // Simple heuristic: if TLD is 2 chars and second-level is short (<=3 chars),
      // it's likely a multi-part TLD like .com.br, .co.uk
      const tld = parts[parts.length - 1];
      const secondLevel = parts[parts.length - 2];
      if (parts.length > 2 && tld.length === 2 && secondLevel.length <= 3) {
        // Multi-part TLD: take last 3 parts (e.g., store.com.br)
        return `.${parts.slice(-3).join('.')}`;
      }

      // Regular TLD: take last 2 parts (e.g., example.com)
      return `.${parts.slice(-2).join('.')}`;
    } catch (e) {
      return null;
    }
  }
}
exports.Page = Page;