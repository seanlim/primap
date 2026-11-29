import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireSession } from '@/lib/supabase/session'
import Guide, { chapters } from './guide.mdx'
import BeforeYouStart from './before-you-start.mdx'
import { guideComponents } from './guide-components'
import { ChapterIndex } from '@/components/docs/chapter-index'
import { PrintButton } from '@/components/docs/print-button'
import { slugify } from '@/components/docs/heading'

export const dynamic = 'force-dynamic'

function ChapterLinks() {
  return (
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
        <p className="mt-2 text-xs text-white/60">Last updated 29 November 2026</p>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-white/80">
          <PrintButton />
          <a
            href="mailto:primatewatching@gmail.com"
            className="underline underline-offset-2 transition hover:text-white"
          >
            Was this helpful? Email us
          </a>
        </div>
      </div>

      <details className="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm md:hidden">
        <summary className="cursor-pointer text-sm font-medium text-gray-700">On this page</summary>
        <nav aria-label="On this page">
          <ChapterLinks />
        </nav>
      </details>

      <div className="flex gap-8">
        <aside className="hidden w-52 shrink-0 md:block">
          <ChapterIndex chapters={chapters} />
        </aside>

        <article className="prose prose-gray max-w-none min-w-0 flex-1">
          <BeforeYouStart components={guideComponents} />
          <Guide components={guideComponents} />
        </article>
      </div>
    </div>
  )
}
