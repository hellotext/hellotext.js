import Hellotext from "../src/hellotext";
import API from "../src/api";
import { Configuration } from "../src/core";
import { Business, Popup, PopupLoader, Push, Session, VisitCampaign, Webchat, WhatsAppWidget } from "../src/models";

const getCookieValue = name => document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)')?.pop()

const expireSession = () => {
  document.cookie = "hello_session=;expires=Thu, 01 Jan 1970 00:00:00 GMT"
}

const defaultBusiness = (overrides = {}) => ({
  id: "xy76ks",
  country: { code: "US", prefix: "1" },
  features: {},
  locale: "en",
  style_url: "https://example.com/hellotext.css",
  popup: null,
  webchat: null,
  whitelist: "disabled",
  ...overrides,
})

const businessResponse = business => ({
  ok: true,
  json: jest.fn().mockResolvedValue(business),
})

const mockBusinessFetch = (business = defaultBusiness()) => {
  API.businesses.get = jest.fn().mockResolvedValue(businessResponse(business))
}

mockBusinessFetch()

beforeEach(() => {
  mockBusinessFetch()
})

afterEach(() => {
  jest.clearAllMocks();
  document.querySelectorAll('link[rel="stylesheet"]').forEach(link => link.remove())
});

describe('popup visit signals', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    Hellotext.activities = new Set()
    Hellotext.visitSignalsLoaded = false
    Hellotext.lastPageUrl = undefined
    Hellotext.lastPageRoute = undefined
    Hellotext.visitStartedAt = undefined
  })

  it('keeps activities and page counts across page loads in the same visit', () => {
    Hellotext.initializeVisitSignals()
    Hellotext.recordActivity('product.viewed')

    Hellotext.activities = new Set()
    Hellotext.visitSignalsLoaded = false
    Hellotext.lastPageUrl = undefined
    Hellotext.lastPageRoute = undefined
    Hellotext.initializeVisitSignals()

    expect(Hellotext.pageViews).toBe(2)
    expect(Hellotext.visitorType).toBe('new')
    expect(Hellotext.activities).toContain('activity.product_viewed')
  })

  it('measures the first page from the document start', () => {
    Hellotext.initializeVisitSignals()

    expect(Hellotext.pageStartedAt).toBe(window.performance.timeOrigin)
    expect(Hellotext.visitStartedAt).toBe(window.performance.timeOrigin)
  })

  it('does not count query changes or ordinary anchors as new pages', () => {
    window.history.replaceState({}, '', '/products?utm_source=email#details')
    Hellotext.initializeVisitSignals()

    window.history.replaceState({}, '', '/products?color=blue#reviews')
    Hellotext.initializeVisitSignals()

    expect(Hellotext.pageViews).toBe(1)
  })

  it('counts a changed hash route but ignores its query parameters', () => {
    window.history.replaceState({}, '', '/#/products?color=red')
    Hellotext.initializeVisitSignals()

    window.history.replaceState({}, '', '/#/products?color=blue')
    Hellotext.initializeVisitSignals()
    expect(Hellotext.pageViews).toBe(1)

    window.history.replaceState({}, '', '/#/checkout')
    Hellotext.initializeVisitSignals()
    expect(Hellotext.pageViews).toBe(2)
  })

  it('treats hashbang and plain hash routes as the same page', () => {
    window.history.replaceState({}, '', '/#!/products')
    Hellotext.initializeVisitSignals()

    window.history.replaceState({}, '', '/#/products')
    Hellotext.initializeVisitSignals()

    expect(Hellotext.pageViews).toBe(1)
  })

  it('starts timing at initialization when an SPA changed routes before the SDK loaded', () => {
    const getEntriesByType = window.performance.getEntriesByType
    Object.defineProperty(window.performance, 'getEntriesByType', {
      configurable: true,
      value: jest.fn().mockReturnValue([{ name: 'http://localhost/' }]),
    })
    const now = jest.spyOn(Date, 'now').mockReturnValue(1234)
    window.history.replaceState({}, '', '/products')

    Hellotext.initializeVisitSignals()

    expect(Hellotext.pageStartedAt).toBe(1234)

    Object.defineProperty(window.performance, 'getEntriesByType', {
      configurable: true,
      value: getEntriesByType,
    })
    now.mockRestore()
    window.history.replaceState({}, '', '/')
  })

  it('recognizes a visitor after a new browser session starts', () => {
    Hellotext.initializeVisitSignals()

    window.sessionStorage.clear()
    Hellotext.visitSignalsLoaded = false
    Hellotext.lastPageUrl = undefined
    Hellotext.lastPageRoute = undefined
    Hellotext.initializeVisitSignals()

    expect(Hellotext.visitorType).toBe('returning')
    expect(Hellotext.pageViews).toBe(1)
  })
})

describe("when trying to call methods before initializing the class", () => {
  it("raises an error when Hellotext.track is called",  () => {
    expect(Hellotext.track("page.viewed")).rejects.toThrowError()
  });
})

describe("when initializing business metadata", () => {
  let loadPopup
  let loadWebchat
  let loadWhatsAppWidget

  beforeEach(() => {
    loadPopup = jest.spyOn(Popup, 'load').mockResolvedValue({})
    loadWebchat = jest.spyOn(Webchat, 'load').mockResolvedValue({})
    loadWhatsAppWidget = jest.spyOn(WhatsAppWidget, 'load').mockResolvedValue({})
  })

  afterEach(() => {
    loadPopup.mockRestore()
    loadWebchat.mockRestore()
    loadWhatsAppWidget.mockRestore()
    Configuration.popup.id = undefined
    Configuration.popup.container = 'body'
    Configuration.popup.device = 'auto'
    Configuration.webchat.behaviour = null
    Configuration.webchat.behaviourOverride = false
    Configuration.webchat.appearance = {}
    Configuration.webchat.whatsapp = {}
    Configuration.whatsapp.id = undefined
    Configuration.whatsapp.container = 'body'
    Configuration.whatsapp.placement = 'bottom-right'
    Configuration.whatsapp.appearance = {}
    Configuration.whatsapp.number = null
    Configuration.whatsapp.body = null
    Hellotext.popup = undefined
  })

  it("fetches public business data by default and stores it", async () => {
    const business = defaultBusiness({ id: "business-id", locale: "es" })
    mockBusinessFetch(business)

    await Hellotext.initialize("business-id")

    expect(API.businesses.get).toHaveBeenCalledWith("business-id")
    expect(Hellotext.business.data).toEqual(business)
  })

  it("loads the dashboard webchat when no explicit webchat config is passed", async () => {
    mockBusinessFetch(defaultBusiness({ webchat: { id: "dashboard-webchat" } }))

    await Hellotext.initialize("xy76ks")

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
  })

  it("uses the dashboard webchat id with explicit local options", async () => {
    mockBusinessFetch(defaultBusiness({ webchat: { id: "dashboard-webchat" } }))

    await Hellotext.initialize("xy76ks", {
      webchat: {
        container: "#webchat-container",
        placement: "top-left",
      },
    })

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
    expect(Configuration.webchat.container).toEqual("#webchat-container")
    expect(Configuration.webchat.placement).toEqual("top-left")
  })

  it("tracks explicit local webchat behaviour overrides", async () => {
    mockBusinessFetch(defaultBusiness({ webchat: { id: "dashboard-webchat" } }))

    await Hellotext.initialize("xy76ks", {
      webchat: {
        behaviour: {
          trigger: "onLoad",
          delaySeconds: 5,
          firstVisitOnly: true,
          oncePerSession: true,
        },
      },
    })

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
    expect(Configuration.webchat.hasBehaviourOverride).toBe(true)
    expect(Configuration.webchat.behaviour).toEqual({
      trigger: "onLoad",
      delaySeconds: 5,
      firstVisitOnly: true,
      oncePerSession: true,
    })
  })

  it("does not treat dashboard webchat behaviour as an explicit local override", async () => {
    mockBusinessFetch(defaultBusiness({
      webchat: {
        id: "dashboard-webchat",
        behaviour: {
          trigger: "onLoad",
          delaySeconds: 10,
          firstVisitOnly: false,
          oncePerSession: true,
        },
      },
    }))

    await Hellotext.initialize("xy76ks")

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
    expect(Configuration.webchat.hasBehaviourOverride).toBe(false)
  })

  it("lets an explicit webchat id override the dashboard webchat id", async () => {
    mockBusinessFetch(defaultBusiness({ webchat: { id: "dashboard-webchat" } }))

    await Hellotext.initialize("xy76ks", {
      webchat: {
        id: "explicit-webchat",
      },
    })

    expect(loadWebchat).toHaveBeenCalledWith("explicit-webchat")
  })

  it("deep merges explicit local webchat appearance and WhatsApp overrides with dashboard defaults", async () => {
    mockBusinessFetch(defaultBusiness({
      webchat: {
        id: "dashboard-webchat",
        appearance: {
          header: {
            name: "Dashboard Support",
          },
          launcher: {
            iconUrl: "https://example.com/dashboard-icon.png",
          },
        },
        whatsapp: {
          number: "+15550000000",
          restrictToChannel: true,
        },
      },
    }))

    await Hellotext.initialize("xy76ks", {
      webchat: {
        appearance: {
          header: {
            name: "Local Support",
          },
        },
        whatsapp: {
          restrictToChannel: false,
        },
      },
    })

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
    expect(Configuration.webchat.appearance).toEqual({
      header: {
        name: "Local Support",
      },
      launcher: {
        iconUrl: "https://example.com/dashboard-icon.png",
      },
    })
    expect(Configuration.webchat.whatsapp).toEqual({
      number: "+15550000000",
      restrictToChannel: false,
    })
  })

  it("skips webchat loading when webchat is false", async () => {
    mockBusinessFetch(defaultBusiness({ webchat: { id: "dashboard-webchat" } }))

    await Hellotext.initialize("xy76ks", { webchat: false })

    expect(loadWebchat).not.toHaveBeenCalled()
  })

  it("loads the dashboard WhatsApp widget when no explicit WhatsApp config is passed", async () => {
    mockBusinessFetch(defaultBusiness({ whatsapp: { id: "dashboard-whatsapp-widget" } }))

    await Hellotext.initialize("xy76ks")

    expect(loadWhatsAppWidget).toHaveBeenCalledWith("dashboard-whatsapp-widget")
  })

  it("loads dashboard webchat and WhatsApp widget together", async () => {
    mockBusinessFetch(defaultBusiness({
      webchat: { id: "dashboard-webchat" },
      whatsapp: { id: "dashboard-whatsapp-widget" },
    }))

    await Hellotext.initialize("xy76ks")

    expect(loadWebchat).toHaveBeenCalledWith("dashboard-webchat")
    expect(loadWhatsAppWidget).toHaveBeenCalledWith("dashboard-whatsapp-widget")
  })

  it("deep merges explicit local WhatsApp widget options with dashboard defaults", async () => {
    mockBusinessFetch(defaultBusiness({
      whatsapp: {
        id: "dashboard-whatsapp-widget",
        placement: "bottom-left",
        appearance: {
          launcher: {
            iconUrl: "https://example.com/dashboard-whatsapp.png",
          },
        },
      },
    }))

    await Hellotext.initialize("xy76ks", {
      whatsappWidget: {
        container: "#whatsapp-container",
        appearance: {
          launcher: {
            iconUrl: "https://example.com/local-whatsapp.png",
          },
        },
      },
    })

    expect(loadWhatsAppWidget).toHaveBeenCalledWith("dashboard-whatsapp-widget")
    expect(Configuration.whatsapp.container).toEqual("#whatsapp-container")
    expect(Configuration.whatsapp.placement).toEqual("bottom-left")
    expect(Configuration.whatsapp.appearance).toEqual({
      launcher: {
        iconUrl: "https://example.com/local-whatsapp.png",
      },
    })
  })

  it("accepts whatsappWidget as the public WhatsApp widget config name", async () => {
    mockBusinessFetch(defaultBusiness({ whatsapp: { id: "dashboard-whatsapp-widget" } }))

    await Hellotext.initialize("xy76ks", {
      whatsappWidget: {
        number: "+15551234567",
        body: "Hello from install",
      },
    })

    expect(loadWhatsAppWidget).toHaveBeenCalledWith("dashboard-whatsapp-widget")
    expect(Configuration.whatsapp.number).toEqual("+15551234567")
    expect(Configuration.whatsapp.body).toEqual("Hello from install")
  })

  it("skips WhatsApp widget loading when whatsappWidget is false", async () => {
    mockBusinessFetch(defaultBusiness({ whatsapp: { id: "dashboard-whatsapp-widget" } }))

    await Hellotext.initialize("xy76ks", { whatsappWidget: false })

    expect(loadWhatsAppWidget).not.toHaveBeenCalled()
  })

  it("loads the dashboard popup when no explicit popup config is passed", async () => {
    const popup = { id: 'dashboard-popup' }
    loadPopup.mockResolvedValueOnce(popup)
    mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

    await Hellotext.initialize('xy76ks')

    expect(loadPopup).toHaveBeenCalledWith(
      'dashboard-popup',
      expect.objectContaining({ container: 'body', shouldMount: expect.any(Function) }),
    )
    expect(Hellotext.popup).toEqual(popup)
  })

  it('does not load a popup when the dashboard has no popup id', async () => {
    mockBusinessFetch(defaultBusiness({ popup: {} }))

    await Hellotext.initialize('xy76ks')

    expect(loadPopup).not.toHaveBeenCalled()
    expect(Hellotext.popup).toBeUndefined()
  })

  it('starts webchat, WhatsApp, and popup loading without waiting for another surface', async () => {
    let resolveWebchat
    let resolveWhatsApp
    let resolvePopup

    loadWebchat.mockImplementation(
      () => new Promise(resolve => {
        resolveWebchat = resolve
      }),
    )
    loadWhatsAppWidget.mockImplementation(
      () => new Promise(resolve => {
        resolveWhatsApp = resolve
      }),
    )
    loadPopup.mockImplementation(
      () => new Promise(resolve => {
        resolvePopup = resolve
      }),
    )
    mockBusinessFetch(
      defaultBusiness({
        webchat: { id: 'dashboard-webchat' },
        whatsapp: { id: 'dashboard-whatsapp' },
        popup: { id: 'dashboard-popup' },
      }),
    )

    const initialized = Hellotext.initialize('xy76ks')
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(loadWebchat).toHaveBeenCalledWith('dashboard-webchat')
    expect(loadWhatsAppWidget).toHaveBeenCalledWith('dashboard-whatsapp')
    expect(loadPopup).toHaveBeenCalledWith(
      'dashboard-popup',
      expect.objectContaining({ container: 'body', shouldMount: expect.any(Function) }),
    )

    resolveWebchat({})
    resolveWhatsApp({})
    resolvePopup({})
    await initialized
  })

  it("uses the dashboard popup id with explicit local options", async () => {
    mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

    await Hellotext.initialize('xy76ks', {
      popup: {
        container: '#popup-container',
        device: 'desktop',
      },
    })

    expect(loadPopup).toHaveBeenCalledWith(
      'dashboard-popup',
      expect.objectContaining({ container: '#popup-container', shouldMount: expect.any(Function) }),
    )
    expect(Configuration.popup.container).toEqual('#popup-container')
    expect(Configuration.popup.device).toEqual('desktop')
  })

  it("lets an explicit popup id override the dashboard popup id", async () => {
    mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

    await Hellotext.initialize('xy76ks', { popup: { id: 'explicit-popup' } })

    expect(loadPopup).toHaveBeenCalledWith(
      'explicit-popup',
      expect.objectContaining({ container: 'body', shouldMount: expect.any(Function) }),
    )
  })

  describe('when this browser already sent the popup', () => {
    beforeEach(() => {
      Popup.markFinished('dashboard-popup')
    })

    afterEach(() => {
      localStorage.clear()
      document.cookie = 'hello_popup_submitted_dashboard-popup=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
    })

    it('does not load it again', async () => {
      mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

      await Hellotext.initialize('xy76ks')

      expect(loadPopup).not.toHaveBeenCalled()
      expect(Hellotext.popup).toBeUndefined()
    })

    it('still loads a different popup', async () => {
      mockBusinessFetch(defaultBusiness({ popup: { id: 'new-popup' } }))

      await Hellotext.initialize('xy76ks')

      expect(loadPopup).toHaveBeenCalledWith('new-popup', expect.any(Object))
    })

    it('opens it from a short link', async () => {
      const linkedId = jest.spyOn(Popup, 'linkedId', 'get').mockReturnValue('dashboard-popup')
      mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

      await Hellotext.initialize('xy76ks')

      expect(loadPopup).toHaveBeenCalledWith('dashboard-popup', expect.objectContaining({ linked: true }))
      linkedId.mockRestore()
    })
  })

  it("skips popup loading when popup is false", async () => {
    mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

    await Hellotext.initialize('xy76ks', { popup: false })

    expect(loadPopup).not.toHaveBeenCalled()
  })

  describe('when a short link asks for a popup', () => {
    let linkedId

    beforeEach(() => {
      linkedId = jest.spyOn(Popup, 'linkedId', 'get').mockReturnValue('linked-popup')
    })

    afterEach(() => {
      linkedId.mockRestore()
    })

    it('opens the linked popup instead of the dashboard popup', async () => {
      mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

      await Hellotext.initialize('xy76ks')

      expect(loadPopup).toHaveBeenCalledTimes(1)
      expect(loadPopup).toHaveBeenCalledWith(
        'linked-popup',
        expect.objectContaining({ container: 'body', linked: true }),
      )
    })

    it('opens the linked popup instead of an explicit popup id and keeps the local options', async () => {
      mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

      await Hellotext.initialize('xy76ks', {
        popup: { id: 'explicit-popup', container: '#popup-container' },
      })

      expect(loadPopup).toHaveBeenCalledWith(
        'linked-popup',
        expect.objectContaining({ container: '#popup-container', linked: true }),
      )
    })

    it('opens the linked popup when the dashboard has no popup', async () => {
      mockBusinessFetch(defaultBusiness({ popup: null }))

      await Hellotext.initialize('xy76ks')

      expect(loadPopup).toHaveBeenCalledWith('linked-popup', expect.objectContaining({ linked: true }))
    })

    it('opens nothing when the installation disables popups', async () => {
      mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

      await Hellotext.initialize('xy76ks', { popup: false })

      expect(loadPopup).not.toHaveBeenCalled()
    })
  })

  it('does not mark the dashboard popup as linked', async () => {
    mockBusinessFetch(defaultBusiness({ popup: { id: 'dashboard-popup' } }))

    await Hellotext.initialize('xy76ks')

    expect(loadPopup).toHaveBeenCalledWith('dashboard-popup', expect.objectContaining({ linked: false }))
  })

  it('unmounts the previous popup when a later initialization disables it', async () => {
    const unmount = jest.fn()
    Hellotext.popup = { unmount }
    mockBusinessFetch(defaultBusiness())

    await Hellotext.initialize('xy76ks', { popup: false })

    expect(unmount).toHaveBeenCalledTimes(1)
    expect(Hellotext.popup).toBeUndefined()
  })

  it("does not break initialization when business fetch rejects", async () => {
    API.businesses.get = jest.fn().mockRejectedValue(new Error("network error"))

    await expect(Hellotext.initialize("xy76ks")).resolves.toBeUndefined()

    expect(Hellotext.business.id).toEqual("xy76ks")
    expect(loadWebchat).not.toHaveBeenCalled()
  })

  it("loads an explicit webchat when business fetch rejects", async () => {
    API.businesses.get = jest.fn().mockRejectedValue(new Error("network error"))

    await Hellotext.initialize("xy76ks", {
      webchat: {
        id: "explicit-webchat",
      },
    })

    expect(loadWebchat).toHaveBeenCalledWith("explicit-webchat")
  })
})

describe("when the class is initialized successfully", () => {
  const business_id = "xy76ks"

  describe("when hello_session is present in the query params", () => {
    beforeAll(() => {
      const windowMock = {
        location: { search: "?hello_session=session", href: "https://example.com/?hello_session=session" },
      }

      jest.spyOn(global, 'window', 'get').mockImplementation(() => windowMock)
      Hellotext.initialize(business_id)
    })

    it("sets the cookie as value of the query parameter", () => {
      expect(getCookieValue("hello_session")).toEqual("session")
    });

    it("returns the value when Hellotext.session is called", () => {
      expect(Hellotext.session).toEqual("session")
    });

    describe("when tracking events", () => {
      beforeEach(() => Hellotext.activities.clear())

      it("success attribute is true when response from the server is received successfully", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        const response = await Hellotext.track("page.viewed")

        expect(response.succeeded).toEqual(true)
      });

      it("sends nothing when the visitor refused tracking", async () => {
        global.fetch = jest.fn()
        Configuration.assign({ tracking: false })

        try {
          await expect(Hellotext.track("page.viewed")).resolves.toBeUndefined()
          expect(global.fetch).not.toHaveBeenCalled()
        } finally {
          Configuration.assign({ tracking: true })
        }
      });

      it("records supported popup activity only after the server accepts it", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("product.viewed")

        expect(Hellotext.activities).toContain('activity.product_viewed')
      });

      it('does not apply an accepted activity to a runtime that changed while it was pending', async () => {
        let resolve
        global.fetch = jest.fn().mockReturnValue(new Promise(result => { resolve = result }))

        const tracked = Hellotext.track('product.viewed')
        Hellotext.business = { id: 'other-business' }
        resolve({ json: jest.fn().mockResolvedValue({ received: 'success' }), status: 200 })

        await tracked

        expect(Hellotext.activities).not.toContain('activity.product_viewed')
      })

      it('accepts a Unix-seconds activity from an earlier page in the current visit', async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({ received: 'success' }),
          status: 200,
        })
        Hellotext.visitStartedAt = Date.parse('2026-09-16T12:00:00Z')
        Hellotext.pageStartedAt = Date.parse('2026-09-16T12:05:00Z')

        await Hellotext.track('product.viewed', {
          tracked_at: Date.parse('2026-09-16T12:02:00Z') / 1000,
        })

        expect(Hellotext.activities).toContain('activity.product_viewed')
      })

      it('rejects an accepted activity timestamped before the current visit', async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({ received: 'success' }),
          status: 200,
        })
        Hellotext.visitStartedAt = Date.parse('2026-09-16T12:00:00Z')

        await Hellotext.track('product.viewed', {
          tracked_at: Date.parse('2026-09-16T11:59:00Z') / 1000,
        })

        expect(Hellotext.activities).not.toContain('activity.product_viewed')
      })

      it("records an accepted cart addition for popup activity rules", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("cart.added")

        expect(Hellotext.activities).toContain('activity.cart_added')
      });

      it("success attribute is false when response from the server is rejected", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({}),
          status: 422
        })

        const response = await Hellotext.track("page.viewed")

        expect(response.failed).toEqual(true)
      });

      it("does not record popup activity when tracking is rejected", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({}),
          status: 422
        })

        await Hellotext.track("cart.added")

        expect(Hellotext.activities).not.toContain('activity.cart_added')
      });

      it("maps both supported purchase actions to purchase completed", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("order.placed")
        await Hellotext.track("product.purchased")

        expect([...Hellotext.activities]).toEqual(['activity.purchase_completed'])
      });

      it("includes UTM parameters in the request body", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("page.viewed", { test_param: "test_value" })

        // Check that fetch was called
        expect(global.fetch).toHaveBeenCalled()

        // Get the fetch call arguments
        const fetchCall = global.fetch.mock.calls[0]
        const requestOptions = fetchCall[1]
        const requestBody = JSON.parse(requestOptions.body)

        // Verify that utm_params is included in the request body
        expect(requestBody).toHaveProperty('utm_params')

        // Since we're using mock window.location.search = "?hello_session=session",
        // there are no UTM params, so it should be an empty object
        expect(requestBody.utm_params).toEqual({})

        // Verify other expected fields are present
        expect(requestBody).toHaveProperty('action', 'page.viewed')
        expect(requestBody).toHaveProperty('session', 'session')
        expect(requestBody).toHaveProperty('test_param', 'test_value')
      });

      it("includes user params in the request body", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("page.viewed", { user: { custom_field: "value" } })

        const fetchCall = global.fetch.mock.calls[0]
        const requestBody = JSON.parse(fetchCall[1].body)

        expect(requestBody.user).toHaveProperty('custom_field', 'value')
      });

      it("sends small track requests with keepalive", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("page.viewed")

        expect(global.fetch.mock.calls[0][1]).toHaveProperty('keepalive', true)
      });

      it("does not set keepalive for oversized track requests", async () => {
        global.fetch = jest.fn().mockResolvedValue({
          json: jest.fn().mockResolvedValue({received: "success"}),
          status: 200
        })

        await Hellotext.track("page.viewed", { payload: "x".repeat(60000) })

        expect(global.fetch.mock.calls[0][1]).not.toHaveProperty('keepalive')
      });
    });
  });

  describe("when hello_session is not present in the query params", () => {
    const business_id = "xy76ks"

    beforeAll(() => {
      const windowMock = {location: { search: "", href: "https://example.com/" },}
      jest.spyOn(global, 'window', 'get').mockImplementation(() => windowMock)
    })

    it("mints a new session token and sets the cookie as well", () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({id: "generated_token"}),
        status: 200
      })

      Hellotext.initialize(business_id)

      setTimeout(() => {
        expect(getCookieValue("hello_session")).toEqual("generated_token")
        expect(Hellotext.session).toEqual("generated_token")
      }, 1000)
    });

    it("does not mint a new session token when autogenerateSession is set to false", () => {
      Hellotext.initialize(business_id, { autogenerateSession: false })

      setTimeout(() => {
        expect(getCookieValue("hello_session")).toEqual(undefined)
        expect(Hellotext.session).toEqual(undefined)
      }, 1000)
    })
  });

  describe("when UTM parameters are present in the URL", () => {
    const business_id = "xy76ks"

    beforeAll(() => {
      const windowMock = {
        location: {
          search: "?utm_source=google&utm_medium=cpc&utm_campaign=summer_sale&utm_term=shoes&utm_content=ad1",
          href: "https://example.com/?utm_source=google&utm_medium=cpc&utm_campaign=summer_sale&utm_term=shoes&utm_content=ad1",
          pathname: "/"
        },
      }

      jest.spyOn(global, 'window', 'get').mockImplementation(() => windowMock)

      // Mock document.title
      Object.defineProperty(document, 'title', {
        value: 'Test Page Title',
        writable: true
      })

      Hellotext.initialize(business_id)
    })

    afterEach(() => {
      jest.clearAllMocks()
    })

    it("includes UTM parameters from URL in track request body", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200
      })

      await Hellotext.track("page.viewed", { custom_param: "custom_value" })

      // Check that fetch was called
      expect(global.fetch).toHaveBeenCalled()

      // Get the fetch call arguments
      const fetchCall = global.fetch.mock.calls[0]
      const requestOptions = fetchCall[1]
      const requestBody = JSON.parse(requestOptions.body)

      // Verify that utm_params contains the expected UTM data
      expect(requestBody).toHaveProperty('utm_params')
      expect(requestBody.utm_params).toEqual({
        source: 'google',
        medium: 'cpc',
        campaign: 'summer_sale',
        term: 'shoes',
        content: 'ad1',
        observed_at: expect.any(String)
      })

      // Verify other expected fields are present
      expect(requestBody).toHaveProperty('action', 'page.viewed')
      expect(requestBody).toHaveProperty('custom_param', 'custom_value')

      // Verify page object contains all expected properties
      expect(requestBody).toHaveProperty('page.url', 'https://example.com/?utm_source=google&utm_medium=cpc&utm_campaign=summer_sale&utm_term=shoes&utm_content=ad1')
      expect(requestBody).toHaveProperty('page.title', 'Test Page Title')
      expect(requestBody).toHaveProperty('page.path', '/')
    });

    it("includes partial UTM parameters when only some are present", async () => {
      const windowMockPartial = {
        location: {
          search: "?utm_source=facebook&utm_medium=social",
          href: "https://example.com/?utm_source=facebook&utm_medium=social",
          pathname: "/social-page"
        },
      }

      jest.spyOn(global, 'window', 'get').mockImplementation(() => windowMockPartial)

      // Update document title for this test
      document.title = 'Social Media Page'

      // Reinitialize with partial UTM params
      await Hellotext.initialize(business_id)

      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200
      })

      await Hellotext.track("button.clicked")

      // Get the fetch call arguments
      const fetchCall = global.fetch.mock.calls[0]
      const requestOptions = fetchCall[1]
      const requestBody = JSON.parse(requestOptions.body)

      // Verify that utm_params contains only the present UTM parameters
      expect(requestBody.utm_params).toEqual({
        source: 'facebook',
        medium: 'social',
        observed_at: expect.any(String)
      })

      // Verify page object contains all expected properties with updated values
      expect(requestBody).toHaveProperty('page.url', 'https://example.com/?utm_source=facebook&utm_medium=social')
      expect(requestBody).toHaveProperty('page.title', 'Social Media Page')
      expect(requestBody).toHaveProperty('page.path', '/social-page')
    });
  });

  describe("when identifying users", () => {
    const business_id = "xy76ks"

    beforeAll(() => {
      const windowMock = {
        location: { search: "?hello_session=test_session", href: "https://example.com/?hello_session=test_session" },
      }

      jest.spyOn(global, 'window', 'get').mockImplementation(() => windowMock)
      Hellotext.initialize(business_id)
    })

    afterEach(() => {
      jest.clearAllMocks()
      // Clear identification cookies
      document.cookie = "hello_user_id=;expires=Thu, 01 Jan 1970 00:00:00 GMT"
      document.cookie = "hello_user_source=;expires=Thu, 01 Jan 1970 00:00:00 GMT"
      document.cookie = "hello_user_identification_hash=;expires=Thu, 01 Jan 1970 00:00:00 GMT"
    })

    it("sends correct request body with user and options", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_123", {
        email: "user@example.com",
        phone: "+1234567890",
        name: "John Doe",
        source: "shopify"
      })

      // Check that fetch was called
      expect(global.fetch).toHaveBeenCalled()

      // Get the fetch call arguments
      const fetchCall = global.fetch.mock.calls[0]
      const requestOptions = fetchCall[1]
      const requestBody = JSON.parse(requestOptions.body)

      // Verify the request body includes all expected fields
      expect(requestBody).toHaveProperty('user_id', 'user_123')
      expect(requestBody).toHaveProperty('email', 'user@example.com')
      expect(requestBody).toHaveProperty('phone', '+1234567890')
      expect(requestBody).toHaveProperty('name', 'John Doe')
      expect(requestBody).toHaveProperty('source', 'shopify')
      expect(requestBody).toHaveProperty('session', 'test_session')
    })

    it("sets cookies when identification succeeds", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      const response = await Hellotext.identify("user_456", {
        email: "user@example.com",
        source: "woocommerce"
      })

      expect(response.succeeded).toEqual(true)
      expect(getCookieValue("hello_user_id")).toEqual("user_456")
      expect(getCookieValue("hello_user_source")).toEqual("woocommerce")
      expect(getCookieValue("hello_user_identification_hash")).toMatch(/^v1:/)
    })

    it("does not set cookies when identification fails", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({error: "invalid data"}),
        status: 422,
        ok: false
      })

      const response = await Hellotext.identify("user_789", {
        email: "invalid-email",
        source: "magento"
      })

      expect(response.failed).toEqual(true)
      expect(getCookieValue("hello_user_id")).toBeUndefined()
      expect(getCookieValue("hello_user_source")).toBeUndefined()
      expect(getCookieValue("hello_user_identification_hash")).toBeUndefined()
    })

    it("works with minimal options (only user id)", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_minimal")

      // Get the fetch call arguments
      const fetchCall = global.fetch.mock.calls[0]
      const requestOptions = fetchCall[1]
      const requestBody = JSON.parse(requestOptions.body)

      // Verify the request body includes only user and session
      expect(requestBody).toHaveProperty('user_id', 'user_minimal')
      expect(requestBody).toHaveProperty('session', 'test_session')
      expect(requestBody).not.toHaveProperty('email')
      expect(requestBody).not.toHaveProperty('phone')
      expect(requestBody).not.toHaveProperty('name')
    })

    it("handles undefined source in options", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_no_source", {
        email: "user@example.com"
      })

      expect(getCookieValue("hello_user_id")).toEqual("user_no_source")
      expect(getCookieValue("hello_user_source")).toBeUndefined()
    })

    it("sends session from Hellotext context in request", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_session_test", {
        email: "test@example.com"
      })

      // Get the fetch call arguments
      const fetchCall = global.fetch.mock.calls[0]
      const requestOptions = fetchCall[1]
      const requestBody = JSON.parse(requestOptions.body)

      // Verify the session is included from Hellotext.session
      expect(requestBody).toHaveProperty('session', 'test_session')
    })

    it("skips API call when identify payload is unchanged", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_existing", {
        shopify: {
          customer: {
            email: "existing@example.com",
            phone: "+1234567890",
          },
          domain: "example.myshopify.com",
        },
        tags: ["vip", "repeat"],
        source: "shopify",
      })

      expect(global.fetch).toHaveBeenCalledTimes(1)

      const response = await Hellotext.identify("user_existing", {
        tags: ["vip", "repeat"],
        shopify: {
          domain: "example.myshopify.com",
          customer: {
            phone: "+1234567890",
            email: "existing@example.com",
          },
        },
        source: "shopify",
      })

      expect(global.fetch).toHaveBeenCalledTimes(1)
      expect(response.succeeded).toEqual(true)
    })

    it("does not skip API call when identify options change for the same user", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_existing", {
        email: "existing@example.com",
        source: "shopify"
      })

      await Hellotext.identify("user_existing", {
        email: "existing@example.com",
        phone: "+1234567890",
        source: "shopify"
      })

      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("does not skip API call when array order changes", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_existing", {
        tags: ["vip", "repeat"],
        source: "shopify"
      })

      await Hellotext.identify("user_existing", {
        tags: ["repeat", "vip"],
        source: "shopify"
      })

      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("does not skip API call when the session changes", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      await Hellotext.identify("user_existing", {
        email: "existing@example.com",
        source: "shopify"
      })

      Session.session = "new_session"
      global.fetch.mockClear()

      await Hellotext.identify("user_existing", {
        email: "existing@example.com",
        source: "shopify"
      })

      expect(global.fetch).toHaveBeenCalledTimes(1)
      expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toHaveProperty('session', 'new_session')
    })

    it("sends once for legacy cookies without a fingerprint and seeds it afterward", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({received: "success"}),
        status: 200,
        ok: true
      })

      document.cookie = "hello_user_id=user_existing"
      document.cookie = "hello_user_source=shopify"

      await Hellotext.identify("user_existing", {
        email: "existing@example.com",
        source: "shopify"
      })

      expect(global.fetch).toHaveBeenCalledTimes(1)
      expect(getCookieValue("hello_user_identification_hash")).toMatch(/^v1:/)
    })
  })
});

describe('when initializing Push', () => {
  let supported
  let initializePush
  let loadWebchat

  beforeEach(() => {
    supported = jest.spyOn(Push, 'supported', 'get').mockReturnValue(true)
    initializePush = jest.spyOn(Push.prototype, 'initialize').mockResolvedValue()
    loadWebchat = jest.spyOn(Webchat, 'load').mockResolvedValue({})
    mockBusinessFetch(defaultBusiness({ push: { public_key: 'business-public-key' } }))
  })

  afterEach(() => {
    Hellotext.push?.dispose()
    Hellotext.push = null
    Configuration.push.assign({})
    supported.mockRestore()
    initializePush.mockRestore()
    loadWebchat.mockRestore()
  })

  it('reads the business public key and configured worker URL', async () => {
    await Hellotext.initialize('xy76ks', { push: { serviceWorkerUrl: '/hellotext-sw.js' } })

    expect(Hellotext.push.publicKey).toBe('business-public-key')
    expect(Hellotext.push.serviceWorkerUrl).toBe('/hellotext-sw.js')
    expect(initializePush).toHaveBeenCalledTimes(1)
  })

  it('skips Push when the business has no public key', async () => {
    mockBusinessFetch(defaultBusiness())

    await Hellotext.initialize('xy76ks')

    expect(Hellotext.push).toBeNull()
    expect(initializePush).not.toHaveBeenCalled()
  })

  it('skips Push when the browser does not support it', async () => {
    supported.mockReturnValue(false)

    await Hellotext.initialize('xy76ks')

    expect(Hellotext.push).toBeNull()
    expect(initializePush).not.toHaveBeenCalled()
  })

  it('allows Push to be disabled explicitly', async () => {
    await Hellotext.initialize('xy76ks', { push: false })

    expect(Hellotext.push).toBeNull()
    expect(initializePush).not.toHaveBeenCalled()
  })

  it('finishes initialization and loads widgets while Push is still waiting for a worker', async () => {
    initializePush.mockReturnValue(new Promise(() => {}))
    mockBusinessFetch(defaultBusiness({
      push: { public_key: 'business-public-key' },
      webchat: { id: 'dashboard-webchat' },
    }))

    await Hellotext.initialize('xy76ks')

    expect(loadWebchat).toHaveBeenCalledWith('dashboard-webchat')
    expect(Hellotext.isInitialized).toBe(true)
  })

  it('resets omitted Push options when initializing another business', async () => {
    mockBusinessFetch(defaultBusiness({
      id: 'business-a',
      push: { public_key: 'business-a-public-key' },
    }))
    await Hellotext.initialize('business-a', {
      push: {
        serviceWorkerUrl: '/business-a-worker.js',
        channelId: 'business-a-channel',
      },
    })

    mockBusinessFetch(defaultBusiness({
      id: 'business-b',
      push: { public_key: 'business-b-public-key' },
    }))
    await Hellotext.initialize('business-b')

    expect(Hellotext.push.publicKey).toBe('business-b-public-key')
    expect(Hellotext.push.serviceWorkerUrl).toBeNull()
    expect(Hellotext.push.channelId).toBeNull()
  })

  it('cleans up the previous Push instance when initialized again', async () => {
    await Hellotext.initialize('xy76ks')
    const dispose = jest.spyOn(Hellotext.push, 'dispose')
    mockBusinessFetch(defaultBusiness())

    await Hellotext.initialize('xy76ks')

    expect(dispose).toHaveBeenCalledTimes(1)
    expect(Hellotext.push).toBeNull()
  })
})

describe('when resolving multiple popups', () => {
  beforeAll(() => jest.spyOn(global, 'window', 'get').mockRestore())

  it('resolves active popups on the server when multiple popups are pending', async () => {
    const pathSpy = jest.spyOn(PopupLoader, 'currentPath').mockReturnValue('/electrohogar')
    localStorage.setItem('hello_popup_submitted_finished-popup', '1')

    mockBusinessFetch(defaultBusiness({
      popup: { id: 'finished-popup' },
      popups: [{ id: 'finished-popup' }, { id: 'popup-a' }, { id: 'popup-b' }],
      popup_signals: ['utm_campaign'],
    }))

    const resolveSpy = jest.spyOn(Popup, 'resolve').mockResolvedValue({
      id: 'popup-b',
      mounted: true,
      data: { html: document.createElement('article') },
      rendered: Promise.resolve(true),
      unmount: jest.fn(),
    })

    await Hellotext.initialize('xy76ks')

    expect(resolveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/electrohogar',
        finishedIds: ['finished-popup'],
        signalNames: ['utm_campaign'],
      }),
    )
    expect(Hellotext.popup.id).toBe('popup-b')

    resolveSpy.mockRestore()
    pathSpy.mockRestore()
    localStorage.removeItem('hello_popup_submitted_finished-popup')
  })

  it('still resolves by route when only one active popup is unfinished', async () => {
    localStorage.setItem('hello_popup_submitted_popup-a', '1')

    mockBusinessFetch(defaultBusiness({
      popup: { id: 'popup-a' },
      popups: [{ id: 'popup-a' }, { id: 'popup-b' }],
    }))

    const resolveSpy = jest.spyOn(Popup, 'resolve').mockResolvedValue({
      id: 'popup-b',
      mounted: true,
      data: { html: document.createElement('article') },
      rendered: Promise.resolve(true),
      unmount: jest.fn(),
    })

    await Hellotext.initialize('xy76ks')

    expect(resolveSpy).toHaveBeenCalledWith(expect.objectContaining({ finishedIds: ['popup-a'] }))
    resolveSpy.mockRestore()
    localStorage.removeItem('hello_popup_submitted_popup-a')
  })

  it('releases initialization when a new route cancels the pending initial popup', async () => {
    const path = window.location.href
    window.history.replaceState({}, '', '/')
    mockBusinessFetch(defaultBusiness({ popups: [{ id: 'general' }, { id: 'category' }] }))
    const resolve = jest.spyOn(API.popups, 'resolve').mockImplementation(({ signal }) =>
      new Promise(complete => signal.addEventListener('abort', () => complete(null), { once: true })),
    )
    try {
      const initialized = Hellotext.initialize('xy76ks')
      await new Promise(complete => setTimeout(complete, 0))
      const initialSignal = resolve.mock.calls[0][0].signal
      window.history.pushState({}, '', '/electrohogar')
      await initialized
      expect(initialSignal.aborted).toBe(true)
      expect(resolve.mock.calls[1][0].signal.aborted).toBe(false)
      await Hellotext.initialize('xy76ks', { popup: false })
      expect(resolve.mock.calls[1][0].signal.aborted).toBe(true)
    } finally {
      resolve.mockRestore()
      await Hellotext.initialize('xy76ks', { popup: false })
      window.history.replaceState({}, '', path)
    }
  })

  it('replaces the mounted popup on SPA navigation and ignores an out-of-order response', async () => {
    await Hellotext.initialize('xy76ks', { popup: false })
    const originalPath = window.location.href
    window.history.replaceState({}, '', '/')
    mockBusinessFetch(defaultBusiness({
      popup: { id: 'general' },
      popups: [{ id: 'general' }, { id: 'category' }],
    }))
    const requests = []
    const resolve = jest.spyOn(API.popups, 'resolve').mockImplementation(
      options => new Promise(complete => requests.push({ ...options, complete })),
    )
    const respond = (index, id) => {
      const html = document.createElement('article')
      html.id = id
      requests[index].complete({ id, html })
    }
    const tick = () => new Promise(complete => setTimeout(complete, 0))

    try {
      const init = Hellotext.initialize('xy76ks')
      await tick()
      respond(0, 'general')
      await init
      expect(document.getElementById('general')).not.toBeNull()

      window.history.pushState({}, '', '/electrohogar')
      expect(document.getElementById('general')).toBeNull()
      window.history.pushState({}, '', '/#/ofertas?utm_source=email')
      window.history.replaceState({}, '', '/#!/ofertas?utm_source=sms')
      expect(requests.map(({ path }) => path)).toEqual(['/', '/electrohogar', '/#/ofertas'])
      expect(VisitCampaign.remembered).toEqual({ source: 'sms' })

      respond(2, 'offers')
      await tick()
      respond(1, 'category')
      await tick()
      expect(document.getElementById('category')).toBeNull()
      expect(document.getElementById('offers')).toBe(Hellotext.popup.data.html)
    } finally {
      resolve.mockRestore()
      await Hellotext.initialize('xy76ks', { popup: false })
      window.history.replaceState({}, '', originalPath)
    }
  })
})
