import { STAGE_LABEL, type Stage, isStage } from "./stages.js";

export type ExportLead = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  product: string;
  specialty: string;
  source: string;
  stage: string;
  nextDate: string;
  leadDate: string;
  note: string;
};

function formatDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}.${month}.${year}`;
}

function stageLabel(stage: string): string {
  return isStage(stage) ? STAGE_LABEL[stage as Stage] : stage;
}

function block(lead: ExportLead, index: number): string {
  const lines = [`${index}. ${lead.name}`];
  const fields: [string, string][] = [
    ["Praxis", lead.practice],
    ["Straße", lead.street],
    ["Ort", lead.city],
    ["Telefon", lead.phone],
    ["E-Mail", lead.email],
    ["Produkt", lead.product],
    ["Fachgebiet", lead.specialty],
    ["Quelle", lead.source],
    ["Stufe", stageLabel(lead.stage)],
    ["Eingang", formatDate(lead.leadDate)],
    ["Nächster Termin", formatDate(lead.nextDate)],
  ];
  for (const [label, value] of fields) {
    if (value.trim()) lines.push(`${label}: ${value.trim()}`);
  }
  if (lead.note.trim()) {
    lines.push("Notiz:");
    lines.push(lead.note.trim());
  }
  return lines.join("\n");
}

export function leadListText(leads: ExportLead[], generatedOn: string): string {
  const count = leads.length === 1 ? "1 Kontakt" : `${leads.length} Kontakte`;
  const head = ["Leads für MyFactory", generatedOn, count, ""];
  if (leads.length === 0) return `${head.join("\n")}Keine Kontakte.\n`;
  return `${head.join("\n")}${leads.map((lead, index) => block(lead, index + 1)).join("\n\n")}\n`;
}
