import Link from 'next/link'
import { Callout } from '@/components/docs/callout'
import { ActionLink, StatusPill } from '@/components/docs/action-link'
import { Faq } from '@/components/docs/faq'
import { Figure } from '@/components/docs/figure'
import { Heading } from '@/components/docs/heading'

// Shared by the in-app guide and the public getting-started page so both render
// the same callouts, figures and anchored headings.
export const guideComponents = {
  a: Link,
  Callout,
  ActionLink,
  StatusPill,
  Faq,
  Figure,
  h2: (props: { children?: React.ReactNode }) => <Heading level={2} {...props} />,
  h3: (props: { children?: React.ReactNode }) => <Heading level={3} {...props} />,
}
