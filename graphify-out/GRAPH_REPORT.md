# Graph Report - apps  (2026-11-04)

## Corpus Check
- 205 files · ~216,178 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 15 file(s) not represented in the graph (top: .css 10, .example 3, .toml 1)

## Summary
- 1469 nodes · 3855 edges · 49 communities (48 shown, 1 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 32 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `822be498`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ContentPage.tsx
- HireRequestDetailPage.tsx
- HealthcareDatabasePage.tsx
- api.ts
- ref_react
- app.ts
- App.tsx
- candidates.ts
- types.ts
- home-content.ts
- HcDialog
- express
- admin-content.ts
- auth.ts
- SiteFooter.tsx
- plans/page.tsx
- test-candidate-pipeline.ts
- api/package.json
- public-content.ts
- admin-healthcare.ts
- admin-plans.ts
- layout.tsx
- seed-reference.ts
- dashboard/package.json
- files.ts
- JobCandidatesTab.tsx
- web/package.json
- countries/page.tsx
- next
- ReviewQueuePage.tsx
- admin-settings.ts
- DoctorRegistrationWizard.tsx
- seed-demo.ts
- countries/[slug]/page.tsx
- admin-applications.ts
- compilerOptions
- compilerOptions
- DeletionRequestPages.tsx
- scripts
- api_src_generated_prisma_client
- DoctorProfileEditModal.tsx
- SiteHeader.tsx
- SpecialtiesPage.tsx
- compilerOptions
- [id]/page.tsx
- candidate-suggestions.ts
- healthcare-specialties.ts
- tsconfig.build.json
- AGENTS.md

## God Nodes (most connected - your core abstractions)
1. `useRouter()` - 62 edges
2. `request()` - 59 edges
3. `SiteHeader()` - 52 edges
4. `prisma` - 47 edges
5. `next` - 44 edges
6. `express` - 39 edges
7. `DashboardContent()` - 39 edges
8. `SiteFooter()` - 38 edges
9. `iconsax-react` - 30 edges
10. `HcDialog()` - 27 edges

## Surprising Connections (you probably didn't know these)
- `main()` --calls--> `hashPassword()`  [EXTRACTED]
  apps/api/prisma/seed-demo.ts → apps/api/src/lib/security.ts
- `main()` --calls--> `hashPassword()`  [EXTRACTED]
  apps/api/prisma/seed.ts → apps/api/src/lib/security.ts
- `runSearch()` --calls--> `recordAdminIdentityRead()`  [EXTRACTED]
  apps/api/src/routes/admin-healthcare.ts → apps/api/src/lib/admin-audit.ts
- `server` --calls--> `bootstrapPlatformAdmin()`  [EXTRACTED]
  apps/api/src/server.ts → apps/api/src/lib/bootstrap-admin.ts
- `planRow()` --calls--> `parseFeatures()`  [EXTRACTED]
  apps/api/src/routes/admin-plans.ts → apps/api/src/lib/plans.ts

## Import Cycles
- None detected.

## Communities (49 total, 1 thin omitted)

### Community 0 - "ContentPage.tsx"
Cohesion: 0.05
Nodes (98): addGuideSection(), createCountry(), createFaq(), createListItem(), getContentBlocks(), getContentLists(), getCountryContent(), getFaqs() (+90 more)

### Community 1 - "HireRequestDetailPage.tsx"
Cohesion: 0.07
Nodes (64): approveIdentityRelease(), completePlacementForItem(), getAdminHireRequestDetail(), getAdminHireRequests(), getAdminOverview(), getContactSubmission(), getContactSubmissions(), getConversation() (+56 more)

### Community 2 - "HealthcareDatabasePage.tsx"
Cohesion: 0.08
Nodes (60): addToHcList(), createHcList(), createHcSavedSearch(), deleteHcList(), deleteHcSavedSearch(), getHcList(), getHcLists(), getHcOptions() (+52 more)

### Community 3 - "api.ts"
Cohesion: 0.08
Nodes (49): approveAccount(), approveDoctorChangeRequest(), approveFacilityChangeRequest(), approveJobSubmission(), closeJob(), contentImageUrl(), FacilityChangeFilters, getAccountDetail() (+41 more)

### Community 4 - "ref_react"
Cohesion: 0.10
Nodes (35): iconsax-react, DISPLAY_STATUS, DisplayStatus, DoctorDashboardData, DoctorDashboardPage(), dynamic, EditJobPage(), JobData (+27 more)

### Community 5 - "app.ts"
Cohesion: 0.07
Nodes (26): runVerification(), createApp(), env, prisma, findWorldCountry(), worldCountryOptions(), adminAccountsRouter, adminDoctorChangesRouter (+18 more)

### Community 6 - "App.tsx"
Cohesion: 0.08
Nodes (39): completePlacement(), getAdminApplicationDetail(), getBadgeCounts(), getCurrentAdmin(), getDoctorChangeRequests(), getFacilityChangeRequests(), loginAdmin(), logoutAdmin() (+31 more)

### Community 7 - "candidates.ts"
Cohesion: 0.07
Nodes (33): CANDIDATE_CODE_RE, CANDIDATE_TRANSITIONS, canTransition(), closeJobAndSweep(), DoctorFacingStatus, doctorFacingStatus(), FACILITY_VISIBLE, facilityCandidateView() (+25 more)

### Community 8 - "types.ts"
Cohesion: 0.06
Nodes (42): getAuditLogs(), getFacilityListings(), AuditPage(), DirectoryPage(), Empty(), fmt(), Header(), humanize() (+34 more)

### Community 9 - "home-content.ts"
Cohesion: 0.11
Nodes (39): dynamic, HomePage(), BannerDeco(), CvBanner(), formatSalary(), Hero(), JobCard(), LatestJobs() (+31 more)

### Community 10 - "HcDialog"
Cohesion: 0.10
Nodes (39): activateSubscription(), assignPlan(), cancelSubscription(), createPlan(), getPlans(), getSubscriptions(), rejectSubscription(), updatePlan() (+31 more)

### Community 11 - "express"
Cohesion: 0.07
Nodes (21): recordAdminContentChange(), recordAdminIdentityRead(), requirePlatformAdmin(), ACTIONS, adminDeletionRequestsRouter, Conflict, FROM, STATUSES (+13 more)

### Community 12 - "admin-content.ts"
Cohesion: 0.06
Nodes (30): CONTENT_IMAGE_MAX_BYTES, imageDimensions(), publicImageUrl(), SIGNATURES, verifiedImageType(), adminContentRouter, BLOCK_SPECS, COUNTRY_SPECS (+22 more)

### Community 13 - "auth.ts"
Cohesion: 0.08
Nodes (33): claimUploadedFile(), cleanText(), DATAFLOW_STATUSES, DataflowStatusInput, FileClaimTx, MAX_CERTIFICATES, MAX_DATAFLOW_DOCUMENTS, MAX_LIST_ENTRIES (+25 more)

### Community 14 - "SiteFooter.tsx"
Cohesion: 0.10
Nodes (27): AboutPage(), fallbackMetadata, ArrowRightIcon(), dynamic, JoinStartNowPage(), metadata, DoctorLoginPage(), dynamic (+19 more)

### Community 15 - "plans/page.tsx"
Cohesion: 0.11
Nodes (30): dynamic, FAQ, metadata, PlansPage(), STEPS, Tick(), dynamic, FacilityRegisterPage() (+22 more)

### Community 16 - "test-candidate-pipeline.ts"
Cohesion: 0.15
Nodes (35): bootstrapPlatformAdmin(), PLACEHOLDER_PASSWORDS, resolveAdminCredentials(), generateSessionToken(), hashPassword(), hashSessionToken(), server, api() (+27 more)

### Community 17 - "api/package.json"
Cohesion: 0.08
Nodes (32): dependencies, argon2@^0.45.1, cookie-parser@^1.4.7, cors@^2.8.6, dotenv@^17.2.0, express@^5.3.0, @prisma/adapter-pg@^7.10.1, @prisma/client@^7.10.1 (+24 more)

### Community 18 - "public-content.ts"
Cohesion: 0.08
Nodes (29): ContactPage(), fallbackMetadata, fallbackMetadata, FaqsPage(), ContactForm(), FaqAccordion(), AboutContent, ApproachData (+21 more)

### Community 19 - "admin-healthcare.ts"
Cohesion: 0.09
Nodes (22): adminHealthcareRouter, adminOf(), asBool(), asList(), asText(), asYears(), buildOrderBy(), buildWhere() (+14 more)

### Community 20 - "admin-plans.ts"
Cohesion: 0.11
Nodes (26): checkCanPostJob(), countOpenJobs(), getActiveSubscription(), OPEN_JOB_STATUSES, parseFeatures(), PlanCheck, PlanFeature, planJson() (+18 more)

### Community 21 - "layout.tsx"
Cohesion: 0.11
Nodes (24): alexandria, carlito, generateMetadata(), RootLayout(), fine(), formatCount(), hasLocalClass(), MotionLayer() (+16 more)

### Community 22 - "seed-reference.ts"
Cohesion: 0.17
Nodes (24): prisma, created, aboutBlocks, cities, contactBlocks, contactSubjects, countries, countriesBlocks (+16 more)

### Community 23 - "dashboard/package.json"
Cohesion: 0.10
Nodes (25): dependencies, react@^19.3.1, react-dom@^19.3.1, devDependencies, @types/react@^19.3.0, @types/react-dom@^19.3.0, typescript@^5.9.3, vite@^8.3.5 (+17 more)

### Community 24 - "files.ts"
Cohesion: 0.11
Nodes (16): corsOrigins, findGitRoot(), isInside(), port, privateStoragePath(), uploadRateLimiter, ensureStorageDirExists(), getPrivateFile() (+8 more)

### Community 25 - "JobCandidatesTab.tsx"
Cohesion: 0.15
Nodes (23): forwardCandidates(), getAdminApplications(), getCandidateSuggestions(), getJobCandidates(), recommendCandidates(), rejectCandidate(), CANDIDATE_STATUS_BADGE, CANDIDATE_STATUS_LABEL (+15 more)

### Community 26 - "web/package.json"
Cohesion: 0.10
Nodes (24): dependencies, iconsax-react@^0.0.8, next@^16.4.3, react@^19.3.1, react-dom@^19.3.1, devDependencies, @types/node@^22.20.5, @types/react@^19.3.0 (+16 more)

### Community 27 - "countries/page.tsx"
Cohesion: 0.11
Nodes (21): generateMetadata(), generateMetadata(), CountriesPage(), CountryCard(), fallbackMetadata, generateMetadata(), generateMetadata(), fallbackMetadata (+13 more)

### Community 28 - "next"
Cohesion: 0.13
Nodes (17): next, nextConfig, AvailableJobsPage(), dynamic, fallbackMetadata, PageProps, Chevron(), Cross() (+9 more)

### Community 29 - "ReviewQueuePage.tsx"
Cohesion: 0.17
Nodes (15): getReviewAccounts(), FilterBar(), FilterBarProps, QueueScope, KpiStatsBar(), KpiStatsBarProps, ReviewQueueTable(), ReviewQueueTableProps (+7 more)

### Community 30 - "admin-settings.ts"
Cohesion: 0.16
Nodes (16): adminSettingsRouter, asObject(), BUILT_IN_BRAND, BUILT_IN_SEO, contactFromFooter(), General, httpsUrl(), imageRef() (+8 more)

### Community 31 - "DoctorRegistrationWizard.tsx"
Cohesion: 0.13
Nodes (18): CertificateEntry, DOC_TYPES, DoctorRegistrationWizard(), EducationEntry, Errors, ExperienceEntry, Field(), FIELD_STEP (+10 more)

### Community 32 - "seed-demo.ts"
Cohesion: 0.18
Nodes (15): created, DEMO_ACCOUNT_PASSWORD, DEMO_JOB_PREFIX, DEMO_MARK, demoDoctors, demoFacility, demoJobs, ensureDemoUser() (+7 more)

### Community 33 - "countries/[slug]/page.tsx"
Cohesion: 0.25
Nodes (11): CountryDetailsPage(), generateMetadata(), Props, Attribution(), CountryGallery(), Lightbox(), tileClass(), CountryHeroSlideshow() (+3 more)

### Community 34 - "admin-applications.ts"
Cohesion: 0.21
Nodes (10): syncCandidateFromItem(), completePlacementForItem(), FINAL_ITEM_STATUSES, PLACEMENT_NOT_READY_MESSAGE, PlacementConflict, PlacementResult, placementSuccessMessage(), adminApplicationsRouter (+2 more)

### Community 35 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, allowJs, incremental, jsx, lib, module, moduleResolution, noEmit (+6 more)

### Community 36 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, declaration, incremental, isolatedModules, module, moduleResolution, outDir, removeComments (+5 more)

### Community 37 - "DeletionRequestPages.tsx"
Cohesion: 0.24
Nodes (13): decideDeletionRequest(), getDeletionRequest(), getDeletionRequests(), ACTION_LABEL, DeletionRequestDetailPage(), DeletionRequestsPage(), fmt(), humanize() (+5 more)

### Community 38 - "scripts"
Cohesion: 0.17
Nodes (12): scripts, build, dev, postinstall, prisma:generate, prisma:migrate, prisma:migrate:deploy, prisma:studio (+4 more)

### Community 39 - "api_src_generated_prisma_client"
Cohesion: 0.23
Nodes (8): CountryContent, countryContent, GalleryItem, seedCountryContent(), seedCountryGallery(), main(), main(), tally()

### Community 40 - "DoctorProfileEditModal.tsx"
Cohesion: 0.17
Nodes (9): root, CountryOption, EducationEntry, ExperienceEntry, LanguageEntry, LicenseEntry, Props, SpecialtyOption (+1 more)

### Community 41 - "SiteHeader.tsx"
Cohesion: 0.21
Nodes (10): generateMetadata(), HospitalDetailsPage(), Props, AuthUser, CountriesNav(), DirectoryCountry, MaybeLink(), useDirectoryCountries() (+2 more)

### Community 42 - "SpecialtiesPage.tsx"
Cohesion: 0.29
Nodes (10): createSpecialty(), getSpecialties(), updateSpecialty(), Dialog, SpecialtiesPage(), SpecialtyForm(), Status, usageText() (+2 more)

### Community 43 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, jsx, lib, module, moduleResolution, noEmit, types, extends (+2 more)

### Community 44 - "[id]/page.tsx"
Cohesion: 0.39
Nodes (7): CheckMark(), dynamic, formatSalary(), generateMetadata(), JobDetailsPage(), getJobDetailsContent(), PublicJobItem

### Community 45 - "candidate-suggestions.ts"
Cohesion: 0.33
Nodes (6): getCandidateSuggestions(), notFound(), Suggestion, SuggestionMatch, SuggestionPage, SUGGESTIONS_PAGE_SIZE

### Community 46 - "healthcare-specialties.ts"
Cohesion: 0.40
Nodes (5): existingDoctorSpecialtySlugs, groups, slugify(), SpecialtySeed, specialtySeeds

### Community 47 - "tsconfig.build.json"
Cohesion: 0.33
Nodes (5): compilerOptions, incremental, exclude, extends, ./tsconfig.json

## Knowledge Gaps
- **4 isolated node(s):** `./tsconfig.json`, `../../tsconfig.base.json`, `../../tsconfig.base.json`, `../../tsconfig.base.json`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 457 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `next` to `countries/[slug]/page.tsx`, `ref_react`, `SiteHeader.tsx`, `home-content.ts`, `[id]/page.tsx`, `SiteFooter.tsx`, `plans/page.tsx`, `public-content.ts`, `layout.tsx`, `web/package.json`, `countries/page.tsx`, `DoctorRegistrationWizard.tsx`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **What connects `./tsconfig.json`, `../../tsconfig.base.json`, `../../tsconfig.base.json` to the rest of the system?**
  _4 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ContentPage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.052922139729678276 - nodes in this community are weakly interconnected._
- **Why does `prisma` connect `app.ts` to `admin-applications.ts`, `candidates.ts`, `express`, `admin-content.ts`, `candidate-suggestions.ts`, `auth.ts`, `test-candidate-pipeline.ts`, `admin-healthcare.ts`, `admin-plans.ts`, `files.ts`, `admin-settings.ts`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `HireRequestDetailPage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06621004566210045 - nodes in this community are weakly interconnected._
- **Why does `express` connect `express` to `admin-applications.ts`, `app.ts`, `candidates.ts`, `admin-content.ts`, `auth.ts`, `api/package.json`, `admin-healthcare.ts`, `admin-plans.ts`, `files.ts`, `admin-settings.ts`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `HealthcareDatabasePage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07505827505827506 - nodes in this community are weakly interconnected._