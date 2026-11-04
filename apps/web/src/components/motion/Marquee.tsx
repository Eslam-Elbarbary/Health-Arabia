import type { ReactNode } from "react";

// Infinite ticker. The items are rendered twice so the loop is seamless; the second copy is hidden from
// assistive technology. It pauses on hover and focus and stops entirely for reduced motion (motion.css),
// where the visitor can scroll the single copy instead. Server component: no script is needed.
export function Marquee({ items, label }: { items: ReactNode[]; label: string }) {
  if (items.length === 0) return null;
  const group = (hidden: boolean) => (
    <ul className="mo-marquee-group" aria-hidden={hidden || undefined}>
      {items.map((item, index) => (
        <li key={index} className="mo-marquee-item">
          {item}
        </li>
      ))}
    </ul>
  );
  return (
    <section className="mo-marquee" aria-label={label} data-surface="dark">
      <div className="mo-marquee-track">
        {group(false)}
        {group(true)}
      </div>
    </section>
  );
}
