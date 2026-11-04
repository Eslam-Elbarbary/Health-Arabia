import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import Link from "next/link";
import { Gallery, ArrowRight } from "iconsax-react";
import { CardMedia } from "@/components/countries/CardMedia";
import cc from "@/components/countries/countries.module.css";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { type CountryListItem, getCountriesContent } from "@/lib/public-content";
import styles from "@/components/pages/pages.module.css";

const fallbackMetadata: Metadata = {
  title: "GCC Destinations & Countries | Health Arabia",
  description:
    "Explore healthcare and medical consultant relocation opportunities across Saudi Arabia, UAE, Qatar, Bahrain, Oman, and Kuwait.",
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("COUNTRIES", fallbackMetadata);
}

// The whole card is clickable through the See Guide link (its ::after covers the card), so the
// guide opens from anywhere on the card while screen readers still hear a single link per country.
// Countries without an uploaded image get a branded gradient with the ISO code instead of an empty box.
function CountryCard({ country, featured = false }: { country: CountryListItem; featured?: boolean }) {
  const previews = country.galleryPreview ?? [];
  const cover = country.heroImageUrl ?? previews[0] ?? null;
  const photos = country.galleryCount ?? 0;
  return (
    <article
      className={`${styles.countryCard} ${featured ? styles.countryCardLarge : ""} ${cover ? "" : styles.countryCardFallback}`}
      data-surface="dark"
    >
      {cover ? (
        <CardMedia hero={cover} previews={previews} />
      ) : (
        <span className={styles.countryCardIso} aria-hidden="true">
          {country.isoCode}
        </span>
      )}
      <div className={styles.countryCardOverlay} aria-hidden="true" />
      {photos > 0 ? (
        <span className={cc.photoBadge}>
          <Gallery size={16} color="currentColor" variant="Bold" />
          {photos} {photos === 1 ? "photo" : "photos"}
        </span>
      ) : null}
      <div className={styles.countryCardContent}>
        <h3 className={styles.countryCardName}>{country.name}</h3>
        {country.summary ? <p className={styles.countryCardSummary}>{country.summary}</p> : null}
        <Link
          href={`/countries/${country.slug}`}
          className={`${featured ? styles.btnPrimary : styles.btnOutline} ${styles.stretchedLink}`}
          aria-label={`See Guide: ${country.name}`}
        >
          See Guide
          <ArrowRight size={18} color="currentColor" variant="Outline" className={styles.cardArrow} />
        </Link>
      </div>
    </article>
  );
}

export default async function CountriesPage() {
  const content = await getCountriesContent();
  const hero = content.hero;
  const countries = content.countries;

  // Split into Figma layout: first 2 countries in top row, remaining in bottom row
  const topCountries = countries.slice(0, 2);
  const bottomCountries = countries.slice(2);

  return (
    <>
      {content.header ? <SiteHeader content={content.header} activeHref="/countries" /> : null}

      <main>
        {/* Page Hero */}
        <section className={styles.pageHero} data-surface="dark">
          {hero?.data?.bgImage ? (
            <>
              <img src={hero.data.bgImage} alt="" className={styles.pageHeroBgImg} aria-hidden="true" />
              <div className={styles.pageHeroOverlay} aria-hidden="true" />
            </>
          ) : null}
          {/* Slow drifting light behind the heading; decorative, off for reduced motion */}
          <div className={cc.aurora} aria-hidden="true">
            <span className={`${cc.blob} ${cc.blobA}`} />
            <span className={`${cc.blob} ${cc.blobB}`} />
          </div>
          <div className={`container ${styles.pageHeroContent}`}>
            <h1 className={styles.pageHeroTitle}>{hero?.title ?? "Explore Opportunities"}</h1>
            <p className={styles.pageHeroBody}>
              {hero?.body ??
                "Relocating to the Arabian Peninsula offers medical professionals unparalleled career progression, tax-free packages, and a rich lifestyle standard."}
            </p>
          </div>
        </section>

        {/* Countries Grid */}
        <section className={`${styles.countriesSection} ${styles.countriesSectionListing}`}>
          <div className="container">
            <div className={styles.sectionHeader} data-reveal>
              <p className={styles.eyebrow}>{hero?.data?.eyebrow ?? "SELECT A COUNTRY"}</p>
              <h2 className={styles.sectionTitle}>
                {hero?.data?.subtitle ?? "Find below information relating to the countries"}
              </h2>
            </div>

            {countries.length === 0 ? (
              <div className={styles.emptyState}>
                <h3 className={styles.emptyStateTitle}>No Country Guides Available</h3>
                <p className={styles.emptyStateText}>
                  Country destination information is currently being updated. Please check back shortly.
                </p>
              </div>
            ) : (
              <div className={styles.countriesGrid}>
                {topCountries.length > 0 ? (
                  <div className={styles.countriesTopRow} data-reveal-stagger>
                    {topCountries.map((c, idx) => (
                      <CountryCard key={c.id} country={c} featured={idx === 0} />
                    ))}
                  </div>
                ) : null}

                {bottomCountries.length > 0 ? (
                  <div className={styles.countriesBottomRow} data-reveal-stagger>
                    {bottomCountries.map((c) => (
                      <CountryCard key={c.id} country={c} />
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </section>
      </main>

      {content.footer ? <SiteFooter content={content.footer} /> : null}
    </>
  );
}
