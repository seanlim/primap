export function Figure({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="my-6 rounded-xl border border-gray-200 bg-white p-2 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} decoding="async" className="w-full h-auto rounded-lg" />
      <figcaption className="px-2 py-2 text-sm italic text-gray-500">{caption}</figcaption>
    </figure>
  )
}
