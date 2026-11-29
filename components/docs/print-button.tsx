'use client'

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-lg border border-white/20 px-2.5 py-1 text-sm text-white/80 transition hover:border-white/40 hover:bg-white/10 hover:text-white"
    >
      Print this guide
    </button>
  )
}
