import { Configuration, Event } from './core'

import API, { Response, keepaliveFor } from './api'
import {
  Alert,
  Business,
  Fingerprint,
  FormCollection,
  Page,
  Popup,
  PopupLoader,
  Push,
  Query,
  Session,
  User,
  UTM,
  VisitCampaign,
  Webchat,
  WhatsAppWidget,
} from './models'

import { NotInitializedError } from './errors'

const ACTIVITY_RULE_FIELDS = {
  'product.viewed': 'activity.product_viewed',
  'cart.added': 'activity.cart_added',
  'order.placed': 'activity.purchase_completed',
  'product.purchased': 'activity.purchase_completed',
  'form.completed': 'activity.form_completed',
}

class Hellotext {
  static eventEmitter = new Event()
  static activities = new Set()
  static pageViews = 1
  static visitorType = 'new'
  static visitSignalsLoaded = false
  static lastPageUrl
  static lastPageRoute
  static pageStartedAt
  static visitStartedAt
  static forms
  static business
  static popup
  static popupLoader
  static webchat
  static whatsapp
  static push
  static alert
  static initializationVersion = 0

  /**
   * initialize the module.
   * @param business public business id
   * @param { Configuration } config
   */
  static async initialize(business, config = {}) {
    const initializationVersion = ++this.initializationVersion
    this.popupLoader?.stop()
    this.popupLoader = null
    this.popup?.unmount?.()
    this.popup = undefined

    this.alert?.dispose()
    this.alert = null
    this.push?.dispose()
    this.push = null

    const businessContext = new Business(business)
    this.business = businessContext
    this.page = new Page()

    Configuration.assign({ push: {}, ...config })
    Session.initialize(this.page)
    this.initializeVisitSignals()

    this.forms?.mutationObserver?.disconnect()
    this.forms = new FormCollection()

    this.query = new Query()
    const linkedPopupId = Popup.linkedId

    const businessData = await businessContext.hydrate()
    if (this.business !== businessContext) return

    if (config.push !== false && businessData?.push?.public_key && Push.supported) {
      this.push = new Push(businessData.push)

      this.push.initialize().catch(error => {
        console.warn('Hellotext Push initialization failed:', error)
      })

      if (businessData.alert?.html) {
        this.alert = new Alert(businessData.alert, businessContext, this.push)
      }
    }

    // A popup opened by a short link replaces the dashboard and local popup id,
    // but `popup: false` still keeps this installation free of popups.
    const popupConfig =
      config.popup === false
        ? false
        : this.deepMergePlainObjects(
            (businessData && businessData.popup) || {},
            linkedPopupId ? { ...config.popup, id: linkedPopupId } : config.popup || {},
          )
    const explicitPopupId = linkedPopupId || (config.popup && config.popup.id) || null

    const webchatConfig =
      config.webchat === false
        ? false
        : this.mergeWebchatConfig(
            (businessData && businessData.webchat) || {},
            config.webchat || {},
          )
    const whatsappConfig =
      config.whatsappWidget === false
        ? false
        : this.mergeWhatsAppConfig(
            (businessData && businessData.whatsapp) || {},
            config.whatsappWidget || {},
          )

    const hasExplicitBehaviourOverride =
      config.webchat &&
      config.webchat !== false &&
      Object.prototype.hasOwnProperty.call(config.webchat, 'behaviour')
    Configuration.webchat.behaviourOverride = hasExplicitBehaviourOverride

    const widgetLoads = []

    if (webchatConfig && webchatConfig.id) {
      Configuration.webchat.assign(webchatConfig)
      widgetLoads.push(
        Webchat.load(webchatConfig.id).then(webchat => {
          if (this.business === businessContext) this.webchat = webchat
        }),
      )
    }

    if (whatsappConfig && whatsappConfig.id) {
      Configuration.whatsapp.assign(whatsappConfig)
      widgetLoads.push(
        WhatsAppWidget.load(whatsappConfig.id).then(whatsapp => {
          if (this.business === businessContext) this.whatsapp = whatsapp
        }),
      )
    }

    if (popupConfig !== false) {
      this.popupLoader = new PopupLoader({
        config: popupConfig,
        businessData,
        explicitId: explicitPopupId,
        linked: Boolean(linkedPopupId),
        alert: this.alert,
        isCurrent: () =>
          this.business === businessContext && this.initializationVersion === initializationVersion,
        onPopup: popup => {
          this.popup = popup
        },
        onPageView: () => this.recordPageView(),
      })

      const popupLoad = this.popupLoader.start()
      if (popupLoad) widgetLoads.push(popupLoad)
    }

    await Promise.all(widgetLoads)
    if (this.business !== businessContext || this.initializationVersion !== initializationVersion)
      return

    if (typeof MutationObserver !== 'undefined') {
      this.forms.collectExistingFormsOnPage()
    }
  }

  static mergeWebchatConfig(dashboardConfig, localConfig) {
    return this.deepMergePlainObjects(dashboardConfig, localConfig)
  }

  static mergeWhatsAppConfig(dashboardConfig, localConfig) {
    return this.deepMergePlainObjects(dashboardConfig, localConfig)
  }

  static deepMergePlainObjects(base, override) {
    const result = { ...base }

    Object.entries(override).forEach(([key, value]) => {
      if (this.isPlainObject(value) && this.isPlainObject(result[key])) {
        result[key] = this.deepMergePlainObjects(result[key], value)
      } else {
        result[key] = value
      }
    })

    return result
  }

  static isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }

  /**
   * Tracks an action that has happened on the page
   *
   * @param { String } action a valid action name
   * @param { Object } params
   * @returns {Promise<Response>}
   */
  static async track(action, params = {}) {
    if (this.notInitialized) {
      throw new NotInitializedError()
    }

    if (Configuration.tracking === false) return

    const business = this.business
    const session = this.session
    const headers = {
      ...((params && params.headers) || {}),
      ...this.headers,
    }

    const user_parameters = {
      ...User.identificationData,
      ...(params.user_parameters || {}),
    }

    const pageInstance = params && params.url ? new Page(params.url) : this.page

    const body = {
      session,
      user_parameters,
      action,
      ...params,
      ...pageInstance.trackingData,
    }

    delete body.headers

    const response = await API.events.create({
      headers,
      body,
      // Track is the SDK's unload-sensitive analytics path. Keepalive belongs
      // here rather than on identify/forms/webchat calls because event tracking
      // is allowed to be fire-and-navigate, while those other calls have
      // stronger request/response or interaction contracts.
      keepalive: keepaliveFor(body),
    })

    const trackedAt = this.trackedAtMilliseconds(params.tracked_at)
    if (
      response.succeeded &&
      this.business === business &&
      this.session === session &&
      (trackedAt === null || trackedAt >= this.visitStartedAt)
    )
      this.recordActivity(action)

    return response
  }

  static recordActivity(action) {
    const field = ACTIVITY_RULE_FIELDS[action]
    if (!field) return

    this.activities.add(field)
    this.writeStorage(
      'sessionStorage',
      this.visitStorageKey('activities'),
      JSON.stringify([...this.activities]),
    )
    this.eventEmitter.dispatch('activity:occurred', { action, field })
  }

  static trackedAtMilliseconds(value) {
    if (value === undefined || value === null || value === '') return null

    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return Number.NaN

      // Public tracking timestamps use Unix seconds. Accept millisecond values as well so
      // integrations that already pass Date#getTime() do not get silently rejected.
      return value < 1_000_000_000_000 ? value * 1000 : value
    }

    return new Date(value).getTime()
  }

  // The visit is read from storage once per document; a later initialize on the same page
  // keeps it and only counts a page view when the route changed.
  static initializeVisitSignals() {
    const firstInDocument = !this.visitSignalsLoaded
    this.visitSignalsLoaded = true

    if (firstInDocument) {
      this.pageViews = 0
      this.lastPageUrl = undefined
      this.lastPageRoute = undefined
      this.activities = new Set(this.readStoredActivities())
      VisitCampaign.load()
      const storedVisitorType = this.readStorage(
        'sessionStorage',
        this.visitStorageKey('visitor-type'),
      )
      this.visitorType = ['new', 'returning'].includes(storedVisitorType)
        ? storedVisitorType
        : undefined

      if (!this.visitorType) {
        this.visitorType = this.readStorage('localStorage', this.visitStorageKey('seen'))
          ? 'returning'
          : 'new'
        this.writeStorage('sessionStorage', this.visitStorageKey('visitor-type'), this.visitorType)
        this.writeStorage('localStorage', this.visitStorageKey('seen'), '1')
      }

      const storedVisitStartedAt = Number(
        this.readStorage('sessionStorage', this.visitStorageKey('started-at')),
      )
      this.visitStartedAt =
        Number.isFinite(storedVisitStartedAt) && storedVisitStartedAt > 0
          ? storedVisitStartedAt
          : this.initialPageStartedAt()
      this.writeStorage(
        'sessionStorage',
        this.visitStorageKey('started-at'),
        String(this.visitStartedAt),
      )
    }

    VisitCampaign.remember(UTM.paramsFrom(window.location.search))

    if (firstInDocument || this.lastPageRoute !== this.pageRoute()) this.recordPageView()
  }

  static recordPageView() {
    const key = this.visitStorageKey('page-views')
    const stored = Number(this.readStorage('sessionStorage', key))
    const firstPageInDocument = !this.lastPageUrl
    this.pageViews = Number.isInteger(stored) && stored > 0 ? stored + 1 : this.pageViews + 1
    this.lastPageUrl = window.location.href
    this.lastPageRoute = this.pageRoute()
    this.pageStartedAt = firstPageInDocument ? this.initialPageStartedAt() : Date.now()
    this.writeStorage('sessionStorage', key, String(this.pageViews))
  }

  static initialPageStartedAt() {
    const navigationUrl = window.performance?.getEntriesByType?.('navigation')?.[0]?.name
    if (navigationUrl) {
      if (this.pageRoute(navigationUrl) !== this.pageRoute()) return Date.now()
    }

    return window.performance?.timeOrigin || Date.now()
  }

  static pageRoute(value = window.location.href) {
    return Page.route(value)
  }

  static readStoredActivities() {
    try {
      const stored = JSON.parse(
        this.readStorage('sessionStorage', this.visitStorageKey('activities')) || '[]',
      )
      return Array.isArray(stored)
        ? stored.filter(field => Object.values(ACTIVITY_RULE_FIELDS).includes(field))
        : []
    } catch (_) {
      return []
    }
  }

  static visitStorageKey(name) {
    return `hellotext:visit:${name}`
  }

  static storage(name) {
    try {
      return window[name]
    } catch (_) {
      return null
    }
  }

  static readStorage(name, key) {
    try {
      return this.storage(name)?.getItem(key)
    } catch (_) {
      return null
    }
  }

  static writeStorage(name, key, value) {
    try {
      this.storage(name)?.setItem(key, value)
    } catch (_) {
      // Storage may be unavailable in privacy-restricted browser contexts.
    }
  }

  /**
   * @typedef { Object } IdentificationOptions
   * @property { String } [email] - the email of the user
   * @property { String } [phone] - the phone number of the user
   * @property { String } [name] - the name of the user
   * @property { String } [source] - the platform specific identifier where this pixel is running on.
   *
   * Identifies a user and attaches the hello_session to the user ID.
   * Repeated calls are skipped only when the last successful identify payload
   * for the current session remains unchanged.
   * @param { String } externalId - the user ID
   * @param { IdentificationOptions } options - the options for the identification
   * @returns {Promise<Response>}
   */
  static async identify(externalId, options = {}) {
    const fingerprint = await Fingerprint.generate(this.session, externalId, options)

    if (Fingerprint.matches(User.fingerprint, fingerprint)) {
      return new Response(true, {
        json: async () => ({
          already_identified: true,
        }),
      })
    }

    const response = await API.identifications.create({
      user_id: externalId,
      ...options,
    })

    if (response.succeeded) {
      User.remember(externalId, options.source, fingerprint)
    }

    return response
  }

  /**
   * Clears the user session, use when the user logs out to clear the hello cookies
   *
   * @returns {void}
   */
  static forget() {
    User.forget()
  }

  /**
   * Registers an event listener
   * @param event the name of the event to listen to
   * @param callback the callback. This method will be called with the payload
   */
  static on(event, callback) {
    this.eventEmitter.addSubscriber(event, callback)
  }

  /**
   * Removes an event listener
   * @param event the name of the event to remove
   * @param callback the callback to remove
   */
  static removeEventListener(event, callback) {
    this.eventEmitter.removeSubscriber(event, callback)
  }

  /**
   *
   * @returns {String}
   */
  static get session() {
    return Session.session
  }

  /**
   * Determines if the session is set or not
   * @returns {boolean}
   */
  static get isInitialized() {
    return Session.session !== undefined
  }

  // private

  static get notInitialized() {
    return !this.business || this.business.id === undefined
  }

  static get headers() {
    if (this.notInitialized) {
      throw new NotInitializedError()
    }

    return {
      Authorization: `Bearer ${this.business.id}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }
  }
}

export default Hellotext
