"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeSlash, ArrowRight2 } from "iconsax-react";
import styles from "./pages.module.css";
import { passwordPolicyError } from "@/lib/password-policy";
import { PasswordRules } from "./PasswordRules";

// Healthcare professional registration for all eight Healthcare Types (the account role stays DOCTOR in the API).
// Steps 1-5 and 7 follow Figma Doctor Step 1-6 (384:2057, 386:2338, 386:2534, 389:2716, 392:3087, 395:3255).
// Step 6 (Certificates and DataFlow) and the Healthcare Type / Gender / Nationality fields are not in Figma;
// they reuse the same card, field and pill styling.

interface Option {
  value: string;
  label: string;
}
// Each specialty lists the Healthcare Types it is offered to
interface SpecialtyOption extends Option {
  healthcareTypes: string[];
}
// Levels/ranks of a category (admin managed), with the qualification text
interface RankOption extends Option {
  category: string;
  description?: string;
}
interface OptionsResponse {
  healthcareTypes: Option[];
  ranks?: RankOption[];
  specialties: SpecialtyOption[];
  dataflowStatuses: Option[];
  // Complete nationality / country-of-residence list (ISO code); job destinations are a separate list
  worldCountries?: Option[];
}
interface UploadedFile {
  id: string;
  name: string;
  sizeBytes: number;
}
interface EducationEntry {
  degree: string;
  institution: string;
  graduationYear?: number;
  isPrimary?: boolean;
}
interface LicenseEntry {
  licenseType: string;
  registrationNumber: string;
  issuingAuthority: string;
  expiryDate?: string;
}
interface ExperienceEntry {
  organization: string;
  position: string;
  startDate: string;
  endDate?: string;
  responsibilities?: string;
}
interface CertificateEntry {
  title: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  file: UploadedFile;
}
type Errors = Record<string, string>;

const STEPS = [
  { id: 1, label: "Personal Info" },
  { id: 2, label: "Professional Info" },
  { id: 3, label: "Education" },
  { id: 4, label: "Licenses" },
  { id: 5, label: "Experience" },
  { id: 6, label: "Certificates" },
  { id: 7, label: "CV Upload" },
];
const LAST_STEP = STEPS.length;


const IMAGE_TYPES = ["image/jpeg", "image/png"];
const DOC_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const MB = 1024 * 1024;

const FIELD_STEP: Record<string, number> = {
  fullName: 1,
  mobileE164: 1,
  password: 1,
  email: 1,
  dateOfBirth: 1,
  gender: 1,
  nationality: 1,
  residenceCountry: 1,
  "profile photo": 1,
  healthcareType: 2,
  rank: 2,
  jobTitle: 2,
  otherSpecialty: 2,
  about: 2,
  yearsOfExperience: 2,
  currentPosition: 2,
  preferredCountries: 2,
  photo: 1,
  cv: 7,
  primarySpecialty: 2,
  additionalSpecialties: 2,
  educations: 3,
  licenses: 4,
  experiences: 5,
  certificates: 6,
  certificate: 6,
  dataflowStatus: 6,
  "DataFlow document": 6,
  CV: 7,
};

const todayIso = new Date().toISOString().slice(0, 10); // upper limit for dates that must already have happened

function formatSize(bytes: number) {
  return bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Date inputs give YYYY-MM-DD (older DD / MM / YYYY text is still understood). Returns null when empty, undefined when not a real date.
function parseDate(value: string): Date | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const parts = text.split(/\s*[/\-.]\s*/);
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return undefined;
  const [y, m, d] = parts[0].length === 4 ? parts : [parts[2], parts[1], parts[0]];
  if (y.length !== 4) return undefined;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) {
    return undefined;
  }
  return date;
}

// Red star after the label of a required field
function Req() {
  return (
    <span className={styles.wizardReq} aria-hidden="true">
      *
    </span>
  );
}

function Field({
  id,
  label,
  optional,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.wizardFormGroup}>
      <label className={styles.wizardLabel} htmlFor={id}>
        {label} {optional ? <span className={styles.wizardHint}>(Optional)</span> : <Req />}
      </label>
      {children}
      {error ? (
        <div className={styles.wizardFieldError} id={`${id}-error`}>
          {error}
        </div>
      ) : null}
    </div>
  );
}

export function DoctorRegistrationWizard() {
  const [currentStep, setCurrentStep] = useState(1);
  const [highestStep, setHighestStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  // Reference options
  const [options, setOptions] = useState<OptionsResponse | null>(null);
  const [optionsState, setOptionsState] = useState<"loading" | "ready" | "failed">("loading");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cvInputRef = useRef<HTMLInputElement>(null);
  const certInputRef = useRef<HTMLInputElement>(null);
  const dataflowInputRef = useRef<HTMLInputElement>(null);

  // Step 1
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("");
  const [nationality, setNationality] = useState("");
  const [residenceCountry, setResidenceCountry] = useState("");
  const [phoneCode, setPhoneCode] = useState("+966");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [photo, setPhoto] = useState<UploadedFile | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  // Step 2
  const [healthcareType, setHealthcareType] = useState("");
  const [rank, setRank] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [additionalSpecialties, setAdditionalSpecialties] = useState<string[]>([]);
  const [about, setAbout] = useState("");
  const [yearsOfExperience, setYearsOfExperience] = useState("");
  const [currentPosition, setCurrentPosition] = useState("");
  const [otherSpecialty, setOtherSpecialty] = useState("");
  const [preferredCountries, setPreferredCountries] = useState<string[]>([]);

  // Step 3
  const [educations, setEducations] = useState<EducationEntry[]>([]);
  const [newDegree, setNewDegree] = useState("");
  const [newSchool, setNewSchool] = useState("");
  const [newGradYear, setNewGradYear] = useState("");

  // Step 4
  const [licenses, setLicenses] = useState<LicenseEntry[]>([]);
  const [newLicType, setNewLicType] = useState("");
  const [newLicNumber, setNewLicNumber] = useState("");
  const [newLicAuthority, setNewLicAuthority] = useState("");
  const [newLicExpiry, setNewLicExpiry] = useState("");

  // Step 5
  const [experiences, setExperiences] = useState<ExperienceEntry[]>([]);
  const [newOrg, setNewOrg] = useState("");
  const [newPos, setNewPos] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newResp, setNewResp] = useState("");

  // Step 6
  const [certificates, setCertificates] = useState<CertificateEntry[]>([]);
  const [certTitle, setCertTitle] = useState("");
  const [certIssuer, setCertIssuer] = useState("");
  const [certIssueDate, setCertIssueDate] = useState("");
  const [certExpiryDate, setCertExpiryDate] = useState("");
  const [certFile, setCertFile] = useState<UploadedFile | null>(null);
  const [dataflowStatus, setDataflowStatus] = useState("NOT_STARTED");
  const [dataflowDocs, setDataflowDocs] = useState<UploadedFile[]>([]);

  const [destinationCountries, setDestinationCountries] = useState<string[]>([]);
  // Step 7
  const [cv, setCv] = useState<UploadedFile | null>(null);

  const loadOptions = useCallback(async () => {
    setOptionsState("loading");
    try {
      const [res, countriesRes] = await Promise.all([fetch("/api/public/healthcare/options"), fetch("/api/public/countries")]);
      if (!res.ok || !countriesRes.ok) throw new Error("options");
      // Destination countries are managed by admins (Countries page), not hardcoded
      const countriesJson = (await countriesRes.json()) as { countries?: Array<{ name: string }> };
      setDestinationCountries((countriesJson.countries ?? []).map((c) => c.name));
      setOptions((await res.json()) as OptionsResponse);
      setOptionsState("ready");
    } catch {
      setOptionsState("failed");
    }
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  // Move focus to the step heading when the step changes
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [currentStep]);

  const isDoctor = healthcareType === "doctors";
  // Only the specialties offered to the chosen Healthcare Type (API order is kept)
  const typeSpecialties = options && healthcareType ? options.specialties.filter((s) => (s.healthcareTypes ?? []).includes(healthcareType)) : [];
  const hasTypeSpecialties = typeSpecialties.length > 0;
  const specialtyLabel = isDoctor ? "Medical Specialty" : "Specialty";
  // Levels of the chosen category only; required whenever the category has levels
  const typeRanks = options?.ranks && healthcareType ? options.ranks.filter((r) => r.category === healthcareType) : [];
  const selectedRank = typeRanks.find((r) => r.value === rank);
  const changeHealthcareType = (next: string) => {
    setHealthcareType(next);
    setRank(""); // a level belongs to one category: never carry it over

    // Drop selections that the new type does not offer
    const offered = new Set((options?.specialties ?? []).filter((s) => (s.healthcareTypes ?? []).includes(next)).map((s) => s.value));
    setSpecialty((current) => (offered.has(current) ? current : ""));
    setAdditionalSpecialties((current) => current.filter((v) => offered.has(v)));
  };
  const typeLabel = options?.healthcareTypes.find((t) => t.value === healthcareType)?.label;

  const toggleIn = (list: string[], setList: (v: string[]) => void, value: string) =>
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  // ---- Uploads (private storage; the returned id is only ever sent back at registration) ----
  const uploadPrivate = async (
    file: File,
    kind: "PROFILE_PHOTO" | "CV" | "CERTIFICATE" | "SUPPORTING_DOCUMENT",
    allowed: string[],
    maxBytes: number,
    slot: string,
  ): Promise<UploadedFile | null> => {
    setErrorMessage(null);
    if (!allowed.includes(file.type)) {
      setErrorMessage(
        allowed === IMAGE_TYPES ? "Please choose a JPG or PNG image." : "Please choose a PDF, DOC or DOCX file (JPG or PNG is also accepted for certificates).",
      );
      return null;
    }
    if (file.size > maxBytes) {
      setErrorMessage(`The file is larger than ${maxBytes / MB}MB.`);
      return null;
    }
    setUploading(slot);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error("read"));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/files/upload-private", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, mimeType: file.type, base64Data, kind }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.file?.id) {
        setErrorMessage(data?.message || "The file could not be uploaded. Please try again.");
        return null;
      }
      return { id: data.file.id, name: file.name, sizeBytes: file.size };
    } catch {
      setErrorMessage("The file could not be uploaded. Please try again.");
      return null;
    } finally {
      setUploading(null);
    }
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    return file;
  };

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = pick(e);
    if (!file) return;
    const uploaded = await uploadPrivate(file, "PROFILE_PHOTO", IMAGE_TYPES, 5 * MB, "photo");
    if (uploaded) {
      setPhoto(uploaded);
      setPhotoPreview(URL.createObjectURL(file));
    }
  };
  const onCv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = pick(e);
    if (!file) return;
    const uploaded = await uploadPrivate(file, "CV", DOC_TYPES, 10 * MB, "cv");
    if (uploaded) setCv(uploaded);
  };
  // Certificate files are never previewed
  const onCertFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = pick(e);
    if (!file) return;
    const uploaded = await uploadPrivate(file, "CERTIFICATE", [...DOC_TYPES, ...IMAGE_TYPES], 5 * MB, "certificate");
    if (uploaded) setCertFile(uploaded);
  };
  const onDataflowFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = pick(e);
    if (!file) return;
    if (dataflowDocs.length >= 5) {
      setErrorMessage("You can attach up to 5 DataFlow documents.");
      return;
    }
    const uploaded = await uploadPrivate(file, "SUPPORTING_DOCUMENT", [...DOC_TYPES, ...IMAGE_TYPES], 5 * MB, "dataflow");
    if (uploaded) setDataflowDocs((prev) => [...prev, uploaded]);
  };

  // ---- Validation. Each returns field errors plus the lists to use (drafts that are filled are added) ----
  const checkStep1 = (): Errors => {
    const e: Errors = {};
    if (!fullName.trim()) e.fullName = "Enter your full name as shown in your passport.";
    if (!phoneNumber.trim()) e.mobileE164 = "Enter your mobile phone number.";
    else if (!/^\d{5,15}$/.test(phoneNumber.replace(/\s+/g, ""))) e.mobileE164 = "Enter digits only, without the country code.";
    if (!email.trim()) e.email = "Enter your email address.";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) e.email = "Enter a valid email address.";
    if (!photo) e.photo = "Upload a professional photograph.";
    if (!gender) e.gender = "Choose your gender.";
    if (!nationality) e.nationality = "Choose your nationality.";
    if (!residenceCountry) e.residenceCountry = "Choose your country of residence.";
    if (!password) e.password = "Enter a password.";
    else if (passwordPolicyError(password)) e.password = passwordPolicyError(password) as string;
    if (password && password !== confirmPassword) e.confirmPassword = "Passwords do not match.";
    const dob = parseDate(dateOfBirth);
    if (dob === null) e.dateOfBirth = "Choose your date of birth.";
    else if (dob === undefined) e.dateOfBirth = "Choose a real date of birth.";
    else if (dob && (dob.getTime() > Date.now() || dob.getUTCFullYear() < 1900)) e.dateOfBirth = "Date of birth must be in the past.";
    return e;
  };

  const checkStep2 = (): Errors => {
    const e: Errors = {};
    if (!healthcareType) e.healthcareType = "Choose your Healthcare Type.";
    if (healthcareType && typeRanks.length > 0 && !rank) e.rank = "Choose your professional level.";
    if (!jobTitle.trim()) e.jobTitle = "Enter your job title.";
    if (healthcareType && !specialty && !otherSpecialty.trim()) {
      e.primarySpecialty = hasTypeSpecialties ? "Choose your specialty, or type it below if it is not listed." : "Type your specialty.";
    }
    if (!about.trim()) e.about = "Write a short summary about you.";
    const years = Number(yearsOfExperience);
    if (!yearsOfExperience.trim()) e.yearsOfExperience = "Enter your years of experience.";
    else if (!Number.isInteger(years) || years < 0 || years > 70) e.yearsOfExperience = "Enter a whole number from 0 to 70.";
    if (!currentPosition.trim()) e.currentPosition = "Enter your current position.";
    if (preferredCountries.length === 0) e.preferredCountries = "Choose at least one country.";
    return e;
  };

  const draftEducation = (): { entry?: EducationEntry; error?: string } => {
    if (!newDegree.trim() && !newSchool.trim() && !newGradYear.trim()) return {};
    if (!newDegree.trim() || !newSchool.trim() || !newGradYear.trim()) {
      return { error: "Enter the degree, the institution and the graduation year, or clear them." };
    }
    const year = parseInt(newGradYear, 10);
    if (!Number.isFinite(year) || year < 1930 || year > new Date().getFullYear() + 6) {
      return { error: "Enter a valid graduation year." };
    }
    return { entry: { degree: newDegree.trim(), institution: newSchool.trim(), graduationYear: year, isPrimary: false } };
  };
  const draftLicense = (): { entry?: LicenseEntry; error?: string } => {
    if (!newLicType.trim() && !newLicNumber.trim() && !newLicAuthority.trim() && !newLicExpiry.trim()) return {};
    if (!newLicType.trim() || !newLicNumber.trim() || !newLicAuthority.trim()) {
      return { error: "Enter the licence type, number and issuing authority, or clear them." };
    }
    if (parseDate(newLicExpiry) === undefined) return { error: "Choose a valid expiry date." };
    return {
      entry: {
        licenseType: newLicType.trim(),
        registrationNumber: newLicNumber.trim(),
        issuingAuthority: newLicAuthority.trim(),
        expiryDate: newLicExpiry.trim() || undefined,
      },
    };
  };
  const draftExperience = (): { entry?: ExperienceEntry; error?: string } => {
    if (!newOrg.trim() && !newPos.trim() && !newStartDate.trim() && !newEndDate.trim() && !newResp.trim()) return {};
    if (!newOrg.trim() || !newPos.trim()) return { error: "Enter the organization and position, or clear them." };
    const start = parseDate(newStartDate);
    if (!start) return { error: "Choose the start date." };
    const end = parseDate(newEndDate);
    if (end === undefined) return { error: "Choose a valid end date." };
    if (end && end.getTime() < start.getTime()) return { error: "The end date cannot be before the start date." };
    return {
      entry: {
        organization: newOrg.trim(),
        position: newPos.trim(),
        startDate: newStartDate.trim(),
        endDate: newEndDate.trim() || undefined,
        responsibilities: newResp.trim() || undefined,
      },
    };
  };
  const draftCertificate = (): { entry?: CertificateEntry; error?: string } => {
    if (!certTitle.trim() && !certIssuer.trim() && !certIssueDate.trim() && !certExpiryDate.trim() && !certFile) return {};
    if (!certTitle.trim()) return { error: "Enter a title for the certificate, or clear it." };
    if (!certFile) return { error: "Upload the certificate file, or clear the entry." };
    if (parseDate(certIssueDate) === undefined || parseDate(certExpiryDate) === undefined) {
      return { error: "Choose valid certificate dates." };
    }
    return {
      entry: {
        title: certTitle.trim(),
        issuer: certIssuer.trim() || undefined,
        issueDate: certIssueDate.trim() || undefined,
        expiryDate: certExpiryDate.trim() || undefined,
        file: certFile,
      },
    };
  };

  // Adds a filled draft to its list (marks the first education as primary). Returns the effective list or an error.
  const commitList = <T,>(
    list: T[],
    draft: { entry?: T; error?: string },
    setList: (v: T[]) => void,
    clearDraft: () => void,
  ): { list: T[]; error?: string } => {
    if (draft.error) return { list, error: draft.error };
    if (!draft.entry) return { list };
    const next = [...list, draft.entry];
    setList(next);
    clearDraft();
    return { list: next };
  };

  const clearEducationDraft = () => {
    setNewDegree("");
    setNewSchool("");
    setNewGradYear("");
  };
  const clearLicenseDraft = () => {
    setNewLicType("");
    setNewLicNumber("");
    setNewLicAuthority("");
    setNewLicExpiry("");
  };
  const clearExperienceDraft = () => {
    setNewOrg("");
    setNewPos("");
    setNewStartDate("");
    setNewEndDate("");
    setNewResp("");
  };
  const clearCertificateDraft = () => {
    setCertTitle("");
    setCertIssuer("");
    setCertIssueDate("");
    setCertExpiryDate("");
    setCertFile(null);
  };

  const withPrimary = (list: EducationEntry[]) => list.map((e, i) => ({ ...e, isPrimary: i === 0 }));

  // Runs the checks for one step (adding filled drafts). Returns the errors found.
  const commitStep = (step: number): Errors => {
    if (step === 1) return checkStep1();
    if (step === 2) return checkStep2();
    if (step === 3) {
      const r = commitList(educations, draftEducation(), setEducations, clearEducationDraft);
      if (r.error) return { educations: r.error };
      if (r.list.length === 0) return { educations: "Add at least one qualification." };
      return {};
    }
    if (step === 4) {
      const r = commitList(licenses, draftLicense(), setLicenses, clearLicenseDraft);
      return r.error ? { licenses: r.error } : {};
    }
    if (step === 5) {
      const r = commitList(experiences, draftExperience(), setExperiences, clearExperienceDraft);
      return r.error ? { experiences: r.error } : {};
    }
    if (step === 6) {
      const r = commitList(certificates, draftCertificate(), setCertificates, clearCertificateDraft);
      if (r.error) return { certificates: r.error };
      if (r.list.length === 0) return { certificates: "Add at least one certificate with its file." };
      return {};
    }
    return {};
  };

  const goToStep = (step: number) => {
    setCurrentStep(step);
    setHighestStep((h) => Math.max(h, step));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleNext = () => {
    setErrorMessage(null);
    if (uploading) return;
    const found = commitStep(currentStep);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setErrorMessage("Please fix the highlighted fields to continue.");
      return;
    }
    goToStep(currentStep + 1);
  };

  const handleBack = () => {
    setErrorMessage(null);
    setErrors({});
    if (currentStep > 1) goToStep(currentStep - 1);
  };

  const showApiError = (field: string | undefined, message: string) => {
    const step = (field && FIELD_STEP[field]) || 1;
    setCurrentStep(step);
    if (field) setErrors({ [field]: message });
    setErrorMessage(message);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmitRegistration = async () => {
    setErrorMessage(null);
    if (uploading || loading) return;

    // Final pass over the earlier steps (drafts on this step are not relevant)
    for (const step of [1, 2]) {
      const found = commitStep(step);
      if (Object.keys(found).length > 0) {
        setErrors(found);
        setErrorMessage("Please fix the highlighted fields before submitting.");
        setCurrentStep(step);
        return;
      }
    }
    const missing: [number, string, string] | null =
      educations.length === 0
        ? [3, "educations", "Add at least one qualification."]
        : certificates.length === 0
          ? [6, "certificates", "Add at least one certificate with its file."]
          : !cv
            ? [7, "cv", "Upload your CV to finish your application."]
            : null;
    if (missing) {
      setErrors({ [missing[1]]: missing[2] });
      setErrorMessage("Please fix the highlighted fields before submitting.");
      setCurrentStep(missing[0]);
      return;
    }
    setErrors({});
    setLoading(true);

    const years = yearsOfExperience.trim() ? parseInt(yearsOfExperience, 10) : undefined;
    const payload = {
      fullName: fullName.trim(),
      mobileE164: `${phoneCode}${phoneNumber.replace(/\s+/g, "")}`,
      email: email.trim() || undefined,
      password,
      dateOfBirth: dateOfBirth.trim() || undefined,
      gender: gender || undefined,
      nationality: nationality || undefined,
      residenceCountry: residenceCountry || undefined,
      photoAssetId: photo?.id,
      healthcareType,
      rank: rank || undefined,
      jobTitle: jobTitle.trim() || undefined,
      primarySpecialty: specialty || undefined,
      otherSpecialty: otherSpecialty.trim() || undefined,
      additionalSpecialties: additionalSpecialties.filter((s) => s !== specialty),
      about: about.trim() || undefined,
      yearsOfExperience: Number.isFinite(years) ? years : undefined,
      currentPosition: currentPosition.trim() || undefined,
      preferredCountries,
      educations: withPrimary(educations),
      licenses,
      experiences,
      certificates: certificates.map((c) => ({
        title: c.title,
        issuer: c.issuer,
        issueDate: c.issueDate,
        expiryDate: c.expiryDate,
        fileAssetId: c.file.id,
      })),
      dataflowStatus,
      dataflowDocuments: dataflowDocs.map((d) => ({ title: d.name, fileAssetId: d.id })),
      cvAssetId: cv?.id,
    };

    try {
      const res = await fetch("/api/auth/register/doctor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        let field: string | undefined = data?.field;
        if (data?.code === "PHONE_EXISTS") field = "mobileE164";
        if (data?.code === "EMAIL_EXISTS") field = "email";
        showApiError(field, data?.message || "Registration failed. Please check your details.");
        setLoading(false);
        return;
      }
      setLoading(false);
      setShowSuccessModal(true);
    } catch {
      setErrorMessage("Network error occurred. Please try again.");
      setLoading(false);
    }
  };

  const inv = (key: string) => (errors[key] ? styles.wizardInvalid : "");
  const aria = (key: string, id: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `${id}-error` : undefined,
  });

  const titles: Record<number, [string, string]> = {
    1: ["Personal Information", "Tell us about yourself to customize your placement preferences"],
    2: ["Professional Information", "Share your professional expertise and target destinations"],
    3: ["Education & Qualifications", "Add your academic qualifications, starting with your primary degree"],
    4: ["Licenses", "Optional: add your active practice licenses and registrations (SCFHS, DHCC, etc.)"],
    5: ["Work Experience", "Optional: add your professional history to showcase your background"],
    6: ["Certificates & DataFlow", "Upload at least one certificate. DataFlow details are optional"],
    7: ["CV", "Upload your professional curriculum vitae to complete your application"],
  };

  const stepActions = (final = false) => (
    <div className={styles.wizardActionsRow}>
      {currentStep > 1 ? (
        <button type="button" className={styles.wizardBackBtn} onClick={handleBack}>
          Back
        </button>
      ) : null}
      <button
        type="button"
        className={styles.wizardNextBtn}
        onClick={final ? handleSubmitRegistration : handleNext}
        disabled={loading || Boolean(uploading)}
      >
        <span>{final ? (loading ? "Submitting..." : "Submit for review") : "Save & Continue"}</span>
        <ArrowRight2 size={18} color="currentColor" />
      </button>
    </div>
  );

  const fileRow = (file: UploadedFile, onRemove: () => void, key?: string) => (
    <div className={styles.cvFileItem} key={key}>
      <div className={styles.cvFileLeft}>
        <div>
          <div className={styles.cvFileName}>{file.name}</div>
          <div className={styles.cvFileMeta}>{formatSize(file.sizeBytes)} • Uploaded privately</div>
        </div>
      </div>
      <button type="button" className={styles.wizardRemoveBtn} onClick={onRemove} aria-label={`Remove ${file.name}`}>
        Remove
      </button>
    </div>
  );

  return (
    <>
      <section className={styles.wizardStepperContainer} aria-label="Registration steps">
        <div className={styles.wizardStepperInner}>
          {STEPS.map((step, idx) => {
            const isCompleted = currentStep > step.id;
            const isActive = currentStep === step.id;
            const isAccessible = step.id <= highestStep;
            return (
              <div key={step.id} style={{ display: "contents" }}>
                <button
                  type="button"
                  className={`${styles.stepperItem} ${styles.stepperButton}`}
                  onClick={() => isAccessible && !uploading && setCurrentStep(step.id)}
                  disabled={!isAccessible}
                  aria-current={isActive ? "step" : undefined}
                >
                  <span
                    className={`${styles.stepperNumber} ${
                      isCompleted ? styles.stepperNumberCompleted : isActive ? styles.stepperNumberActive : styles.stepperNumberInactive
                    }`}
                    aria-hidden="true"
                  >
                    {isCompleted ? "✓" : step.id}
                  </span>
                  <span className={`${styles.stepperLabel} ${isActive ? styles.stepperLabelActive : styles.stepperLabelInactive}`}>
                    {step.label}
                  </span>
                </button>
                {idx < STEPS.length - 1 ? (
                  <div
                    className={`${styles.stepperLine} ${currentStep > step.id ? styles.stepperLineCompleted : styles.stepperLineInactive}`}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <main className={styles.wizardPageWrapper}>
        <div className={styles.wizardContainer}>
          <div className={styles.wizardHeaderBlock}>
            <h1 className={styles.wizardTitle} ref={headingRef} tabIndex={-1}>
              {titles[currentStep][0]}
            </h1>
            <p className={styles.wizardSubtitle}>{titles[currentStep][1]}</p>
          </div>

          <div className={styles.wizardCard}>
            {errorMessage ? (
              <div className={styles.wizardErrorBanner} role="alert">
                {errorMessage}
              </div>
            ) : null}

            {/* STEP 1: Personal Info */}
            {currentStep === 1 && (
              <div>
                <div className={styles.photoUploadRow}>
                  <input ref={photoInputRef} type="file" hidden accept="image/jpeg,image/png" onChange={onPhoto} />
                  <button
                    type="button"
                    className={styles.photoAvatarBox}
                    onClick={() => photoInputRef.current?.click()}
                    aria-label="Upload profile photograph"
                    disabled={uploading === "photo"}
                  >
                    {photoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photoPreview} alt="Your profile photograph" className={styles.photoAvatarImg} />
                    ) : (
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M9 22H15C20 22 22 20 22 15V9C22 4 20 2 15 2H9C4 2 2 4 2 9V15C2 20 4 22 9 22Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M9 10C10.1046 10 11 9.10457 11 8C11 6.89543 10.1046 6 9 6C7.89543 6 7 6.89543 7 8C7 9.10457 7.89543 10 9 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M2.67 18.95L7.6 15.64C8.39 15.11 9.53 15.17 10.24 15.78L10.57 16.07C11.35 16.74 12.61 16.74 13.39 16.07L17.55 12.5C18.33 11.83 19.59 11.83 20.37 12.5L22 13.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                  <div className={styles.photoUploadText}>
                    <h3>
                      Profile Photograph <Req />
                    </h3>
                    <p>
                      {uploading === "photo"
                        ? "Uploading photo..."
                        : "Please upload a professional portrait (JPG, PNG. Max 5MB). It stays private."}
                    </p>
                    {photo ? (
                      <button
                        type="button"
                        className={styles.wizardRemoveBtn}
                        onClick={() => {
                          setPhoto(null);
                          setPhotoPreview(null);
                        }}
                      >
                        Remove photo
                      </button>
                    ) : null}
                    {errors.photo ? (
                      <div className={styles.wizardFieldError} role="alert">
                        {errors.photo}
                      </div>
                    ) : null}
                  </div>
                </div>

                <Field id="reg-fullName" label="Full Name (As shown in Passport)" error={errors.fullName}>
                  <input
                    id="reg-fullName"
                    type="text"
                    className={`${styles.wizardInput} ${inv("fullName")}`}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dr. Sarah Ahmed"
                    autoComplete="name"
                    {...aria("fullName", "reg-fullName")}
                  />
                </Field>

                <Field id="reg-email" label="Email" error={errors.email}>
                  <input
                    id="reg-email"
                    type="email"
                    className={`${styles.wizardInput} ${inv("email")}`}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    {...aria("email", "reg-email")}
                  />
                </Field>

                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-dob" label="Date of Birth" error={errors.dateOfBirth}>
                    <input
                      id="reg-dob"
                      type="date"
                      className={`${styles.wizardInput} ${inv("dateOfBirth")}`}
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      min="1920-01-01" max={todayIso}
                      autoComplete="bday"
                      {...aria("dateOfBirth", "reg-dob")}
                    />
                  </Field>
                  <Field id="reg-gender" label="Gender" error={errors.gender}>
                    <select
                      id="reg-gender"
                      className={`${styles.wizardSelect} ${inv("gender")}`}
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      {...aria("gender", "reg-gender")}
                    >
                      <option value="">Select</option>
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                    </select>
                  </Field>
                </div>

                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-nationality" label="Nationality" error={errors.nationality}>
                    <select
                      id="reg-nationality"
                      className={`${styles.wizardSelect} ${inv("nationality")}`}
                      value={nationality}
                      onChange={(e) => setNationality(e.target.value)}
                      {...aria("nationality", "reg-nationality")}
                    >
                      <option value="">Select a country</option>
                      {(options?.worldCountries ?? []).map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field id="reg-residence" label="Current Country of Residence" error={errors.residenceCountry}>
                    <select
                      id="reg-residence"
                      className={`${styles.wizardSelect} ${inv("residenceCountry")}`}
                      value={residenceCountry}
                      onChange={(e) => setResidenceCountry(e.target.value)}
                      {...aria("residenceCountry", "reg-residence")}
                    >
                      <option value="">Select a country</option>
                      {(options?.worldCountries ?? []).map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <Field id="reg-phone" label="Phone Number (Primary Login)" error={errors.mobileE164}>
                  <div className={styles.wizardPhoneGroup}>
                    <select
                      className={`${styles.wizardSelect} ${styles.wizardPhoneCode}`}
                      value={phoneCode}
                      onChange={(e) => setPhoneCode(e.target.value)}
                      aria-label="Country code"
                    >
                      <option value="+966">+966 (KSA)</option>
                      <option value="+971">+971 (UAE)</option>
                      <option value="+974">+974 (QAT)</option>
                      <option value="+965">+965 (KWT)</option>
                      <option value="+968">+968 (OMN)</option>
                      <option value="+973">+973 (BHR)</option>
                      <option value="+44">+44 (UK)</option>
                      <option value="+20">+20 (EGY)</option>
                    </select>
                    <input
                      id="reg-phone"
                      type="tel"
                      className={`${styles.wizardInput} ${styles.wizardPhoneInput} ${inv("mobileE164")}`}
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="7700 900077"
                      autoComplete="tel-national"
                      {...aria("mobileE164", "reg-phone")}
                    />
                  </div>
                </Field>

                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-password" label="Password" error={errors.password}>
                    <div style={{ position: "relative" }}>
                      <input
                        id="reg-password"
                        type={showPassword ? "text" : "password"}
                        className={`${styles.wizardInput} ${inv("password")}`}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Create a strong password"
                        autoComplete="new-password"
                        {...aria("password", "reg-password")}
                      />
                      <button
                        type="button"
                        className={styles.wizardPasswordToggle}
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeSlash color="currentColor" size={18} /> : <Eye color="currentColor" size={18} />}
                      </button>
                    </div>
                    <PasswordRules value={password} />
                  </Field>
                  <Field id="reg-confirm" label="Confirm Password" error={errors.confirmPassword}>
                    <div style={{ position: "relative" }}>
                      <input
                        id="reg-confirm"
                        type={showConfirmPassword ? "text" : "password"}
                        className={`${styles.wizardInput} ${inv("confirmPassword")}`}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat your password"
                        autoComplete="new-password"
                        {...aria("confirmPassword", "reg-confirm")}
                      />
                      <button
                        type="button"
                        className={styles.wizardPasswordToggle}
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                      >
                        {showConfirmPassword ? <EyeSlash color="currentColor" size={18} /> : <Eye color="currentColor" size={18} />}
                      </button>
                    </div>
                  </Field>
                </div>

                {stepActions()}
              </div>
            )}

            {/* STEP 2: Professional Info */}
            {currentStep === 2 && (
              <div>
                {optionsState === "loading" ? <div className={styles.wizardLoadState}>Loading Healthcare Types and specialties...</div> : null}
                {optionsState === "failed" ? (
                  <div className={styles.wizardLoadState} role="alert">
                    <span>We could not load the Healthcare Types. Please try again.</span>
                    <button type="button" className={styles.wizardBackBtn} onClick={loadOptions}>
                      Retry
                    </button>
                  </div>
                ) : null}

                <Field id="reg-type" label="Healthcare Type" error={errors.healthcareType}>
                  <select
                    id="reg-type"
                    className={`${styles.wizardSelect} ${inv("healthcareType")}`}
                    value={healthcareType}
                    onChange={(e) => changeHealthcareType(e.target.value)}
                    disabled={optionsState !== "ready"}
                    {...aria("healthcareType", "reg-type")}
                  >
                    <option value="">Select your Healthcare Type</option>
                    {options?.healthcareTypes.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>

                {healthcareType && typeRanks.length > 0 ? (
                  <Field id="reg-rank" label="Professional Level" error={errors.rank}>
                    <select
                      id="reg-rank"
                      className={`${styles.wizardSelect} ${inv("rank")}`}
                      value={rank}
                      onChange={(e) => setRank(e.target.value)}
                      {...aria("rank", "reg-rank")}
                    >
                      <option value="">Select your level</option>
                      {typeRanks.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    {selectedRank?.description ? <p className={styles.wizardHint}>{selectedRank.description}</p> : null}
                  </Field>
                ) : null}

                <Field id="reg-job" label="Job Title" error={errors.jobTitle}>
                  <input
                    id="reg-job"
                    type="text"
                    className={`${styles.wizardInput} ${inv("jobTitle")}`}
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="Consultant Cardiologist"
                    {...aria("jobTitle", "reg-job")}
                  />
                </Field>

                {!healthcareType ? (
                  <Field id="reg-specialty" label={specialtyLabel}>
                    <select id="reg-specialty" className={styles.wizardSelect} value="" disabled aria-describedby="reg-specialty-hint">
                      <option value="">Select a specialty</option>
                    </select>
                    <p id="reg-specialty-hint" className={styles.wizardHint}>
                      Choose your Healthcare Type first.
                    </p>
                  </Field>
                ) : !hasTypeSpecialties ? null : (
                  <Field id="reg-specialty" label={specialtyLabel} error={errors.primarySpecialty}>
                    <select
                      id="reg-specialty"
                      className={`${styles.wizardSelect} ${inv("primarySpecialty")}`}
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value)}
                      disabled={optionsState !== "ready"}
                      {...aria("primarySpecialty", "reg-specialty")}
                    >
                      <option value="">Select a specialty</option>
                      {typeSpecialties.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                {hasTypeSpecialties && typeSpecialties.length > 1 ? (
                  <div className={styles.wizardFormGroup}>
                    <span className={styles.wizardLabel} id="reg-extra-label">
                      Additional Specialties <span className={styles.wizardHint}>(Optional)</span>
                    </span>
                    <div className={styles.countryPillsWrap} role="group" aria-labelledby="reg-extra-label">
                      {typeSpecialties
                        .filter((s) => s.value !== specialty)
                        .map((s) => {
                          const selected = additionalSpecialties.includes(s.value);
                          return (
                            <button
                              key={s.value}
                              type="button"
                              aria-pressed={selected}
                              className={`${styles.countryPill} ${selected ? styles.countryPillSelected : ""}`}
                              onClick={() => toggleIn(additionalSpecialties, setAdditionalSpecialties, s.value)}
                            >
                              <span>{s.label}</span>
                              {selected ? <span aria-hidden="true">✓</span> : null}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ) : null}

                {healthcareType ? (
                  <Field
                    id="reg-other-specialty"
                    label={hasTypeSpecialties ? "Type your Specialty (if it is not in the list)" : "Type your Specialty"}
                    optional={Boolean(specialty)}
                    error={!hasTypeSpecialties ? errors.primarySpecialty : undefined}
                  >
                    <input
                      id="reg-other-specialty"
                      type="text"
                      maxLength={120}
                      className={`${styles.wizardInput} ${!hasTypeSpecialties ? inv("primarySpecialty") : ""}`}
                      value={otherSpecialty}
                      onChange={(e) => setOtherSpecialty(e.target.value)}
                      placeholder="e.g. Pediatric Cardiology"
                    />
                  </Field>
                ) : null}

                <Field id="reg-about" label="About You" error={errors.about}>
                  <textarea
                    id="reg-about"
                    className={`${styles.wizardTextarea} ${inv("about")}`}
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Summarize your professional background and areas of practice."
                    {...aria("about", "reg-about")}
                  />
                </Field>

                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-years" label="Years of Experience" error={errors.yearsOfExperience}>
                    <input
                      id="reg-years"
                      type="number"
                      min={0}
                      max={70}
                      inputMode="numeric"
                      className={`${styles.wizardInput} ${inv("yearsOfExperience")}`}
                      value={yearsOfExperience}
                      onChange={(e) => setYearsOfExperience(e.target.value)}
                      placeholder="3"
                      {...aria("yearsOfExperience", "reg-years")}
                    />
                  </Field>
                  <Field id="reg-position" label="Current Position" error={errors.currentPosition}>
                    <input
                      id="reg-position"
                      type="text"
                      className={`${styles.wizardInput} ${inv("currentPosition")}`}
                      value={currentPosition}
                      onChange={(e) => setCurrentPosition(e.target.value)}
                      placeholder="Head of Department"
                      {...aria("currentPosition", "reg-position")}
                    />
                  </Field>
                </div>

                <div className={styles.wizardFormGroup}>
                  <span className={styles.wizardLabel} id="reg-dest-label">
                    Preferred Countries (GCC Destination Tags) <Req />
                  </span>
                  {errors.preferredCountries ? (
                    <div className={styles.wizardFieldError} role="alert" style={{ marginBottom: 8 }}>
                      {errors.preferredCountries}
                    </div>
                  ) : null}
                  <div className={styles.countryPillsWrap} role="group" aria-labelledby="reg-dest-label">
                    {destinationCountries.map((country) => {
                      const selected = preferredCountries.includes(country);
                      return (
                        <button
                          key={country}
                          type="button"
                          aria-pressed={selected}
                          className={`${styles.countryPill} ${selected ? styles.countryPillSelected : ""}`}
                          onClick={() => toggleIn(preferredCountries, setPreferredCountries, country)}
                        >
                          <span>{country}</span>
                          {selected ? <span aria-hidden="true">✓</span> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {stepActions()}
              </div>
            )}

            {/* STEP 3: Education & Qualifications */}
            {currentStep === 3 && (
              <div>
                {educations.map((edu, idx) => (
                  <div key={`${edu.degree}-${idx}`} className={styles.educationItemCard}>
                    <div>
                      <div className={styles.educationItemDegree}>{edu.degree}</div>
                      <div className={styles.educationItemSchool}>
                        {edu.institution} {edu.graduationYear ? `- Graduated: ${edu.graduationYear}` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {idx === 0 ? <span className={styles.primaryDegreeBadge}>Primary Degree</span> : null}
                      <button
                        type="button"
                        className={styles.wizardRemoveBtn}
                        onClick={() => setEducations(educations.filter((_, i) => i !== idx))}
                        aria-label={`Remove ${edu.degree}`}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}

                {errors.educations ? (
                  <div className={styles.wizardFieldError} role="alert" style={{ marginBottom: 12 }}>
                    {errors.educations}
                  </div>
                ) : null}

                <Field id="reg-degree" label="Degree / Qualification">
                  <input
                    id="reg-degree"
                    type="text"
                    className={styles.wizardInput}
                    value={newDegree}
                    onChange={(e) => setNewDegree(e.target.value)}
                    placeholder="e.g. Bachelor of Medicine (MBBS)"
                  />
                </Field>
                <Field id="reg-school" label="University / Institution">
                  <input
                    id="reg-school"
                    type="text"
                    className={styles.wizardInput}
                    value={newSchool}
                    onChange={(e) => setNewSchool(e.target.value)}
                    placeholder="e.g. University of London"
                  />
                </Field>
                <Field id="reg-gradyear" label="Graduation Year">
                  <input
                    id="reg-gradyear"
                    type="number"
                    inputMode="numeric"
                    className={styles.wizardInput}
                    value={newGradYear}
                    onChange={(e) => setNewGradYear(e.target.value)}
                    placeholder="2018"
                  />
                </Field>

                <button
                  type="button"
                  className={styles.addLinkBtn}
                  onClick={() => {
                    const r = commitList(educations, draftEducation(), setEducations, clearEducationDraft);
                    setErrors(r.error ? { educations: r.error } : {});
                  }}
                >
                  + Add Another Degree or Qualification
                </button>

                {stepActions()}
              </div>
            )}

            {/* STEP 4: Licenses & Certifications */}
            {currentStep === 4 && (
              <div>
                {licenses.map((lic, idx) => (
                  <div key={`${lic.registrationNumber}-${idx}`} className={styles.educationItemCard}>
                    <div>
                      <div className={styles.educationItemDegree}>{lic.licenseType}</div>
                      <div className={styles.educationItemSchool}>
                        {lic.registrationNumber} • {lic.issuingAuthority}
                        {lic.expiryDate ? ` • Expires ${lic.expiryDate}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.wizardRemoveBtn}
                      onClick={() => setLicenses(licenses.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${lic.licenseType}`}
                    >
                      Remove
                    </button>
                  </div>
                ))}

                {errors.licenses ? (
                  <div className={styles.wizardFieldError} role="alert" style={{ marginBottom: 12 }}>
                    {errors.licenses}
                  </div>
                ) : null}

                <Field id="reg-lictype" label="License Type" optional>
                  <input
                    id="reg-lictype"
                    type="text"
                    className={styles.wizardInput}
                    value={newLicType}
                    onChange={(e) => setNewLicType(e.target.value)}
                    placeholder="e.g. Saudi Commission for Health Specialties (SCFHS)"
                  />
                </Field>
                <Field id="reg-licnum" label="License / Registration Number" optional>
                  <input
                    id="reg-licnum"
                    type="text"
                    className={styles.wizardInput}
                    value={newLicNumber}
                    onChange={(e) => setNewLicNumber(e.target.value)}
                    placeholder="REG-2026-9938210"
                  />
                </Field>
                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-licauth" label="Issuing Authority" optional>
                    <input
                      id="reg-licauth"
                      type="text"
                      className={styles.wizardInput}
                      value={newLicAuthority}
                      onChange={(e) => setNewLicAuthority(e.target.value)}
                      placeholder="SCFHS Riyadh"
                    />
                  </Field>
                  <Field id="reg-licexp" label="Expiry Date" optional>
                    <input
                      id="reg-licexp"
                      type="date"
                      className={styles.wizardInput}
                      value={newLicExpiry}
                      onChange={(e) => setNewLicExpiry(e.target.value)}
                    />
                  </Field>
                </div>

                <button
                  type="button"
                  className={styles.addLinkBtn}
                  onClick={() => {
                    const r = commitList(licenses, draftLicense(), setLicenses, clearLicenseDraft);
                    setErrors(r.error ? { licenses: r.error } : {});
                  }}
                >
                  + Add Another License
                </button>

                {stepActions()}
              </div>
            )}

            {/* STEP 5: Work Experience */}
            {currentStep === 5 && (
              <div>
                {experiences.map((exp, idx) => (
                  <div key={`${exp.organization}-${idx}`} className={styles.educationItemCard}>
                    <div>
                      <div className={styles.educationItemDegree}>{exp.position}</div>
                      <div className={styles.educationItemSchool}>
                        {exp.organization} • {exp.startDate} – {exp.endDate || "Present"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.wizardRemoveBtn}
                      onClick={() => setExperiences(experiences.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${exp.position} at ${exp.organization}`}
                    >
                      Remove
                    </button>
                  </div>
                ))}

                {errors.experiences ? (
                  <div className={styles.wizardFieldError} role="alert" style={{ marginBottom: 12 }}>
                    {errors.experiences}
                  </div>
                ) : null}

                <Field id="reg-org" label="Hospital / Organization" optional>
                  <input
                    id="reg-org"
                    type="text"
                    className={styles.wizardInput}
                    value={newOrg}
                    onChange={(e) => setNewOrg(e.target.value)}
                    placeholder="e.g. King Faisal Specialist Hospital"
                  />
                </Field>
                <Field id="reg-pos" label="Position / Title" optional>
                  <input
                    id="reg-pos"
                    type="text"
                    className={styles.wizardInput}
                    value={newPos}
                    onChange={(e) => setNewPos(e.target.value)}
                    placeholder="e.g. Consultant Cardiologist"
                  />
                </Field>
                <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                  <Field id="reg-start" label="Start Date" optional>
                    <input
                      id="reg-start"
                      type="date"
                      className={styles.wizardInput}
                      value={newStartDate}
                      onChange={(e) => setNewStartDate(e.target.value)}
                      max={todayIso}
                    />
                  </Field>
                  <Field id="reg-end" label="End Date" optional>
                    <input
                      id="reg-end"
                      type="date"
                      className={styles.wizardInput}
                      value={newEndDate}
                      onChange={(e) => setNewEndDate(e.target.value)}
                      min={newStartDate || undefined}
                    />
                  </Field>
                </div>
                <Field id="reg-resp" label="Key Responsibilities" optional>
                  <textarea
                    id="reg-resp"
                    className={styles.wizardTextarea}
                    value={newResp}
                    onChange={(e) => setNewResp(e.target.value)}
                    placeholder="Describe your duties and key achievements..."
                  />
                </Field>

                <button
                  type="button"
                  className={styles.addLinkBtn}
                  onClick={() => {
                    const r = commitList(experiences, draftExperience(), setExperiences, clearExperienceDraft);
                    setErrors(r.error ? { experiences: r.error } : {});
                  }}
                >
                  + Add Another Experience
                </button>

                {stepActions()}
              </div>
            )}

            {/* STEP 6: Certificates and DataFlow (not in Figma) */}
            {currentStep === 6 && (
              <div>
                <h2 className={styles.wizardSectionTitle} style={{ marginTop: 0 }}>
                  Certificates <Req />
                </h2>
                <p className={styles.wizardHelp}>Certificate files are private. Only you and the platform review team can open them.</p>

                {certificates.map((cert, idx) => (
                  <div key={cert.file.id} className={styles.educationItemCard} style={{ marginTop: 16 }}>
                    <div>
                      <div className={styles.educationItemDegree}>{cert.title}</div>
                      <div className={styles.educationItemSchool}>
                        {cert.issuer ? `${cert.issuer} • ` : ""}
                        {cert.file.name} ({formatSize(cert.file.sizeBytes)})
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.wizardRemoveBtn}
                      onClick={() => setCertificates(certificates.filter((_, i) => i !== idx))}
                      aria-label={`Remove certificate ${cert.title}`}
                    >
                      Remove
                    </button>
                  </div>
                ))}

                {errors.certificates ? (
                  <div className={styles.wizardFieldError} role="alert" style={{ margin: "12px 0" }}>
                    {errors.certificates}
                  </div>
                ) : null}

                <div style={{ marginTop: 16 }}>
                  <Field id="reg-certtitle" label="Certificate Title">
                    <input
                      id="reg-certtitle"
                      type="text"
                      className={styles.wizardInput}
                      value={certTitle}
                      onChange={(e) => setCertTitle(e.target.value)}
                      placeholder="e.g. Basic Life Support"
                    />
                  </Field>
                  <Field id="reg-certissuer" label="Issued By" optional>
                    <input
                      id="reg-certissuer"
                      type="text"
                      className={styles.wizardInput}
                      value={certIssuer}
                      onChange={(e) => setCertIssuer(e.target.value)}
                      placeholder="Issuing organization"
                    />
                  </Field>
                  <div className={`${styles.wizardFormGroup} ${styles.wizardTwoCol}`}>
                    <Field id="reg-certissue" label="Issue Date" optional>
                      <input
                        id="reg-certissue"
                        type="date"
                        className={styles.wizardInput}
                        value={certIssueDate}
                        onChange={(e) => setCertIssueDate(e.target.value)}
                      max={todayIso}
                      />
                    </Field>
                    <Field id="reg-certexp" label="Expiry Date" optional>
                      <input
                        id="reg-certexp"
                        type="date"
                        className={styles.wizardInput}
                        value={certExpiryDate}
                        onChange={(e) => setCertExpiryDate(e.target.value)}
                      />
                    </Field>
                  </div>

                  <input ref={certInputRef} type="file" hidden accept=".pdf,.doc,.docx,image/jpeg,image/png" onChange={onCertFile} />
                  {certFile ? (
                    fileRow(certFile, () => setCertFile(null))
                  ) : (
                    <button type="button" className={styles.wizardFileButton} onClick={() => certInputRef.current?.click()} disabled={uploading === "certificate"}>
                      {uploading === "certificate" ? "Uploading..." : "Upload certificate file (PDF, DOC, DOCX, JPG, PNG. Max 5MB)"}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={styles.addLinkBtn}
                  style={{ marginTop: 16 }}
                  onClick={() => {
                    const r = commitList(certificates, draftCertificate(), setCertificates, clearCertificateDraft);
                    setErrors(r.error ? { certificates: r.error } : {});
                  }}
                >
                  + Add Another Certificate
                </button>

                <h2 className={styles.wizardSectionTitle}>
                  DataFlow <span className={styles.wizardHint}>(Optional)</span>
                </h2>
                <Field id="reg-dataflow" label="DataFlow Status" optional error={errors.dataflowStatus}>
                  <select id="reg-dataflow" className={styles.wizardSelect} value={dataflowStatus} onChange={(e) => setDataflowStatus(e.target.value)}>
                    {(options?.dataflowStatuses ?? [
                      { value: "NOT_STARTED", label: "Not started" },
                      { value: "IN_PROGRESS", label: "In progress" },
                      { value: "COMPLETED", label: "Completed" },
                    ]).map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className={styles.wizardHelp}>You can attach your DataFlow report or certificate (optional, up to 5 files). It stays private.</p>
                {dataflowDocs.map((doc) => fileRow(doc, () => setDataflowDocs(dataflowDocs.filter((d) => d.id !== doc.id)), doc.id))}
                <input ref={dataflowInputRef} type="file" hidden accept=".pdf,.doc,.docx,image/jpeg,image/png" onChange={onDataflowFile} />
                <button
                  type="button"
                  className={styles.wizardFileButton}
                  style={{ marginTop: 12 }}
                  onClick={() => dataflowInputRef.current?.click()}
                  disabled={uploading === "dataflow" || dataflowDocs.length >= 5}
                >
                  {uploading === "dataflow" ? "Uploading..." : "Upload DataFlow document"}
                </button>

                {stepActions()}
              </div>
            )}

            {/* STEP 7: CV Upload */}
            {currentStep === 7 && (
              <div>
                <input ref={cvInputRef} type="file" hidden accept=".pdf,.doc,.docx" onChange={onCv} />
                <button type="button" className={styles.cvDropArea} onClick={() => cvInputRef.current?.click()} style={{ width: "100%" }} disabled={uploading === "cv"}>
                  <span className={styles.cvDropIcon}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M9 17V11L7 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M9 11L11 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M22 10V15C22 20 20 22 15 22H9C4 22 2 20 2 15V9C2 4 4 2 9 2H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M22 10H18C15 10 14 9 14 6V2L22 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span className={styles.cvDropTitle} style={{ display: "block" }}>
                    {uploading === "cv" ? "Uploading CV..." : "Click to browse for your CV"}
                  </span>
                  <span className={styles.cvDropSubtitle} style={{ display: "block" }}>
                    Required. Supported formats: PDF, DOC, DOCX (Max 10MB). Your CV stays private.
                  </span>
                </button>

                {cv ? fileRow(cv, () => setCv(null)) : null}
                {errors.cv && !cv ? (
                  <div className={styles.wizardFieldError} role="alert" style={{ marginTop: 12 }}>
                    {errors.cv}
                  </div>
                ) : null}

                {stepActions(true)}
              </div>
            )}
          </div>
        </div>
      </main>

      {showSuccessModal ? (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="reg-success-title">
          <div className={styles.modalCard}>
            <div className={styles.modalIconCircle}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M22 12C22 17.52 17.52 22 12 22C6.48 22 2 17.52 2 12C2 6.48 6.48 2 12 2C17.52 2 22 6.48 22 12Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M12 6V12L15 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <h2 className={styles.modalHeading} id="reg-success-title">
              Your Profile Is Pending Review
            </h2>
            <p className={styles.modalBodyText}>
              Thank you for registering{typeLabel ? ` as ${typeLabel}` : ""}. Our team is reviewing your profile and documents before activating your
              account. You will be able to sign in and apply for jobs once it has been approved.
            </p>
            <Link href="/login/doctor" className={styles.modalActionBtn} style={{ display: "block", textDecoration: "none" }}>
              Got It
            </Link>
          </div>
        </div>
      ) : null}
    </>
  );
}
