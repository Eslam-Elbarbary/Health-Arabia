"use client";

import React from "react";

export type CategoryOption = {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  ranks: Array<{ id: string; nameEn: string; nameAr: string; descriptionEn: string | null }>;
  specialtyIds: string[];
};

type Value = { healthcareTypeId: string; rankId: string; specialtyId: string };

/**
 * Category -> Level -> Specialty for a hospital job. Every option comes from the API (GET /api/facility/jobs/meta):
 * the level list is the chosen category's levels and the specialty list is the specialties offered to that category.
 * Changing the category clears a level/specialty that no longer belongs to it, so an invalid combination cannot be sent.
 */
export function ClassificationFields({
  categories,
  specialties,
  value,
  onChange,
  error,
  fieldClass,
  labelClass,
  inputClass,
  fieldStyle,
  labelStyle,
  inputStyle,
  errorFor,
  after,
}: {
  categories: CategoryOption[];
  specialties: Array<{ id: string; nameEn: string }>;
  value: Value;
  onChange: (next: Value) => void;
  error?: { field?: string | null; message: string } | null;
  fieldClass?: string;
  labelClass?: string;
  inputClass?: string;
  fieldStyle?: React.CSSProperties;
  labelStyle?: React.CSSProperties;
  inputStyle?: (field: string) => React.CSSProperties;
  errorFor?: (field: string) => React.ReactNode;
  /** Rendered after the specialty field, so the caller can fill the fourth cell of a two-column grid */
  after?: React.ReactNode;
}) {
  const category = categories.find((c) => c.id === value.healthcareTypeId) ?? null;
  const hasRanks = (category?.ranks.length ?? 0) > 0;
  const allowedSpecialties = category ? specialties.filter((s) => category.specialtyIds.includes(s.id)) : [];
  const rank = category?.ranks.find((r) => r.id === value.rankId) ?? null;

  const changeCategory = (id: string) => {
    const next = categories.find((c) => c.id === id) ?? null;
    onChange({
      healthcareTypeId: id,
      rankId: next?.ranks.some((r) => r.id === value.rankId) ? value.rankId : "",
      specialtyId: next?.specialtyIds.includes(value.specialtyId) ? value.specialtyId : "",
    });
  };

  const field = (name: string, label: string, control: React.ReactNode, hint?: React.ReactNode) => (
    <div className={fieldClass} style={fieldStyle}>
      <label className={labelClass} style={labelStyle}>{label}</label>
      {control}
      {hint}
      {errorFor?.(name)}
    </div>
  );

  return (
    <>
      {field(
        "healthcareTypeId",
        "Professional Category *",
        <select className={inputClass} style={inputStyle?.("healthcareTypeId")} value={value.healthcareTypeId} onChange={(e) => changeCategory(e.target.value)} required data-testid="job-category">
          <option value="">Select category</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
        </select>,
      )}
      {field(
        "rankId",
        hasRanks || !category ? "Level *" : "Level",
        <select
          className={inputClass}
          style={inputStyle?.("rankId")}
          value={value.rankId}
          onChange={(e) => onChange({ ...value, rankId: e.target.value })}
          disabled={!category || !hasRanks}
          required={hasRanks}
          data-testid="job-level"
        >
          <option value="">{!category ? "Choose a category first" : hasRanks ? "Select level" : "No levels for this category"}</option>
          {(category?.ranks ?? []).map((r) => <option key={r.id} value={r.id}>{r.nameEn}</option>)}
        </select>,
        rank?.descriptionEn ? <span style={{ fontSize: 12.5, color: "#5b6e84" }}>{rank.descriptionEn}</span> : null,
      )}
      {field(
        "specialtyId",
        "Required Specialty *",
        <select className={inputClass} style={inputStyle?.("specialtyId")} value={value.specialtyId} onChange={(e) => onChange({ ...value, specialtyId: e.target.value })} disabled={!category} required data-testid="job-specialty">
          <option value="">{category ? "Select Specialized Medical Area" : "Choose a category first"}</option>
          {allowedSpecialties.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
        </select>,
      )}
      {after}
    </>
  );
}
