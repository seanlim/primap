import { AlertTriangle, HelpCircle, Info, ShieldAlert, WifiOff } from 'lucide-react'

type CalloutVariant = 'warning' | 'danger' | 'info' | 'offline' | 'note'

const variantClasses: Record<CalloutVariant, string> = {
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  danger: 'border-red-200 bg-red-50 text-red-700',
  info: 'border-sky-100 bg-sky-50 text-sky-800',
  offline: 'border-indigo-100 bg-indigo-50 text-indigo-800',
  note: 'border-gray-100 bg-gray-50 text-gray-700',
}

const variantIcons: Record<CalloutVariant, React.ReactNode> = {
  warning: <AlertTriangle className="h-5 w-5 text-amber-600" />,
  danger: <ShieldAlert className="h-5 w-5 text-red-600" />,
  info: <Info className="h-5 w-5 text-sky-600" />,
  offline: <WifiOff className="h-5 w-5 text-indigo-600" />,
  note: <HelpCircle className="h-5 w-5 text-gray-500" />,
}

export function Callout({
  variant = 'note',
  title,
  children,
}: {
  variant?: CalloutVariant
  title?: string
  children: React.ReactNode
}) {
  return (
    <div className={`my-4 flex items-start gap-3 rounded-xl border p-4 text-sm ${variantClasses[variant]}`}>
      <span className="mt-0.5 shrink-0">{variantIcons[variant]}</span>
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? 'mt-1' : undefined}>{children}</div>
      </div>
    </div>
  )
}
