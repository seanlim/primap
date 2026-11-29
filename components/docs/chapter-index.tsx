'use client'

import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { slugify } from './heading'

export interface Chapter {
  title: string
  sections?: string[]
}

export function ChapterIndex({
  chapters,
  defaultOpen = false,
}: {
  chapters: Chapter[]
  defaultOpen?: boolean
}) {
  const [openChapters, setOpenChapters] = useState<Set<string>>(
    () => new Set(defaultOpen ? chapters.filter((chapter) => chapter.sections?.length).map((chapter) => chapter.title) : []),
  )

  // hash navigation lands on a chapter or one of its sections, so expand the
  // matching chapter to keep the index in sync with the article.
  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.slice(1)
      if (!hash) {
        return
      }
      const match = chapters.find((chapter) =>
        slugify(chapter.title) === hash
        || chapter.sections?.some((section) => slugify(section) === hash)
      )
      if (!match) {
        return
      }
      setOpenChapters((current) => {
        if (current.has(match.title)) {
          return current
        }
        const next = new Set(current)
        next.add(match.title)
        return next
      })
    }
    syncFromHash()
    window.addEventListener('hashchange', syncFromHash)
    return () => window.removeEventListener('hashchange', syncFromHash)
  }, [chapters])

  const toggleChapter = (title: string) => {
    setOpenChapters((current) => {
      const next = new Set(current)
      if (next.has(title)) {
        next.delete(title)
      } else {
        next.add(title)
      }
      return next
    })
  }

  return (
    <nav
      aria-label="Chapters"
      className="sticky top-6 self-start rounded-2xl border border-gray-100 bg-white p-4 shadow-sm"
    >
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Chapters</p>
      <ul className="mt-3 space-y-1 text-sm">
        {chapters.map((chapter) => {
          const sections = chapter.sections ?? []
          const isOpen = openChapters.has(chapter.title)
          return (
            <li key={chapter.title}>
              <div className="flex items-center gap-1">
                <a
                  href={`#${slugify(chapter.title)}`}
                  className="min-w-0 flex-1 rounded-lg px-2 py-1 font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"
                >
                  {chapter.title}
                </a>
                {sections.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleChapter(chapter.title)}
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Hide' : 'Show'} sections in ${chapter.title}`}
                    className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-50 hover:text-gray-700"
                  >
                    <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                  </button>
                )}
              </div>
              {sections.length > 0 && isOpen && (
                <ul className="ml-3 mt-1 space-y-0.5 border-l border-gray-100 pl-2">
                  {sections.map((section) => (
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
          )
        })}
      </ul>
    </nav>
  )
}
