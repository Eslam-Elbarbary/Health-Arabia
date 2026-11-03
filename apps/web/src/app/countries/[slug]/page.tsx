import { ArrowLeft, ArrowRight, Briefcase, Location } from "iconsax-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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

  // Two columns as in Figma frame 358:1339: the left column takes the first sections (Location,
  // Social Climate), the right column holds the map followed by the rest (Population, General
  // Information, Currency).
  const leftCount = Math.max(1, Math.floor(sections.length / 2));
  const leftSections = sections.slice(0, leftCount);
  const rightSections = sections.slice(leftCount);

  const renderSection = (sec: (typeof sections)[number]) => (
    <section key={sec.id} id={`guide-${sec.id}`} className={styles.infoCard} data-reveal>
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
          className={`${styles.pageHero} ${country.heroImageUrl ? "" : styles.pageHeroFallback}`}
          data-surface="dark"
        >
          {country.heroImageUrl ? (
            <>
              <img src={country.heroImageUrl} alt="" className={styles.pageHeroBgImg} aria-hidden="true" />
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
            {country.cities.length > 0 ? (
              <div className={styles.heroPills}>
                <div className={styles.heroPill}>
                  <Location size={24} className={styles.heroPillIcon} variant="Bold" color="currentColor" />
                  <span>
                    <strong>Cities:</strong> {country.cities.map((city) => city.name).join(", ")}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* In-page navigation for long guides */}
        {hasGuide && sections.length > 1 ? (
          <nav className={styles.guideNav} aria-label={`${country.name} guide sections`}>
            <div className={`container ${styles.guideNavInner}`}>
              <span className={styles.guideNavLabel}>On this page</span>
              <ul className={styles.guideNavList}>
                {sections.map((sec) => (
                  <li key={sec.id}>
                    <a href={`#guide-${sec.id}`} className={styles.guideNavLink}>
                      {sec.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        ) : null}

        {/* Guide Content */}
        <section className={styles.countriesSection}>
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
                      <img src="/images/common/map-illustration.png" alt="" className={styles.mapIllustration} />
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
