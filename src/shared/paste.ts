export type ParsedLead = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  product: string;
  note: string;
  layout: "supplier" | "fair";
  leadDate: string;
};

const SUPPLIER_KEYS = [
  "title",
  "first name",
  "name",
  "medical practice / institution",
  "street / town",
  "e-mail",
  "phone no.",
  "device title",
  "remarks",
  "date",
  "datum",
  "eingang",
] as const;

const FAIR_KEYS = [
  "titel / vorname",
  "name",
  "klinik / praxis",
  "telefon",
  "mobil",
  "e-mail",
  "plz / ort",
  "interesse geräte / produkte",
  "straße",
  "strasse",
  "gesprächsinhalte",
  "date",
  "datum",
  "eingang",
] as const;

function fieldLine(line: string): RegExpExecArray | null {
  return /^([^:]{2,80}):\s*(.*)$/.exec(line.trim());
}

function readFields(text: string, keys: readonly string[]): Record<string, string> {
  const wanted = new Set(keys);
  const found: Record<string, string> = {};
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const match = fieldLine(lines[index]);
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    if (!wanted.has(key)) continue;
    let value = match[2].trim();
    if (!value) {
      const parts: string[] = [];
      while (index + 1 < lines.length && !fieldLine(lines[index + 1])) {
        index += 1;
        parts.push(lines[index].trim());
      }
      value = parts.join("\n").trim();
    }
    if (value) found[key] = value;
  }
  return found;
}

function joinName(...parts: string[]): string {
  return parts.filter(Boolean).join(" ").trim();
}

function remarkText(value: string): string {
  return value.replace(/\n*privacy policy accepted[\s\S]*$/i, "").trim();
}

function splitStreetTown(value: string): { street: string; city: string } {
  const parts = value.split("/");
  if (parts.length < 2) return { street: "", city: value.trim() };
  const city = parts.pop()?.trim() ?? "";
  return { street: parts.join("/").trim(), city };
}

function leadDate(fields: Record<string, string>): string {
  const raw = fields.eingang || fields.datum || fields.date || "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (iso) return raw;
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(raw);
  if (!german) return "";
  const year = german[3].length === 2 ? `20${german[3]}` : german[3];
  return `${year}-${german[2].padStart(2, "0")}-${german[1].padStart(2, "0")}`;
}

export function parseLead(text: string): ParsedLead | null {
  const supplier = readFields(text, SUPPLIER_KEYS);
  const fair = readFields(text, FAIR_KEYS);
  const supplierScore = Object.values(supplier).filter(Boolean).length;
  const fairScore = Object.values(fair).filter(Boolean).length;
  if (supplierScore < 2 && fairScore < 2) return null;

  if (supplierScore >= fairScore) {
    const address = splitStreetTown(supplier["street / town"] ?? "");
    return {
      layout: "supplier",
      name: joinName(supplier.title ?? "", supplier["first name"] ?? "", supplier.name ?? ""),
      practice: supplier["medical practice / institution"] ?? "",
      street: address.street,
      city: address.city,
      phone: supplier["phone no."] ?? "",
      email: supplier["e-mail"] ?? "",
      product: supplier["device title"] ?? "",
      note: remarkText(supplier.remarks ?? ""),
      leadDate: leadDate(supplier),
    };
  }

  return {
    layout: "fair",
    name: joinName(fair["titel / vorname"] ?? "", fair.name ?? ""),
    practice: fair["klinik / praxis"] ?? "",
    street: fair.straße || fair.strasse || "",
    city: fair["plz / ort"] ?? "",
    phone: fair.mobil || fair.telefon || "",
    email: fair["e-mail"] ?? "",
    product: fair["interesse geräte / produkte"] ?? "",
    note: fair["gesprächsinhalte"] ?? "",
    leadDate: leadDate(fair),
  };
}

export const SUPPLIER_SAMPLE = `First Name: Ada
Name: Beispiel
Medical practice / Institution: Praxis Beispiel
Street / Town: Beispielweg 1 / 12345 Musterstadt
e-mail: ada@example.com
Phone No.: +49 170 0000000
Device title: Gerät Beispiel
Remarks: Bitte um Rückruf.`;

export const FAIR_SAMPLE = `Titel / Vorname: Ada
Name: Beispiel
Klinik / Praxis: Praxis Beispiel
Mobil: +49 170 0000000
E-Mail: ada@example.com
PLZ / Ort: 12345 Musterstadt
Interesse Geräte / Produkte: Gerät Beispiel
Gesprächsinhalte: Interesse an einer Vorführung.`;
