import { isValidElement } from 'react'

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (isValidElement(node)) {
    return extractText((node.props as { children?: React.ReactNode }).children)
  }
  if (Array.isArray(node)) return node.map(extractText).join('')
  return ''
}

export function Heading({ level = 2, children }: { level?: 2 | 3; children?: React.ReactNode }) {
  const Tag = `h${level}` as 'h2'
  const text = extractText(children)
  if (!text) {
    return <Tag>{children}</Tag>
  }
  const id = slugify(text)
  return (
    <Tag id={id} className="group scroll-mt-6">
      {children}
      <a
        href={`#${id}`}
        aria-hidden="true"
        tabIndex={-1}
        className="ml-2 no-underline text-gray-300 opacity-0 transition-opacity group-hover:opacity-100"
      >
        #
      </a>
    </Tag>
  )
}
