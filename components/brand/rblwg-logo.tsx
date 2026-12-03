import Image from 'next/image'

export const RBLWG_NAME = "Raffles' Banded Langur Working Group"

const LOGO_FILES = {
  transparent: '/brand/rblwg-logo.png',
  white: '/brand/rblwg-logo-white.jpg',
} as const

/**
 * The organisation logo. Use `white` on coloured or photographic backgrounds,
 * where the transparent version loses contrast.
 */
export function RblwgLogo({
  variant = 'transparent',
  className = 'h-12 w-auto',
}: {
  variant?: keyof typeof LOGO_FILES
  className?: string
}) {
  return (
    <Image
      src={LOGO_FILES[variant]}
      alt={`${RBLWG_NAME} logo`}
      width={480}
      height={157}
      className={`object-contain ${className}`}
      priority
    />
  )
}
