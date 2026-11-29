import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubClaimsFromUser } from '@/tests/mocks/session'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  children: ReactNode
}

const { mockSupabase, mockRedirect } = vi.hoisted(() => {
  const mockSupabase = {
    auth: {
      getUser: vi.fn(),
      getClaims: vi.fn(),
    },
  }
  const mockRedirect = vi.fn()
  return { mockSupabase, mockRedirect }
})

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: LinkProps) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

vi.mock('next/navigation', async () => {
  const actual = await vi.importActual<typeof import('next/navigation')>('next/navigation')
  return {
    ...actual,
    redirect: (...args: unknown[]) => mockRedirect(...args),
  }
})

import GuidancePage from '@/app/(app)/guidance/page'
import { chapters } from '@/app/(app)/guidance/guide.mdx'
import { slugify } from '@/components/docs/heading'

describe('GuidancePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.location.hash = ''
    stubClaimsFromUser(mockSupabase.auth)
  })

  it('renders the guide shell with collapsible chapter navigation and hero utilities', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
    })

    render(await GuidancePage())

    expect(screen.getByRole('heading', { level: 1, name: 'Beginner Guide' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to home/i })).toHaveAttribute('href', '/home')
    expect(screen.getByText('Last updated 29 November 2026')).toBeInTheDocument()

    const desktopNav = screen.getByRole('navigation', { name: /chapters/i })
    for (const chapter of chapters) {
      expect(within(desktopNav).getByRole('link', { name: chapter.title })).toHaveAttribute(
        'href',
        `#${slugify(chapter.title)}`,
      )
    }
    expect(within(desktopNav).getAllByRole('link')).toHaveLength(chapters.length)

    const firstSections = chapters[0].sections ?? []
    expect(within(desktopNav).queryByRole('link', { name: firstSections[0] })).toBeNull()
    fireEvent.click(
      within(desktopNav).getByRole('button', { name: `Show sections in ${chapters[0].title}` }),
    )
    for (const section of firstSections) {
      expect(within(desktopNav).getByRole('link', { name: section })).toHaveAttribute(
        'href',
        `#${slugify(section)}`,
      )
    }

    const chapterLinkCount = chapters.reduce(
      (count, chapter) => count + 1 + (chapter.sections?.length ?? 0),
      0,
    )
    const mobileToc = screen.getByText('On this page').closest('details')
    expect(mobileToc).not.toBeNull()
    expect(within(mobileToc!).getAllByRole('link')).toHaveLength(chapterLinkCount)

    expect(screen.getByRole('link', { name: /was this helpful\? email us/i })).toHaveAttribute(
      'href',
      'mailto:primatewatching@gmail.com',
    )

    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: /print this guide/i }))
    expect(printSpy).toHaveBeenCalledOnce()
    printSpy.mockRestore()
  })

  it('redirects unauthenticated users to login', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: null },
    })

    await GuidancePage()

    expect(mockRedirect).toHaveBeenCalledWith('/login')
  })
})

describe('guide chapter index', () => {
  it('matches the MDX headings in order', () => {
    const files = [
      'app/(app)/guidance/before-you-start.mdx',
      'app/(app)/guidance/guide.mdx',
    ]
    const source = files
      .map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))
      .join('\n')
    const titles: string[] = []
    const sections: string[][] = []

    for (const line of source.split('\n')) {
      const h2 = /^##\s+(.+)$/.exec(line)
      const h3 = /^###\s+(.+)$/.exec(line)
      if (h2) {
        titles.push(h2[1].trim())
        sections.push([])
      } else if (h3 && sections.length > 0) {
        sections[sections.length - 1].push(h3[1].trim())
      }
    }

    expect(chapters.map((chapter) => chapter.title)).toEqual(titles)
    expect(chapters.map((chapter) => chapter.sections ?? [])).toEqual(sections)
  })
})
