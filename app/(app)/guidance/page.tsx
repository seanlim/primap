import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireSession } from '@/lib/supabase/session'
import Guide, { chapters } from './guide.mdx'
import { Callout } from '@/components/docs/callout'
import { ActionLink, StatusPill } from '@/components/docs/action-link'
import { Faq } from '@/components/docs/faq'
import { Heading, slugify } from '@/components/docs/heading'

export const dynamic = 'force-dynamic'

const components = {
  a: Link,
  Callout,
  ActionLink,
  StatusPill,
  Faq,
  h2: (props: { children?: React.ReactNode }) => <Heading level={2} {...props} />,
  h3: (props: { children?: React.ReactNode }) => <Heading level={3} {...props} />,
}

function ChapterIndex() {
  return (
    <nav
      aria-label="Chapters"
      className="sticky top-6 self-start rounded-2xl border border-gray-100 bg-white p-4 shadow-sm"
    >
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Chapters</p>
      <ul className="mt-3 space-y-1 text-sm">
        {chapters.map((chapter) => (
          <li key={chapter.title}>
            <a
              href={`#${slugify(chapter.title)}`}
              className="block rounded-lg px-2 py-1 font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"
            >
              {chapter.title}
            </a>
            {chapter.sections && chapter.sections.length > 0 && (
              <ul className="ml-3 mt-1 space-y-0.5 border-l border-gray-100 pl-2">
                {chapter.sections.map((section) => (
                  <li key={section}>
                    <a
                      href={`#${slugify(section)}`}
                      className="block rounded-lg px-2 py-0.5 text-xs text-gray-500 transition-colors hover:bg-gray-50 hover:text-gray-900"
                    >
                      {section}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}

export default async function GuidancePage() {
  await requireSession()

  return (
    <div className="space-y-6 animate-fade-in">
      <Link
        href="/home"
        className="inline-flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-gray-700 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Home
      </Link>

      <div className="bg-gradient-to-r from-green-600 to-emerald-500 rounded-2xl p-6 text-white">
        <h1 className="text-2xl font-bold text-white">Beginner Guide</h1>
        <p className="mt-1 text-sm text-white/80">
          Learn how to sign up, join a walk, and submit your first report.
        </p>
      </div>

      <div className="flex gap-8">
        <aside className="hidden w-52 shrink-0 md:block">
          <ChapterIndex />
        </aside>

        <article className="prose prose-gray max-w-none min-w-0 flex-1">
          <Guide components={components} />
        </article>
      </div>
    </div>
  )
}
