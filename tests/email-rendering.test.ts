import { createRequire } from 'node:module'
import { createElement } from 'react'
import { render } from '@react-email/render'
import { describe, expect, it } from 'vitest'

// Exercise both HTML parser generations without a network call or an email API key.
const localRequire = createRequire(import.meta.url)
const fromResend = createRequire(localRequire.resolve('resend'))
const resendRenderer = fromResend('@react-email/render') as { render: typeof render }

describe('chef email rendering', () => {
  for (const [source, renderEmail] of [
    ['app', render],
    ['Resend', resendRenderer.render],
  ] as const) {
    it(`renders the ${source} HTML and plain-text portions with the same quantities`, async () => {
      const message = createElement('div', null,
        createElement('p', null, 'PRESS & Events'),
        createElement('ul', null, createElement('li', null, 'Rábanos — 12 bunches')),
      )
      const html = await renderEmail(message)
      const plain = await renderEmail(message, { plainText: true })
      expect(html).toContain('PRESS &amp; Events')
      expect(html).toContain('12 bunches')
      expect(plain).toContain('PRESS & Events')
      expect(plain).toContain('Rábanos — 12 bunches')
      expect(plain).not.toContain('<li>')
    })
  }
})
