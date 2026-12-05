/**
 * @jest-environment jsdom
 */

// Mock the Hellotext default export first
jest.mock('../../src/hellotext', () => {
  return {
    __esModule: true,
    default: {
      eventEmitter: {
        dispatch: jest.fn()
      }
    }
  }
})

import { Page } from '../../src/models/page'
import { UTM } from '../../src/models/utm'

// Mock UTM
jest.mock('../../src/models/utm')

describe('Page', () => {
  let mockUtm

  beforeEach(() => {
    jest.clearAllMocks()

    // Mock UTM instance
    mockUtm = {
      current: { source: 'test', medium: 'test' }
    }
    UTM.mockImplementation(() => mockUtm)

    // Mock window.location
    delete window.location
    window.location = {
      href: 'https://example.com/current-page?param=value',
      pathname: '/current-page'
    }

    // Mock document.title
    Object.defineProperty(document, 'title', {
      value: 'Current Page Title',
      writable: true
    })
  })

  describe('constructor', () => {
    it('creates UTM instance', () => {
      new Page()
      expect(UTM).toHaveBeenCalledTimes(1)
    })

    it('stores custom URL when provided', () => {
      const customUrl = 'https://custom.com/path'
      const page = new Page(customUrl)
      expect(page._url).toBe(customUrl)
    })

    it('stores null when no URL provided', () => {
      const page = new Page()
      expect(page._url).toBe(null)
    })
  })

  describe('url getter', () => {
    it('returns window.location.href when no custom URL provided', () => {
      const page = new Page()
      expect(page.url).toBe('https://example.com/current-page?param=value')
    })

    it('returns custom URL when provided', () => {
      const customUrl = 'https://custom.com/custom-path?test=123'
      const page = new Page(customUrl)
      expect(page.url).toBe(customUrl)
    })

    it('prefers custom URL over window.location', () => {
      const customUrl = 'https://different.com/path'
      const page = new Page(customUrl)
      expect(page.url).toBe(customUrl)
      expect(page.url).not.toBe(window.location.href)
    })
  })

  describe('title getter', () => {
    it('returns document.title', () => {
      const page = new Page()
      expect(page.title).toBe('Current Page Title')
    })

    it('returns updated document.title', () => {
      const page = new Page()
      document.title = 'Updated Title'
      expect(page.title).toBe('Updated Title')
    })

    it('returns document.title even with custom URL', () => {
      const page = new Page('https://custom.com/path')
      expect(page.title).toBe('Current Page Title')
    })
  })

  describe('path getter', () => {
    it('returns window.location.pathname when no custom URL', () => {
      const page = new Page()
      expect(page.path).toBe('/current-page')
    })

    it('extracts pathname from custom URL', () => {
      const page = new Page('https://custom.com/custom-path/sub?param=value')
      expect(page.path).toBe('/custom-path/sub')
    })

    it('handles root path from custom URL', () => {
      const page = new Page('https://custom.com/')
      expect(page.path).toBe('/')
    })

    it('returns "/" for invalid custom URL', () => {
      const page = new Page('invalid-url')
      expect(page.path).toBe('/')
    })

    it('handles URL without protocol', () => {
      const page = new Page('//example.com/path')
      expect(page.path).toBe('/')
    })
  })

  describe('utmParams getter', () => {
    it('returns UTM current data', () => {
      const utmData = { source: 'google', medium: 'cpc', campaign: 'test' }
      mockUtm.current = utmData

      const page = new Page()
      expect(page.utmParams).toBe(utmData)
    })

    it('returns empty object when UTM has no data', () => {
      mockUtm.current = {}

      const page = new Page()
      expect(page.utmParams).toEqual({})
    })
  })

  describe('section', () => {
    it('keeps a known section for the page it was set on', () => {
      const page = new Page()

      page.section = 'product_details'

      expect(page.section).toBe('product_details')
      expect(page.trackingData.page.section).toBe('product_details')
    })

    it('clears a section the integrations do not report', () => {
      const page = new Page()
      page.section = 'product_details'

      page.section = 'checkout'

      expect(page.section).toBeNull()
      expect(page.trackingData.page).not.toHaveProperty('section')
    })

    it('clears itself once the visitor navigates to another page', () => {
      const page = new Page()
      page.section = 'homepage'

      window.location.href = 'https://example.com/collections/shirts'
      window.location.pathname = '/collections/shirts'

      expect(page.section).toBeNull()
    })

    it('clears itself when a hash route changes', () => {
      window.location.href = 'https://example.com/#/products/shirt'
      window.location.pathname = '/'
      const page = new Page()
      page.section = 'product_details'

      window.location.href = 'https://example.com/#/checkout'

      expect(page.section).toBeNull()
    })

    it('keeps the section on the same route with another query or anchor', () => {
      const page = new Page()
      page.section = 'product_details'

      window.location.href = 'https://example.com/current-page?color=red#reviews'

      expect(page.section).toBe('product_details')
    })
  })

  describe('trackingData getter', () => {
    it('returns complete tracking data with default values', () => {
      mockUtm.current = { source: 'facebook', medium: 'social' }

      const page = new Page()
      const trackingData = page.trackingData

      expect(trackingData).toEqual({
        page: {
          url: 'https://example.com/current-page?param=value',
          title: 'Current Page Title',
          path: '/current-page'
        },
        utm_params: { source: 'facebook', medium: 'social' }
      })
    })

    it('returns complete tracking data with custom URL', () => {
      mockUtm.current = { source: 'twitter', medium: 'social' }

      const page = new Page('https://custom.com/test-path?utm_source=twitter')
      const trackingData = page.trackingData

      expect(trackingData).toEqual({
        page: {
          url: 'https://custom.com/test-path?utm_source=twitter',
          title: 'Current Page Title',
          path: '/test-path'
        },
        utm_params: { source: 'twitter', medium: 'social' }
      })
    })

    it('handles empty UTM parameters', () => {
      mockUtm.current = {}

      const page = new Page()
      const trackingData = page.trackingData

      expect(trackingData).toEqual({
        page: {
          url: 'https://example.com/current-page?param=value',
          title: 'Current Page Title',
          path: '/current-page'
        },
        utm_params: {}
      })
    })

    it('adds the in-site UTM when the visitor clicked one of the site\'s own UTM links', () => {
      mockUtm.current = { source: 'google', medium: 'cpc' }
      mockUtm.internal = { source: 'pop_up_tv', medium: 'pop_up_tv', observed_at: '2026-10-24T18:00:00.000Z' }

      const page = new Page()

      expect(page.trackingData).toEqual({
        page: {
          url: 'https://example.com/current-page?param=value',
          title: 'Current Page Title',
          path: '/current-page'
        },
        utm_params: { source: 'google', medium: 'cpc' },
        internal_utm_params: { source: 'pop_up_tv', medium: 'pop_up_tv', observed_at: '2026-10-24T18:00:00.000Z' }
      })
    })

    it('leaves the in-site UTM out when there is none', () => {
      mockUtm.internal = {}

      expect(new Page().trackingData).not.toHaveProperty('internal_utm_params')
    })

    it('carries the site the visitor came from', () => {
      Object.defineProperty(document, 'referrer', { value: 'https://www.instagram.com/', configurable: true })

      expect(new Page().trackingData.page.referrer).toBe('https://www.instagram.com/')
    })
  })

  describe('referrer getter', () => {
    const referred = (referrer, url = null) => {
      Object.defineProperty(document, 'referrer', { value: referrer, configurable: true })
      return new Page(url).referrer
    }

    afterEach(() => {
      Object.defineProperty(document, 'referrer', { value: '', configurable: true })
    })

    it('keeps only the origin of another site', () => {
      expect(referred('https://www.google.com/search?q=private+words')).toBe('https://www.google.com/')
    })

    it('keeps a port that is not the default', () => {
      expect(referred('http://partner.test:8080/landing')).toBe('http://partner.test:8080/')
    })

    it('ignores another page of this store, subdomains included', () => {
      expect(referred('https://example.com/collections/sale')).toBeUndefined()
      expect(referred('https://checkout.example.com/thanks')).toBeUndefined()
    })

    it('compares against the tracked page when one is given', () => {
      expect(referred('https://custom.com/blog', 'https://custom.com/test-path')).toBeUndefined()
      expect(referred('https://example.com/blog', 'https://custom.com/test-path')).toBe('https://example.com/')
    })

    it('is undefined without a referrer or with one that cannot be read', () => {
      expect(referred('')).toBeUndefined()
      expect(referred('not a url')).toBeUndefined()
    })
  })

  describe('domain getter', () => {
    it('returns root domain with leading dot for regular TLDs', () => {
      const page = new Page('https://www.example.com/path')
      expect(page.domain).toBe('.example.com')
    })

    it('handles subdomains correctly for regular TLDs', () => {
      const page = new Page('https://secure.checkout.example.com/cart')
      expect(page.domain).toBe('.example.com')
    })

    it('returns root domain for multi-part TLDs like .com.br', () => {
      const page = new Page('https://secure.storename.com.br/checkout')
      expect(page.domain).toBe('.storename.com.br')
    })

    it('handles VTEX domains correctly', () => {
      const page = new Page('https://storename.vtexcommercestable.com.br/products')
      expect(page.domain).toBe('.storename.vtexcommercestable.com.br')
    })

    it('handles Shopify domains correctly', () => {
      const page = new Page('https://mystore.myshopify.com/products')
      expect(page.domain).toBe('.mystore.myshopify.com')
    })

    it('handles VTEX myvtex domains correctly', () => {
      const page = new Page('https://storename.myvtex.com/products')
      expect(page.domain).toBe('.storename.myvtex.com')
    })

    it('handles VTEX domains with subdomains', () => {
      const page = new Page('https://secure.storename.vtexcommercestable.com.br/checkout')
      expect(page.domain).toBe('.storename.vtexcommercestable.com.br')
    })

    it('handles Shopify domains with subdomains', () => {
      const page = new Page('https://checkout.mystore.myshopify.com/cart')
      expect(page.domain).toBe('.mystore.myshopify.com')
    })

    it('handles VTEX myvtex domains with subdomains', () => {
      const page = new Page('https://admin.storename.myvtex.com/admin')
      expect(page.domain).toBe('.storename.myvtex.com')
    })

    it('handles Wix domains correctly', () => {
      const page = new Page('https://mystore.wixsite.com/store')
      expect(page.domain).toBe('.mystore.wixsite.com')
    })

    it('handles Wix domains with subdomains', () => {
      const page = new Page('https://checkout.mystore.wixsite.com/store')
      expect(page.domain).toBe('.mystore.wixsite.com')
    })

    it('does not confuse regular domains containing platform keywords', () => {
      // A regular domain that happens to contain "myshopify" in its name
      const page = new Page('https://www.notmyshopify.com/page')
      expect(page.domain).toBe('.notmyshopify.com')
    })

    it('returns root domain for .co.uk domains', () => {
      const page = new Page('https://www.example.co.uk/page')
      expect(page.domain).toBe('.example.co.uk')
    })

    it('handles localhost without leading dot', () => {
      const page = new Page('http://localhost:3000/test')
      expect(page.domain).toBe('localhost')
    })

    it('handles single-part domains without leading dot', () => {
      const page = new Page('http://myserver/path')
      expect(page.domain).toBe('myserver')
    })

    it('handles bare domain without subdomain for regular TLD', () => {
      const page = new Page('https://example.com/')
      expect(page.domain).toBe('.example.com')
    })

    it('handles bare domain without subdomain for multi-part TLD', () => {
      const page = new Page('https://example.com.br/')
      expect(page.domain).toBe('.example.com.br')
    })

    it('returns domain for default window.location', () => {
      const page = new Page()
      expect(page.domain).toBe('.example.com')
    })

    it('returns null for invalid URL', () => {
      const page = new Page('not-a-valid-url')
      expect(page.domain).toBeNull()
    })

    it('returns null when URL is undefined', () => {
      // Mock window.location to return undefined
      delete window.location
      window.location = { href: undefined }

      const page = new Page()
      expect(page.domain).toBeNull()
    })

    it('returns null when URL is empty string', () => {
      const page = new Page('')
      expect(page.domain).toBeNull()
    })
  })

  describe('dynamic behavior', () => {
    it('reflects changes in window.location for default page', () => {
      const page = new Page()

      // Initial state
      expect(page.url).toBe('https://example.com/current-page?param=value')
      expect(page.path).toBe('/current-page')

      // Change window location
      window.location.href = 'https://example.com/new-page'
      window.location.pathname = '/new-page'

      // Should reflect new values
      expect(page.url).toBe('https://example.com/new-page')
      expect(page.path).toBe('/new-page')
    })

    it('reflects changes in document.title', () => {
      const page = new Page()

      expect(page.title).toBe('Current Page Title')

      document.title = 'New Title'
      expect(page.title).toBe('New Title')
    })

    it('custom URL page does not change with window.location', () => {
      const customUrl = 'https://static.com/fixed-path'
      const page = new Page(customUrl)

      expect(page.url).toBe(customUrl)
      expect(page.path).toBe('/fixed-path')

      // Change window location
      window.location.href = 'https://example.com/different'
      window.location.pathname = '/different'

      // Custom URL page should remain unchanged
      expect(page.url).toBe(customUrl)
      expect(page.path).toBe('/fixed-path')
    })
  })
})
