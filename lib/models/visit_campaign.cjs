"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.VisitCampaign = void 0;
var _utm = require("./utm");
// The campaign parameters display rules can target. `utm_term` and `utm_content` are not
// among them, so a link carrying only those does not stand for a campaign here.
const RULE_KEYS = ['source', 'medium', 'campaign'];
const STORAGE_KEY = 'hellotext:visit:campaign';

/**
 * The campaign this visit arrived with, remembered for as long as the tab lives: the same
 * span as the other visit signals.
 *
 * Display rules read it when the URL no longer carries the parameters, which is the common
 * case: the visitor moves past the landing page, or the site strips them from the URL once
 * its analytics have read them. Persisted attribution answers a different question and is
 * left alone: `hello_utm` still records only a complete source and medium pair, and still
 * outlives the visit.
 */
class VisitCampaign {
  static remembered = {};

  // Called once per document; a later initialize on the same page keeps what it holds.
  static load() {
    this.remembered = this.readStored();
  }

  /**
   * The campaign on the current URL, which becomes the visit's campaign, or else the one the
   * visit already holds. Hash-routed stores carry it after the hash route (`#/…?utm_source=`),
   * and the query string wins when both have one.
   */
  static current() {
    const hashSearch = window.location.hash?.match(/^#!?\/[^?]*\?(.*)$/)?.[1];
    const query = this.ruleParams(_utm.UTM.paramsFrom(window.location.search));
    const current = Object.keys(query).length ? query : this.ruleParams(_utm.UTM.paramsFrom(hashSearch));
    this.remember(current);
    return Object.keys(current).length ? current : this.ruleParams(this.remembered);
  }
  static remember(params) {
    const campaign = this.ruleParams(params);
    if (Object.keys(campaign).length === 0) return;
    this.remembered = campaign;
    try {
      window.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(campaign));
    } catch (_) {
      // Storage may be unavailable in privacy-restricted browser contexts.
    }
  }

  // Only the parameters rules can target, trimmed, without the blanks. Capitalization and `+`
  // are left alone here and settled when the values are compared, so the campaign a rule
  // holds reads the way the merchant wrote it.
  static ruleParams(params) {
    return Object.fromEntries(RULE_KEYS.flatMap(key => {
      const value = typeof params?.[key] === 'string' ? params[key].trim() : '';
      return value === '' ? [] : [[key, value]];
    }));
  }
  static readStored() {
    try {
      const stored = JSON.parse(window.sessionStorage?.getItem(STORAGE_KEY) || '{}');
      if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return {};
      return Object.fromEntries(Object.entries(stored).filter(([key, value]) => RULE_KEYS.includes(key) && typeof value === 'string'));
    } catch (_) {
      return {};
    }
  }
}
exports.VisitCampaign = VisitCampaign;