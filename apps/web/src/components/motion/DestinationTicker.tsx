import { ArrowRight } from "iconsax-react";
import Image from "next/image";
import Link from "next/link";
import type { Option } from "@/lib/home-content";

// "Destinations we recruit for": two rows of country chips moving in opposite directions (one row on phones).
// The countries come from the public Countries API (what the Admin lists on the Countries page, including any
// country added later), never from a hard-coded list. Each chip links to its country page and shows the
// country's image. The moving groups are duplicated for a seamless loop; the duplicates are hidden from assistive
// technology and the keyboard. Motion pauses on hover and focus and is replaced by static wrapped chips for
// reduced motion (see the "mo-dest" rules in styles/motion.css).

type Destination = { slug: string; name: string; imageUrl: string | null };

const apiUrl = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL;

async function loadDestinations(fallback: Option[]): Promise<Destination[]> {
  if (apiUrl) {
    try {
      const response = await fetch(`${apiUrl}/public/countries?locale=en`, { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { countries?: { slug: string; name: string; heroImageUrl: string | null }[] };
        const list = (data.countries ?? []).map((c) => ({ slug: c.slug, name: c.name, imageUrl: c.heroImageUrl ?? null }));
        if (list.length > 0) return list;
      }
    } catch {
      // fall back to the job-search countries below
    }
  }
  return fallback.map((c) => ({ slug: c.value, name: c.label, imageUrl: null }));
}

function Thumb({ item }: { item: Destination }) {
  if (!item.imageUrl) {
    return (
      <span className="mo-dest-thumb mo-dest-thumb-letter" aria-hidden="true">
        {item.name.slice(0, 1)}
      </span>
    );
  }
  return (
    <span className="mo-dest-thumb" aria-hidden="true">
      {item.imageUrl.startsWith("/images/") ? (
        // Seeded images are large; the optimizer serves a small version for the 44px circle
        <Image src={item.imageUrl} alt="" width={88} height={88} sizes="44px" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" width={44} height={44} loading="lazy" decoding="async" />
      )}
    </span>
  );
}

function Group({ items, clone, reps }: { items: Destination[]; clone: boolean; reps: number }) {
  return (
    <ul className="mo-dest-group" aria-hidden={clone || undefined}>
      {Array.from({ length: reps }).flatMap((_, rep) =>
        items.map((item) => {
          const hidden = clone || rep > 0;
          return (
            <li key={`${rep}-${item.slug}`} className={rep > 0 ? "mo-dest-dup" : undefined}>
              <Link href={`/countries/${item.slug}`} className="mo-dest-chip" tabIndex={hidden ? -1 : undefined} aria-hidden={hidden || undefined}>
                <Thumb item={item} />
                <span className="mo-dest-name">{item.name}</span>
                <ArrowRight size={16} color="currentColor" variant="Outline" className="mo-dest-arrow" />
              </Link>
            </li>
          );
        }),
      )}
    </ul>
  );
}

export async function DestinationTicker({ countries }: { countries: Option[] }) {
  const items = await loadDestinations(countries);
  if (items.length === 0) return null;
  // Enough chips per group to be wider than a wide screen, so the loop never shows a gap
  const reps = Math.max(1, Math.ceil(12 / items.length));
  const reversed = [...items].reverse();
  return (
    <section className="mo-dest" aria-label="Destinations we recruit for">
      <div className="container mo-dest-head" data-reveal>
        <p className="mo-dest-eyebrow">Destinations we recruit for</p>
        <Link href="/countries" className="mo-dest-all">
          Explore all countries
          <ArrowRight size={18} color="currentColor" variant="Outline" />
        </Link>
      </div>
      <div className="mo-dest-rows">
        <div className="mo-dest-row">
          <div className="mo-dest-track">
            <Group items={items} clone={false} reps={reps} />
            <Group items={items} clone reps={reps} />
          </div>
        </div>
        <div className="mo-dest-row mo-dest-row-2" aria-hidden="true">
          <div className="mo-dest-track mo-dest-track-rev">
            <Group items={reversed} clone reps={reps} />
            <Group items={reversed} clone reps={reps} />
          </div>
        </div>
      </div>
    </section>
  );
}
