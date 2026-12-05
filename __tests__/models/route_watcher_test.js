/**
 * @jest-environment jsdom
 */

import { RouteWatcher } from '../../src/models/route_watcher'

describe('RouteWatcher', () => {
  let browserPushState
  let browserReplaceState

  beforeEach(() => {
    browserPushState = window.history.pushState
    browserReplaceState = window.history.replaceState
  })

  afterEach(() => {
    RouteWatcher.listeners.clear()
    RouteWatcher.stop()
    window.history.pushState = browserPushState
    window.history.replaceState = browserReplaceState
    browserReplaceState.call(window.history, {}, '', '/')
  })

  it('calls every subscriber, in order, after a History API call', () => {
    const calls = []
    RouteWatcher.subscribe(() => calls.push(['loader', window.location.pathname]))
    RouteWatcher.subscribe(() => calls.push(['popup', window.location.pathname]))

    window.history.pushState({}, '', '/sale')
    window.history.replaceState({}, '', '/sale/shoes')

    expect(calls).toEqual([
      ['loader', '/sale'],
      ['popup', '/sale'],
      ['loader', '/sale/shoes'],
      ['popup', '/sale/shoes'],
    ])
  })

  it.each(['popstate', 'hashchange', 'turbo:load', 'turbo:render'])('calls subscribers on %s', event => {
    const listener = jest.fn()
    RouteWatcher.subscribe(listener)

    window.dispatchEvent(new Event(event))

    expect(listener).toHaveBeenCalledTimes(1)
  })

  // A route change that swaps the popup subscribes the new one and drops the old one each time.
  // The History API must still be wrapped once, and back to the browser's once all are gone.
  it('wraps history once however many popups come and go', () => {
    const stopLoader = RouteWatcher.subscribe(() => {})
    const wrappedPushState = window.history.pushState

    for (let i = 0; i < 3; i++) {
      const stopPopup = RouteWatcher.subscribe(() => {})
      expect(window.history.pushState).toBe(wrappedPushState)
      stopPopup()
    }

    expect(window.history.pushState).toBe(wrappedPushState)
    stopLoader()

    expect(window.history.pushState).toBe(browserPushState)
    expect(window.history.replaceState).toBe(browserReplaceState)
  })

  it('skips a subscriber another one removed during the same change', () => {
    const removed = jest.fn()
    let stopRemoved
    RouteWatcher.subscribe(() => stopRemoved())
    stopRemoved = RouteWatcher.subscribe(removed)

    window.history.pushState({}, '', '/sale')

    expect(removed).not.toHaveBeenCalled()
  })

  it('leaves a later wrapper working after the last subscriber leaves', () => {
    const listener = jest.fn()
    const stop = RouteWatcher.subscribe(listener)
    const ownPushState = window.history.pushState
    const downstreamPushState = jest.fn(function (...args) {
      return ownPushState.apply(this, args)
    })
    window.history.pushState = downstreamPushState

    stop()
    window.history.pushState({}, '', '/sale')

    expect(window.history.pushState).toBe(downstreamPushState)
    expect(window.location.pathname).toBe('/sale')
    expect(listener).not.toHaveBeenCalled()
  })
})
