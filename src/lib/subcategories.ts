import { recordToUSD } from "./domain/document-finance";
import type { Currency, Expense } from "./domain/types";

export const SUB_CATEGORIES: Record<string, readonly string[]> = {
  Food: [
    "Coffee & Drinks",
    "Breakfast",
    "Lunch",
    "Dinner",
    "Groceries",
    "Snacks & Bakery",
    "Delivery & Dining",
    "Other Food",
  ],
  Transportation: [
    "Gasoline",
    "Ride-hailing (Grab / PassApp)",
    "Parking & Tolls",
    "Public Transit & Travel",
    "Other Transport",
  ],
  "Prius 2012": [
    "Fuel",
    "Oil & Fluids",
    "Maintenance & Repairs",
    "Tires & Battery",
    "Wash & Detailing",
    "Registration & Insurance",
  ],
  Kid: [
    "Tuition & School",
    "Milk & Baby Food",
    "Clothing & Gear",
    "Toys & Books",
    "Health & Care",
    "Other Kid",
  ],
  Utilities: [
    "Electricity (EDC)",
    "Water Supply",
    "Internet & WiFi",
    "Mobile & Data",
    "Rent & Condo Fee",
    "Other Utilities",
  ],
  "Medical & Healthcare": [
    "Clinic & Doctor",
    "Pharmacy & Medicine",
    "Dental & Vision",
    "Lab & Checkup",
    "Other Medical",
  ],
  "Personal Spending": [
    "Clothing & Apparel",
    "Gadgets & Accessories",
    "Grooming & Barber",
    "Gifts & Donations",
    "Entertainment",
    "Home & Living",
    "Other Personal",
  ],
  "Saving & Investing": [
    "Emergency Fund",
    "Gold & Jewelry",
    "Stocks & ETFs",
    "Term Deposit",
    "Property & Land",
    "Other Saving",
  ],
  Other: ["Miscellaneous", "Fees & Charges", "Uncategorized"],

  // Studio Categories
  "Software and subscriptions": [
    "Design Tools (Adobe / Figma)",
    "AI & Cloud",
    "Fonts & Assets",
    "Domains & Hosting",
    "Productivity SaaS",
    "Other Software",
  ],
  "Fonts and licenses": [
    "Typefaces",
    "Stock & Mockups",
    "Plugins & Add-ons",
    "Other Licenses",
  ],
  "Printing and production": [
    "Proofs & Samples",
    "Banners & Signage",
    "Packaging & Boxes",
    "Paper & Merchandise",
    "Other Printing",
  ],
  "Fabrication and vendors": [
    "Signage & LED",
    "Booth & Exhibition",
    "Acrylic & Metalwork",
    "Vendor Subcontract",
    "Other Fabrication",
  ],
  Freelancers: [
    "Motion & Video",
    "Retouching & 3D",
    "Copy & Translation",
    "Dev & Support",
    "Other Freelancer",
  ],
  Transport: [
    "Gasoline",
    "Courier & Delivery",
    "Client Visits",
    "Parking & Tolls",
    "Other Transport",
  ],
  Marketing: [
    "Social Ads",
    "Portfolio & Showcase",
    "Events & Gifts",
    "Other Marketing",
  ],
  Equipment: [
    "Mac & Monitors",
    "Camera & Studio Gear",
    "Accessories & Cables",
    "Maintenance",
    "Other Equipment",
  ],
  "Office and utilities": [
    "Studio Rent",
    "Power & Internet",
    "Supplies & Pantry",
    "Other Office",
  ],
};

export function subCategoriesFor(category: string): readonly string[] {
  return SUB_CATEGORIES[category] ?? ["General", "Other"];
}

export function inferSubCategory(category: string, rawText: string): string {
  const lower = rawText.toLowerCase();

  switch (category) {
    case "Food": {
      if (
        /(?:\b(?:coffee|cafe|latte|espresso|americano|cappuccino|mocha|matcha|onnik|brown|tube|starbucks|koi|gong\s*cha|tea|boba|drink|juice|smoothie|water|milk\s*tea)\b|កាហ្វេ|តែ)/i.test(
          lower,
        )
      ) {
        return "Coffee & Drinks";
      }
      if (
        /(?:\b(?:breakfast|brunch|morning)\b|បបរ|គុយទាវ|បាយស្រូប)/i.test(lower)
      ) {
        return "Breakfast";
      }
      if (/(?:\b(?:lunch|bento|noon)\b|បាយថ្ងៃត្រង់)/i.test(lower)) {
        return "Lunch";
      }
      if (/(?:\b(?:dinner|supper|bbq|hotpot|buffet)\b|បាយល្ងាច)/i.test(lower)) {
        return "Dinner";
      }
      if (
        /(?:\b(?:grocer|groceries|supermarket|aeon|chip\s*mong|lucky|makro|market|mart|fruit|veg|vegetable|meat|fish|rice|egg)\b|ផ្សារ)/i.test(
          lower,
        )
      ) {
        return "Groceries";
      }
      if (
        /(?:\b(?:snack|cake|bakery|pastry|bread|breadtalk|donut|ice\s*cream|dessert|chips)\b|នំ)/i.test(
          lower,
        )
      ) {
        return "Snacks & Bakery";
      }
      if (
        /\b(?:nham24|foodpanda|grabfood|wownow|e-gets|delivery|restaurant|pizza|burger|noodle|khmer\s*food)\b/i.test(
          lower,
        )
      ) {
        return "Delivery & Dining";
      }
      return "Other Food";
    }

    case "Transportation": {
      if (
        /(?:\b(?:gasoline|petrol|diesel|fuel|gas|ptt|caltex|tela|total)\b|សាំង)/i.test(
          lower,
        )
      ) {
        return "Gasoline";
      }
      if (
        /(?:\b(?:grab|passapp|tuktuk|tuk|taxi|moto|rickshaw)\b|កង់បី)/i.test(
          lower,
        )
      ) {
        return "Ride-hailing (Grab / PassApp)";
      }
      if (
        /(?:\b(?:park|parking|toll|expressway|highway)\b|ចំណត)/i.test(lower)
      ) {
        return "Parking & Tolls";
      }
      if (/\b(?:bus|train|flight|airport|ferry|ticket|boat)\b/i.test(lower)) {
        return "Public Transit & Travel";
      }
      return "Other Transport";
    }

    case "Prius 2012": {
      if (
        /(?:\b(?:oil|fluid|coolant|filter|atf)\b|ប្រេងម៉ាស៊ីន)/i.test(lower)
      ) {
        return "Oil & Fluids";
      }
      if (/\b(?:wash|detail|polish|wax|clean)\b/i.test(lower)) {
        return "Wash & Detailing";
      }
      if (/\b(?:tire|tyre|battery|brake|pad|wheel|hybrid)\b/i.test(lower)) {
        return "Tires & Battery";
      }
      if (/\b(?:tax|registr|insur|plate|inspect)\b/i.test(lower)) {
        return "Registration & Insurance";
      }
      if (
        /(?:\b(?:fuel|gasoline|petrol|diesel|gas|ptt|caltex|tela|total)\b|សាំង)/i.test(
          lower,
        )
      ) {
        return "Fuel";
      }
      return "Maintenance & Repairs";
    }

    case "Kid": {
      if (/\b(?:tuition|school|class|uniform|fee)\b/i.test(lower)) {
        return "Tuition & School";
      }
      if (/\b(?:milk|formula|baby\s*food|snack|puree)\b/i.test(lower)) {
        return "Milk & Baby Food";
      }
      if (/\b(?:diaper|clothes|shoe|shirt|gear|stroller)\b/i.test(lower)) {
        return "Clothing & Gear";
      }
      if (/\b(?:toy|book|lego|game|puzzle)\b/i.test(lower)) {
        return "Toys & Books";
      }
      if (/\b(?:doctor|clinic|vaccine|vitamin|medicine|med)\b/i.test(lower)) {
        return "Health & Care";
      }
      return "Other Kid";
    }

    case "Utilities": {
      if (/\b(?:edc|electric|electricity|power)\b/i.test(lower)) {
        return "Electricity (EDC)";
      }
      if (/\b(?:water|ppwsa)\b/i.test(lower)) {
        return "Water Supply";
      }
      if (/\b(?:wifi|internet|fiber|ezecom|opennet|mekongnet)\b/i.test(lower)) {
        return "Internet & WiFi";
      }
      if (
        /\b(?:smart|cellcard|metfone|sim|mobile|top\s*up|phone|data)\b/i.test(
          lower,
        )
      ) {
        return "Mobile & Data";
      }
      if (/\b(?:rent|condo|management|apartment|house)\b/i.test(lower)) {
        return "Rent & Condo Fee";
      }
      return "Other Utilities";
    }

    case "Medical & Healthcare": {
      if (
        /\b(?:pharmacy|drug|med|medicine|pill|supplement|u-care)\b/i.test(lower)
      ) {
        return "Pharmacy & Medicine";
      }
      if (
        /\b(?:dental|dentist|tooth|teeth|eye|vision|glasses)\b/i.test(lower)
      ) {
        return "Dental & Vision";
      }
      if (/\b(?:lab|blood|test|scan|x-ray|checkup)\b/i.test(lower)) {
        return "Lab & Checkup";
      }
      if (/\b(?:hospital|clinic|doctor|consult)\b/i.test(lower)) {
        return "Clinic & Doctor";
      }
      return "Other Medical";
    }

    case "Personal Spending": {
      if (
        /\b(?:cloth|shirt|pant|jeans|shoe|sneaker|bag|uniqlo|zara|apparel)\b/i.test(
          lower,
        )
      ) {
        return "Clothing & Apparel";
      }
      if (
        /\b(?:apple|iphone|ipad|charger|cable|earphone|tech|gadget|usb)\b/i.test(
          lower,
        )
      ) {
        return "Gadgets & Accessories";
      }
      if (/\b(?:barber|haircut|salon|skincare|groom|perfume)\b/i.test(lower)) {
        return "Grooming & Barber";
      }
      if (/\b(?:gift|present|donation|wedding|angpao)\b/i.test(lower)) {
        return "Gifts & Donations";
      }
      if (
        /\b(?:movie|cinema|legend|major|spotify|netflix|game)\b/i.test(lower)
      ) {
        return "Entertainment";
      }
      if (/\b(?:home|furniture|chair|lamp|kitchen|decor)\b/i.test(lower)) {
        return "Home & Living";
      }
      return "Other Personal";
    }

    case "Saving & Investing": {
      if (/\b(?:gold|bullion|ring)\b/i.test(lower)) return "Gold & Jewelry";
      if (/\b(?:stock|etf|csx|share|fund|crypto)\b/i.test(lower)) {
        return "Stocks & ETFs";
      }
      if (/\b(?:term|fixed|deposit|cd)\b/i.test(lower)) return "Term Deposit";
      if (/\b(?:land|property|real\s*estate)\b/i.test(lower)) {
        return "Property & Land";
      }
      if (/\b(?:emergency|reserve|save)\b/i.test(lower)) {
        return "Emergency Fund";
      }
      return "Other Saving";
    }

    case "Software and subscriptions": {
      if (
        /\b(?:adobe|figma|illustrator|photoshop|sketch|framer|canva)\b/i.test(
          lower,
        )
      ) {
        return "Design Tools (Adobe / Figma)";
      }
      if (
        /\b(?:openai|chatgpt|claude|gemini|ai|aws|gcp|vercel|icloud|dropbox)\b/i.test(
          lower,
        )
      ) {
        return "AI & Cloud";
      }
      if (/\b(?:font|type|shutterstock|envato|freepik)\b/i.test(lower)) {
        return "Fonts & Assets";
      }
      if (/\b(?:domain|dns|cloudflare|namecheap|hosting)\b/i.test(lower)) {
        return "Domains & Hosting";
      }
      if (
        /\b(?:notion|slack|linear|zoom|microsoft|google\s*workspace)\b/i.test(
          lower,
        )
      ) {
        return "Productivity SaaS";
      }
      return "Other Software";
    }

    case "Fonts and licenses": {
      if (/\b(?:font|typeface|otf|woff)\b/i.test(lower)) return "Typefaces";
      if (/\b(?:mockup|stock|photo|template|vector)\b/i.test(lower)) {
        return "Stock & Mockups";
      }
      if (/\b(?:plugin|extension|script)\b/i.test(lower)) {
        return "Plugins & Add-ons";
      }
      return "Other Licenses";
    }

    case "Printing and production": {
      if (/\b(?:proof|sample|mockup|test\s*print)\b/i.test(lower)) {
        return "Proofs & Samples";
      }
      if (
        /\b(?:banner|vinyl|backdrop|poster|standee|roll\s*up)\b/i.test(lower)
      ) {
        return "Banners & Signage";
      }
      if (/\b(?:box|pack|packaging|dieline|bag|label|sticker)\b/i.test(lower)) {
        return "Packaging & Boxes";
      }
      if (/\b(?:card|flyer|brochure|book|menu|merch|shirt)\b/i.test(lower)) {
        return "Paper & Merchandise";
      }
      return "Other Printing";
    }

    case "Fabrication and vendors": {
      if (/\b(?:sign|led|neon|lightbox)\b/i.test(lower)) {
        return "Signage & LED";
      }
      if (/\b(?:booth|stage|exhibition|event)\b/i.test(lower)) {
        return "Booth & Exhibition";
      }
      if (/\b(?:acrylic|metal|wood|cnc|laser)\b/i.test(lower)) {
        return "Acrylic & Metalwork";
      }
      if (/\b(?:vendor|supplier|subcontract)\b/i.test(lower)) {
        return "Vendor Subcontract";
      }
      return "Other Fabrication";
    }

    case "Freelancers": {
      if (/\b(?:motion|video|edit|anim|reel)\b/i.test(lower)) {
        return "Motion & Video";
      }
      if (/\b(?:3d|render|retouch|illustrat)\b/i.test(lower)) {
        return "Retouching & 3D";
      }
      if (/\b(?:copy|write|translat|khmer)\b/i.test(lower)) {
        return "Copy & Translation";
      }
      if (/\b(?:dev|web|code|frontend|backend)\b/i.test(lower)) {
        return "Dev & Support";
      }
      return "Other Freelancer";
    }

    case "Transport": {
      if (
        /(?:\b(?:gasoline|petrol|diesel|fuel|gas|ptt|caltex|tela|total)\b|សាំង)/i.test(
          lower,
        )
      ) {
        return "Gasoline";
      }
      if (
        /\b(?:delivery|courier|grab|passapp|j&t|kerry|vireak)\b/i.test(lower)
      ) {
        return "Courier & Delivery";
      }
      if (/\b(?:client|meeting|site|visit)\b/i.test(lower)) {
        return "Client Visits";
      }
      if (/\b(?:park|parking|toll)\b/i.test(lower)) {
        return "Parking & Tolls";
      }
      return "Other Transport";
    }

    default: {
      const list = subCategoriesFor(category);
      return list[0] ?? "General";
    }
  }
}

export function resolveExpenseSubCategory(
  exp: Pick<Expense, "category" | "subCategory" | "description" | "vendor">,
): string {
  const stored = exp.subCategory?.trim();
  if (stored) return stored;
  return inferSubCategory(
    exp.category || "Other",
    `${exp.description || ""} ${exp.vendor || ""}`,
  );
}

export interface SubCategorySummaryItem {
  subCategory: string;
  totalUSD: number;
  count: number;
  sharePct: number;
  nativeTotals?: { currency: Currency; amount: number }[];
}

export function summarizeSubCategories(
  expenses: readonly Pick<
    Expense,
    | "category"
    | "subCategory"
    | "description"
    | "vendor"
    | "amount"
    | "currency"
    | "exchangeRate"
    | "usdAmount"
  >[],
  khrRate: number,
): SubCategorySummaryItem[] {
  const map = new Map<
    string,
    { totalUSD: number; count: number; usd: number; khr: number }
  >();
  let grandUSD = 0;

  for (const exp of expenses) {
    const sub = resolveExpenseSubCategory(exp);
    const usd = recordToUSD(exp, khrRate);
    grandUSD += usd;
    const prev = map.get(sub) ?? { totalUSD: 0, count: 0, usd: 0, khr: 0 };
    prev.totalUSD += usd;
    prev.count += 1;
    if (exp.currency === "KHR") prev.khr += exp.amount;
    else prev.usd += exp.amount;
    map.set(sub, prev);
  }

  return Array.from(map.entries())
    .map(([subCategory, v]) => {
      const nativeTotals: { currency: Currency; amount: number }[] = [];
      if (v.usd > 0) nativeTotals.push({ currency: "USD", amount: v.usd });
      if (v.khr > 0) nativeTotals.push({ currency: "KHR", amount: v.khr });
      return {
        subCategory,
        totalUSD: v.totalUSD,
        count: v.count,
        sharePct: grandUSD > 0 ? Math.round((v.totalUSD / grandUSD) * 100) : 0,
        nativeTotals,
      };
    })
    .sort((a, b) => b.totalUSD - a.totalUSD);
}
