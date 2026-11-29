import { ChevronRight } from 'lucide-react'

export function Faq({ question, children }: { question: string; children: React.ReactNode }) {
  return (
    <details className="group my-3 rounded-2xl bg-white p-5 shadow-sm last:mb-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-gray-900">
        {question}
        <ChevronRight className="h-4 w-4 text-gray-400 transition-transform group-open:rotate-90" />
      </summary>
      <div className="mt-3 text-sm text-gray-500">{children}</div>
    </details>
  )
}
