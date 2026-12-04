"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
var _stimulus = require("@hotwired/stimulus");
var _popups = _interopRequireDefault(require("../api/popups"));
var _sanitize_html = require("../core/sanitize_html");
var _hellotext = _interopRequireDefault(require("../hellotext"));
var _popup = require("../models/popup");
var _popup_display_rules = require("../models/popup_display_rules");
var _utm = require("../models/utm");
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
// Caps the wait for a stalled worker or identity request so the popup always continues.
const PUSH_SUBSCRIPTION_TIMEOUT = 15000;
const PUSH_LOADING_DOT_INTERVAL = 450;
const PUSH_LOADING_LABEL = 'Enable notifications';

// The popup report counts, for each step, the browsers that saw it, started filling it in and
// moved on from it. Sending the last step is the submission, which the server counts as that
// step's completion, so the last step never reports popup.step_completed.
const STEP_VIEWED = 'popup.step_viewed';
const STEP_STARTED = 'popup.step_started';
const STEP_COMPLETED = 'popup.step_completed';

/**
 * An input rendered by the popup's server-side field components.
 *
 * @typedef {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} PopupInput
 */

/**
 * Identity used for completion copy and for locating the field to edit.
 * A backend destination may have no matching input in the rendered form.
 *
 * @typedef {Object} PopupIdentity
 * @property {PopupInput | undefined} input - Field associated with the destination.
 * @property {'email' | 'phone'} kind - Field kind, distinct from the delivery channel.
 * @property {string} value - Destination to display to the visitor.
 */

/**
 * Collected values retain both field lookup and their original step grouping.
 * Checkbox values are booleans; other field values remain strings.
 *
 * @typedef {Object} PopupSubmissionPayload
 * @property {string} [email] - Email input value for backend identity handling.
 * @property {string} [phone] - Phone input value for backend identity handling.
 * @property {Object} metadata
 * @property {Object<string, *>} metadata.capture - Capture metadata supplied by the server.
 * @property {Object<string, string | boolean>} metadata.fields - Values keyed by field identifier.
 * @property {Array<{id: string, name: string, fields: Object<string, string | boolean>}>} metadata.steps
 */

/**
 * A backend validation error, optionally associated with a built-in or custom field.
 *
 * @typedef {Object} PopupSubmissionError
 * @property {string} [parameter] - Built-in field kind or custom property identifier.
 * @property {string} [description] - Message suitable for displaying to the visitor.
 */

/**
 * Controls a dashboard popup rendered by Popup::RuntimeComponent on merchant sites.
 *
 * The server owns the markup, styling, and initial hidden attributes: the bubble,
 * dialog, later steps, and completion state arrive hidden. This controller chooses
 * when to reveal them and manages the visitor's progress through the existing DOM.
 * State initialized here belongs to one controller instance, not persistent storage.
 *
 * A successful submission opens the completion screen even when verification is
 * pending. The backend owns delivery routing and verification; this controller
 * displays the returned state and requests resends or cancellation using its token.
 *
 * Targets:
 * - bubble: Launcher shown before the popup when bubble mode is enabled.
 * - dialog: Popup dialog/surface wrapper.
 * - step: Sequential form steps.
 * - completed: Completion state shown after submission.
 * - input: User-entered popup fields.
 * - submitButton: Step buttons disabled while the submission is in flight.
 * - globalError: Submission errors that cannot be shown beside an input.
 * - resendButton: Delivery resend action and its localized countdown label.
 * - changeDestinationButton: Action that returns to the delivered-to identity field.
 * - deliveryCopy: Completion headline and description shown when a delivery is queued.
 * - pushDeliveryCopy: Server-rendered completion copy shown in place of deliveryCopy when the
 *   popup coupon was sent by push, because the merchant's copy names the verification channel.
 * - noDeliveryCopy: Server-rendered completion copy shown when no delivery is required.
 * - pushRequired: Step shown when a required Push field was checked but the browser did not
 *   grant permission. The contact is already saved; the reward waits for Push.
 * - pushRequiredBrowser: How to allow notifications, one per browser (`data-push-browser`).
 * - pushRequiredError: Shown when the retry still finds notifications blocked.
 *
 * Values:
 * - capture: Capture metadata supplied by the server and included in submissions.
 * - device: Popup device targeting.
 * - hasBubble: Whether the popup starts from a bubble.
 * - id: Public popup identifier.
 * - linked: Set by the SDK when a short link opened the popup. The visitor asked for
 *   it, so the dialog opens immediately on any device, skipping the bubble.
 * - rules: Page-scoped display rules that survived server-side evaluation.
 */
class _default extends _stimulus.Controller {
  static targets = ['bubble', 'dialog', 'step', 'completed', 'input', 'submitButton', 'globalError', 'resendButton', 'changeDestinationButton', 'deliveryCopy', 'pushDeliveryCopy', 'noDeliveryCopy', 'pushRequired', 'pushRequiredBrowser', 'pushRequiredError'];
  static values = {
    capture: Object,
    device: String,
    hasBubble: Boolean,
    id: String,
    linked: Boolean,
    rules: Object
  };

  /**
   * Establish progress and preserve the original resend label once per instance.
   * Keeping this outside connect() avoids resetting progress or capturing the
   * temporary countdown text when Stimulus reconnects the same controller.
   *
   * @returns {void}
   */
  initialize() {
    this.stepIndex = 0;
    this.trackingSteps = new Set();
    this.resendLabel = this.hasResendButtonTarget ? this.resendButtonTarget.textContent.trim() : '';
    this.rules = new _popup_display_rules.PopupDisplayRules(this.rulesValue);
    this.connectedAt = this.pageStartedAt();
  }

  /**
   * Announce that the popup has joined the DOM before applying the display policy.
   * Mounting does not imply dialog visibility: the server supplies hidden markup,
   * and device targeting or bubble mode may keep the dialog closed.
   *
   * @returns {void}
   */
  connect() {
    _hellotext.default.eventEmitter.dispatch('popup:mounted');
    this.hideUnsupportedPushFields();
    // A popup whose reward requires Push is pointless where Push cannot work (an iPhone tab
    // without a Home Screen installation, or a business without Push), so it is not shown.
    if (this.requiredPushUnavailable) this.dismissed = true;
    this.syncRequiredPush = this.syncRequiredPush.bind(this);
    this.element.addEventListener('change', this.syncRequiredPush);
    this.trackStepStart = this.trackStepStart.bind(this);
    this.element.addEventListener('input', this.trackStepStart);
    this.syncRequiredPush();
    this.requireBirthdays();
    // Another tab may have sent or closed this popup while its HTML was loading, before the
    // storage listener below existed. Keep it hidden instead of opening it.
    if (!this.linkedValue && !this.submissionId && _popup.Popup.finished(this.idValue)) {
      this.dismissed = true;
    }
    this.deviceMatches = this.matchesDevice();
    this.watchNavigation();
    this.watchActivities();
    this.evaluateDisplay();
    this.watchMeasurements();
    this.reportActivity();
    this.closeIfFinishedElsewhere = this.closeIfFinishedElsewhere.bind(this);
    window.addEventListener('storage', this.closeIfFinishedElsewhere);
    window.addEventListener('pageshow', this.closeIfFinishedElsewhere);
  }

  /**
   * Stop the countdown interval when detached so it does not keep updating old DOM.
   * A detached popup no longer holds back the Smart Alert.
   *
   * @returns {void}
   */
  disconnect() {
    this.stopResendCooldown();
    this.stopWatchingMeasurements();
    this.stopWatchingNavigation();
    this.stopWatchingActivities();
    window.removeEventListener('storage', this.closeIfFinishedElsewhere);
    window.removeEventListener('pageshow', this.closeIfFinishedElsewhere);
    this.element.removeEventListener('change', this.syncRequiredPush);
    this.element.removeEventListener('input', this.trackStepStart);
    this.reportActivity(false);
  }
  pageStartedAt() {
    if (Number.isFinite(_hellotext.default.pageStartedAt)) return _hellotext.default.pageStartedAt;
    const timeOrigin = window.performance?.timeOrigin;
    return Number.isFinite(timeOrigin) && timeOrigin <= Date.now() ? timeOrigin : Date.now();
  }

  /**
   * Merchant sites can be SPAs. Re-check client-side page/session rules whenever their
   * route changes, including History API navigation which does not emit a browser event.
   * The wrapper is restored only when it is still ours, so a later integration is never
   * overwritten during cleanup.
   */
  watchNavigation() {
    if (this.onNavigation) return;
    this.lastRoute = this.pageRoute();
    this.onNavigation = () => this.scheduleNavigationEvaluation();
    window.addEventListener('popstate', this.onNavigation);
    window.addEventListener('hashchange', this.onNavigation);
    window.addEventListener('turbo:load', this.onNavigation);
    window.addEventListener('turbo:render', this.onNavigation);
    if (this.rules.needsTitle && document.head) {
      this.titleObserver = new MutationObserver(() => this.scheduleNavigationEvaluation());
      this.titleObserver.observe(document.head, {
        childList: true,
        characterData: true,
        subtree: true
      });
    }
    if (this.element.hasAttribute('data-hellotext-popup-managed-navigation')) {
      window.addEventListener('hellotext:popup-history-change', this.onNavigation);
      return;
    }
    const originalPushState = window.history.pushState;
    const originalReplaceState = window.history.replaceState;
    let navigationActive = true;
    this.originalPushState = originalPushState;
    this.originalReplaceState = originalReplaceState;
    this.stopNavigationWrapper = () => {
      navigationActive = false;
    };
    this.patchedPushState = (...args) => {
      const result = originalPushState.apply(window.history, args);
      if (navigationActive) this.scheduleNavigationEvaluation();
      return result;
    };
    this.patchedReplaceState = (...args) => {
      const result = originalReplaceState.apply(window.history, args);
      if (navigationActive) this.scheduleNavigationEvaluation();
      return result;
    };
    window.history.pushState = this.patchedPushState;
    window.history.replaceState = this.patchedReplaceState;
  }

  // Every navigation re-checks the rules, because a query string or title can change while the
  // route stays the same: going back from `/sale?utm_campaign=b` to `/sale?utm_campaign=a`, or a
  // SPA retitling its page. Only a changed route counts as a new page and restarts time on page.
  scheduleNavigationEvaluation() {
    if (this.navigationTimer) return;
    this.navigationTimer = setTimeout(() => {
      this.navigationTimer = undefined;
      const route = this.pageRoute();
      if (route !== this.lastRoute) {
        _hellotext.default.recordPageView();
        this.connectedAt = Date.now();
      }
      this.lastRoute = route;
      // The visit's campaign follows the URL whether or not this popup still has a display to
      // decide. One already shown or dismissed here must not leave the next page judged by
      // the campaign the visitor has since moved on from.
      this.currentUtmParams();
      if (!this.displayed) this.reevaluateDisplay();
    });
  }
  pageRoute() {
    return _hellotext.default.pageRoute();
  }
  stopWatchingNavigation() {
    this.stopNavigationWrapper?.();
    this.stopNavigationWrapper = undefined;
    this.titleObserver?.disconnect();
    this.titleObserver = undefined;
    if (this.onNavigation) {
      window.removeEventListener('popstate', this.onNavigation);
      window.removeEventListener('hashchange', this.onNavigation);
      window.removeEventListener('turbo:load', this.onNavigation);
      window.removeEventListener('turbo:render', this.onNavigation);
      window.removeEventListener('hellotext:popup-history-change', this.onNavigation);
      this.onNavigation = undefined;
    }
    if (this.navigationTimer) {
      clearTimeout(this.navigationTimer);
      this.navigationTimer = undefined;
    }
    if (window.history.pushState === this.patchedPushState) {
      window.history.pushState = this.originalPushState;
    }
    if (window.history.replaceState === this.patchedReplaceState) {
      window.history.replaceState = this.originalReplaceState;
    }
    this.patchedPushState = undefined;
    this.patchedReplaceState = undefined;
    this.originalPushState = undefined;
    this.originalReplaceState = undefined;
  }

  /**
   * Scroll depth and time on page only grow, so a popup gated on them cannot be decided
   * once on connect. Watching starts only when a rule actually needs a measurement, so a
   * popup without one adds no listeners and no timer.
   */
  watchMeasurements() {
    if (this.displayed || !this.rules.needsMeasurements) return;
    this.onScroll = () => this.reevaluateDisplay();
    window.addEventListener('scroll', this.onScroll, {
      passive: true
    });
    this.measurementTimer = setInterval(() => this.reevaluateDisplay(), 1000);
  }
  stopWatchingMeasurements() {
    if (this.onScroll) {
      window.removeEventListener('scroll', this.onScroll);
      this.onScroll = undefined;
    }
    if (this.measurementTimer) {
      clearInterval(this.measurementTimer);
      this.measurementTimer = undefined;
    }
  }
  watchActivities() {
    if (this.displayed || !this.rules.needsActivities || this.onActivity) return;
    this.onActivity = () => this.reevaluateDisplay();
    _hellotext.default.on('activity:occurred', this.onActivity);
  }
  stopWatchingActivities() {
    if (!this.onActivity) return;
    _hellotext.default.removeEventListener('activity:occurred', this.onActivity);
    this.onActivity = undefined;
  }

  /**
   * Close this popup when the visitor sent or closed it in another tab, or on another page
   * before going back to this one from the browser's back-forward cache. A popup this
   * page sent keeps its completion step, and a short link keeps the popup it opened.
   *
   * @param {StorageEvent | PageTransitionEvent} event
   * @returns {void}
   */
  closeIfFinishedElsewhere(event) {
    if (event.type === 'storage' && event.key !== _popup.Popup.finishedKey(this.idValue)) return;
    if (event.type === 'pageshow' && !event.persisted) return;
    if (this.submissionId || this.linkedValue || this.dismissed) return;
    if (_popup.Popup.finished(this.idValue)) this.close();
  }

  /**
   * Replace the launcher with the dialog inside an already eligible popup.
   * Subscribers are notified when the dialog is revealed, not when the bubble appears.
   *
   * @param {Event} [event] - Optional launcher interaction whose default action is prevented.
   * @returns {void}
   */
  open(event) {
    if (event) event.preventDefault();
    if (this.hasBubbleTarget) this.bubbleTarget.hidden = true;
    this.dialogTarget.hidden = false;
    _hellotext.default.eventEmitter.dispatch('popup:opened');
    this.reportActivity();
    this.trackStepView();
  }

  /**
   * Dismiss the entire popup and remember that choice in this browser, so later page
   * loads skip it like a sent popup. A short link still opens it.
   * Closing changes visibility; it does not cancel a submission or its delivery.
   *
   * @param {Event} [event] - Optional close-button interaction.
   * @returns {void}
   */
  close(event) {
    if (event) event.preventDefault();
    this.dismissed = true;
    _popup.Popup.markFinished(this.idValue);
    this.dialogTarget.hidden = true;
    if (this.hasBubbleTarget) this.bubbleTarget.hidden = true;
    this.element.hidden = true;
    _hellotext.default.eventEmitter.dispatch('popup:closed');
    this.reportActivity();
  }

  /**
   * Dismiss the popup with the Escape key, only while the popup and its dialog are showing, so Escape on the
   * page never hides the launcher bubble or reacts to a key another control already handled.
   *
   * @param {KeyboardEvent} event - Escape keydown reaching the window.
   * @returns {void}
   */
  closeOnEscape(event) {
    // Chrome's autofill fires a bare keydown with no key when a suggestion is picked. Stimulus only filters
    // real KeyboardEvents by key, so require an actual Escape here.
    if (event.key !== 'Escape' || this.element.hidden || this.dialogTarget.hidden || event.defaultPrevented || event.isComposing) return;
    this.close(event);
  }

  /**
   * Validate the current step before advancing, or submit if this is the final step.
   * Clear previous server validity errors first so corrected values can be checked.
   *
   * @param {Event} [event] - Optional step-button interaction.
   * @returns {Promise<void>}
   */
  async next(event) {
    if (event) event.preventDefault();
    if (this.advancingStep) return;
    this.advancingStep = true;
    try {
      this.clearCustomValidity();
      if (!this.currentStepValid()) {
        this.showErrorMessages(this.currentStepInputs);
        return;
      }
      this.clearErrorMessages(this.currentStepInputs);
      await this.subscribeForPushOnCurrentStep();
      if (this.stepIndex < this.stepTargets.length - 1) {
        this.trackStep(STEP_COMPLETED, this.stepTargets[this.stepIndex]);
        this.showStep(this.stepIndex + 1);
        return;
      }
      await this.submit();
    } finally {
      this.advancingStep = false;
    }
  }

  /**
   * Send the collected steps only after the final step passes validation.
   * Earlier form submissions act as Next, preserving the same progression for Enter
   * and button clicks. Failures leave the form available for a deliberate retry.
   *
   * @param {Event} [event] - Optional form submission or final-button interaction.
   * @returns {Promise<void>}
   */
  async submit(event) {
    if (event) event.preventDefault();
    if (this.submitting) return;
    this.clearCustomValidity();
    if (this.stepIndex < this.stepTargets.length - 1) {
      await this.next();
      return;
    }
    if (!this.currentStepValid()) {
      this.showErrorMessages(this.currentStepInputs);
      return;
    }
    this.clearErrorMessages(this.currentStepInputs);
    this.clearGlobalError();
    this.submitting = true;
    this.submitButtonTargets.forEach(button => {
      button.disabled = true;
    });
    let awaitingPush = false;
    try {
      await this.subscribeForPushOnCurrentStep();
      // Sent anyway, so the contact is saved; the server holds the reward until Push is granted.
      awaitingPush = this.requiredPushPending;
      const payload = this.submissionPayload();
      const response = await _popups.default.submit(this.idValue, payload, this.idempotencyKeyFor(payload));
      if (response.failed) {
        await this.handleSubmissionError(response);
        return;
      }

      // Keep the backend's chosen route and action token together. Resend and edit
      // must act on this accepted submission, even if a fallback route was selected.
      const submission = await response.json();
      // A visitor still waiting for Push may come back for the reward, so a sent popup is
      // remembered only once it is complete. Closing it is still remembered, as always.
      if (!awaitingPush) _popup.Popup.markFinished(this.idValue);
      this.submissionId = submission.id;
      this.submissionVerificationState = submission.verification_state;
      this.submissionActionToken = submission.action_token;
      this.submissionDeliveryStatus = submission.delivery_status;
      this.submissionDeliveryChannel = submission.delivery_channel;
      this.submissionDestination = submission.destination;
      this.submissionCouponPush = submission.coupon_push === true;
      this.resetSubmissionRequest();
    } catch (_) {
      // The server may have accepted a request whose response was lost. Retain the
      // payload's idempotency key so another attempt can recover that submission.
      this.showGlobalError();
      return;
    } finally {
      this.submitting = false;
      this.submitButtonTargets.forEach(button => {
        button.disabled = false;
      });
      this.syncRequiredPush();
    }
    if (awaitingPush) this.showPushRequired();else this.showCompleted();
  }

  /**
   * Show how to allow notifications in this browser, after the contact was saved without
   * the reward because a required Push field was not granted.
   *
   * @returns {void}
   */
  showPushRequired() {
    if (!this.hasPushRequiredTarget) return this.showCompleted();
    this.stepTargets.forEach(step => {
      step.hidden = true;
    });
    this.completedTarget.hidden = true;
    if (this.hasPushRequiredErrorTarget) this.pushRequiredErrorTarget.hidden = true;
    const browser = _popup.Popup.browser();
    const matches = this.pushRequiredBrowserTargets.some(block => block.dataset.pushBrowser === browser);
    this.pushRequiredBrowserTargets.forEach(block => {
      block.hidden = block.dataset.pushBrowser !== (matches ? browser : 'other');
    });
    this.pushRequiredTarget.hidden = false;
  }

  /**
   * Ask for Push again from the visitor's click: the browser prompts again when the earlier
   * prompt was dismissed, and a permission allowed from the site settings is picked up.
   * Once granted, the popup is sent again with the subscription and the reward is delivered.
   *
   * @param {Event} [event] - Click on the retry button.
   * @returns {Promise<void>}
   */
  async retryPush(event) {
    if (event) event.preventDefault();
    if (this.submitting || this.pushSubscriptionPromise) return;
    if (this.hasPushRequiredErrorTarget) this.pushRequiredErrorTarget.hidden = true;
    const permission = typeof Notification === 'undefined' ? 'denied' : Notification.permission;
    if (permission !== 'denied') {
      this.pushPermissionState = null;
      await this.subscribeForPush(event?.currentTarget ? [event.currentTarget] : []);
    }
    if (this.pushPermissionState !== 'granted') {
      if (this.hasPushRequiredErrorTarget) this.pushRequiredErrorTarget.hidden = false;
      return;
    }
    this.pushRequiredTarget.hidden = true;
    await this.submit();
    // A failed send leaves the visitor on this step, with the popup's error, to try again.
    if (this.completedTarget.hidden) this.pushRequiredTarget.hidden = false;
  }

  /**
   * Replace the step button text while the browser permission prompt is open. Dots appear one
   * at a time and disappear, so the visitor can see the popup is waiting for their answer. The
   * reserved dots keep the button width still while the dots change.
   *
   * @param {HTMLElement[]} buttons - Step buttons that are disabled for the request.
   * @returns {() => void} Restores each button's original content, sanitized, and accessibility state.
   */
  showPushLoading(buttons) {
    const label = this.element.dataset.pushLoadingLabel || PUSH_LOADING_LABEL;
    const saved = buttons.map(button => ({
      button,
      content: button.innerHTML,
      busy: button.getAttribute('aria-busy')
    }));
    const shown = document.createElement('span');
    const reserved = document.createElement('span');
    reserved.setAttribute('aria-hidden', 'true');
    reserved.style.visibility = 'hidden';
    let count = 0;
    const render = () => {
      count = (count + 1) % 4;
      shown.textContent = '.'.repeat(count);
      reserved.textContent = '.'.repeat(3 - count);
    };
    buttons.forEach(button => {
      button.replaceChildren(document.createTextNode(label), shown, reserved);
      button.setAttribute('aria-busy', 'true');
    });
    render();
    const interval = setInterval(render, PUSH_LOADING_DOT_INTERVAL);
    return () => {
      clearInterval(interval);
      saved.forEach(({
        button,
        content,
        busy
      }) => {
        (0, _sanitize_html.setSanitizedButtonContent)(button, content);
        if (busy === null) button.removeAttribute('aria-busy');else button.setAttribute('aria-busy', busy);
      });
    };
  }

  /**
   * Request Push permission directly from the visitor's step-button activation.
   * Permission denial, dismissal, browser errors, and registration failures never
   * block popup progress; the backend chooses the available fallback route.
   *
   * @returns {Promise<void>}
   */
  async subscribeForPushOnCurrentStep() {
    const optedIn = this.currentStepInputs.some(input => input.dataset.popupFieldKind === 'push' && input.checked);
    if (!optedIn || this.pushPermissionState) return;
    const currentButtons = this.stepTargets[this.stepIndex]?.querySelectorAll('[data-hellotext--popup-target~="submitButton"], [data-action~="click->hellotext--popup#next"]') || [];
    return this.subscribeForPush(Array.from(currentButtons));
  }

  /**
   * Subscribe this browser to Push, showing the loading label on the buttons that asked for it.
   * Must be called from a click so the browser shows its permission prompt.
   *
   * @param {HTMLElement[]} triggers - Buttons disabled and labeled while the prompt is open.
   * @returns {Promise<void>}
   */
  async subscribeForPush(triggers) {
    if (!_hellotext.default.push) return;
    if (this.pushSubscriptionPromise) return this.pushSubscriptionPromise;
    const buttons = triggers.map(button => ({
      button,
      disabled: button.disabled
    }));
    buttons.forEach(({
      button
    }) => {
      button.disabled = true;
    });
    const stopLoading = this.showPushLoading(buttons.map(({
      button
    }) => button));

    // Calling subscribe before the first await preserves browser user activation.
    const permissionAtClick = typeof Notification === 'undefined' ? 'default' : Notification.permission;
    let subscription;
    try {
      subscription = _hellotext.default.push.subscribe();
    } catch (_) {
      this.pushPermissionState = permissionAtClick === 'denied' ? 'denied' : 'registration_failed';
      stopLoading();
      buttons.forEach(({
        button,
        disabled
      }) => {
        button.disabled = disabled;
      });
      return;
    }
    let timeout;
    const timedOut = new Promise(resolve => {
      timeout = setTimeout(() => {
        this.pushPermissionState ||= 'registration_failed';
        resolve();
      }, PUSH_SUBSCRIPTION_TIMEOUT);
    });
    const settled = subscription.then(response => {
      this.pushPermissionState = response?.failed ? 'registration_failed' : typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'granted' : permissionAtClick === 'denied' ? 'denied' : 'dismissed';
    }).catch(() => {
      this.pushPermissionState = typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'denied' : typeof Notification !== 'undefined' && Notification.permission === 'default' ? 'dismissed' : 'registration_failed';
    });
    this.pushSubscriptionPromise = Promise.race([settled, timedOut]).finally(() => {
      clearTimeout(timeout);
      stopLoading();
      buttons.forEach(({
        button,
        disabled
      }) => {
        button.disabled = disabled;
      });
      this.pushSubscriptionPromise = null;
    });
    return this.pushSubscriptionPromise;
  }

  /**
   * A required Push field the SDK hid because the server or the browser cannot use Push.
   *
   * @returns {boolean}
   */
  get requiredPushUnavailable() {
    return this.inputTargets.some(input => input.dataset.popupFieldKind === 'push' && input.required && input.disabled);
  }

  /**
   * A required Push field the visitor checked, while the browser has not granted Push.
   *
   * @returns {boolean}
   */
  get requiredPushPending() {
    const required = this.inputTargets.some(input => input.dataset.popupFieldKind === 'push' && input.required && !input.disabled && input.checked);
    return required && this.pushPermissionState !== 'granted';
  }

  /**
   * Keep each step's button disabled while a required Push field on that step is
   * unchecked, so the visitor has to opt in to Push before going on. A Push field
   * hidden because the browser cannot use Push is disabled and never blocks the step.
   * A request in flight keeps its own disabled state.
   *
   * @returns {void}
   */
  syncRequiredPush() {
    if (this.submitting || this.pushSubscriptionPromise) return;
    this.stepTargets.forEach(step => {
      const missing = this.inputsForStep(step).some(input => {
        return input.dataset.popupFieldKind === 'push' && input.required && !input.disabled && !input.checked;
      });
      step.querySelectorAll('[data-hellotext--popup-target~="submitButton"], [data-action~="click->hellotext--popup#next"]').forEach(button => {
        button.disabled = missing;
      });
    });
  }

  /**
   * Hide and clear Push fields when the server or browser marks them unavailable.
   *
   * @returns {void}
   */
  hideUnsupportedPushFields() {
    this.inputTargets.filter(input => input.dataset.popupFieldKind === 'push').forEach(input => {
      if (input.dataset.popupPushAvailable === 'true' && _hellotext.default.push) return;
      input.checked = false;
      // A disabled input stays out of constraint validation once hidden.
      input.disabled = true;
      const field = input.closest('.hellotext--popup-field') || input.parentElement;
      if (field) field.hidden = true;
    });
  }

  /**
   * Decide the display again after connect, as time, scroll, an activity or a navigation
   * changes the page. connect() reported the popup inactive when its rules did not match
   * yet, so a popup revealed now reports its activity too: the Smart Alert stands down
   * while it is open instead of asking for Push alongside it.
   *
   * @returns {void}
   */
  reevaluateDisplay() {
    const displayed = this.displayed;
    this.evaluateDisplay();
    if (this.displayed && !displayed) this.reportActivity();
  }

  /**
   * Apply dismissal and viewport eligibility before revealing any popup surface.
   * Hide the root on rejection so this also works after a previously visible mount.
   * A popup opened from a short link ignores device targeting and display rules.
   *
   * @returns {void}
   */
  evaluateDisplay() {
    if (this.dismissed || !this.linkedValue && !this.deviceMatches) {
      this.element.hidden = true;
      return;
    }
    if (this.displayed) return;
    if (!this.linkedValue && !this.rules.matches(this.pageContext())) {
      this.element.hidden = true;
      return;
    }

    // A popup counts as shown only once it actually displays. Rules matching is not
    // enough: a visitor who never scrolls far enough never sees it.
    this.displayed = true;
    this.stopWatchingMeasurements();
    this.stopWatchingActivities();
    this.showInitialState();
  }
  pageContext() {
    return {
      url: window.location.href,
      path: window.location.pathname,
      hash: window.location.hash,
      title: document.title,
      referrer: document.referrer || undefined,
      scrollDepth: this.scrollDepth(),
      timeOnPage: Math.floor((Date.now() - this.connectedAt) / 1000),
      pageViews: _hellotext.default.pageViews,
      language: this.browserLanguage(),
      visitorType: _hellotext.default.visitorType,
      browser: this.browserName(),
      utm: this.currentUtmParams(),
      activities: _hellotext.default.activities
    };
  }

  /**
   * The campaign this visit arrived with. A URL carrying source, medium or campaign answers
   * for itself and becomes the visit's campaign, so a SPA route that adds parameters is
   * picked up at the next evaluation.
   *
   * Without any of them in the URL the campaign the visit started with still applies, which
   * is what keeps a rule true after the site navigates past its landing URL or strips the
   * parameters from it. Persisted attribution is deliberately not the fallback: `hello_utm`
   * outlives the visit by years and would let an old campaign target a visitor who arrived
   * from somewhere else entirely.
   *
   * The URL's parameters replace the remembered ones rather than merging with them, so a
   * rule never pairs the source of one campaign with the name of another.
   */
  currentUtmParams() {
    const hashSearch = window.location.hash.match(/^#!?\/[^?]*\?(.*)$/)?.[1];
    const hashCampaign = this.popupUtmParams(_utm.UTM.paramsFrom(hashSearch));
    const queryCampaign = this.popupUtmParams(_utm.UTM.paramsFrom(window.location.search));
    const current = Object.keys(queryCampaign).length > 0 ? queryCampaign : hashCampaign;
    if (Object.keys(current).length > 0) {
      _hellotext.default.rememberVisitCampaign(current);
      return current;
    }
    return this.popupUtmParams(_hellotext.default.visitCampaign);
  }

  // Only the three parameters Rules can target, without the blanks. Capitalization and `+`
  // are left alone here and settled when the values are compared, so the campaign a rule
  // holds reads the way the merchant wrote it.
  popupUtmParams(params) {
    return Object.fromEntries(Object.entries(params || {}).flatMap(([key, value]) => {
      if (!['source', 'medium', 'campaign'].includes(key) || typeof value !== 'string') return [];
      return value.trim() === '' ? [] : [[key, value.trim()]];
    }));
  }

  /**
   * Names the browser, or nothing when it is not one of the four the catalog offers.
   *
   * User-Agent Client Hints answer this without parsing when they exist. Where they do not
   * — Safari and Firefox — the user agent string is the only source, and its order matters:
   * Edge claims to be Chrome, and Chrome claims to be Safari. Testing from the most
   * specific claim to the least is what keeps each from answering for the others.
   *
   * An unrecognised browser reports nothing rather than a guess, so `is` never matches on a
   * mistake and `is not` never excludes on one.
   */
  browserName() {
    const brands = window.navigator.userAgentData?.brands;
    if (Array.isArray(brands)) {
      const brand = brands.map(({
        brand
      }) => brand?.toLowerCase() || '');
      if (brand.some(name => name.includes('edge'))) return 'edge';
      if (brand.some(name => name.includes('opera') || name.includes('samsung'))) return undefined;
      if (brand.some(name => name.includes('chrome'))) return 'chrome';
    }
    const agent = window.navigator.userAgent?.toLowerCase() || '';
    if (/edg([ea]|ios)?\//.test(agent)) return 'edge';
    if (agent.includes('opr/') || agent.includes('opera/') || agent.includes('samsungbrowser/')) return undefined;
    if (agent.includes('firefox/') || agent.includes('fxios/')) return 'firefox';
    if (agent.includes('chrome/') || agent.includes('crios/')) return 'chrome';
    if (agent.includes('safari/')) return 'safari';
    return undefined;
  }
  browserLanguage() {
    const language = window.navigator.languages?.[0] || window.navigator.language;
    return language?.split('-')[0]?.toLowerCase();
  }

  /**
   * Percentage of the document the visitor has reached, counting the viewport itself. A
   * page shorter than the viewport has nothing to scroll, so it reads as fully seen rather
   * than dividing by zero.
   */
  scrollDepth() {
    const height = Math.max(document.documentElement.scrollHeight, window.innerHeight);
    const viewed = window.scrollY + window.innerHeight;
    return Math.max(0, Math.min(100, Math.round(viewed / height * 100)));
  }

  /**
   * Choose the launcher or immediate dialog without resetting entered form values.
   * Set both surface states explicitly because a reconnect can reuse modified DOM.
   * Bubble display alone does not emit the dialog's popup:opened event. A popup
   * opened from a short link skips the bubble.
   *
   * @returns {void}
   */
  showInitialState() {
    this.element.hidden = false;
    if (this.hasBubbleValue && this.hasBubbleTarget && !this.linkedValue) {
      this.bubbleTarget.hidden = false;
      this.dialogTarget.hidden = true;
      return;
    }
    if (this.hasBubbleTarget) this.bubbleTarget.hidden = true;
    this.dialogTarget.hidden = false;
    _hellotext.default.eventEmitter.dispatch('popup:opened');
    this.trackStepView();
  }

  /**
   * Reveal one existing step and leave completion, preserving all collected values.
   * Also used after confirmed cancellation to return to the destination's own step.
   *
   * @param {number} index - Zero-based index of a step in the rendered flow.
   * @returns {void}
   */
  showStep(index) {
    this.stepIndex = index;
    this.stepTargets.forEach((step, stepIndex) => {
      step.hidden = stepIndex !== index;
    });
    this.completedTarget.hidden = true;
    if (this.hasPushRequiredTarget) this.pushRequiredTarget.hidden = true;
    this.reportActivity();
    this.trackStepView();
  }

  /**
   * Replace the form steps with the result of an accepted submission.
   * Completion reflects the response received so far; it does not assert that
   * delivery or verification has finished, and it does not poll for later changes.
   *
   * @returns {void}
   */
  showCompleted() {
    this.stepTargets.forEach(step => {
      step.hidden = true;
    });
    this.interpolateCompletionCopy();
    this.configureCompletionActions();
    if (this.hasPushRequiredTarget) this.pushRequiredTarget.hidden = true;
    this.completedTarget.hidden = false;
    this.reportActivity();
  }

  /**
   * Report that the visitor sees the current step: the dialog shows it, not the bubble or the
   * completion.
   *
   * @returns {void}
   */
  trackStepView() {
    if (this.element.hidden || this.dialogTarget.hidden || !this.completedTarget.hidden) return;
    this.trackStep(STEP_VIEWED, this.stepTargets[this.stepIndex]);
  }

  /**
   * Report the visitor's first input in a step. Focus alone doesn't count.
   *
   * @param {InputEvent} event - Input from one of the popup's fields.
   * @returns {void}
   */
  trackStepStart(event) {
    const stepId = event.target?.dataset?.popupStepId;
    if (!stepId) return;
    this.trackStep(STEP_STARTED, this.stepTargets.find(step => step.dataset.stepId === stepId));
  }

  /**
   * Report a step's view, start or completion once per session, popup, step and local day. The
   * mark is written only when the server received the report, so a failed report is sent again
   * the next time. Tracking never breaks the popup.
   *
   * @param {string} action - popup.step_viewed, popup.step_started or popup.step_completed.
   * @param {HTMLElement} [step] - Step carrying a data-step-id attribute.
   * @returns {Promise<void>}
   */
  async trackStep(action, step) {
    const stepId = step?.dataset.stepId;
    if (!stepId) return;
    const key = `hellotext--popup--${this.idValue}--${stepId}--${action}`;
    const marker = `${_hellotext.default.session}:${this.localDate}`;
    if (this.trackingSteps.has(key) || _hellotext.default.readStorage('localStorage', key) === marker) return;
    this.trackingSteps.add(key);
    try {
      const response = await _hellotext.default.track(action, {
        popup_id: this.idValue,
        step_id: stepId,
        tracked_at: new Date().toISOString()
      });
      if (response?.succeeded) _hellotext.default.writeStorage('localStorage', key, marker);
    } catch (_) {
      // Tracking must never break the popup.
    } finally {
      this.trackingSteps.delete(key);
    }
  }
  get localDate() {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  }

  /**
   * Tell the SDK whether the visitor is still going through this popup: its dialog shows a
   * form step or the Push-required step. The Smart Alert waits for the popup, so the two never
   * ask for Push at the same time, and does not show on this page once the visitor is done.
   *
   * @fires hellotext--popup:activity
   * @param {boolean} [active] - Whether the visitor is still going through the popup.
   * @returns {void}
   */
  reportActivity(active = !this.element.hidden && !this.dialogTarget.hidden && this.completedTarget.hidden) {
    this.element.dispatchEvent(new CustomEvent('hellotext--popup:activity', {
      bubbles: true,
      detail: {
        active
      }
    }));
  }

  /**
   * Fill destination/channel placeholders while preserving the server's rich markup.
   * Replace text nodes from saved templates so visitor values stay text and a later
   * corrected destination can replace the original placeholders again.
   *
   * @returns {void}
   */
  interpolateCompletionCopy() {
    const identity = this.completedIdentity;
    if (!identity) return;
    const replacements = {
      destination: identity.value,
      channel: this.completionChannelLabel(this.submissionDeliveryChannel || identity.kind)
    };
    this.completionTextTemplates.forEach(({
      node,
      template
    }) => {
      node.nodeValue = template.replace(/\{(destination|channel)\}/g, (placeholder, key) => replacements[key] || placeholder);
    });
  }

  /**
   * Use localized, visitor-facing delivery copy for the channel placeholder.
   *
   * @param {string} channel - The delivery channel returned by the API.
   * @returns {string} Localized channel phrase when the runtime provides one.
   */
  completionChannelLabel(channel) {
    const label = this.element.dataset[`channelLabel${channel[0]?.toUpperCase()}${channel.slice(1)}`];
    return label || channel;
  }

  /**
   * Format a local identity for completion copy when backend route data is absent.
   * With a country selector the number matches what submissionPayload() sends; the
   * leading-zero removal applies only to the legacy popup prefix.
   *
   * @param {PopupInput} input - Email or phone field containing a string value.
   * @returns {string} Trimmed identity with the configured phone prefix when needed.
   */
  identityValue(input) {
    const value = this.inputValue(input).trim();
    if (!value) return '';
    if (input.dataset.popupFieldKind !== 'phone' || value.startsWith('+')) return value;
    const selectedPrefix = this.phoneCountryPrefix(input);
    if (selectedPrefix) return `${selectedPrefix}${this.phoneDigits(value)}`;
    const prefix = input.dataset.popupPhonePrefix;
    return prefix ? `${prefix}${value.replace(/^0+/, '')}` : value;
  }

  /**
   * Convert digits from other numeral systems (Arabic-Indic, full-width) to ASCII so the
   * backend can read them, leaving every other character as typed.
   *
   * @param {string} value - Phone number as typed.
   * @returns {string} The same text with ASCII digits.
   */
  asciiDigits(value) {
    const isDigit = char => /\p{Nd}/u.test(char);
    const asciiDigit = char => {
      let zero = char.codePointAt(0);
      const position = zero;
      while (isDigit(String.fromCodePoint(zero - 1))) zero -= 1;
      return (position - zero) % 10;
    };
    return value.replace(/\p{Nd}/gu, asciiDigit);
  }

  /**
   * Keep only the digits of a typed phone number, as ASCII.
   *
   * @param {string} value - Phone number as typed.
   * @returns {string} ASCII digits in their original order.
   */
  phoneDigits(value) {
    return this.asciiDigits(value).replace(/\D/g, '');
  }

  /**
   * Read the prefix chosen in the country selector rendered next to a phone field.
   * Popups served without a selector, such as to older SDKs, have none.
   *
   * @param {PopupInput} input - Phone field that may share a wrapper with a country selector.
   * @returns {string | undefined} International prefix such as "+598".
   */
  phoneCountryPrefix(input) {
    const select = input.closest('[data-popup-phone]')?.querySelector('[data-popup-phone-country]');
    return select?.selectedOptions?.[0]?.dataset.prefix;
  }

  /**
   * Show the chosen country in the closed selector. The select itself is transparent so
   * the visible label is the only place the compact "flag +prefix" text can be shown.
   *
   * @param {Event} event - Change event dispatched by the country select.
   * @returns {void}
   */
  selectPhoneCountry(event) {
    const select = event.target;
    const label = select.closest('[data-popup-phone]')?.querySelector('[data-popup-phone-country-label]');
    if (label) label.textContent = select.selectedOptions[0]?.dataset.label || '';
  }

  /**
   * Keep only what a phone number can hold (digits, spaces, `+ ( ) . -`) as the visitor
   * types or pastes. Digits from other numeral systems are kept and converted on submit.
   *
   * @param {InputEvent} event - Input event dispatched by the phone field.
   * @returns {void}
   */
  filterPhone(event) {
    const input = event.target;
    const filtered = input.value.replace(/[^\p{Nd}+() .\-]/gu, '');
    if (filtered !== input.value) input.value = filtered;
  }

  /**
   * A birthday is asked as Day / Month / Year selects that carry `required`; the field
   * the popup submits is a hidden ISO date. Requiring that field here, instead of in the
   * markup, lets an older SDK that cannot join the selects still submit the popup.
   *
   * @returns {void}
   */
  requireBirthdays() {
    this.element.querySelectorAll('[data-popup-birthday]').forEach(group => {
      const input = group.querySelector('[data-popup-field-kind="birthday"]');
      if (input) input.required = Boolean(group.querySelector('select[required]'));
    });
  }

  /**
   * Join the birthday's Day / Month / Year into the ISO date the popup submits. Days the
   * chosen month does not have are disabled, and a day that no longer fits is cleared,
   * so the joined date always exists. Until all three are chosen the date stays empty.
   *
   * @param {Event} event - Change event dispatched by one of the birthday selects.
   * @returns {void}
   */
  selectBirthday(event) {
    const group = event.target.closest('[data-popup-birthday]');
    const input = group?.querySelector('[data-popup-field-kind="birthday"]');
    if (!input) return;
    const part = name => group.querySelector(`[data-popup-birthday-part="${name}"]`);
    const [day, month, year] = ['day', 'month', 'year'].map(part);
    // Without a year, February keeps the 29th.
    const daysInMonth = month.value ? new Date(Date.UTC(Number(year.value) || 2000, Number(month.value), 0)).getUTCDate() : 31;
    Array.from(day.options).forEach(option => {
      if (option.value) option.disabled = Number(option.value) > daysInMonth;
    });
    if (Number(day.value) > daysInMonth) day.value = '';
    input.value = day.value && month.value && year.value ? `${year.value}-${month.value}-${day.value}` : '';
  }

  /**
   * Value sent to the API for a field. A phone number typed beside a country selector is
   * sent in international form so the backend does not assume the Business country.
   * Leading zeros are kept: whether a national zero belongs to the number depends on the
   * country, so the backend normalizes it. Everything else is sent as entered.
   *
   * @param {PopupInput} input - Field to read without mutating its value.
   * @returns {string | boolean} Submitted representation of the field.
   */
  submissionValue(input) {
    const value = this.inputValue(input);
    const prefix = input.dataset.popupFieldKind === 'phone' && this.phoneCountryPrefix(input);
    const entered = typeof value === 'string' ? value.trim() : '';
    if (!prefix || !entered) return value;
    if (entered.startsWith('+')) return this.asciiDigits(value);
    return `${prefix}${this.phoneDigits(entered)}`;
  }

  /**
   * Configure follow-up actions from the backend's delivery and verification state.
   * Contact-only submissions show saved-details copy. Queued, unverified deliveries
   * with an action token expose resend after the initial one-minute cooldown.
   *
   * @returns {void}
   */
  configureCompletionActions() {
    const deliveryRequired = this.submissionDeliveryStatus !== 'not_required';
    this.revealCompletionCopy(deliveryRequired);
    if (!deliveryRequired) {
      this.completedTarget.querySelector('[data-delivery-actions]')?.setAttribute('hidden', '');
      return;
    }
    const identity = this.completedIdentity;
    if (!identity) return;
    if (this.hasChangeDestinationButtonTarget) {
      this.changeDestinationButtonTarget.textContent = this.changeDestinationButtonTarget.dataset[`${identity.kind}Label`];
      this.changeDestinationButtonTarget.hidden = false;
    }
    if (this.submissionId && this.submissionActionToken && this.submissionDeliveryStatus === 'queued' && this.submissionVerificationState === 'unverified' && this.hasResendButtonTarget) {
      this.resendButtonTarget.hidden = false;
      this.startResendCooldown(60);
    }
  }

  /**
   * Request another delivery for the accepted submission using its action token.
   * No edited destination is sent: the backend retains ownership of the route.
   * Ignore repeated clicks while pending or cooling down; honor Retry-After on
   * success or rate limiting, and allow a manual retry after other failures.
   *
   * @param {Event} [event] - Optional resend-button interaction.
   * @returns {Promise<void>}
   */
  async resend(event) {
    if (event) event.preventDefault();
    if (!this.submissionId || !this.submissionActionToken || this.resendPending || this.resendCooldownActive) return;
    const identity = this.completedIdentity;
    if (!identity) return;
    this.resendPending = true;
    this.resendButtonTarget.disabled = true;
    try {
      const response = await _popups.default.resend(this.idValue, this.submissionId, this.submissionActionToken);
      const retryAfter = Number(response.data.headers?.get('Retry-After')) || 60;
      if (response.succeeded || response.data.status === 429) {
        this.startResendCooldown(retryAfter);
      } else {
        this.resendButtonTarget.disabled = false;
      }
    } catch (_) {
      this.resendButtonTarget.disabled = false;
    } finally {
      this.resendPending = false;
    }
  }

  /**
   * Cancel the accepted submission before allowing its destination to be edited.
   * Returning to the form before confirmation could create a replacement while the
   * previous submission remains deliverable. On failure, keep its state and the
   * completion screen; on success, focus the field matching the backend's route.
   *
   * @param {Event} [event] - Optional change-email or change-phone interaction.
   * @returns {Promise<void>}
   */
  async changeDestination(event) {
    if (event) event.preventDefault();
    if (!this.submissionId || !this.submissionActionToken || this.changeDestinationPending) return;
    const input = this.completedIdentity?.input;
    if (!input) return;
    const stepIndex = this.stepTargets.findIndex(step => step.dataset.stepId === input.dataset.popupStepId);
    if (stepIndex < 0) return;
    this.changeDestinationPending = true;
    this.changeDestinationButtonTarget.disabled = true;
    try {
      const response = await _popups.default.cancel(this.idValue, this.submissionId, this.submissionActionToken);
      if (response.failed) return;

      // The cancelled submission no longer counts. Sending the corrected one marks it again.
      _popup.Popup.forgetFinished(this.idValue);
      this.stopResendCooldown();
      this.submissionId = null;
      this.submissionActionToken = null;
      this.submissionVerificationState = null;
      this.submissionDeliveryStatus = null;
      this.submissionDeliveryChannel = null;
      this.submissionDestination = null;
      this.submissionCouponPush = false;
      this.resetSubmissionRequest();
      this.showStep(stepIndex);
      input.focus();
    } catch (_) {
      // Keep Completed visible when cancellation cannot be confirmed. Starting
      // a replacement submission before that boundary could deliver twice.
    } finally {
      this.changeDestinationPending = false;
      this.changeDestinationButtonTarget.disabled = false;
    }
  }

  /**
   * Replace any countdown and immediately reflect its remaining time in the button.
   * Store a deadline rather than decrementing a counter so delayed timer callbacks
   * do not lengthen the cooldown when the browser throttles background tabs.
   *
   * @param {number} seconds - Cooldown duration, clamped to at least one second.
   * @returns {void}
   */
  startResendCooldown(seconds) {
    this.stopResendCooldown();
    this.resendCooldownEndsAt = Date.now() + Math.max(seconds, 1) * 1000;
    this.updateResendCountdown();
    this.resendTimer = window.setInterval(() => this.updateResendCountdown(), 1000);
  }

  /**
   * Clear the timer and deadline. Callers own the next button or screen state;
   * stopping a timer during disconnect or cancellation must not reveal UI itself.
   *
   * @returns {void}
   */
  stopResendCooldown() {
    if (this.resendTimer) window.clearInterval(this.resendTimer);
    this.resendTimer = null;
    this.resendCooldownEndsAt = null;
  }

  /**
   * Render the localized remaining time, or restore the original label on expiry.
   * Recompute from the deadline on each tick instead of assuming ticks are punctual.
   *
   * @returns {void}
   */
  updateResendCountdown() {
    const seconds = Math.max(0, Math.ceil((this.resendCooldownEndsAt - Date.now()) / 1000));
    if (seconds === 0) {
      this.stopResendCooldown();
      this.resendButtonTarget.textContent = this.resendLabel;
      this.resendButtonTarget.disabled = false;
      return;
    }
    const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const template = this.resendButtonTarget.dataset.countdownLabel || `${this.resendLabel} %{time}`;
    this.resendButtonTarget.textContent = template.replace('%{time}', time);
    this.resendButtonTarget.disabled = true;
  }

  /**
   * Check the deadline independently of whether the latest timer tick has run.
   *
   * @returns {boolean} Whether a resend is still blocked by the local cooldown.
   */
  get resendCooldownActive() {
    return this.resendCooldownEndsAt > Date.now();
  }

  /**
   * Choose a populated local identity when no backend destination is available.
   * Required fields take precedence; optional identities are a fallback.
   *
   * @returns {PopupIdentity | undefined} First populated identity in priority order.
   */
  get completionIdentity() {
    return this.identityInputs.map(input => ({
      input,
      kind: input.dataset.popupFieldKind,
      value: this.identityValue(input)
    })).find(({
      value
    }) => value);
  }

  /**
   * Prefer the backend's actual destination so fallback delivery is represented
   * accurately. Map non-email delivery channels, such as SMS or WhatsApp, back to
   * the phone field for editing; retain the actual channel separately for copy.
   *
   * @returns {PopupIdentity | undefined} Backend identity or the local display fallback.
   */
  get completedIdentity() {
    if (this.submissionDestination && this.submissionDeliveryChannel) {
      const kind = this.submissionDeliveryChannel === 'email' ? 'email' : 'phone';
      const input = this.identityInputs.find(candidate => candidate.dataset.popupFieldKind === kind);
      return {
        input,
        kind,
        value: this.submissionDestination
      };
    }
    return this.completionIdentity;
  }

  /**
   * Reveal the completion copy that matches the delivery outcome. The server renders both
   * variants and owns their markup; the controller only chooses which one is visible, so
   * no completion structure is built here and interpolated text nodes are never replaced.
   *
   * @param {boolean} deliveryRequired - Whether the submission queued a delivery.
   * @returns {void}
   */
  revealCompletionCopy(deliveryRequired) {
    // The merchant's delivery copy names the verification channel, so a coupon sent by push
    // replaces all of it, including the headline that usually carries that sentence.
    const couponByPush = deliveryRequired && this.submissionCouponPush === true;
    if (this.hasDeliveryCopyTarget) {
      this.deliveryCopyTargets.forEach(element => {
        element.hidden = !deliveryRequired || couponByPush;
      });
    }
    if (this.hasPushDeliveryCopyTarget) {
      this.pushDeliveryCopyTargets.forEach(element => {
        element.hidden = !couponByPush;
      });
    }
    if (this.hasNoDeliveryCopyTarget) {
      this.noDeliveryCopyTargets.forEach(element => {
        element.hidden = deliveryRequired;
      });
    }
  }

  /**
   * Apply the browser's constraints only to the step the visitor is completing.
   * Required fields in later, hidden steps must not block earlier progression.
   *
   * @returns {boolean} Whether every input associated with the current step is valid.
   */
  currentStepValid() {
    return this.currentStepInputs.every(input => input.checkValidity());
  }

  /**
   * Mirror native/custom validity messages into the server's inline error containers.
   * Valid fields clear their old message; fields without a container are skipped.
   *
   * @param {PopupInput[]} inputs - Fields whose current validity should be displayed.
   * @returns {void}
   */
  showErrorMessages(inputs) {
    inputs.forEach(input => {
      const container = input.closest('.hellotext--popup-field')?.querySelector('[data-error-container]');
      if (!container) return;
      container.textContent = input.validity.valid ? '' : input.validationMessage;
    });
  }

  /**
   * Remove displayed field errors without changing values or validity constraints.
   *
   * @param {PopupInput[]} [inputs=this.inputTargets] - Fields to clear, defaulting to all.
   * @returns {void}
   */
  clearErrorMessages(inputs = this.inputTargets) {
    inputs.forEach(input => {
      const container = input.closest('.hellotext--popup-field')?.querySelector('[data-error-container]');
      if (container) container.textContent = '';
    });
  }

  /**
   * Remove server-set validity messages before validating a fresh attempt.
   * Native constraints remain active; stale custom errors must not reject edits.
   *
   * @returns {void}
   */
  clearCustomValidity() {
    this.inputTargets.forEach(input => input.setCustomValidity(''));
  }

  /**
   * Clear and hide the optional form-level error before a new submission attempt.
   *
   * @returns {void}
   */
  clearGlobalError() {
    if (!this.hasGlobalErrorTarget) return;
    this.globalErrorTarget.textContent = '';
    this.globalErrorTarget.hidden = true;
  }

  /**
   * Show a form-level failure with the server's localized fallback when needed.
   * Render messages as text, and tolerate markup without a global-error target.
   *
   * @param {string | null} [message=null] - Specific error, or no value for fallback copy.
   * @returns {void}
   */
  showGlobalError(message = null) {
    if (!this.hasGlobalErrorTarget) return;
    this.globalErrorTarget.textContent = message || this.globalErrorTarget.dataset.submitError || 'Unable to submit. Please try again.';
    this.globalErrorTarget.hidden = false;
  }

  /**
   * Route backend errors to matching fields or the form-level error container.
   * Unreadable JSON or an empty errors list uses generic copy when the server
   * cannot provide a structured validation explanation.
   *
   * @param {import('../api/response').Response} response - Failed submission response.
   * @returns {Promise<void>}
   */
  async handleSubmissionError(response) {
    let data;
    try {
      data = await response.json();
    } catch (_) {
      this.showGlobalError();
      return;
    }
    const errors = data.errors || [];
    const generalErrors = [];
    const invalidInputs = [];
    errors.forEach(error => {
      const input = this.inputForError(error);
      if (!input) {
        if (error.description) generalErrors.push(error.description);
        return;
      }
      input.setCustomValidity(error.description || input.validationMessage);
      invalidInputs.push(input);
    });
    const stepIndex = this.stepTargets.findIndex(step => invalidInputs.some(input => this.inputsForStep(step).includes(input)));
    if (stepIndex >= 0) this.showStep(stepIndex);
    invalidInputs.forEach(input => input.reportValidity());
    this.showErrorMessages(this.inputTargets);
    if (generalErrors.length) this.showGlobalError(generalErrors.join(' '));else if (!errors.length) this.showGlobalError();
  }

  /**
   * Match both built-in identity names and custom property keys in backend errors.
   * Missing or unmatched parameters belong to the form-level error path.
   *
   * @param {PopupSubmissionError} error - Error identifying a field when possible.
   * @returns {PopupInput | null | undefined} Matching input, or no match.
   */
  inputForError(error) {
    const parameter = error.parameter;
    if (!parameter) return null;
    return this.inputTargets.find(input => {
      return input.dataset.popupFieldKind === parameter || input.dataset.popupFieldKey === parameter;
    });
  }

  /**
   * Collect the whole flow while preserving the dashboard's field and step identity.
   * Top-level email/phone support backend identity handling; metadata retains all
   * values, including custom properties and checkboxes, with their step context.
   *
   * @returns {PopupSubmissionPayload} Collected data before the API adds session context.
   */
  submissionPayload() {
    const payload = {
      metadata: {
        capture: this.captureValue || {},
        fields: {},
        steps: []
      }
    };
    this.stepTargets.forEach(step => {
      const stepFields = {};
      const inputs = this.inputsForStep(step);
      inputs.forEach(input => {
        const value = this.submissionValue(input);
        const key = input.dataset.popupFieldKey || input.name;
        stepFields[key] = value;
        payload.metadata.fields[key] = value;
        if (input.dataset.popupFieldKind === 'email') payload.email = value;
        if (input.dataset.popupFieldKind === 'phone') payload.phone = value;
      });
      payload.metadata.steps.push({
        id: step.dataset.stepId,
        name: step.dataset.stepName,
        fields: stepFields
      });
    });
    if (this.inputTargets.some(input => input.dataset.popupFieldKind === 'push' && input.checked)) {
      payload.metadata.push_subscription = _hellotext.default.push?.subscriptionForSubmission() || null;
      payload.metadata.push_permission = this.pushPermissionState || 'unavailable';
    }
    return payload;
  }

  /**
   * Reuse the request key while the serialized payload remains unchanged.
   * A failed or unreadable response does not prove the submission was rejected;
   * retaining the key lets a manual retry recover the same server-side operation.
   * Changed values represent a new attempt and receive a fresh key.
   *
   * @param {PopupSubmissionPayload} payload - Data about to be submitted.
   * @returns {string} Key associated with this controller's current payload snapshot.
   */
  idempotencyKeyFor(payload) {
    const serializedPayload = JSON.stringify(payload);
    if (this.submissionPayloadSnapshot !== serializedPayload) {
      this.submissionPayloadSnapshot = serializedPayload;
      this.submissionIdempotencyKey = _popups.default.idempotencyKey();
    }
    return this.submissionIdempotencyKey;
  }

  /**
   * Forget the retry identity after a parsed success or confirmed cancellation.
   * Failures intentionally keep it, because the backend may already have accepted
   * the request even though the visitor has not received its response.
   *
   * @returns {void}
   */
  resetSubmissionRequest() {
    this.submissionPayloadSnapshot = null;
    this.submissionIdempotencyKey = null;
  }

  /**
   * Preserve checkbox choices as booleans and other values as entered strings.
   * Reading checkbox.value would lose whether the visitor actually checked it.
   *
   * @param {PopupInput} input - Field to read without mutating its value.
   * @returns {string | boolean} Submitted representation of the field's current value.
   */
  inputValue(input) {
    if (input.type === 'checkbox') return input.checked;
    return input.value;
  }

  /**
   * Associate inputs through the server's step IDs rather than DOM nesting.
   * Layout wrappers can change without changing validation or payload grouping.
   *
   * @param {HTMLElement} step - Step carrying a data-step-id attribute.
   * @returns {PopupInput[]} Inputs whose data-popup-step-id matches this step.
   */
  inputsForStep(step) {
    return this.inputTargets.filter(input => input.dataset.popupStepId === step.dataset.stepId);
  }

  /**
   * Prioritize required email/phone fields for local completion identity selection.
   * Preserve DOM order within the required and optional groups.
   *
   * @returns {PopupInput[]} Identity fields ordered by required status, then DOM order.
   */
  get identityInputs() {
    const inputs = this.inputTargets.filter(input => {
      return ['email', 'phone'].includes(input.dataset.popupFieldKind);
    });
    return inputs.filter(input => input.required).concat(inputs.filter(input => !input.required));
  }

  /**
   * Snapshot completion text nodes before the first placeholder replacement.
   * Reusing the original templates supports a corrected destination on a later
   * submission while preserving surrounding markup and existing DOM references.
   *
   * @returns {Array<{node: Text, template: string}>} Cached nodes and their original text.
   */
  get completionTextTemplates() {
    if (this._completionTextTemplates) return this._completionTextTemplates;
    const walker = document.createTreeWalker(this.completedTarget, NodeFilter.SHOW_TEXT);
    this._completionTextTemplates = [];
    while (walker.nextNode()) {
      this._completionTextTemplates.push({
        node: walker.currentNode,
        template: walker.currentNode.nodeValue
      });
    }
    return this._completionTextTemplates;
  }

  /**
   * Evaluate the dashboard's device target against the current viewport.
   * The 768px split matches the API's automatic device selection; all or unspecified
   * targets are unrestricted. This check runs when called, not on a resize listener.
   *
   * @returns {boolean} Whether this viewport is eligible to display the popup.
   */
  matchesDevice() {
    if (this.deviceValue === 'all') return true;
    if (this.deviceValue === 'mobile') return window.innerWidth < 768;
    if (this.deviceValue === 'desktop') return window.innerWidth >= 768;
    return true;
  }

  /**
   * Resolve the active step from the server-rendered sequence and local progress.
   *
   * @returns {HTMLElement | undefined} Step at the current index, if present.
   */
  get currentStep() {
    return this.stepTargets[this.stepIndex];
  }

  /**
   * Select the active step's fields for progression validation and inline errors.
   * Requires a current step; the server renders this controller only for a flow
   * with steps, and navigation selects indices from that rendered sequence.
   *
   * @returns {PopupInput[]} Fields associated with the current step.
   */
  get currentStepInputs() {
    return this.inputsForStep(this.currentStep);
  }
}
exports.default = _default;