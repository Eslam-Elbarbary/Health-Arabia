"use client";

import type { PublicPlan } from "@/lib/public-content";
import { jobLimitText, periodLabel, priceText } from "./plan-format";
import styles from "./plans.module.css";

// Selectable plan cards (radio group) used by the facility registration wizard and the change-plan dialog.
export function PlanOptionList({
  plans,
  value,
  onChange,
  name,
  legend,
  disabledSlugs = [],
  disabledNote = "Current plan",
}: {
  plans: PublicPlan[];
  value: string;
  onChange: (slug: string) => void;
  name: string;
  legend: string;
  disabledSlugs?: string[];
  disabledNote?: string;
}) {
  return (
    <fieldset className={styles.options}>
      <legend className="visuallyHidden" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {legend}
      </legend>
      {plans.map((plan) => {
        const disabled = disabledSlugs.includes(plan.slug);
        return (
          <label key={plan.slug} className={styles.option}>
            <input
              type="radio"
              className={styles.optionInput}
              name={name}
              value={plan.slug}
              checked={value === plan.slug}
              disabled={disabled}
              onChange={() => onChange(plan.slug)}
            />
            <span className={styles.optionBody}>
              <span className={styles.optionTop}>
                <span className={styles.optionName}>
                  {plan.name}
                  {plan.isRecommended ? (
                    <span className={styles.chip} style={{ marginLeft: 8 }}>
                      Most popular
                    </span>
                  ) : null}
                  {disabled ? (
                    <span className={styles.chip} style={{ marginLeft: 8 }}>
                      {disabledNote}
                    </span>
                  ) : null}
                </span>
                <span className={styles.optionPrice}>
                  {plan.isFree ? "Free" : `${priceText(plan.price)} / ${periodLabel(plan.price.period)}`}
                </span>
              </span>
              <span className={styles.optionMeta}>
                <span>{jobLimitText(plan.maxActiveJobs)}</span>
              </span>
              {plan.features.length > 0 ? (
                <ul className={styles.optionFeatures}>
                  {plan.features.slice(0, 4).map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              ) : null}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
