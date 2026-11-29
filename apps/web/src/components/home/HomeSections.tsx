import { ArrowDown2, ArrowRight, Briefcase, Export, Health, Hospital, People, Profile2User, SearchNormal1, ShieldTick, Verify } from "iconsax-react";
import { OptimizedImg } from "@/components/site/OptimizedImg";
import Link from "next/link";
import type {
  CtaData,
  HeroData,
  HeroSlide,
  JobSummary,
  LatestJobsData,
  LinkItem,
  Option,
  PartnersData,
  PartnerWithUsData,
  Section,
  SectionIntro,
  StatsData,
} from "@/lib/home-content";
import { HeroSlider, type HeroSlideView } from "./HeroSlider";
import { JobsSlider } from "./JobsSlider";
import styles from "./home.module.css";

function SeeMore({ link }: { link: LinkItem }) {
  return (
    <Link href={link.href ?? "#"} className={styles.seeMore}>
      {link.label}
      <ArrowRight size={24} color="currentColor" variant="Outline" />
    </Link>
  );
}

export function SectionHeader({
  intro,
  title,
  aside,
}: {
  intro: SectionIntro;
  title: string | null;
  aside?: React.ReactNode;
}) {
  return (
    <div className={styles.sectionHeader} data-reveal>
      <div>
        <p className={styles.eyebrow}>{intro.eyebrow}</p>
        <h2 className={styles.sectionTitle}>{title}</h2>
      </div>
      {aside ?? (intro.seeMore ? <SeeMore link={intro.seeMore} /> : null)}
    </div>
  );
}

function SearchSelect({
  name,
  label,
  placeholder,
  options,
}: {
  name: string;
  label: string;
  placeholder: string;
  options: Option[];
}) {
  return (
    <label className={styles.searchField}>
      <span className={styles.searchLabel}>{label}</span>
      <span className={styles.selectWrap}>
        <select name={name} defaultValue="" className={styles.select}>
          <option value="">{placeholder}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ArrowDown2 size={20} color="var(--blue-500)" variant="Outline" className={styles.selectIcon} />
      </span>
    </label>
  );
}

// Static hero photos (supplied assets): landscape for tablets and desktops, portrait crop for phones. Used when the
// Admin has published no hero slides. The photo is decorative (empty alt); all copy is real HTML.
const HERO_PHOTO_DESKTOP = "/images/home/healthcare-team-desktop.png";
const HERO_PHOTO_MOBILE = "/images/home/healthcare-team-mobile.png";
// The static hero's primary call to action matches the header button and keeps the existing /join route; the
// secondary button stays Admin-managed in Site content. The trust line follows the client mockup.
const PRIMARY_CTA_LABEL = "Apply For Free";
const STATIC_TRUST_LINE = "Trusted healthcare careers across the Middle East";

// Search labels come from Site content; these code defaults only apply when the content leaves one empty
const SEARCH_DEFAULTS = {
  specialtyLabel: "Specialty",
  specialtyPlaceholder: "Select Specialty",
  locationLabel: "Destination",
  locationPlaceholder: "All GCC Countries",
  jobTypeLabel: "Position Type",
  jobTypePlaceholder: "All Positions",
  submitLabel: "Search Jobs",
};

function staticSlide(section: Section<HeroData>): HeroSlideView {
  const primary = section.data.actions.find((action) => action.variant === "primary");
  const secondary =
    section.data.actions.find((action) => action !== primary && action.variant === "outline") ??
    section.data.actions.find((action) => action !== primary);
  return {
    id: "static-hero",
    title: section.title ?? "",
    body: section.body,
    trustLine: STATIC_TRUST_LINE,
    primary: { label: PRIMARY_CTA_LABEL, href: primary?.href ?? "/join" },
    secondary: secondary?.href ? { label: secondary.label, href: secondary.href } : null,
    desktopImageUrl: HERO_PHOTO_DESKTOP,
    mobileImageUrl: HERO_PHOTO_MOBILE,
    desktopSize: { width: 1672, height: 941 },
    mobileSize: { width: 1122, height: 1402 },
  };
}

export function Hero({
  section,
  options,
  slides,
}: {
  section: Section<HeroData>;
  options: { specialties: Option[]; countries: Option[]; employmentTypes: Option[] };
  slides: HeroSlide[];
}) {
  const content = section.data.search;
  const search = Object.fromEntries(
    Object.entries({ action: "/jobs", ...SEARCH_DEFAULTS }).map(([key, fallback]) => [
      key,
      content?.[key as keyof HeroData["search"]] || fallback,
    ]),
  ) as HeroData["search"];
  const views: HeroSlideView[] = slides.length > 0 ? slides : [staticSlide(section)];
  return (
    <section className={styles.heroFrame} data-surface="dark">
      <HeroSlider slides={views} label="Featured opportunities" />

      <form action={search.action} method="get" className={`container ${styles.searchBar}`}>
        <SearchSelect
          name="specialty"
          label={search.specialtyLabel}
          placeholder={search.specialtyPlaceholder}
          options={options.specialties}
        />
        <SearchSelect
          name="country"
          label={search.locationLabel}
          placeholder={search.locationPlaceholder}
          options={options.countries}
        />
        <SearchSelect
          name="type"
          label={search.jobTypeLabel}
          placeholder={search.jobTypePlaceholder}
          options={options.employmentTypes}
        />
        <button type="submit" className={styles.searchButton}>
          <SearchNormal1 size={20} color="currentColor" variant="Outline" />
          {search.submitLabel}
        </button>
      </form>
    </section>
  );
}

function StatIcon({ icon }: { icon: StatsData["items"][number]["icon"] }) {
  const props = { size: 44, color: "var(--green-500)", variant: "Linear" as const };
  if (icon === "hospital") return <Hospital {...props} />;
  if (icon === "people") return <Profile2User {...props} />;
  return <Briefcase {...props} />;
}

export function Stats({ section }: { section: Section<StatsData> }) {
  const items = section.data.items;
  return (
    <section className={styles.stats}>
      <div
        className={`container ${styles.statsGrid}`}
        style={{ "--stat-count": Math.max(1, items.length) } as React.CSSProperties}
        data-reveal-stagger="scale"
      >
        {items.map((item, index) => (
          <div key={`${item.label}-${index}`} className={styles.statItem}>
            <StatIcon icon={item.icon} />
            <p className={styles.statValue} data-countup>
              {item.value}
            </p>
            <p className={styles.statLabel}>{item.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function LatestJobs({ section, jobs }: { section: Section<LatestJobsData>; jobs: JobSummary[] }) {
  const seeMore = section.data.seeMore ?? { label: "See all jobs", href: "/jobs" };
  return (
    <section className={styles.latestJobs}>
      <div className="container">
        <SectionHeader
          intro={section.data}
          title={section.title}
          aside={
            <div className={styles.jobsAside}>
              {jobs.length > 0 ? (
                <span className={styles.jobsCount}>
                  <span className={styles.liveDot} aria-hidden="true" />
                  {jobs.length} open {jobs.length === 1 ? "position" : "positions"}
                </span>
              ) : null}
              <SeeMore link={seeMore} />
            </div>
          }
        />
        {jobs.length > 0 ? (
          <div className={styles.jobList} data-reveal>
            <JobsSlider jobs={jobs} labels={section.data} />
          </div>
        ) : (
          <div className={styles.jobsEmpty} data-reveal>
            <span className={styles.jobAvatar} aria-hidden="true">
              <Briefcase size={26} color="currentColor" variant="Bold" />
            </span>
            <h3>No open positions right now</h3>
            <p>New roles are published regularly. Browse all jobs, or upload your CV and our consultants will contact you.</p>
            <Link href={seeMore.href ?? "/jobs"} className={styles.jobDetails}>
              {seeMore.label}
              <ArrowRight size={18} color="currentColor" variant="Outline" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}

// Decorative layers shared by both banners: plus-sign pattern, glow orbs and a drawn ECG line (no images)
function BannerDeco() {
  return (
    <div className={styles.bannerDeco} aria-hidden="true">
      <span className={styles.bannerPattern} />
      <span className={`${styles.bannerOrb} ${styles.bannerOrbA}`} />
      <span className={`${styles.bannerOrb} ${styles.bannerOrbB}`} />
      <svg className={styles.bannerEcg} viewBox="0 0 1200 120" preserveAspectRatio="none" fill="none">
        <path
          d="M0 62 H250 l16 -8 l14 8 H372 l12 0 l10 -46 l16 92 l12 -66 l8 20 H610 l16 -8 l14 8 H764 l12 0 l10 -52 l16 100 l12 -64 l8 16 H1200"
          pathLength="100"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

export function CvBanner({ section }: { section: Section<CtaData> }) {
  const { action } = section.data;
  return (
    <section className={styles.cvBanner} data-surface="dark" data-mo-gradient="navy">
      <BannerDeco />
      <div className={`container ${styles.cvBannerInner}`} data-reveal="left">
        <div className={styles.cvBannerText}>
          {section.data.eyebrow ? (
            <p className={styles.bannerEyebrow}>
              <Health size={18} color="currentColor" variant="Bold" />
              {section.data.eyebrow}
            </p>
          ) : null}
          <h2 className={styles.cvBannerTitle}>{section.title}</h2>
          <p className={styles.cvBannerBody}>{section.body}</p>
          <ul className={styles.bannerPoints} data-reveal-stagger="scale">
            <li>
              <span aria-hidden="true">
                <Verify size={18} color="currentColor" variant="Bold" />
              </span>
              Free for healthcare professionals
            </li>
            <li>
              <span aria-hidden="true">
                <People size={18} color="currentColor" variant="Bold" />
              </span>
              Reviewed by our recruitment consultants
            </li>
            <li>
              <span aria-hidden="true">
                <ShieldTick size={18} color="currentColor" variant="Bold" />
              </span>
              Complete confidentiality
            </li>
          </ul>
        </div>
        <div className={styles.cvBannerAction}>
          <Link href={action.href ?? "#"} className={styles.cvBannerButton} data-mo-pulse>
            <Export size={26} color="currentColor" variant="Linear" />
            {action.label}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function Partners({ section }: { section: Section<PartnersData> }) {
  return (
    <section className={styles.partners}>
      <div className="container">
        <SectionHeader intro={section.data} title={section.title} />
        <ul className={styles.partnerGrid} data-reveal-stagger="scale">
          {section.data.items.map((item) => (
            <li key={item.label}>
              <Link href={item.href ?? "#"} className={styles.partnerCard}>
                {item.image ? (
                  <>
                    <OptimizedImg src={item.image} alt="" sizes="(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 400px" className={styles.partnerCardImg} aria-hidden="true" />
                    <div className={styles.partnerCardOverlay} aria-hidden="true" />
                  </>
                ) : null}
                <span className={styles.partnerLabel}>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function TeamCta({ section }: { section: Section<CtaData> }) {
  const { action } = section.data;
  return (
    <section className={styles.teamCta} data-surface="dark" data-mo-gradient="green">
      <BannerDeco />
      <div className={`container ${styles.teamCtaInner}`} data-reveal="scale">
        <p className={styles.bannerEyebrow}>
          <Hospital size={18} color="currentColor" variant="Bold" />
          For hospitals &amp; clinics
        </p>
        <h2 className={styles.teamCtaTitle}>{section.title}</h2>
        <p className={styles.teamCtaBody}>{section.body}</p>
        <ul className={`${styles.bannerPoints} ${styles.bannerPointsCenter}`} data-reveal-stagger="scale">
          <li>
            <span aria-hidden="true">
              <Verify size={18} color="currentColor" variant="Bold" />
            </span>
            Clinical consultants
          </li>
          <li>
            <span aria-hidden="true">
              <People size={18} color="currentColor" variant="Bold" />
            </span>
            Administrative staff
          </li>
          <li>
            <span aria-hidden="true">
              <ShieldTick size={18} color="currentColor" variant="Bold" />
            </span>
            Plans for every hospital
          </li>
        </ul>
        <div className={styles.teamCtaActions}>
          <Link href={action.href ?? "#"} className={styles.teamCtaButton} data-mo-pulse>
            {action.label}
            <ArrowRight size={20} color="currentColor" variant="Outline" />
          </Link>
          <Link href="/plans" className={styles.teamCtaSecondary}>
            View plans
          </Link>
        </div>
      </div>
    </section>
  );
}

export function PartnerWithUs({ section }: { section: Section<PartnerWithUsData> }) {
  return (
    <section className={styles.partnerWithUs}>
      <div className="container">
        <SectionHeader intro={section.data} title={section.title} />
        <div className={styles.solutionGrid} data-reveal-stagger="blur">
          {section.data.cards.map((card) => (
            <article key={card.title} className={styles.solutionCard}>
              {card.image ? (
                <div className={styles.solutionImageWrap}>
                  <OptimizedImg src={card.image} alt={card.title} sizes="(max-width: 900px) 100vw, 600px" className={styles.solutionImage} />
                </div>
              ) : (
                <div className={styles.solutionImage} aria-hidden="true" />
              )}
              <h3 className={styles.solutionTitle}>{card.title}</h3>
              <p className={styles.solutionBody}>{card.body}</p>
              <Link
                href={card.action.href ?? "#"}
                className={`${styles.solutionButton} ${card.tone === "dark" ? styles.solutionButtonDark : ""}`}
              >
                {card.action.label}
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

// Moving strip of destination countries with their images (real data from the Countries API; see motion/DestinationTicker).
export { DestinationTicker } from "@/components/motion/DestinationTicker";
