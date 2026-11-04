-- AlterTable
ALTER TABLE "DoctorProfile" ADD COLUMN     "nationalityIso" CHAR(2),
ADD COLUMN     "residenceIso" CHAR(2);

-- CreateTable
CREATE TABLE "WorldCountry" (
    "isoCode" CHAR(2) NOT NULL,
    "nameEn" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorldCountry_pkey" PRIMARY KEY ("isoCode")
);

-- CreateTable
CREATE TABLE "HealthcareSavedSearch" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "sort" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthcareSavedSearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthcareList" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthcareList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthcareListMember" (
    "id" UUID NOT NULL,
    "listId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "addedById" UUID NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthcareListMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HealthcareSavedSearch_ownerId_idx" ON "HealthcareSavedSearch"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthcareSavedSearch_ownerId_name_key" ON "HealthcareSavedSearch"("ownerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "HealthcareList_name_key" ON "HealthcareList"("name");

-- CreateIndex
CREATE INDEX "HealthcareListMember_doctorId_idx" ON "HealthcareListMember"("doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthcareListMember_listId_doctorId_key" ON "HealthcareListMember"("listId", "doctorId");

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_nationalityIso_fkey" FOREIGN KEY ("nationalityIso") REFERENCES "WorldCountry"("isoCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_residenceIso_fkey" FOREIGN KEY ("residenceIso") REFERENCES "WorldCountry"("isoCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthcareSavedSearch" ADD CONSTRAINT "HealthcareSavedSearch_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthcareList" ADD CONSTRAINT "HealthcareList_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthcareListMember" ADD CONSTRAINT "HealthcareListMember_listId_fkey" FOREIGN KEY ("listId") REFERENCES "HealthcareList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthcareListMember" ADD CONSTRAINT "HealthcareListMember_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthcareListMember" ADD CONSTRAINT "HealthcareListMember_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ISO 3166-1 countries for nationality and residence (not job destinations; idempotent)
INSERT INTO "WorldCountry" ("isoCode", "nameEn", "updatedAt") VALUES
  ('AF', 'Afghanistan', CURRENT_TIMESTAMP),
  ('AX', 'Åland Islands', CURRENT_TIMESTAMP),
  ('AL', 'Albania', CURRENT_TIMESTAMP),
  ('DZ', 'Algeria', CURRENT_TIMESTAMP),
  ('AS', 'American Samoa', CURRENT_TIMESTAMP),
  ('AD', 'Andorra', CURRENT_TIMESTAMP),
  ('AO', 'Angola', CURRENT_TIMESTAMP),
  ('AI', 'Anguilla', CURRENT_TIMESTAMP),
  ('AQ', 'Antarctica', CURRENT_TIMESTAMP),
  ('AG', 'Antigua & Barbuda', CURRENT_TIMESTAMP),
  ('AR', 'Argentina', CURRENT_TIMESTAMP),
  ('AM', 'Armenia', CURRENT_TIMESTAMP),
  ('AW', 'Aruba', CURRENT_TIMESTAMP),
  ('AU', 'Australia', CURRENT_TIMESTAMP),
  ('AT', 'Austria', CURRENT_TIMESTAMP),
  ('AZ', 'Azerbaijan', CURRENT_TIMESTAMP),
  ('BS', 'Bahamas', CURRENT_TIMESTAMP),
  ('BH', 'Bahrain', CURRENT_TIMESTAMP),
  ('BD', 'Bangladesh', CURRENT_TIMESTAMP),
  ('BB', 'Barbados', CURRENT_TIMESTAMP),
  ('BY', 'Belarus', CURRENT_TIMESTAMP),
  ('BE', 'Belgium', CURRENT_TIMESTAMP),
  ('BZ', 'Belize', CURRENT_TIMESTAMP),
  ('BJ', 'Benin', CURRENT_TIMESTAMP),
  ('BM', 'Bermuda', CURRENT_TIMESTAMP),
  ('BT', 'Bhutan', CURRENT_TIMESTAMP),
  ('BO', 'Bolivia', CURRENT_TIMESTAMP),
  ('BA', 'Bosnia & Herzegovina', CURRENT_TIMESTAMP),
  ('BW', 'Botswana', CURRENT_TIMESTAMP),
  ('BV', 'Bouvet Island', CURRENT_TIMESTAMP),
  ('BR', 'Brazil', CURRENT_TIMESTAMP),
  ('IO', 'British Indian Ocean Territory', CURRENT_TIMESTAMP),
  ('VG', 'British Virgin Islands', CURRENT_TIMESTAMP),
  ('BN', 'Brunei', CURRENT_TIMESTAMP),
  ('BG', 'Bulgaria', CURRENT_TIMESTAMP),
  ('BF', 'Burkina Faso', CURRENT_TIMESTAMP),
  ('BI', 'Burundi', CURRENT_TIMESTAMP),
  ('KH', 'Cambodia', CURRENT_TIMESTAMP),
  ('CM', 'Cameroon', CURRENT_TIMESTAMP),
  ('CA', 'Canada', CURRENT_TIMESTAMP),
  ('CV', 'Cape Verde', CURRENT_TIMESTAMP),
  ('BQ', 'Caribbean Netherlands', CURRENT_TIMESTAMP),
  ('KY', 'Cayman Islands', CURRENT_TIMESTAMP),
  ('CF', 'Central African Republic', CURRENT_TIMESTAMP),
  ('TD', 'Chad', CURRENT_TIMESTAMP),
  ('CL', 'Chile', CURRENT_TIMESTAMP),
  ('CN', 'China', CURRENT_TIMESTAMP),
  ('CX', 'Christmas Island', CURRENT_TIMESTAMP),
  ('CC', 'Cocos (Keeling) Islands', CURRENT_TIMESTAMP),
  ('CO', 'Colombia', CURRENT_TIMESTAMP),
  ('KM', 'Comoros', CURRENT_TIMESTAMP),
  ('CG', 'Congo - Brazzaville', CURRENT_TIMESTAMP),
  ('CD', 'Congo - Kinshasa', CURRENT_TIMESTAMP),
  ('CK', 'Cook Islands', CURRENT_TIMESTAMP),
  ('CR', 'Costa Rica', CURRENT_TIMESTAMP),
  ('CI', 'Côte d’Ivoire', CURRENT_TIMESTAMP),
  ('HR', 'Croatia', CURRENT_TIMESTAMP),
  ('CU', 'Cuba', CURRENT_TIMESTAMP),
  ('CW', 'Curaçao', CURRENT_TIMESTAMP),
  ('CY', 'Cyprus', CURRENT_TIMESTAMP),
  ('CZ', 'Czechia', CURRENT_TIMESTAMP),
  ('DK', 'Denmark', CURRENT_TIMESTAMP),
  ('DJ', 'Djibouti', CURRENT_TIMESTAMP),
  ('DM', 'Dominica', CURRENT_TIMESTAMP),
  ('DO', 'Dominican Republic', CURRENT_TIMESTAMP),
  ('EC', 'Ecuador', CURRENT_TIMESTAMP),
  ('EG', 'Egypt', CURRENT_TIMESTAMP),
  ('SV', 'El Salvador', CURRENT_TIMESTAMP),
  ('GQ', 'Equatorial Guinea', CURRENT_TIMESTAMP),
  ('ER', 'Eritrea', CURRENT_TIMESTAMP),
  ('EE', 'Estonia', CURRENT_TIMESTAMP),
  ('SZ', 'Eswatini', CURRENT_TIMESTAMP),
  ('ET', 'Ethiopia', CURRENT_TIMESTAMP),
  ('FK', 'Falkland Islands', CURRENT_TIMESTAMP),
  ('FO', 'Faroe Islands', CURRENT_TIMESTAMP),
  ('FJ', 'Fiji', CURRENT_TIMESTAMP),
  ('FI', 'Finland', CURRENT_TIMESTAMP),
  ('FR', 'France', CURRENT_TIMESTAMP),
  ('GF', 'French Guiana', CURRENT_TIMESTAMP),
  ('PF', 'French Polynesia', CURRENT_TIMESTAMP),
  ('TF', 'French Southern Territories', CURRENT_TIMESTAMP),
  ('GA', 'Gabon', CURRENT_TIMESTAMP),
  ('GM', 'Gambia', CURRENT_TIMESTAMP),
  ('GE', 'Georgia', CURRENT_TIMESTAMP),
  ('DE', 'Germany', CURRENT_TIMESTAMP),
  ('GH', 'Ghana', CURRENT_TIMESTAMP),
  ('GI', 'Gibraltar', CURRENT_TIMESTAMP),
  ('GR', 'Greece', CURRENT_TIMESTAMP),
  ('GL', 'Greenland', CURRENT_TIMESTAMP),
  ('GD', 'Grenada', CURRENT_TIMESTAMP),
  ('GP', 'Guadeloupe', CURRENT_TIMESTAMP),
  ('GU', 'Guam', CURRENT_TIMESTAMP),
  ('GT', 'Guatemala', CURRENT_TIMESTAMP),
  ('GG', 'Guernsey', CURRENT_TIMESTAMP),
  ('GN', 'Guinea', CURRENT_TIMESTAMP),
  ('GW', 'Guinea-Bissau', CURRENT_TIMESTAMP),
  ('GY', 'Guyana', CURRENT_TIMESTAMP),
  ('HT', 'Haiti', CURRENT_TIMESTAMP),
  ('HM', 'Heard & McDonald Islands', CURRENT_TIMESTAMP),
  ('HN', 'Honduras', CURRENT_TIMESTAMP),
  ('HK', 'Hong Kong SAR China', CURRENT_TIMESTAMP),
  ('HU', 'Hungary', CURRENT_TIMESTAMP),
  ('IS', 'Iceland', CURRENT_TIMESTAMP),
  ('IN', 'India', CURRENT_TIMESTAMP),
  ('ID', 'Indonesia', CURRENT_TIMESTAMP),
  ('IR', 'Iran', CURRENT_TIMESTAMP),
  ('IQ', 'Iraq', CURRENT_TIMESTAMP),
  ('IE', 'Ireland', CURRENT_TIMESTAMP),
  ('IM', 'Isle of Man', CURRENT_TIMESTAMP),
  ('IL', 'Israel', CURRENT_TIMESTAMP),
  ('IT', 'Italy', CURRENT_TIMESTAMP),
  ('JM', 'Jamaica', CURRENT_TIMESTAMP),
  ('JP', 'Japan', CURRENT_TIMESTAMP),
  ('JE', 'Jersey', CURRENT_TIMESTAMP),
  ('JO', 'Jordan', CURRENT_TIMESTAMP),
  ('KZ', 'Kazakhstan', CURRENT_TIMESTAMP),
  ('KE', 'Kenya', CURRENT_TIMESTAMP),
  ('KI', 'Kiribati', CURRENT_TIMESTAMP),
  ('KW', 'Kuwait', CURRENT_TIMESTAMP),
  ('KG', 'Kyrgyzstan', CURRENT_TIMESTAMP),
  ('LA', 'Laos', CURRENT_TIMESTAMP),
  ('LV', 'Latvia', CURRENT_TIMESTAMP),
  ('LB', 'Lebanon', CURRENT_TIMESTAMP),
  ('LS', 'Lesotho', CURRENT_TIMESTAMP),
  ('LR', 'Liberia', CURRENT_TIMESTAMP),
  ('LY', 'Libya', CURRENT_TIMESTAMP),
  ('LI', 'Liechtenstein', CURRENT_TIMESTAMP),
  ('LT', 'Lithuania', CURRENT_TIMESTAMP),
  ('LU', 'Luxembourg', CURRENT_TIMESTAMP),
  ('MO', 'Macao SAR China', CURRENT_TIMESTAMP),
  ('MG', 'Madagascar', CURRENT_TIMESTAMP),
  ('MW', 'Malawi', CURRENT_TIMESTAMP),
  ('MY', 'Malaysia', CURRENT_TIMESTAMP),
  ('MV', 'Maldives', CURRENT_TIMESTAMP),
  ('ML', 'Mali', CURRENT_TIMESTAMP),
  ('MT', 'Malta', CURRENT_TIMESTAMP),
  ('MH', 'Marshall Islands', CURRENT_TIMESTAMP),
  ('MQ', 'Martinique', CURRENT_TIMESTAMP),
  ('MR', 'Mauritania', CURRENT_TIMESTAMP),
  ('MU', 'Mauritius', CURRENT_TIMESTAMP),
  ('YT', 'Mayotte', CURRENT_TIMESTAMP),
  ('MX', 'Mexico', CURRENT_TIMESTAMP),
  ('FM', 'Micronesia', CURRENT_TIMESTAMP),
  ('MD', 'Moldova', CURRENT_TIMESTAMP),
  ('MC', 'Monaco', CURRENT_TIMESTAMP),
  ('MN', 'Mongolia', CURRENT_TIMESTAMP),
  ('ME', 'Montenegro', CURRENT_TIMESTAMP),
  ('MS', 'Montserrat', CURRENT_TIMESTAMP),
  ('MA', 'Morocco', CURRENT_TIMESTAMP),
  ('MZ', 'Mozambique', CURRENT_TIMESTAMP),
  ('MM', 'Myanmar (Burma)', CURRENT_TIMESTAMP),
  ('NA', 'Namibia', CURRENT_TIMESTAMP),
  ('NR', 'Nauru', CURRENT_TIMESTAMP),
  ('NP', 'Nepal', CURRENT_TIMESTAMP),
  ('NL', 'Netherlands', CURRENT_TIMESTAMP),
  ('NC', 'New Caledonia', CURRENT_TIMESTAMP),
  ('NZ', 'New Zealand', CURRENT_TIMESTAMP),
  ('NI', 'Nicaragua', CURRENT_TIMESTAMP),
  ('NE', 'Niger', CURRENT_TIMESTAMP),
  ('NG', 'Nigeria', CURRENT_TIMESTAMP),
  ('NU', 'Niue', CURRENT_TIMESTAMP),
  ('NF', 'Norfolk Island', CURRENT_TIMESTAMP),
  ('KP', 'North Korea', CURRENT_TIMESTAMP),
  ('MK', 'North Macedonia', CURRENT_TIMESTAMP),
  ('MP', 'Northern Mariana Islands', CURRENT_TIMESTAMP),
  ('NO', 'Norway', CURRENT_TIMESTAMP),
  ('OM', 'Oman', CURRENT_TIMESTAMP),
  ('PK', 'Pakistan', CURRENT_TIMESTAMP),
  ('PW', 'Palau', CURRENT_TIMESTAMP),
  ('PS', 'Palestinian Territories', CURRENT_TIMESTAMP),
  ('PA', 'Panama', CURRENT_TIMESTAMP),
  ('PG', 'Papua New Guinea', CURRENT_TIMESTAMP),
  ('PY', 'Paraguay', CURRENT_TIMESTAMP),
  ('PE', 'Peru', CURRENT_TIMESTAMP),
  ('PH', 'Philippines', CURRENT_TIMESTAMP),
  ('PN', 'Pitcairn Islands', CURRENT_TIMESTAMP),
  ('PL', 'Poland', CURRENT_TIMESTAMP),
  ('PT', 'Portugal', CURRENT_TIMESTAMP),
  ('PR', 'Puerto Rico', CURRENT_TIMESTAMP),
  ('QA', 'Qatar', CURRENT_TIMESTAMP),
  ('RE', 'Réunion', CURRENT_TIMESTAMP),
  ('RO', 'Romania', CURRENT_TIMESTAMP),
  ('RU', 'Russia', CURRENT_TIMESTAMP),
  ('RW', 'Rwanda', CURRENT_TIMESTAMP),
  ('WS', 'Samoa', CURRENT_TIMESTAMP),
  ('SM', 'San Marino', CURRENT_TIMESTAMP),
  ('ST', 'São Tomé & Príncipe', CURRENT_TIMESTAMP),
  ('SA', 'Saudi Arabia', CURRENT_TIMESTAMP),
  ('SN', 'Senegal', CURRENT_TIMESTAMP),
  ('RS', 'Serbia', CURRENT_TIMESTAMP),
  ('SC', 'Seychelles', CURRENT_TIMESTAMP),
  ('SL', 'Sierra Leone', CURRENT_TIMESTAMP),
  ('SG', 'Singapore', CURRENT_TIMESTAMP),
  ('SX', 'Sint Maarten', CURRENT_TIMESTAMP),
  ('SK', 'Slovakia', CURRENT_TIMESTAMP),
  ('SI', 'Slovenia', CURRENT_TIMESTAMP),
  ('SB', 'Solomon Islands', CURRENT_TIMESTAMP),
  ('SO', 'Somalia', CURRENT_TIMESTAMP),
  ('ZA', 'South Africa', CURRENT_TIMESTAMP),
  ('GS', 'South Georgia & South Sandwich Islands', CURRENT_TIMESTAMP),
  ('KR', 'South Korea', CURRENT_TIMESTAMP),
  ('SS', 'South Sudan', CURRENT_TIMESTAMP),
  ('ES', 'Spain', CURRENT_TIMESTAMP),
  ('LK', 'Sri Lanka', CURRENT_TIMESTAMP),
  ('BL', 'St. Barthélemy', CURRENT_TIMESTAMP),
  ('SH', 'St. Helena', CURRENT_TIMESTAMP),
  ('KN', 'St. Kitts & Nevis', CURRENT_TIMESTAMP),
  ('LC', 'St. Lucia', CURRENT_TIMESTAMP),
  ('MF', 'St. Martin', CURRENT_TIMESTAMP),
  ('PM', 'St. Pierre & Miquelon', CURRENT_TIMESTAMP),
  ('VC', 'St. Vincent & Grenadines', CURRENT_TIMESTAMP),
  ('SD', 'Sudan', CURRENT_TIMESTAMP),
  ('SR', 'Suriname', CURRENT_TIMESTAMP),
  ('SJ', 'Svalbard & Jan Mayen', CURRENT_TIMESTAMP),
  ('SE', 'Sweden', CURRENT_TIMESTAMP),
  ('CH', 'Switzerland', CURRENT_TIMESTAMP),
  ('SY', 'Syria', CURRENT_TIMESTAMP),
  ('TW', 'Taiwan', CURRENT_TIMESTAMP),
  ('TJ', 'Tajikistan', CURRENT_TIMESTAMP),
  ('TZ', 'Tanzania', CURRENT_TIMESTAMP),
  ('TH', 'Thailand', CURRENT_TIMESTAMP),
  ('TL', 'Timor-Leste', CURRENT_TIMESTAMP),
  ('TG', 'Togo', CURRENT_TIMESTAMP),
  ('TK', 'Tokelau', CURRENT_TIMESTAMP),
  ('TO', 'Tonga', CURRENT_TIMESTAMP),
  ('TT', 'Trinidad & Tobago', CURRENT_TIMESTAMP),
  ('TN', 'Tunisia', CURRENT_TIMESTAMP),
  ('TR', 'Türkiye', CURRENT_TIMESTAMP),
  ('TM', 'Turkmenistan', CURRENT_TIMESTAMP),
  ('TC', 'Turks & Caicos Islands', CURRENT_TIMESTAMP),
  ('TV', 'Tuvalu', CURRENT_TIMESTAMP),
  ('UM', 'U.S. Outlying Islands', CURRENT_TIMESTAMP),
  ('VI', 'U.S. Virgin Islands', CURRENT_TIMESTAMP),
  ('UG', 'Uganda', CURRENT_TIMESTAMP),
  ('UA', 'Ukraine', CURRENT_TIMESTAMP),
  ('AE', 'United Arab Emirates', CURRENT_TIMESTAMP),
  ('GB', 'United Kingdom', CURRENT_TIMESTAMP),
  ('US', 'United States', CURRENT_TIMESTAMP),
  ('UY', 'Uruguay', CURRENT_TIMESTAMP),
  ('UZ', 'Uzbekistan', CURRENT_TIMESTAMP),
  ('VU', 'Vanuatu', CURRENT_TIMESTAMP),
  ('VA', 'Vatican City', CURRENT_TIMESTAMP),
  ('VE', 'Venezuela', CURRENT_TIMESTAMP),
  ('VN', 'Vietnam', CURRENT_TIMESTAMP),
  ('WF', 'Wallis & Futuna', CURRENT_TIMESTAMP),
  ('EH', 'Western Sahara', CURRENT_TIMESTAMP),
  ('YE', 'Yemen', CURRENT_TIMESTAMP),
  ('ZM', 'Zambia', CURRENT_TIMESTAMP),
  ('ZW', 'Zimbabwe', CURRENT_TIMESTAMP)
ON CONFLICT ("isoCode") DO NOTHING;

-- Keep what professionals already saved: copy the existing destination-country nationality/residence into the full list
UPDATE "DoctorProfile" dp
SET "nationalityIso" = c."isoCode"
FROM "Country" c
WHERE dp."nationalityId" = c."id" AND dp."nationalityIso" IS NULL
  AND EXISTS (SELECT 1 FROM "WorldCountry" w WHERE w."isoCode" = c."isoCode");

UPDATE "DoctorProfile" dp
SET "residenceIso" = c."isoCode"
FROM "Country" c
WHERE dp."residenceCountryId" = c."id" AND dp."residenceIso" IS NULL
  AND EXISTS (SELECT 1 FROM "WorldCountry" w WHERE w."isoCode" = c."isoCode");
