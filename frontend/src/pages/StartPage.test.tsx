import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { loginUrl } from '../api/auth'
import { StartPage } from './StartPage'

/** The signed-out page may only claim what is true (openspec/specs/start-page). */

const html = renderToStaticMarkup(
  <MemoryRouter>
    <StartPage />
  </MemoryRouter>,
)

describe('StartPage', () => {
  it('says how to get in as it is today', () => {
    expect(html).toContain('Open to everyone, and free right now.')
    expect(html).toContain(`href="${loginUrl}"`)
    expect(html).not.toMatch(/\bbeta\b(?! \d)|invite[- ]only|request access|free forever/i)
  })

  it('links the legal texts and shows an address', () => {
    expect(html).toContain('href="/terms"')
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('>info@patchplanner.net<')
  })

  it('promises no video tools, and only the desks a file can be made for', () => {
    expect(html).not.toMatch(/video/i)
    expect(html).toContain('X32 and M32')
    expect(html).toContain('Waves eMotion LV1')
  })

  it('opens on a patch with one gap', () => {
    expect(html).toContain('Vocal has no input. Plug it in.')
    expect(html).toContain('aria-label="Vocal, not plugged in"')
    expect(html.match(/class="sp-draw"/g)).toHaveLength(5)
  })

  it('draws every stage plot item with a symbol the app knows', () => {
    expect(html.match(/data-item=/g)).toHaveLength(17)
  })
})
