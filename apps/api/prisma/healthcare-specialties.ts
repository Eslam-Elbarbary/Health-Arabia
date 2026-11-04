// Starter specialties for each Healthcare Type (create-only seed; Admins can edit, add, deactivate or reassign them in the dashboard).
// A specialty can serve several types (for example Hospital Pharmacy for Pharmacists and Pharmacy Technicians).
// Arabic names are provided for the client to review. The six specialties that existed earlier are kept as they are and offered to Doctors.

export type SpecialtySeed = { nameEn: string; nameAr: string; types: string[] };

const slugify = (name: string) =>
  name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Order matters: within a Healthcare Type the specialties show in this order.
const groups: { type: string; base: number; items: SpecialtySeed[] }[] = [
  {
    type: "doctors",
    base: 6, // 0-5 are the existing six (Paediatrics & ICU, Radiology, Internal Medicine, Surgery, Anaesthetics, Cardiology)
    items: [
      { nameEn: "General Practice", nameAr: "الطب العام", types: ["doctors"] },
      { nameEn: "Family Medicine", nameAr: "طب الأسرة", types: ["doctors"] },
      { nameEn: "Emergency Medicine", nameAr: "طب الطوارئ", types: ["doctors"] },
      { nameEn: "Obstetrics & Gynaecology", nameAr: "النساء والتوليد", types: ["doctors"] },
      { nameEn: "Neonatology", nameAr: "طب حديثي الولادة", types: ["doctors"] },
      { nameEn: "Adult Intensive Care", nameAr: "العناية المركزة للبالغين", types: ["doctors"] },
      { nameEn: "Orthopaedics", nameAr: "جراحة العظام", types: ["doctors"] },
      { nameEn: "Neurology", nameAr: "طب الأعصاب", types: ["doctors"] },
      { nameEn: "Neurosurgery", nameAr: "جراحة المخ والأعصاب", types: ["doctors"] },
      { nameEn: "Psychiatry", nameAr: "الطب النفسي", types: ["doctors"] },
      { nameEn: "Dermatology", nameAr: "الأمراض الجلدية", types: ["doctors"] },
      { nameEn: "Ophthalmology", nameAr: "طب العيون", types: ["doctors"] },
      { nameEn: "Ear, Nose & Throat (ENT)", nameAr: "الأنف والأذن والحنجرة", types: ["doctors"] },
      { nameEn: "Urology", nameAr: "المسالك البولية", types: ["doctors"] },
      { nameEn: "Nephrology", nameAr: "أمراض الكلى", types: ["doctors"] },
      { nameEn: "Gastroenterology", nameAr: "أمراض الجهاز الهضمي", types: ["doctors"] },
      { nameEn: "Pulmonology", nameAr: "الأمراض الصدرية", types: ["doctors"] },
      { nameEn: "Endocrinology & Diabetes", nameAr: "الغدد الصماء والسكري", types: ["doctors"] },
      { nameEn: "Rheumatology", nameAr: "أمراض الروماتيزم", types: ["doctors"] },
      { nameEn: "Haematology", nameAr: "أمراض الدم", types: ["doctors"] },
      { nameEn: "Oncology", nameAr: "الأورام", types: ["doctors"] },
      { nameEn: "Infectious Diseases", nameAr: "الأمراض المعدية", types: ["doctors"] },
      { nameEn: "Plastic Surgery", nameAr: "جراحة التجميل", types: ["doctors"] },
      { nameEn: "Vascular Surgery", nameAr: "جراحة الأوعية الدموية", types: ["doctors"] },
      { nameEn: "Cardiothoracic Surgery", nameAr: "جراحة القلب والصدر", types: ["doctors"] },
      { nameEn: "Pathology", nameAr: "علم الأمراض", types: ["doctors"] },
    ],
  },
  {
    type: "nurses",
    base: 100,
    items: [
      { nameEn: "Critical Care Nursing", nameAr: "تمريض العناية المركزة", types: ["nurses"] },
      { nameEn: "Emergency Nursing", nameAr: "تمريض الطوارئ", types: ["nurses"] },
      { nameEn: "Operating Room Nursing", nameAr: "تمريض العمليات", types: ["nurses"] },
      { nameEn: "Medical-Surgical Nursing", nameAr: "التمريض الباطني والجراحي", types: ["nurses"] },
      { nameEn: "Paediatric Nursing", nameAr: "تمريض الأطفال", types: ["nurses"] },
      { nameEn: "Neonatal Nursing", nameAr: "تمريض حديثي الولادة", types: ["nurses"] },
      { nameEn: "Maternity & Labour Nursing", nameAr: "تمريض الولادة والأمومة", types: ["nurses"] },
      { nameEn: "Oncology Nursing", nameAr: "تمريض الأورام", types: ["nurses"] },
      { nameEn: "Dialysis Nursing", nameAr: "تمريض الغسيل الكلوي", types: ["nurses"] },
      { nameEn: "Cardiac Nursing", nameAr: "تمريض القلب", types: ["nurses"] },
      { nameEn: "Psychiatric Nursing", nameAr: "التمريض النفسي", types: ["nurses"] },
      { nameEn: "Geriatric Nursing", nameAr: "تمريض كبار السن", types: ["nurses"] },
      { nameEn: "Home Health Nursing", nameAr: "التمريض المنزلي", types: ["nurses"] },
      { nameEn: "Infection Control Nursing", nameAr: "تمريض مكافحة العدوى", types: ["nurses"] },
      { nameEn: "Anaesthesia Nursing", nameAr: "تمريض التخدير", types: ["nurses"] },
      { nameEn: "Community Health Nursing", nameAr: "تمريض صحة المجتمع", types: ["nurses"] },
      { nameEn: "Wound Care Nursing", nameAr: "تمريض العناية بالجروح", types: ["nurses"] },
    ],
  },
  {
    type: "physiotherapy",
    base: 200,
    items: [
      { nameEn: "Musculoskeletal Physiotherapy", nameAr: "العلاج الطبيعي للعضلات والعظام", types: ["physiotherapy"] },
      { nameEn: "Neurological Physiotherapy", nameAr: "العلاج الطبيعي العصبي", types: ["physiotherapy"] },
      { nameEn: "Paediatric Physiotherapy", nameAr: "العلاج الطبيعي للأطفال", types: ["physiotherapy"] },
      { nameEn: "Cardiorespiratory Physiotherapy", nameAr: "العلاج الطبيعي للقلب والجهاز التنفسي", types: ["physiotherapy"] },
      { nameEn: "Sports Physiotherapy", nameAr: "العلاج الطبيعي للإصابات الرياضية", types: ["physiotherapy"] },
      { nameEn: "Geriatric Physiotherapy", nameAr: "العلاج الطبيعي لكبار السن", types: ["physiotherapy"] },
      { nameEn: "Women's Health Physiotherapy", nameAr: "العلاج الطبيعي لصحة المرأة", types: ["physiotherapy"] },
      { nameEn: "Orthopaedic Rehabilitation", nameAr: "تأهيل العظام", types: ["physiotherapy"] },
    ],
  },
  {
    type: "dentistry",
    base: 300,
    items: [
      { nameEn: "General Dentistry", nameAr: "طب الأسنان العام", types: ["dentistry"] },
      { nameEn: "Orthodontics", nameAr: "تقويم الأسنان", types: ["dentistry"] },
      { nameEn: "Endodontics", nameAr: "علاج جذور الأسنان", types: ["dentistry"] },
      { nameEn: "Periodontics", nameAr: "أمراض اللثة", types: ["dentistry"] },
      { nameEn: "Prosthodontics", nameAr: "التركيبات السنية", types: ["dentistry"] },
      { nameEn: "Oral & Maxillofacial Surgery", nameAr: "جراحة الفم والفكين", types: ["dentistry"] },
      { nameEn: "Paediatric Dentistry", nameAr: "طب أسنان الأطفال", types: ["dentistry"] },
      { nameEn: "Oral Pathology", nameAr: "علم أمراض الفم", types: ["dentistry"] },
      { nameEn: "Cosmetic Dentistry", nameAr: "تجميل الأسنان", types: ["dentistry"] },
      { nameEn: "Dental Implantology", nameAr: "زراعة الأسنان", types: ["dentistry"] },
    ],
  },
  {
    type: "laboratories",
    base: 400,
    items: [
      { nameEn: "Clinical Chemistry", nameAr: "الكيمياء السريرية", types: ["laboratories"] },
      { nameEn: "Laboratory Haematology", nameAr: "تحاليل أمراض الدم", types: ["laboratories"] },
      { nameEn: "Microbiology", nameAr: "الأحياء الدقيقة", types: ["laboratories"] },
      { nameEn: "Immunology & Serology", nameAr: "المناعة والأمصال", types: ["laboratories"] },
      { nameEn: "Histopathology", nameAr: "علم الأنسجة", types: ["laboratories"] },
      { nameEn: "Cytology", nameAr: "علم الخلايا", types: ["laboratories"] },
      { nameEn: "Molecular Diagnostics", nameAr: "التشخيص الجزيئي", types: ["laboratories"] },
      { nameEn: "Blood Bank", nameAr: "بنك الدم", types: ["laboratories"] },
      { nameEn: "Toxicology", nameAr: "علم السموم", types: ["laboratories"] },
      { nameEn: "Parasitology", nameAr: "علم الطفيليات", types: ["laboratories"] },
      { nameEn: "Phlebotomy", nameAr: "سحب العينات", types: ["laboratories"] },
    ],
  },
  {
    type: "radiology-technicians",
    base: 500,
    items: [
      { nameEn: "General Radiography (X-Ray)", nameAr: "الأشعة العامة (الأشعة السينية)", types: ["radiology-technicians"] },
      { nameEn: "Computed Tomography (CT)", nameAr: "الأشعة المقطعية", types: ["radiology-technicians"] },
      { nameEn: "Magnetic Resonance Imaging (MRI)", nameAr: "الرنين المغناطيسي", types: ["radiology-technicians"] },
      { nameEn: "Ultrasound (Sonography)", nameAr: "الموجات فوق الصوتية", types: ["radiology-technicians"] },
      { nameEn: "Mammography", nameAr: "تصوير الثدي بالأشعة", types: ["radiology-technicians"] },
      { nameEn: "Fluoroscopy & Interventional Radiography", nameAr: "الأشعة التنظيرية والتداخلية", types: ["radiology-technicians"] },
      { nameEn: "Nuclear Medicine Technology", nameAr: "تقنية الطب النووي", types: ["radiology-technicians"] },
      { nameEn: "Radiation Therapy", nameAr: "العلاج الإشعاعي", types: ["radiology-technicians"] },
      { nameEn: "Bone Densitometry (DEXA)", nameAr: "قياس كثافة العظام", types: ["radiology-technicians"] },
      { nameEn: "Cardiac Catheterisation Lab Technology", nameAr: "تقنية معمل القسطرة القلبية", types: ["radiology-technicians"] },
    ],
  },
  {
    // Hospital Pharmacy and Community Pharmacy are offered to both pharmacy types
    type: "pharmacy-technicians",
    base: 600,
    items: [
      { nameEn: "Sterile Compounding (IV Admixture)", nameAr: "التحضير المعقم للأدوية الوريدية", types: ["pharmacy-technicians"] },
      { nameEn: "Medication Dispensing", nameAr: "صرف الأدوية", types: ["pharmacy-technicians"] },
      { nameEn: "Pharmacy Inventory & Procurement", nameAr: "مخزون ومشتريات الصيدلية", types: ["pharmacy-technicians"] },
      { nameEn: "Outpatient Pharmacy", nameAr: "صيدلية العيادات الخارجية", types: ["pharmacy-technicians"] },
    ],
  },
  {
    type: "pharmacists",
    base: 700,
    items: [
      { nameEn: "Clinical Pharmacy", nameAr: "الصيدلة الإكلينيكية", types: ["pharmacists"] },
      { nameEn: "Hospital Pharmacy", nameAr: "صيدلية المستشفى", types: ["pharmacists", "pharmacy-technicians"] },
      { nameEn: "Community Pharmacy", nameAr: "الصيدلية المجتمعية", types: ["pharmacists", "pharmacy-technicians"] },
      { nameEn: "Industrial Pharmacy", nameAr: "الصيدلة الصناعية", types: ["pharmacists"] },
      { nameEn: "Oncology Pharmacy", nameAr: "صيدلة الأورام", types: ["pharmacists"] },
      { nameEn: "Critical Care Pharmacy", nameAr: "صيدلة العناية المركزة", types: ["pharmacists"] },
      { nameEn: "Paediatric Pharmacy", nameAr: "صيدلة الأطفال", types: ["pharmacists"] },
      { nameEn: "Pharmacovigilance & Drug Safety", nameAr: "اليقظة الدوائية وسلامة الدواء", types: ["pharmacists"] },
      { nameEn: "Regulatory Affairs", nameAr: "الشؤون التنظيمية", types: ["pharmacists"] },
      { nameEn: "Drug Information", nameAr: "معلومات الدواء", types: ["pharmacists"] },
      { nameEn: "Infectious Diseases Pharmacy", nameAr: "صيدلة الأمراض المعدية", types: ["pharmacists"] },
      { nameEn: "Ambulatory Care Pharmacy", nameAr: "صيدلة الرعاية الخارجية", types: ["pharmacists"] },
    ],
  },
];

export const specialtySeeds = groups.flatMap((g) =>
  g.items.map((item, index) => ({ slug: slugify(item.nameEn), sortOrder: g.base + index, ...item })),
);

// The specialties that existed before Healthcare Types owned specialties (see the migration): offered to Doctors
export const existingDoctorSpecialtySlugs = ["paediatrics-icu", "radiology", "internal-medicine", "surgery", "anaesthetics", "cardiology"];
