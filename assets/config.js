/* FlexiMed demo configuration: backend, region packs, procedures, guideline checklists.
   The publishable key is designed to be public; row-level security in supabase/schema.sql
   decides what each visitor can read or write. Never put a secret key in this file. */
window.FM_CONFIG = {
  supabaseUrl: 'https://mblboktnbhlipmffoghw.supabase.co',
  supabaseKey: 'sb_publishable_1JFZ9v-Bwg8JA6bERInzDA_nRKDPcIM',
  facilitationRate: 0.20,      // FlexiMed facilitation share of treatment value
  partnerShare: 0.25,          // share of the facilitation fee paid to the referring partner (demo setting)
  appVersion: '1.0.0'
};

/* Region packs: the built-in defaults. Edits made in the admin console are stored in the
   region_packs table and override these when the device is online. Rates are indicative. */
window.FM_REGIONS = {
  gcc: {
    id: 'gcc', label: 'GCC', flag: '🇦🇪', home: 'Dubai', homeCountry: 'UAE',
    languages: ['ar', 'en'], defaultLang: 'ar',
    currency: 'AED', rate: 3.67,
    payments: ['Card', 'Apple Pay', 'Bank transfer'],
    destinations: ['India', 'Turkey', 'Georgia'],
    brand: { name: 'FlexiMed', tagline: 'Care without borders', partner: '', color: '#0B7A6E' },
    flightHours: { India: 3, Turkey: 4.5, UAE: 0.5, Georgia: 3.5 }
  },
  kenya: {
    id: 'kenya', label: 'Kenya', flag: '🇰🇪', home: 'Nairobi', homeCountry: 'Kenya',
    languages: ['en', 'sw'], defaultLang: 'en',
    currency: 'KES', rate: 129,
    payments: ['M-Pesa', 'Airtel Money', 'Card'],
    destinations: ['India', 'Turkey', 'UAE'],
    brand: { name: 'FlexiMed', tagline: 'Care without borders', partner: '', color: '#0B7A6E' },
    flightHours: { India: 6, Turkey: 6.5, UAE: 5, Georgia: 8 }
  },
  nigeria: {
    id: 'nigeria', label: 'Nigeria', flag: '🇳🇬', home: 'Lagos', homeCountry: 'Nigeria',
    languages: ['en', 'fr'], defaultLang: 'en',
    currency: 'NGN', rate: 1550,
    payments: ['Card', 'Bank transfer', 'USSD'],
    destinations: ['India', 'Turkey', 'UAE'],
    brand: { name: 'FlexiMed', tagline: 'Care without borders', partner: '', color: '#0B7A6E' },
    flightHours: { India: 10, Turkey: 7.5, UAE: 8, Georgia: 10 }
  },
  indonesia: {
    id: 'indonesia', label: 'Indonesia', flag: '🇮🇩', home: 'Jakarta', homeCountry: 'Indonesia',
    languages: ['id', 'en'], defaultLang: 'id',
    currency: 'IDR', rate: 16300,
    payments: ['GoPay', 'OVO', 'Bank transfer', 'Card'],
    destinations: ['India', 'UAE', 'Turkey'],
    brand: { name: 'FlexiMed', tagline: 'Care without borders', partner: '', color: '#0B7A6E' },
    flightHours: { India: 6, Turkey: 12, UAE: 8, Georgia: 12 }
  },
  global: {
    id: 'global', label: 'Global', flag: '🌍', home: '', homeCountry: '',
    languages: ['en', 'ar', 'fr', 'sw', 'id'], defaultLang: 'en',
    currency: 'USD', rate: 1,
    payments: ['Card', 'Bank transfer'],
    destinations: ['India', 'Turkey', 'UAE', 'Georgia'],
    brand: { name: 'FlexiMed', tagline: 'Care without borders', partner: '', color: '#0B7A6E' },
    flightHours: {}
  }
};

/* Procedures. Price ranges are indicative USD ranges used for the demo only; every real case
   gets the hospital's own quote. stay = typical total days in the destination country. */
window.FM_PROCEDURES = [
  { id: 'cabg',     g: 'cardiac',    icon: '❤️', stay: 14, price: { India: [5000, 7500], Turkey: [12000, 18000], UAE: [25000, 40000] } },
  { id: 'angio',    g: 'cardiac',    icon: '❤️', stay: 5,  price: { India: [3500, 5500], Turkey: [6000, 9000],   UAE: [12000, 18000] } },
  { id: 'valve',    g: 'cardiac',    icon: '❤️', stay: 14, price: { India: [6500, 9500], Turkey: [15000, 22000], UAE: [30000, 45000] } },
  { id: 'knee',     g: 'ortho',      icon: '🦴', stay: 14, price: { India: [4500, 6500], Turkey: [8000, 12000],  UAE: [15000, 22000] } },
  { id: 'hip',      g: 'ortho',      icon: '🦴', stay: 14, price: { India: [5500, 7500], Turkey: [9000, 13000],  UAE: [16000, 24000] } },
  { id: 'spine',    g: 'ortho',      icon: '🦴', stay: 12, price: { India: [6000, 9000], Turkey: [10000, 15000], UAE: [20000, 30000] } },
  { id: 'breastca', g: 'onco',       icon: '🎗️', stay: 12, price: { India: [4000, 7000], Turkey: [8000, 14000],  UAE: [15000, 25000] } },
  { id: 'brain',    g: 'neuro',      icon: '🧠', stay: 14, price: { India: [6000, 10000], Turkey: [15000, 25000], UAE: [25000, 40000] } },
  { id: 'kidneytx', g: 'transplant', icon: '🫘', stay: 30, price: { India: [13000, 18000], Turkey: [20000, 30000] } },
  { id: 'livertx',  g: 'transplant', icon: '🫀', stay: 35, price: { India: [30000, 42000], Turkey: [45000, 65000] } },
  { id: 'ivf',      g: 'fertility',  icon: '👶', stay: 18, price: { India: [2500, 4000], Turkey: [3500, 5500],  UAE: [6000, 9000] } },
  { id: 'cataract', g: 'eye',        icon: '👁️', stay: 4,  price: { India: [700, 1500],  Turkey: [1500, 2500],  UAE: [2500, 4000] } },
  { id: 'lasik',    g: 'eye',        icon: '👁️', stay: 3,  price: { India: [800, 1500],  Turkey: [1200, 2200],  UAE: [2000, 3500] } },
  { id: 'implant',  g: 'dental',     icon: '🦷', stay: 6,  price: { India: [600, 1000],  Turkey: [700, 1200],   UAE: [1500, 2500], Georgia: [600, 900] } },
  { id: 'sleeve',   g: 'bariatric',  icon: '⚖️', stay: 7,  price: { India: [5000, 7500], Turkey: [4500, 7000],  UAE: [10000, 16000] } },
  { id: 'rhino',    g: 'cosmetic',   icon: '✨', stay: 7,  price: { India: [2500, 4000], Turkey: [3000, 5000],  UAE: [6000, 9000] } },
  { id: 'ayurveda', g: 'wellness',   icon: '🌿', stay: 14, price: { India: [1200, 2500] } }
];

/* Guideline checklist used by the treatment-plan review. The system raises the flags;
   a doctor on the FlexiMed panel reviews every plan and makes the decision.
   Items are illustrative, adapted from widely published clinical guidance. */
window.FM_GUIDELINES = {
  cabg:     ['Coronary angiography report on file', 'Multi-vessel or left-main disease documented, or PCI considered and ruled out (heart team)', 'Echocardiogram (heart function) on file', 'Fitness for surgery: kidney function and diabetes control noted', 'Planned stay of at least 10 days before flying home'],
  angio:    ['Angiography or stress test showing significant narrowing', 'Symptoms persist despite medication, or acute coronary syndrome', 'Number of stents proposed matches the angiography findings', 'Blood-thinner plan and follow-up stated'],
  valve:    ['Echocardiogram grading the valve disease as severe', 'Surgical vs. catheter (TAVI) option considered for age and risk', 'Dental check done before valve surgery', 'Anticoagulation plan stated'],
  knee:     ['X-ray showing advanced arthritis', 'At least 3 months of non-surgical treatment tried (physiotherapy, weight, pain relief)', 'Pain and function limit daily life', 'Physiotherapy plan after surgery included', 'Safe-to-fly date after surgery stated (blood-clot risk)'],
  hip:      ['X-ray showing advanced arthritis or fracture', 'Non-surgical treatment tried where appropriate', 'Implant type stated in the plan', 'Physiotherapy and blood-clot prevention included'],
  spine:    ['MRI matches the symptoms', 'At least 6 weeks of non-surgical care tried, unless nerve damage is progressing', 'Fusion justified (instability or deformity), not only disc pain', 'Rehabilitation plan included'],
  breastca: ['Biopsy confirms cancer (pathology report)', 'Staging scans done', 'Plan reviewed by a tumour board (surgery, chemo, radiation sequence)', 'Follow-up treatment at home arranged'],
  brain:    ['MRI or CT with contrast on file', 'Neurosurgery and oncology opinion where a tumour is suspected', 'Rehabilitation and follow-up imaging plan'],
  kidneytx: ['Donor legally eligible under the destination country\'s transplant law', 'Donor and recipient compatibility tests on file', 'Ethics or authorisation committee approval stated', 'Lifelong anti-rejection medicine plan at home'],
  livertx:  ['Liver disease severity score (MELD) documented', 'Donor legally eligible and authorisation committee approval stated', 'Lifelong follow-up and medicine plan at home'],
  ivf:      ['Basic fertility tests for both partners on file', 'Number of embryos to transfer follows guidance (usually one or two)', 'Ovarian hyperstimulation risk assessed'],
  cataract: ['Eye examination confirms cataract affecting vision', 'Lens type and its cost stated', 'Follow-up eye check after 1 week arranged'],
  lasik:    ['Corneal thickness and topography measured', 'Prescription stable for at least 1 year', 'No contraindications (e.g. keratoconus)'],
  implant:  ['Dental X-ray or CT showing enough bone', 'Number of implants matches the treatment plan', 'Time between stages stated (some plans need two trips)'],
  sleeve:   ['BMI over 40, or over 35 with diabetes or other conditions', 'Previous supervised weight-loss attempts', 'Nutrition and vitamin follow-up plan', 'Psychological assessment where required'],
  rhino:    ['Realistic goals discussed in consultation', 'Breathing problems assessed', 'Recovery time before flying stated'],
  ayurveda: ['Programme suits the patient\'s medical conditions', 'Prescribed medicines continued unless the patient\'s doctor agrees otherwise', 'Qualified Ayurvedic physician supervises']
};
