import {
  CvBanner,
  DestinationTicker,
  Hero,
  Partners,
  PartnerWithUs,
  Stats,
  TeamCta,
} from "@/components/home/HomeSections";
import { HomeShowcase } from "@/components/home/HomeShowcase";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { Testimonials } from "@/components/home/Testimonials";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import {
  type CtaData,
  type HeroData,
  type LatestJobsData,
  type PartnersData,
  type PartnerWithUsData,
  type SectionIntro,
  type StatsData,
  getHomeContent,
  section,
} from "@/lib/home-content";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("HOME", {});
}

export default async function HomePage() {
  const content = await getHomeContent();

  const heroSection = section<HeroData>(content, "hero");
  const statsSection = section<StatsData>(content, "stats");
  const latestJobsSection = section<LatestJobsData>(content, "latest-jobs");
  const cvBannerSection = section<CtaData>(content, "cv-banner");
  const partnersSection = section<PartnersData>(content, "partners");
  const testimonialsSection = section<SectionIntro>(content, "testimonials");
  const teamCtaSection = section<CtaData>(content, "team-cta");
  const partnerWithUsSection = section<PartnerWithUsData>(content, "partner-with-us");

  return (
    <>
      {content.header ? <SiteHeader content={content.header} activeHref="/" /> : null}
      <main>
        {heroSection ? <Hero section={heroSection} options={content.searchOptions} slides={content.heroSlides} /> : null}
        {latestJobsSection ? (
          <HomeShowcase
            pros={content.readyToWork}
            jobs={content.latestJobs}
            jobLabels={latestJobsSection.data}
            jobsTitle={latestJobsSection.title}
          />
        ) : null}
        {statsSection ? <Stats section={statsSection} /> : null}
        <DestinationTicker countries={content.searchOptions.countries} />
        {cvBannerSection ? <CvBanner section={cvBannerSection} /> : null}
        {partnersSection ? <Partners section={partnersSection} /> : null}
        {testimonialsSection && content.testimonials.length > 0 ? (
          <Testimonials section={testimonialsSection} testimonials={content.testimonials} />
        ) : null}
        {teamCtaSection ? <TeamCta section={teamCtaSection} /> : null}
        {partnerWithUsSection ? <PartnerWithUs section={partnerWithUsSection} /> : null}
      </main>
      {content.footer ? <SiteFooter content={content.footer} /> : null}
    </>
  );
}
