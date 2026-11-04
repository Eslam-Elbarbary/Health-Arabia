import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getAboutContent, getPublicPlans } from "@/lib/public-content";
import { jobLimitText, periodLabel, priceText } from "@/components/plans/plan-format";
import styles from "@/components/plans/plans.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Plans for Hospitals & Clinics | Health Arabia",
  description:
    "Registration is free for healthcare professionals. Hospitals and clinics choose a plan to post jobs and recruit clinical staff across Saudi Arabia and the GCC.",
};

const STEPS = [
  { title: "Choose a plan", body: "Pick the plan that fits how often you hire. You can start free." },
  { title: "Register your hospital", body: "Tell us about your hospital or clinic and your recruitment officer." },
  { title: "Platform review", body: "The platform team reviews and approves your account." },
  { title: "Post jobs", body: "Publish jobs, receive anonymous applicants and request the candidates you want." },
];

const FAQ = [
  { q: "Is registration free for healthcare professionals?", a: "Yes. Doctors, nurses, pharmacists and every other healthcare professional register and apply for free." },
  { q: "Why do hospitals need a plan?", a: "A plan lets a hospital or clinic post jobs and recruit through the platform. The plan sets how many jobs can be open at the same time." },
  { q: "How do I pay for a paid plan?", a: "After you register, the platform team contacts you to confirm payment and activates the plan. Payment is handled outside the website for now." },
  { q: "When does the free plan start?", a: "The free plan is active as soon as you register. You can post jobs once the platform has reviewed and approved your hospital account." },
  { q: "Can I change my plan later?", a: "Yes, from your hospital dashboard. Switching to a free plan is immediate when your open jobs fit its limit; a paid plan is activated by the platform team." },
  { q: "Which jobs count as open?", a: "Jobs that are waiting for review, sent back for changes, or published. Close a job to free a place." },
];

function Tick() {
  return (
    <span className={styles.tick} aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    </span>
  );
}

export default async function PlansPage() {
  const [content, plans] = await Promise.all([getAboutContent(), getPublicPlans()]);

  return (
    <>
      {content.header ? <SiteHeader content={content.header} activeHref="/plans" /> : null}

      <main>
        <section className={styles.hero} data-surface="dark">
          <span className={`${styles.heroGlow} ${styles.heroGlowA}`} aria-hidden="true" />
          <span className={`${styles.heroGlow} ${styles.heroGlowB}`} aria-hidden="true" />
          <div className="container">
            <div className={styles.heroInner}>
              <p className={styles.eyebrow}>
                <span className={styles.eyebrowDot} aria-hidden="true" />
                Plans for hospitals &amp; clinics
              </p>
              <h1 className={styles.heroTitle} data-split>
                Recruit great clinicians under a plan that fits you
              </h1>
              <p className={styles.heroBody}>Choose how many jobs you want open at the same time. Start free and upgrade whenever you need more.</p>
              <div className={styles.freeNote} data-reveal>
                <p className={styles.freeNoteText}>
                  <strong>Healthcare professionals join for free.</strong> Registration and applying never cost a thing.
                </p>
                <Link href="/register/doctor" className={styles.applyBtn}>
                  Apply for free
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.pricing} aria-labelledby="plans-heading">
          <div className="container">
            <h2 id="plans-heading" className="visuallyHidden" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
              Available plans
            </h2>
            {plans.length === 0 ? (
              <div className={styles.empty}>
                <h2>Plans are being updated</h2>
                <p>Please check back soon, or contact the platform team to choose a plan for your hospital.</p>
                <p style={{ marginTop: 18 }}>
                  <Link href="/contact" className={`${styles.cta} ${styles.ctaPrimary}`} style={{ display: "inline-flex" }}>
                    Contact us
                  </Link>
                </p>
              </div>
            ) : (
              <div className={styles.grid} data-reveal-stagger>
                {plans.map((plan) => (
                  <article key={plan.slug} className={`${styles.card} ${plan.isRecommended ? styles.cardRecommended : ""}`}>
                    {plan.isRecommended ? <span className={styles.ribbon}>Most popular</span> : null}
                    {plan.isFree ? <span className={styles.freeTag}>Free to start</span> : null}
                    <h3 className={styles.planName}>{plan.name}</h3>
                    <p className={styles.planTagline}>{plan.tagline}</p>
                    <div className={styles.priceRow}>
                      <span className={styles.price}>{plan.isFree ? "Free" : priceText(plan.price)}</span>
                      {plan.isFree ? null : <span className={styles.priceUnit}>/ {periodLabel(plan.price.period)}</span>}
                    </div>
                    <span className={styles.limit}>{jobLimitText(plan.maxActiveJobs)}</span>
                    <ul className={styles.features}>
                      {plan.features.map((feature) => (
                        <li key={feature} className={styles.feature}>
                          <Tick />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                    <Link href={`/register/facility?plan=${encodeURIComponent(plan.slug)}`} className={`${styles.cta} ${plan.isRecommended ? styles.ctaPrimary : ""}`}>
                      Get started
                    </Link>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className={styles.how} aria-labelledby="how-heading">
          <div className="container">
            <div className={styles.sectionHead} data-reveal>
              <h2 id="how-heading" className={styles.sectionTitle}>
                How it works
              </h2>
              <p className={styles.sectionLead}>From choosing a plan to your first job posting.</p>
            </div>
            <ol className={styles.steps} data-reveal-stagger>
              {STEPS.map((step, index) => (
                <li key={step.title} className={styles.step}>
                  <span className={styles.stepNum} aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepBody}>{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={styles.faq} aria-labelledby="faq-heading">
          <div className="container">
            <div className={styles.sectionHead} data-reveal>
              <h2 id="faq-heading" className={styles.sectionTitle}>
                Plans and payment
              </h2>
            </div>
            <div className={styles.faqList} data-reveal-stagger>
              {FAQ.map((item) => (
                <details key={item.q} className={styles.faqItem}>
                  <summary className={styles.faqQ}>
                    {item.q}
                    <svg className={styles.faqChevron} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </summary>
                  <p className={styles.faqA}>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <div className="container">
          <div className={styles.band} data-reveal>
            <div>
              <h2 className={styles.bandTitle}>Are you a healthcare professional?</h2>
              <p className={styles.bandBody}>Registration is free. Create your profile, upload your documents and apply to jobs across the GCC.</p>
            </div>
            <Link href="/register/doctor" className={styles.applyBtn}>
              Apply for free
            </Link>
          </div>
        </div>
      </main>

      {content.footer ? <SiteFooter content={content.footer} /> : null}
    </>
  );
}
