// Guide content, key facts and cities for the five countries that had none (Bahrain, Qatar, UAE, Oman, Kuwait), written at the
// request of the client contact. Create-only seed: sections are added only to a country that has no English guide sections,
// cities only when missing, and facts only when still empty, so an Admin's edits are never overwritten.
// Figures are approximate and the text should be reviewed by the client before launch. Saudi Arabia is not touched:
// its guide text was supplied by the client.

type CountryContent = {
  slug: string;
  populationEn: string;
  populationAr: string;
  currencyEn: string;
  currencyAr: string;
  sections: { title: string; body: string }[];
  cities: { nameEn: string; nameAr: string }[];
};

export const countryContent: CountryContent[] = [
  {
    slug: "bahrain",
    populationEn: "Approx. 1.5 million",
    populationAr: "نحو 1.5 مليون نسمة",
    currencyEn: "Bahraini Dinar (BHD)",
    currencyAr: "الدينار البحريني",
    sections: [
      {
        title: "LOCATION",
        body: "The Kingdom of Bahrain is an archipelago of more than 30 islands in the Arabian Gulf, between the eastern coast of Saudi Arabia and the Qatar peninsula. The main island is linked to Saudi Arabia by the King Fahd Causeway and to Muharraq and other islands by causeways and bridges. The capital is Manama. Bahrain is the smallest country in the GCC by area, so hospitals, schools and shopping are rarely more than a short drive away.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "Bahrain has a long history of trade and pearl diving and a reputation for being welcoming to expatriates. Islam is the state religion and Arabic the official language, while English is widely used in business, healthcare and daily life. Many professionals from across the region and the world live and work in the Kingdom, which makes settling in straightforward.",
      },
      {
        title: "POPULATION",
        body: "Bahrain has a population of roughly 1.5 million people, around half of whom are non-Bahraini residents.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "Bahrain's economy has diversified beyond oil and gas into finance, manufacturing, aluminium and tourism, and Manama is a regional financial centre. Healthcare is delivered through Ministry of Health hospitals and health centres and a growing private sector. Summers are hot and humid and winters are mild. The working week runs Sunday to Thursday, with the weekend on Friday and Saturday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of Bahrain is the Bahraini Dinar (BHD), divided into 1,000 fils. It is pegged to the US Dollar at 0.376 BHD per 1 USD.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Healthcare professionals practising in Bahrain are licensed by the National Health Regulatory Authority (NHRA). Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Manama", nameAr: "المنامة" },
      { nameEn: "Muharraq", nameAr: "المحرق" },
      { nameEn: "Riffa", nameAr: "الرفاع" },
      { nameEn: "Isa Town", nameAr: "مدينة عيسى" },
      { nameEn: "Sitra", nameAr: "سترة" },
    ],
  },
  {
    slug: "qatar",
    populationEn: "Approx. 3 million",
    populationAr: "نحو 3 ملايين نسمة",
    currencyEn: "Qatari Riyal (QAR)",
    currencyAr: "الريال القطري",
    sections: [
      {
        title: "LOCATION",
        body: "The State of Qatar occupies a peninsula that projects north from the Arabian Peninsula into the Arabian Gulf. Its only land border is with Saudi Arabia to the south. The capital, Doha, lies on the east coast and is home to most of the population and to the country's main hospitals.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "Qatar combines traditional Arab and Islamic culture with a fast-modernising, international city life. Arabic is the official language and English is widely used in business and healthcare. Large expatriate communities from many countries live and work in Doha, and the city offers international schools, shopping and leisure facilities for families.",
      },
      {
        title: "POPULATION",
        body: "Qatar has a population of roughly 3 million people, the large majority of whom are expatriate residents.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "Qatar's economy is built on natural gas and the country has one of the highest incomes per person in the world. Healthcare is led by Hamad Medical Corporation and the Primary Health Care Corporation, alongside a growing private sector and academic and research partnerships. The climate is hot in summer and pleasant in winter. The working week runs Sunday to Thursday, with the weekend on Friday and Saturday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of Qatar is the Qatari Riyal (QAR), pegged to the US Dollar at 3.64 QAR = 1 USD.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Healthcare practitioners in Qatar are licensed by the Qatar Council for Healthcare Practitioners (QCHP) of the Ministry of Public Health. Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Doha", nameAr: "الدوحة" },
      { nameEn: "Al Wakrah", nameAr: "الوكرة" },
      { nameEn: "Al Khor", nameAr: "الخور" },
      { nameEn: "Al Rayyan", nameAr: "الريان" },
      { nameEn: "Umm Salal", nameAr: "أم صلال" },
    ],
  },
  {
    slug: "united-arab-emirates",
    populationEn: "Approx. 10 million",
    populationAr: "نحو 10 ملايين نسمة",
    currencyEn: "UAE Dirham (AED)",
    currencyAr: "الدرهم الإماراتي",
    sections: [
      {
        title: "LOCATION",
        body: "The United Arab Emirates is a federation of seven emirates (Abu Dhabi, Dubai, Sharjah, Ajman, Umm Al Quwain, Ras Al Khaimah and Fujairah) on the south-eastern coast of the Arabian Peninsula, bordering Saudi Arabia and Oman. Abu Dhabi is the capital and the largest emirate, and Dubai is the largest city.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "The UAE is one of the most multicultural countries in the region, with residents from a very wide range of nationalities. Arabic is the official language and English is used everywhere in business, healthcare and daily life. Cities offer a wide choice of international schools, housing, dining and leisure, and many expatriate professionals settle here with their families.",
      },
      {
        title: "POPULATION",
        body: "The UAE has a population of roughly 10 million people, the large majority of whom are expatriate residents.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "The UAE has a diversified economy that includes trade, tourism, aviation, finance and real estate alongside oil and gas. Healthcare is regulated by emirate and delivered by government providers and a large private sector, with well-known hospital groups in Abu Dhabi and Dubai. Summers are very hot and winters are mild. The federal working week runs Monday to Friday, with the weekend on Saturday and Sunday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of the UAE is the UAE Dirham (AED), pegged to the US Dollar at 3.6725 AED = 1 USD.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Healthcare professionals are licensed by the regulator of the emirate where they work: the Department of Health – Abu Dhabi (DoH), the Dubai Health Authority (DHA), or the Ministry of Health and Prevention (MOHAP) for the northern emirates. Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Sharjah", nameAr: "الشارقة" },
      { nameEn: "Ajman", nameAr: "عجمان" },
      { nameEn: "Al Ain", nameAr: "العين" },
      { nameEn: "Ras Al Khaimah", nameAr: "رأس الخيمة" },
      { nameEn: "Fujairah", nameAr: "الفجيرة" },
    ],
  },
  {
    slug: "oman",
    populationEn: "Approx. 5 million",
    populationAr: "نحو 5 ملايين نسمة",
    currencyEn: "Omani Rial (OMR)",
    currencyAr: "الريال العُماني",
    sections: [
      {
        title: "LOCATION",
        body: "The Sultanate of Oman lies on the south-eastern coast of the Arabian Peninsula, bordering the UAE, Saudi Arabia and Yemen, with a long coastline on the Arabian Sea and the Gulf of Oman. The capital is Muscat. The landscape ranges from coastal plains and mountains to desert.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "Oman is known for its hospitality, its traditions and its heritage of forts, souqs and old towns. Arabic is the official language and English is widely used in healthcare and business. The pace of life is relaxed, and many expatriate professionals value the combination of coastal living, mountains and open desert.",
      },
      {
        title: "POPULATION",
        body: "Oman has a population of roughly 5 million people, with a significant share of expatriate residents.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "Oman's economy relies on oil and gas and is growing in logistics, tourism and fisheries. Healthcare is delivered by Ministry of Health hospitals and health centres, university hospitals and a growing private sector. The climate is hot in summer and mild in winter, with a monsoon season in the south. The working week runs Sunday to Thursday, with the weekend on Friday and Saturday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of Oman is the Omani Rial (OMR), divided into 1,000 baisa. It is pegged to the US Dollar at 0.3845 OMR per 1 USD.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Healthcare professionals are registered and licensed through the Ministry of Health, and specialist qualifications are assessed with the Oman Medical Specialty Board (OMSB). Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Muscat", nameAr: "مسقط" },
      { nameEn: "Salalah", nameAr: "صلالة" },
      { nameEn: "Sohar", nameAr: "صحار" },
      { nameEn: "Nizwa", nameAr: "نزوى" },
      { nameEn: "Sur", nameAr: "صور" },
    ],
  },
  {
    slug: "kuwait",
    populationEn: "Approx. 4.8 million",
    populationAr: "نحو 4.8 مليون نسمة",
    currencyEn: "Kuwaiti Dinar (KWD)",
    currencyAr: "الدينار الكويتي",
    sections: [
      {
        title: "LOCATION",
        body: "The State of Kuwait lies at the north-western tip of the Arabian Gulf, bordering Iraq to the north and Saudi Arabia to the south. Kuwait City, the capital, sits on Kuwait Bay. The country includes nine islands, of which Failaka and Bubiyan are the best known.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "Kuwait has a long trading history and a lively cultural life, with traditional souqs, a busy dining scene and a strong family culture. Arabic is the official language and English is widely used in healthcare and business. A large expatriate workforce lives in Kuwait City and the surrounding districts.",
      },
      {
        title: "POPULATION",
        body: "Kuwait has a population of roughly 4.8 million people, the majority of whom are expatriate residents.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "Kuwait's economy is based on oil, supported by one of the largest sovereign wealth funds in the world. Healthcare is provided largely through Ministry of Health hospitals and clinics, with a growing private sector. Summers are very hot and winters are mild. The working week runs Sunday to Thursday, with the weekend on Friday and Saturday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of Kuwait is the Kuwaiti Dinar (KWD), divided into 1,000 fils. It is pegged to a basket of currencies and is one of the highest-valued currency units in the world.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Healthcare professionals working in Kuwait must be licensed by the Ministry of Health. Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Kuwait City", nameAr: "مدينة الكويت" },
      { nameEn: "Hawalli", nameAr: "حولي" },
      { nameEn: "Salmiya", nameAr: "السالمية" },
      { nameEn: "Al Ahmadi", nameAr: "الأحمدي" },
      { nameEn: "Farwaniya", nameAr: "الفروانية" },
    ],
  },
  {
    slug: "egypt",
    populationEn: "Approx. 110 million",
    populationAr: "نحو 110 ملايين نسمة",
    currencyEn: "Egyptian Pound (EGP)",
    currencyAr: "الجنيه المصري",
    sections: [
      {
        title: "LOCATION",
        body: "The Arab Republic of Egypt lies in the north-east corner of Africa, with the Sinai Peninsula forming a land bridge to Asia. It borders Libya to the west, Sudan to the south, and the Gaza Strip and Israel to the east, with coastlines on the Mediterranean Sea and the Red Sea. The Nile runs the length of the country, and most people live along the river and in the Nile Delta. The capital is Cairo.",
      },
      {
        title: "SOCIAL CLIMATE",
        body: "Egypt has one of the oldest and richest cultures in the world, and Arabic is the official language. English is widely used in medicine, education and business. Egyptian doctors, nurses, pharmacists and other healthcare professionals have a long tradition of working across the Arab world, and Cairo and Alexandria offer a wide range of schools, housing and leisure for families.",
      },
      {
        title: "POPULATION",
        body: "Egypt is the most populous country in the Arab world, with roughly 110 million people, concentrated along the Nile Valley and Delta.",
      },
      {
        title: "GENERAL INFORMATION",
        body: "Egypt has a large and diversified economy that includes agriculture, industry, tourism, the Suez Canal and natural gas. Healthcare is provided by the Ministry of Health and Population, university hospitals and a large private sector, and the country trains a very large number of healthcare graduates every year. The climate is hot and dry for most of the year, with mild winters. The working week runs Sunday to Thursday, with the weekend on Friday and Saturday.",
      },
      {
        title: "CURRENCY",
        body: "The currency of Egypt is the Egyptian Pound (EGP), divided into 100 piastres. The exchange rate is market-based and can change, so salaries are normally quoted in a stable currency.",
      },
      {
        title: "HEALTHCARE & LICENSING",
        body: "Egyptian healthcare professionals are registered with their professional syndicates (for example the Egyptian Medical Syndicate for doctors) and licensed through the Ministry of Health and Population. Requirements depend on profession and specialty and are confirmed with each candidate during the hiring process.",
      },
    ],
    cities: [
      { nameEn: "Cairo", nameAr: "القاهرة" },
      { nameEn: "Giza", nameAr: "الجيزة" },
      { nameEn: "Alexandria", nameAr: "الإسكندرية" },
      { nameEn: "Sharm El Sheikh", nameAr: "شرم الشيخ" },
      { nameEn: "Hurghada", nameAr: "الغردقة" },
    ],
  },
];
