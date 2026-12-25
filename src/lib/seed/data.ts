// Demo tenants as data, from docs/DEMO_DATA.md sections 2 to 4. generate.ts turns these into rows.
// Everything here is fictional: 555-01XX phone numbers and example.com addresses.

import type { Address } from "@/lib/db/schema";
import type { Plan } from "@/lib/db/values";

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // ISO, Monday = 1
export type Range = [start: string, end: string]; // local HH:mm

export type StaffDef = {
  key: string;
  displayName: string;
  credentials: string | null;
  bio: string;
  initials: string;
  hours: Partial<Record<Weekday, Range>>;
  /** The weekly break, on the listed days (each inside that day's hours). */
  breakRange: Range | null;
  breakDays: Weekday[];
};

export type ServiceDef = {
  key: string;
  category: string;
  name: string;
  description: string;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  priceCents: number;
  depositCents: number;
  staff: string[];
  /** Popularity weight in percent (DEMO_DATA.md section 4). */
  weight: number;
  /** Stonecrop only: starts a plan of follow-ups for a new client. */
  startsPlan?: boolean;
  /** Stonecrop only: a visit that continues a plan. */
  followUp?: boolean;
};

export type TimeOffRule =
  | { staff: string; kind: "future-week-tuesday-week"; week: number; reason: string | null }
  | { staff: string; kind: "next-saturday-from"; from: string; reason: string | null }
  | {
      staff: string;
      kind: "past-weekday";
      weekday: Weekday;
      weeksAgo: number;
      until?: string;
      reason: string | null;
    }
  | { staff: string; kind: "future-weekday-every-other"; weekday: Weekday; reason: string | null }
  | {
      staff: string;
      kind: "future-week-weekday";
      weekday: Weekday;
      week: number;
      reason: string | null;
    };

export type TenantDef = {
  key: string;
  slug: string;
  name: string;
  timezone: string;
  phone: string;
  email: string;
  address: Address;
  intro: string;
  accentHex: string;
  /** A picture in public/images, or none. */
  coverUrl?: string;
  plan: Plan;
  cancellationWindowHours: number;
  minNoticeMinutes: number;
  horizonDays: number;
  staff: StaffDef[];
  services: ServiceDef[];
  clients: number;
  areaCode: "512" | "503";
  /** Share of bookings from clients seen before. */
  returningShare: number;
  fill: {
    /** Fill rate of working time in the past 10 weeks. */
    past: number;
    /** Future weeks 1 to 4. */
    future: [number, number, number, number];
    saturdayBoost: number;
    mondayMorningBoost: number;
  };
  /** Past bookings' status mix (shares of all past bookings). */
  past: { noShow: number; canceled: number; canceledInPolicy: number };
  futureCanceled: number;
  timeOff: TimeOffRule[];
  noteSamples: string[];
};

const TUE_FRI: Weekday[] = [2, 3, 4, 5];

export const JUNIPER: TenantDef = {
  key: "juniper-row",
  slug: "juniper-row",
  name: "Juniper Row Salon",
  timezone: "America/Chicago",
  phone: "+15125550147",
  email: "hello@juniper-row.example.com",
  address: {
    line1: "2213 Pennant Street",
    city: "Austin",
    region: "TX",
    postal: "78702",
    country: "US",
  },
  intro:
    "We're a small salon on Pennant Street. Book the service you want and the person you want, or let us pick whoever's free.",
  accentHex: "#b43b28",
  coverUrl: "/images/juniper-row-cover.jpg",
  plan: "studio",
  cancellationWindowHours: 24,
  minNoticeMinutes: 120,
  horizonDays: 60,
  staff: [
    {
      key: "dana",
      displayName: "Dana",
      credentials: null,
      bio: "Owner, senior stylist.",
      initials: "D",
      hours: {
        2: ["10:00", "17:00"],
        3: ["10:00", "17:00"],
        4: ["10:00", "17:00"],
        5: ["10:00", "17:00"],
        6: ["09:00", "15:00"],
      },
      breakRange: ["13:00", "13:45"],
      breakDays: TUE_FRI,
    },
    {
      key: "marisol",
      displayName: "Marisol",
      credentials: null,
      bio: "Color specialist.",
      initials: "M",
      hours: {
        2: ["10:00", "19:00"],
        3: ["10:00", "19:00"],
        4: ["10:00", "19:00"],
        5: ["10:00", "19:00"],
        6: ["09:00", "17:00"],
      },
      breakRange: ["13:30", "14:15"],
      breakDays: [2, 3, 4, 5, 6],
    },
    {
      key: "teo",
      displayName: "Teo",
      credentials: null,
      bio: "Stylist.",
      initials: "T",
      hours: {
        3: ["11:00", "19:00"],
        4: ["11:00", "19:00"],
        5: ["11:00", "19:00"],
        6: ["09:00", "17:00"],
      },
      breakRange: ["14:00", "14:30"],
      breakDays: [3, 4, 5, 6],
    },
    {
      key: "priya",
      displayName: "Priya",
      credentials: null,
      bio: "Stylist, curly hair.",
      initials: "P",
      hours: {
        2: ["10:00", "18:00"],
        4: ["10:00", "18:00"],
        5: ["10:00", "18:00"],
        6: ["09:00", "17:00"],
      },
      breakRange: ["13:00", "13:45"],
      breakDays: [2, 4, 5, 6],
    },
    {
      key: "jules",
      displayName: "Jules",
      credentials: null,
      bio: "Esthetician.",
      initials: "J",
      hours: {
        2: ["10:00", "16:00"],
        3: ["10:00", "16:00"],
        4: ["10:00", "16:00"],
        5: ["10:00", "16:00"],
        6: ["10:00", "16:00"],
      },
      breakRange: ["12:30", "13:00"],
      breakDays: [2, 3, 4, 5, 6],
    },
  ],
  services: [
    {
      key: "womens-cut",
      category: "Cut and style",
      name: "Women's cut and style",
      description: "",
      durationMin: 60,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 8500,
      depositCents: 0,
      staff: ["dana", "teo", "priya"],
      weight: 26,
    },
    {
      key: "mens-cut",
      category: "Cut and style",
      name: "Men's cut",
      description: "",
      durationMin: 30,
      bufferBeforeMin: 0,
      bufferAfterMin: 5,
      priceCents: 4500,
      depositCents: 0,
      staff: ["teo", "dana"],
      weight: 18,
    },
    {
      key: "curly-cut",
      category: "Cut and style",
      name: "Curly cut",
      description: "Dry cut, shaped curl by curl.",
      durationMin: 75,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 11000,
      depositCents: 0,
      staff: ["priya"],
      weight: 5,
    },
    {
      key: "blowout",
      category: "Cut and style",
      name: "Blowout",
      description: "",
      durationMin: 45,
      bufferBeforeMin: 0,
      bufferAfterMin: 5,
      priceCents: 5000,
      depositCents: 0,
      staff: ["marisol", "teo", "priya"],
      weight: 9,
    },
    {
      key: "single-color",
      category: "Color",
      name: "Single-process color",
      description: "",
      durationMin: 90,
      bufferBeforeMin: 0,
      bufferAfterMin: 15,
      priceCents: 12000,
      depositCents: 3000,
      staff: ["dana", "marisol"],
      weight: 14,
    },
    {
      key: "gloss",
      category: "Color",
      name: "Gloss and toner",
      description: "",
      durationMin: 45,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 5500,
      depositCents: 0,
      staff: ["dana", "marisol", "priya"],
      weight: 10,
    },
    {
      key: "highlights",
      category: "Color",
      name: "Partial highlights",
      description: "",
      durationMin: 120,
      bufferBeforeMin: 0,
      bufferAfterMin: 15,
      priceCents: 16500,
      depositCents: 4000,
      staff: ["dana", "marisol"],
      weight: 6,
    },
    {
      key: "balayage",
      category: "Color",
      name: "Balayage",
      description: "",
      durationMin: 180,
      bufferBeforeMin: 10,
      bufferAfterMin: 15,
      priceCents: 24500,
      depositCents: 6000,
      staff: ["marisol", "dana"],
      weight: 6,
    },
    {
      key: "facial",
      category: "Skin and brows",
      name: "Express facial",
      description: "",
      durationMin: 50,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 7500,
      depositCents: 0,
      staff: ["jules"],
      weight: 4,
    },
    {
      key: "brows",
      category: "Skin and brows",
      name: "Brow shaping",
      description: "",
      durationMin: 20,
      bufferBeforeMin: 0,
      bufferAfterMin: 5,
      priceCents: 2800,
      depositCents: 0,
      staff: ["jules"],
      weight: 2,
    },
  ],
  clients: 420,
  areaCode: "512",
  returningShare: 0.6,
  // DEMO_DATA.md "Rules for generating bookings": chosen so the volumes table holds.
  fill: { past: 0.77, future: [0.65, 0.45, 0.25, 0.1], saturdayBoost: 0.15, mondayMorningBoost: 0 },
  past: { noShow: 0.04, canceled: 0.09, canceledInPolicy: 2 / 3 },
  futureCanceled: 0.03,
  timeOff: [
    { staff: "marisol", kind: "future-week-tuesday-week", week: 3, reason: "Vacation" },
    { staff: "teo", kind: "next-saturday-from", from: "13:00", reason: null },
    { staff: "jules", kind: "past-weekday", weekday: 5, weeksAgo: 3, reason: null },
    { staff: "dana", kind: "past-weekday", weekday: 3, weeksAgo: 2, until: "13:00", reason: null },
  ],
  noteSamples: [
    "Growing out my bangs, would like to keep some length.",
    "Running a few minutes late from work, sorry in advance.",
    "First time trying a gloss.",
    "Same as last time, please.",
  ],
};

export const STONECROP: TenantDef = {
  key: "stonecrop",
  slug: "stonecrop",
  name: "Stonecrop Physical Therapy",
  timezone: "America/Los_Angeles",
  phone: "+15035550182",
  email: "frontdesk@stonecrop.example.com",
  address: {
    line1: "4410 SE Larkspur Avenue",
    city: "Portland",
    region: "OR",
    postal: "97206",
    country: "US",
  },
  intro:
    "One-on-one physical therapy in Southeast Portland. Your first visit is an hour: we'll talk, look at how you move, and agree on a plan.",
  accentHex: "#0f6e6a",
  plan: "practice",
  cancellationWindowHours: 48,
  minNoticeMinutes: 720,
  horizonDays: 45,
  staff: [
    {
      key: "hannah",
      displayName: "Hannah",
      credentials: "DPT",
      bio: "Owner. Spine, return to running.",
      initials: "H",
      hours: {
        1: ["08:00", "16:00"],
        2: ["08:00", "16:00"],
        3: ["08:00", "16:00"],
        4: ["08:00", "16:00"],
        6: ["08:00", "12:00"],
      },
      breakRange: ["12:00", "12:45"],
      breakDays: [1, 2, 3, 4],
    },
    {
      key: "ben",
      displayName: "Ben",
      credentials: "DPT",
      bio: "Sports injuries, running, climbing.",
      initials: "B",
      hours: {
        1: ["11:00", "19:00"],
        2: ["11:00", "19:00"],
        3: ["11:00", "19:00"],
        4: ["11:00", "19:00"],
        5: ["07:00", "15:00"],
      },
      // Not on Friday: that shift ends at 15:00, inside the 14:30–15:15 break.
      breakRange: ["14:30", "15:15"],
      breakDays: [1, 2, 3, 4],
    },
    {
      key: "ruth",
      displayName: "Ruth",
      credentials: "DPT",
      bio: "Pelvic health, pre- and postnatal.",
      initials: "R",
      hours: {
        1: ["07:00", "15:00"],
        2: ["07:00", "15:00"],
        4: ["07:00", "15:00"],
        5: ["07:00", "13:00"],
      },
      breakRange: ["11:00", "11:30"],
      breakDays: [1, 2, 4, 5],
    },
    {
      key: "sam",
      displayName: "Sam",
      credentials: "LMT",
      bio: "Sports massage.",
      initials: "S",
      hours: {
        2: ["12:00", "19:00"],
        3: ["12:00", "19:00"],
        4: ["12:00", "19:00"],
        6: ["08:00", "12:00"],
      },
      breakRange: ["15:30", "16:00"],
      breakDays: [2, 3, 4],
    },
  ],
  services: [
    {
      key: "initial-eval",
      category: "Physical therapy",
      name: "Initial evaluation",
      description: "First visit for a new problem. History, movement tests and a plan.",
      durationMin: 60,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 16500,
      depositCents: 5000,
      staff: ["hannah", "ben", "ruth"],
      weight: 16,
      startsPlan: true,
    },
    {
      key: "follow-up",
      category: "Physical therapy",
      name: "Follow-up visit",
      description: "For clients already under our care.",
      durationMin: 45,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 12000,
      depositCents: 0,
      staff: ["hannah", "ben", "ruth"],
      weight: 46,
      followUp: true,
    },
    {
      key: "short-follow-up",
      category: "Physical therapy",
      name: "Short follow-up",
      description: "A quick check-in and exercise update.",
      durationMin: 30,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 8500,
      depositCents: 0,
      staff: ["hannah", "ben"],
      weight: 14,
      followUp: true,
    },
    {
      key: "running-assessment",
      category: "Physical therapy",
      name: "Running assessment",
      description: "Gait and form review on the treadmill, with a written summary.",
      durationMin: 60,
      bufferBeforeMin: 0,
      bufferAfterMin: 15,
      priceCents: 17500,
      depositCents: 5000,
      staff: ["ben", "hannah"],
      weight: 5,
    },
    {
      key: "pelvic-eval",
      category: "Physical therapy",
      name: "Pelvic health evaluation",
      description: "First visit with Ruth. Private room, unhurried.",
      durationMin: 75,
      bufferBeforeMin: 0,
      bufferAfterMin: 15,
      priceCents: 19000,
      depositCents: 5000,
      staff: ["ruth"],
      weight: 4,
      startsPlan: true,
    },
    {
      key: "massage-60",
      category: "Massage",
      name: "Sports massage, 60 min",
      description: "Deep tissue work for training recovery.",
      durationMin: 60,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 10500,
      depositCents: 0,
      staff: ["sam"],
      weight: 13,
    },
    {
      key: "massage-90",
      category: "Massage",
      name: "Sports massage, 90 min",
      description: "Longer session for full-body work.",
      durationMin: 90,
      bufferBeforeMin: 0,
      bufferAfterMin: 10,
      priceCents: 15000,
      depositCents: 0,
      staff: ["sam"],
      weight: 2,
    },
  ],
  clients: 310,
  areaCode: "503",
  returningShare: 0.8,
  // DEMO_DATA.md "Rules for generating bookings": chosen so the volumes table holds.
  fill: { past: 0.64, future: [0.65, 0.45, 0.25, 0.1], saturdayBoost: 0, mondayMorningBoost: 0.2 },
  past: { noShow: 0.06, canceled: 0.09, canceledInPolicy: 2 / 3 },
  futureCanceled: 0.03,
  timeOff: [
    { staff: "ben", kind: "future-weekday-every-other", weekday: 5, reason: "Course" },
    { staff: "ruth", kind: "future-week-weekday", weekday: 1, week: 2, reason: null },
    { staff: "sam", kind: "past-weekday", weekday: 6, weeksAgo: 4, reason: null },
  ],
  // No notes at Stonecrop: the form asks clients not to include medical details.
  noteSamples: [],
};

// Fixed lists of 80 first and 80 last names (DEMO_DATA.md section 4: a mixed US population).
export const FIRST_NAMES = [
  "Lena",
  "Marcus",
  "Hye-jin",
  "Aaron",
  "Priyanka",
  "Sofia",
  "Tomás",
  "Grace",
  "Malik",
  "Ingrid",
  "Ava",
  "Noah",
  "Maya",
  "Elijah",
  "Camila",
  "Daniel",
  "Zoe",
  "Mateo",
  "Nora",
  "Isaac",
  "Leila",
  "Owen",
  "Amara",
  "Diego",
  "Hannah",
  "Samir",
  "Chloe",
  "Andre",
  "Mei",
  "Jonah",
  "Valeria",
  "Caleb",
  "Aisha",
  "Rafael",
  "Elena",
  "Theo",
  "Fatima",
  "Lucas",
  "Naomi",
  "Kenji",
  "Rosa",
  "Julian",
  "Imani",
  "Gabriel",
  "Yasmin",
  "Henry",
  "Lucia",
  "Darius",
  "Ruby",
  "Arjun",
  "Esther",
  "Miles",
  "Keiko",
  "Xavier",
  "Iris",
  "Omar",
  "Sadie",
  "Luis",
  "Ayana",
  "Felix",
  "Mariana",
  "Wesley",
  "Soo-ah",
  "Emmett",
  "Paloma",
  "Kofi",
  "Clara",
  "Adrian",
  "Nadia",
  "Graham",
  "Bianca",
  "Desmond",
  "Tara",
  "Ezra",
  "Lucinda",
  "Hugo",
  "Anika",
  "Rowan",
  "Celeste",
  "Jamal",
];

export const LAST_NAMES = [
  "Ortiz",
  "Bell",
  "Park",
  "Whitfield",
  "Rao",
  "Delgado",
  "Reyes",
  "Holloway",
  "Johnson",
  "Svensson",
  "Nguyen",
  "Carter",
  "Okafor",
  "Brennan",
  "Castillo",
  "Kim",
  "Murphy",
  "Patel",
  "Alvarez",
  "Foster",
  "Haddad",
  "Lindqvist",
  "Mendoza",
  "Sato",
  "Coleman",
  "Novak",
  "Ramirez",
  "Hughes",
  "Chen",
  "Dubois",
  "Flores",
  "Gallagher",
  "Ibrahim",
  "Jensen",
  "Kowalski",
  "Lopez",
  "Morales",
  "Nakamura",
  "Obi",
  "Price",
  "Quinn",
  "Rivera",
  "Schmidt",
  "Torres",
  "Underwood",
  "Vasquez",
  "Walsh",
  "Yilmaz",
  "Zhang",
  "Abbott",
  "Banerjee",
  "Cruz",
  "Diallo",
  "Estrada",
  "Fischer",
  "Guerrero",
  "Hart",
  "Iyer",
  "Jimenez",
  "Keller",
  "Lam",
  "Mahmoud",
  "Nolan",
  "Ortega",
  "Petrov",
  "Romero",
  "Shah",
  "Tanaka",
  "Ueda",
  "Vega",
  "Wright",
  "Xu",
  "Young",
  "Zamora",
  "Andersen",
  "Bishop",
  "Choi",
  "Dawson",
  "Ellis",
  "Ferreira",
];

/** The fixture tenant (tests only; never seeded by `pnpm seed`). DEMO_DATA.md section 4. */
export const FIXTURE = {
  slug: "fixture",
  name: "Fixture Studio",
  timezone: "America/Chicago",
  accentHex: "#0f6e6a",
} as const;
