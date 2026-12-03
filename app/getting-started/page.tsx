import type { Metadata } from 'next'
import Link from 'next/link'
import { RblwgLogo, RBLWG_NAME } from '@/components/brand/rblwg-logo'
import BeforeYouStart from '@/app/(app)/guidance/before-you-start.mdx'
import { chapters } from '@/app/(app)/guidance/guide.mdx'
import { guideComponents } from '@/app/(app)/guidance/guide-components'
import { ChapterIndex } from '@/components/docs/chapter-index'
import { slugify } from '@/components/docs/heading'

export const metadata: Metadata = {
  title: 'Getting started | Primap',
  description: 'How to create your Primap account, get approved and set up your profile before your first survey walk.',
}

const gettingStartedChapters = chapters.slice(0, 1)

export default function GettingStartedPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <RblwgLogo className="h-12 w-auto" />
            <div>
              <p className="text-xl font-bold text-green-700">Primap</p>
              <p className="text-xs text-gray-500">by the {RBLWG_NAME}</p>
            </div>
          </div>
          <Link
            href="/login"
            className="shrink-0 rounded-xl bg-green-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-700"
          >
            Sign in or sign up
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">
        <div className="rounded-2xl bg-gradient-to-r from-green-600 to-emerald-500 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/70">New volunteer?</p>
          <h1 className="mt-1 text-2xl font-bold text-white">Getting started with Primap</h1>
          <p className="mt-1 text-sm text-white/80">
            Create your account, get approved and set up your profile. The rest of the beginner guide lives inside the app once you&apos;re signed in.
          </p>
        </div>

        <details className="mt-6 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm md:hidden">
          <summary className="cursor-pointer text-sm font-medium text-gray-700">On this page</summary>
          <nav aria-label="On this page">
            <ul className="mt-3 space-y-0.5 text-sm">
              {(gettingStartedChapters[0]?.sections ?? []).map((section) => (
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
          </nav>
        </details>

        <div className="mt-6 flex gap-8">
          <aside className="hidden w-52 shrink-0 md:block">
            <ChapterIndex chapters={gettingStartedChapters} defaultOpen />
          </aside>
          <article className="prose prose-gray min-w-0 max-w-none flex-1">
            <BeforeYouStart components={guideComponents} />
          </article>
        </div>

        <div className="mt-8 rounded-2xl border border-sky-200 bg-sky-50 p-5">
          <h2 className="text-sm font-semibold text-sky-900">Ready when you are</h2>
          <p className="mt-1 text-sm text-sky-800">
            Once an admin approves your account, sign in to complete your profile, browse walks and read the full beginner guide.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <Link
              href="/login"
              className="rounded-xl bg-sky-700 px-4 py-2 font-medium text-white transition-colors hover:bg-sky-800"
            >
              Sign in
            </Link>
            <Link
              href="/guidance"
              className="rounded-xl border border-sky-300 bg-white px-4 py-2 font-medium text-sky-800 transition-colors hover:bg-sky-100"
            >
              Full beginner guide
            </Link>
          </div>
        </div>
      </main>
    </div>
  )
}
