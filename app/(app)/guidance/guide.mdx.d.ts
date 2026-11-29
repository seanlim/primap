/*
  Sidecar types for guide.mdx — MDX exports can't be inferred automatically.
  The chapter titles here must match the h2/h3 heading text in guide.mdx,
  since both sides slugify to the same anchor ids.
*/
export { default } from '*.mdx';

export interface Chapter {
  title: string
  sections?: string[]
}

export const chapters: Chapter[];
