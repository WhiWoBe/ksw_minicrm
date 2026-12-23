export class AuthError extends Error {
  constructor() {
    super("Anmeldung erforderlich");
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, { ...init, headers });
  if (response.status === 401) throw new AuthError();
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Fehler");
  }
  return response.json() as Promise<T>;
}

export type Lookup = { id: string; kind: string; name: string; sort: number };

export type Settings = {
  vatRate: number;
  leaseMonths: number;
  leaseResidual: number;
  leaseResidualMode: "rate" | "amount";
  leaseRate: number;
  followUpDays: number;
  mailBody: string;
  offerRequestTo: string;
  defaultLineId: string | null;
  defaultOwnerId: string | null;
};

export type StoredDocument = {
  id: string;
  ownerKind: string;
  ownerId: string;
  name: string;
  mime: string;
  sourceId: string | null;
  sort: number;
};

export type DevicePreset = {
  id: string;
  name: string;
  listPrice: number;
  purchaseNet: number;
  serviceYearly: number;
  revisionCost: number;
  revisionMillion: number;
  impulses: number;
  leaseMonthly: number;
  sort: number;
};

export type LeaseOffer = {
  id: string;
  months: number;
  residual: number;
  sort: number;
};

export type PriceItem = {
  id: string;
  kind: "device" | "accessory";
  name: string;
  purchaseNet: number;
  accessoryAmount: number;
  listGross: number;
  saleGross: number | null;
  devicePresetId: string | null;
  sort: number;
};

export type DealItem = {
  id: string;
  dealId: string;
  priceItemId: string | null;
  kind: string;
  name: string;
  purchaseNet: number;
  accessoryAmount: number;
  listGross: number;
  saleGross: number | null;
  devicePresetId: string | null;
  offerGross: number;
  sort: number;
};

export type SalesProcess = {
  id: string;
  dealId: string;
  status: "open" | "sale" | "loss";
  openedAt: string;
  closedAt: string | null;
};

export type LogEntry = {
  id: string;
  dealId: string;
  processId: string;
  kind: string;
  body: string;
  audioPath: string | null;
  filePath: string | null;
  createdAt: string;
};

export type PracticeCostRow = {
  id: string;
  dealId: string;
  name: string;
  yearly: number;
  sort: number;
};

export type DealProduct = {
  id: string;
  dealId: string;
  devicePresetId: string | null;
  sort: number;
};

export type DealLease = {
  id: string;
  dealId: string;
  months: number;
  residual: number;
  downPayment: number;
  sort: number;
};

export type DealPlan = {
  uid: string;
  dealId: string;
  action: string;
  summary: string;
  description: string;
  dtstart: string;
  dtend: string;
  status: "CONFIRMED" | "CANCELLED";
  sequence: number;
};

export type Deal = {
  id: string;
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  website?: string;
  stage: string;
  qualified: number;
  productId: string | null;
  devicePresetId: string | null;
  lineId: string | null;
  sourceId: string | null;
  ownerId: string | null;
  chance: number | null;
  verbalCommitment?: boolean;
  verbalCommitmentAt?: string | null;
  specialtyId: string | null;
  competitorId: string | null;
  nextAction: string;
  nextDate: string | null;
  plan?: DealPlan | null;
  plans?: DealPlan[];
  leadDate: string | null;
  capturedPlace: string | null;
  binnedAt: string | null;
  offPipelineAt: string | null;
  probeAt: string | null;
  offerSentAt: string | null;
  trialStatus: "none" | "scheduled" | "completed" | "cancelled" | string;
  trialResolvedAt: string | null;
  offerRevision?: number;
  pickupPending?: number;
  deviceSource: "stock" | "delivery" | null;
  onSite: number;
  closeKind: "keep" | "exchange" | null;
  exchangeSource: "stock" | "delivery" | null;
  docBriefing: number;
  docOffer: number;
  docLease: number;
  leaseMonths: number | null;
  leaseResidual: number | null;
  leaseDown: number | null;
  leaseRate: number | null;
  leaseResidualMode: "rate" | "amount" | null;
  earnVisits: number | null;
  earnFee: number | null;
  earnWeeks: number | null;
  productName?: string | null;
  offerTotal?: number | null;
  products?: DealProduct[];
  items?: DealItem[];
  leases?: DealLease[];
  processes?: SalesProcess[];
  logs?: LogEntry[];
  costs?: PracticeCostRow[];
};

export type Meta = {
  settings: Settings;
  lookups: Record<string, Lookup[]>;
  stages: string[];
  openStages: string[];
};

export function euro(value: number) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value);
}

export function percent(value: number | null) {
  if (value == null) return "–";
  return new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

export function deDate(iso: string | null) {
  if (!iso) return "";
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

export function deDateTime(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return deDate(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function todayIso() {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
