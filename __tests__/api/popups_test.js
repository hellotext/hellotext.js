/**
 * @jest-environment jsdom
 */

import PopupsAPI from '../../src/api/popups'
import Hellotext from '../../src/hellotext'
import { Configuration } from '../../src/core'
import { Locale } from '../../src/core/configuration/locale'

describe('PopupsAPI', () => {
  beforeEach(() => {
    Configuration.apiRoot = 'https://api.hellotext.test/v1'
    Configuration.popup.device = 'desktop'
    Locale._identifier = 'es'
    Hellotext.business = {
      id: 'business-id',
      data: null,
      setData: jest.fn(),
      setLocale: jest.fn(),
    }

    jest.spyOn(Hellotext, 'session', 'get').mockReturnValue('session-123')
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        business: { id: 'business-id' },
        html: '<article id="popup-widget" data-controller="hellotext--popup"></article>',
        locale: 'es',
      }),
    })
  })

  afterEach(() => {
    jest.restoreAllMocks()
    Configuration.apiRoot = 'https://api.hellotext.com/v1'
    Configuration.popup.id = undefined
    Configuration.popup.container = 'body'
    Configuration.popup.device = 'auto'
    Locale._identifier = undefined
  })

  it('fetches the public popup with session, locale, and device params', async () => {
    const element = await PopupsAPI.get('popup-id')
    const url = new URL(global.fetch.mock.calls[0][0])

    expect(url.pathname).toBe('/v1/public/popups/popup-id')
    expect(url.searchParams.get('session')).toBe('session-123')
    expect(url.searchParams.get('locale')).toBe('es')
    expect(url.searchParams.get('device')).toBe('desktop')
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer business-id')
    expect(element.id).toBe('popup-widget')
    expect(Hellotext.business.setData).toHaveBeenCalledWith({ id: 'business-id' })
    expect(Hellotext.business.setLocale).toHaveBeenCalledWith('es')
  })

  it('asks for the popup without its display rules when a short link opened it', async () => {
    await PopupsAPI.get('popup-id', { linked: true })
    await PopupsAPI.get('popup-id')

    expect(new URL(global.fetch.mock.calls[0][0]).searchParams.get('linked')).toBe('true')
    expect(new URL(global.fetch.mock.calls[1][0]).searchParams.has('linked')).toBe(false)
  })

  it('resolves the automatic device from the viewport before requesting markup', async () => {
    Configuration.popup.device = 'auto'
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 767 })

    await PopupsAPI.get('popup-id')

    const url = new URL(global.fetch.mock.calls[0][0])
    expect(url.searchParams.get('device')).toBe('mobile')
  })

  it('returns null when the popup request fails', async () => {
    global.fetch.mockResolvedValue({ ok: false })

    await expect(PopupsAPI.get('popup-id')).resolves.toBeNull()
  })

  it('returns null when the popup request errors', async () => {
    global.fetch.mockRejectedValue(new Error('Network error'))

    await expect(PopupsAPI.get('popup-id')).resolves.toBeNull()
  })

  it('returns null when the popup response is invalid JSON', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: jest.fn().mockRejectedValue(new Error('Invalid JSON')),
    })

    await expect(PopupsAPI.get('popup-id')).resolves.toBeNull()
  })

  it('submits popup data with the current session', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ id: 'submission-id' }),
    })

    const response = await PopupsAPI.submit(
      'popup-id',
      {
        email: 'customer@example.com',
        metadata: { fields: { email: 'customer@example.com' } },
      },
      'submission-attempt-id',
    )

    const request = global.fetch.mock.calls[0]
    const body = JSON.parse(request[1].body)

    expect(request[0]).toBe('https://api.hellotext.test/v1/public/popups/popup-id/submissions')
    expect(request[1].method).toBe('POST')
    expect(request[1].headers.Authorization).toBe('Bearer business-id')
    expect(request[1].headers['Idempotency-Key']).toBe('submission-attempt-id')
    expect(body).toEqual({
      session: 'session-123',
      popup_submission: {
        email: 'customer@example.com',
        metadata: {
          fields: {
            email: 'customer@example.com',
          },
        },
      },
    })
    expect(response.succeeded).toBe(true)
  })

  it('generates an idempotency key when the caller does not provide one', async () => {
    await PopupsAPI.submit('popup-id', {})

    expect(global.fetch.mock.calls[0][1].headers['Idempotency-Key']).toMatch(
      /^[a-zA-Z0-9._:-]+$/,
    )
  })

  it('resends verification through the route stored by the backend', async () => {
    const response = await PopupsAPI.resend('popup-id', 'submission-id', 'action-token')
    const request = global.fetch.mock.calls[0]

    expect(request[0]).toBe(
      'https://api.hellotext.test/v1/public/popups/popup-id/submissions/submission-id/resend',
    )
    expect(request[1]).toEqual({
      method: 'POST',
      headers: Hellotext.headers,
      body: JSON.stringify({ token: 'action-token' }),
    })
    expect(response.succeeded).toBe(true)
  })

  it('cancels the previous submission before changing its destination', async () => {
    const response = await PopupsAPI.cancel('popup-id', 'submission-id', 'action-token')
    const request = global.fetch.mock.calls[0]

    expect(request[0]).toBe(
      'https://api.hellotext.test/v1/public/popups/popup-id/submissions/submission-id/cancel',
    )
    expect(request[1]).toEqual({
      method: 'POST',
      headers: Hellotext.headers,
      body: JSON.stringify({ token: 'action-token' }),
    })
    expect(response.succeeded).toBe(true)
  })

  it('resolves the active popup for a path while skipping finished ids', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        eligible: true,
        popup: { id: 'general-popup' },
        html: '<article data-controller="hellotext--popup" data-hellotext--popup-id-value="general-popup"></article>',
        business: { id: 'xy76ks' },
        locale: 'en',
      }),
    })

    const resolved = await PopupsAPI.resolve({
      path: '/electrohogar',
      signalNames: ['referrer', 'page_views', 'language', 'visitor_type', 'browser', 'utm_campaign'],
      signals: {
        referrer: 'https://www.google.com/',
        pageViews: 3,
        language: 'es',
        visitorType: 'returning',
        browser: undefined,
        utm: { campaign: 'cyber-monday' },
      },
      finishedIds: ['telefonia-popup'],
    })

    const requestedUrl = new URL(global.fetch.mock.calls[0][0])
    expect(requestedUrl.pathname).toBe('/v1/public/popups/resolve')
    expect(requestedUrl.searchParams.get('path')).toBe('/electrohogar')
    expect(requestedUrl.searchParams.getAll('finished_ids[]')).toEqual(['telefonia-popup'])
    expect(Object.fromEntries(
      ['referrer', 'page_views', 'language', 'visitor_type', 'utm_campaign'].map(key => [
        key,
        requestedUrl.searchParams.get(key),
      ]),
    )).toEqual({
      referrer: 'https://www.google.com/',
      page_views: '3',
      language: 'es',
      visitor_type: 'returning',
      utm_campaign: 'cyber-monday',
    })
    // A requested signal the browser does not have goes empty, so the server reads it as
    // missing. One no rule reads is left out, so it cannot split the cached resolution.
    expect(requestedUrl.searchParams.get('browser')).toBe('')
    expect(requestedUrl.searchParams.has('utm_source')).toBe(false)
    expect(resolved.id).toBe('general-popup')
    expect(resolved.html.getAttribute('data-hellotext--popup-id-value')).toBe('general-popup')
  })

  it('returns null from resolve when no popup is eligible', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        eligible: false,
        locale: 'en',
      }),
    })

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await expect(PopupsAPI.resolve({ path: '/electrohogar' })).resolves.toBeNull()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it.each([
    [{ ok: false, status: 503 }, 'HTTP 503'],
    [{ ok: true, json: async () => { throw new SyntaxError() } }, 'invalid response'],
    [{
      ok: true,
      json: async () => ({
        eligible: true,
        popup: { id: 'winner' },
        html: '<article data-hellotext--popup-id-value="different"></article>',
      }),
    }, 'invalid popup identity'],
  ])('reports resolver failures without including the request URL', async (response, reason) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    global.fetch.mockResolvedValue(response)
    try {
      await expect(PopupsAPI.resolve({ path: '/private-path' })).resolves.toBeNull()
      expect(warn).toHaveBeenCalledWith('Hellotext popup resolution failed:', reason)
    } finally {
      warn.mockRestore()
    }
  })

  it('times out an unresponsive resolver', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    global.fetch.mockImplementation((_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }))
    try {
      const pending = PopupsAPI.resolve()
      jest.advanceTimersByTime(10_000)
      await expect(pending).resolves.toBeNull()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith('Hellotext popup resolution failed:', 'timeout')
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })
})
