import { ArrowLeft, ArrowRight, Briefcase, DollarCircle, Location, Profile2User } from "iconsax-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CountryGallery } from "@/components/countries/CountryGallery";
import { CountryHeroSlideshow } from "@/components/countries/CountryHeroSlideshow";
import { GuideNav } from "@/components/countries/GuideNav";
import cc from "@/components/countries/countries.module.css";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getCountryDetails } from "@/lib/public-content";
import styles from "@/components/pages/pages.module.css";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await getCountryDetails(slug);
  if (!data) return { title: "Country Guide | Health Arabia" };
  return {
    title: `${data.country.name} Healthcare Guide | Health Arabia`,
    description: data.country.summary ?? `Medical practice and relocation guide for ${data.country.name}.`,
  };
}

export default async function CountryDetailsPage({ params }: Props) {
  const { slug } = await params;
  const data = await getCountryDetails(slug);

  if (!data) {
    notFound();
  }

  const { country, header, footer } = data;
  const sections = country.guideSections;
  const hasGuide = country.isGuidePublished && sections.length > 0;
  const jobsHref = `/jobs?country=${encodeURIComponent(country.slug)}`;
  const gallery = country.gallery ?? [];
  // Hero slideshow: the country image first, then the first gallery photos
  const heroImages = [country.heroImageUrl, ...gallery.slice(0, 3).map((g) => g.url)].filter((u): u is string => !!u);

  // Two columns as in Figma frame 358:1339: the left column takes the first sections (Location,
  // Social Climate), the right column holds the map followed by the rest (Population, General
  // Information, Currency).
  const leftCount = Math.max(1, Math.floor(sections.length / 2));
  const leftSections = sections.slice(0, leftCount);
  const rightSections = sections.slice(leftCount);

  const renderSection = (sec: (typeof sections)[number]) => (
    <section key={sec.id} id={`guide-${sec.id}`} className={`${styles.infoCard} ${cc.guideCard}`} data-reveal>
      <h2 className={styles.infoCardTitle}>{sec.title}</h2>
      <p className={styles.infoCardBody}>{sec.body}</p>
    </section>
  );

  return (
    <>
      {header ? <SiteHeader content={header} activeHref="/countries" /> : null}

      <main>
        {/* Country hero. Figma shows population and currency figures here; the API has no structured
            fields for them (they live in the guide text), so the hero shows the managed summary and cities. */}
        <section
          className={`${styles.pageHero} ${heroImages.length ? "" : styles.pageHeroFallback}`}
          data-surface="dark"
        >
          {heroImages.length ? (
            <>
              <CountryHeroSlideshow images={heroImages} />
              <div className={styles.pageHeroOverlay} aria-hidden="true" />
            </>
          ) : null}
          <div className={`container ${styles.pageHeroContent}`}>
            <nav aria-label="Breadcrumb" className={styles.heroBreadcrumb}>
              <Link href="/countries">
                <ArrowLeft size={16} color="currentColor" variant="Outline" />
                All countries
              </Link>
            </nav>
            <h1 className={styles.pageHeroTitle}>{country.name}</h1>
            {country.summary ? <p className={styles.pageHeroBody}>{country.summary}</p> : null}
            {/* Key facts (Figma 358:1360): shown only when an Admin has entered them */}
            {country.population || country.currency ? (
              <dl className={styles.countryFacts}>
                {country.population ? (
                  <div className={styles.countryFact}>
                    <dt>
                      <Profile2User size={24} color="currentColor" variant="Bold" className={cc.factIcon} />
                      Population
                    </dt>
                    <dd>{country.population}</dd>
                  </div>
                ) : null}
                {country.currency ? (
                  <div className={styles.countryFact}>
                    <dt>
                      <DollarCircle size={24} color="currentColor" variant="Bold" className={cc.factIcon} />
                      Currency
                    </dt>
                    <dd>{country.currency}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
            {country.cities.length > 0 ? (
              <ul className={cc.cityChips} aria-label={`Cities in ${country.name}`}>
                {country.cities.map((city, i) => (
                  <li key={city.id} className={cc.cityChip} style={{ ["--i" as string]: i }}>
                    <Location size={18} variant="Bold" color="currentColor" />
                    {city.name}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>

        {/* In-page navigation for long guides */}
        {hasGuide && sections.length > 1 ? (
          <GuideNav sections={sections.map((s) => ({ id: s.id, title: s.title }))} label={`${country.name} guide sections`} />
        ) : null}

        {/* Photo gallery: hidden when the country has no published photos */}
        <CountryGallery photos={gallery} countryName={country.name} />

        {/* Guide Content */}
        <section className={styles.countriesSection} id="country-guide">
          <div className="container">
            {!hasGuide ? (
              <div className={`${styles.emptyState} ${styles.guideEmptyState}`} data-reveal>
                <h2 className={styles.emptyStateTitle}>Guide In Preparation</h2>
                <p className={styles.emptyStateText}>
                  The comprehensive medical relocation guide for {country.name} is currently being prepared by our consultants.
                </p>
                <div className={styles.emptyStateActions}>
                  <Link href={jobsHref} className={styles.emptyStatePrimary}>
                    <Briefcase size={20} color="currentColor" variant="Outline" />
                    Available Jobs in {country.name}
                  </Link>
                  <Link href="/countries" className={styles.emptyStateSecondary}>
                    Explore other countries
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className={styles.countryDetailsGrid}>
                  <div className={styles.guideCol}>{leftSections.map(renderSection)}</div>

                  <div className={styles.guideCol}>
                    <div className={styles.mapCard} data-reveal>
                      {/* Generic illustration shared by all countries, so it is decorative */}
                      <img src="/images/common/map-illustration.png" alt="" className={`${styles.mapIllustration} ${cc.mapFloat}`} />
                    </div>
                    {rightSections.map(renderSection)}
                  </div>
                </div>

                <div className={styles.guideCta} data-surface="dark" data-reveal>
                  <div>
                    <h2 className={styles.guideCtaTitle}>Ready to practise in {country.name}?</h2>
                    <p className={styles.guideCtaBody}>Browse the open positions our consultants are recruiting for.</p>
                  </div>
                  <Link href={jobsHref} className={styles.guideCtaButton}>
                    Available Jobs
                    <ArrowRight size={20} color="currentColor" variant="Outline" />
                  </Link>
                </div>
              </>
            )}
          </div>
        </section>
      </main>

      {footer ? <SiteFooter content={footer} /> : null}
    </>
  );
}
