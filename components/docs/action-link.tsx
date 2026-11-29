import Link from 'next/link'
import { ClipboardList, Footprints, Home, LifeBuoy, User, type LucideIcon } from 'lucide-react'

type ActionIcon = 'walk' | 'report' | 'profile' | 'home' | 'help'

const icons: Record<ActionIcon, LucideIcon> = {
  walk: Footprints,
  report: ClipboardList,
  profile: User,
  home: Home,
  help: LifeBuoy,
}

export function ActionLink({
  href,
  icon = 'walk',
  children,
}: {
  href: string
  icon?: ActionIcon
  children: React.ReactNode
}) {
  const Icon = icons[icon]
  return (
    <Link
      href={href}
      className="my-3 inline-flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm transition hover:border-sky-200 hover:bg-sky-50"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-50 ring-1 ring-green-100">
        <Icon className="h-4 w-4 text-green-600" />
      </span>
      <span>{children}</span>
    </Link>
  )
}

const pillClasses: Record<string, string> = {
  COMPLETED: 'bg-green-100 text-green-700',
  PARTIAL: 'bg-amber-100 text-amber-700',
  ABORTED: 'bg-rose-100 text-rose-700',
}

export function StatusPill({ status }: { status: 'COMPLETED' | 'PARTIAL' | 'ABORTED' }) {
  return (
    <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${pillClasses[status]}`}>
      {status}
    </span>
  )
}
