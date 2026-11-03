import { useState } from "react";
import { euro, type PriceItem } from "./api";
import { calculateLease, PROVIDER_LEASE, verifiedTerms, type Amortisation, type LeaseDraft, type MoneyMode } from "../shared/leasing";
import { offerNet, parseAmount, roundMoney } from "../shared/pricing";

function formatInput(value: number) {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(value);
}

function formatFactor(value: number) {
  return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function read(raw: string): number | null {
  if (!raw.trim()) return null;
  return parseAmount(raw);
}

type SaleBasis = "gross" | "net";

function saleSums(prices: PriceItem[], vatRate: number) {
  const quoted = prices.filter((item) => item.saleGross != null);
  if (!quoted.length) return { gross: null as number | null, net: null as number | null };
  return {
    gross: roundMoney(quoted.reduce((sum, item) => sum + (item.saleGross ?? 0), 0)),
    net: roundMoney(quoted.reduce((sum, item) => sum + offerNet(item.saleGross ?? 0, vatRate), 0)),
  };
}

function moneyAndPercent(amount: number | null, percent: number | null) {
  if (amount == null || percent == null) return "–";
  return `${formatFactor(percent)} % · ${euro(amount)}`;
}

export function LeasingCalculator({ prices, vatRate }: { prices: PriceItem[]; vatRate: number }) {
  const sums = saleSums(prices, vatRate);
  const [basis, setBasis] = useState<SaleBasis>("gross");
  const [override, setOverride] = useState<string | null>(null);
  const chosen = basis === "gross" ? sums.gross : sums.net;
  const acquisition = override ?? (chosen == null ? "" : formatInput(chosen));
  const [life, setLife] = useState(String(PROVIDER_LEASE.usefulLifeMonths));
  const [amortisation, setAmortisation] = useState<Amortisation>("partial");
  const [downMode, setDownMode] = useState<MoneyMode>("euro");
  const [down, setDown] = useState("0");
  const [term, setTerm] = useState("60");
  const [residualMode, setResidualMode] = useState<MoneyMode>("percent");
  const [residual, setResidual] = useState("10");
  const [estimate, setEstimate] = useState(false);

  const draft: LeaseDraft = {
    acquisition: read(acquisition),
    lifeMonths: read(life),
    amortisation,
    downMode,
    down: read(down),
    termMonths: read(term),
    residualMode,
    residual: read(residual),
    estimate,
  };
  const result = calculateLease(draft);
  const started = acquisition.trim() !== "";
  const verified = verifiedTerms();

  function switchDown(next: MoneyMode) {
    const base = read(acquisition);
    const entry = read(down);
    if (base != null && base > 0 && entry != null && next !== downMode) {
      const euros = downMode === "percent" ? base * entry / 100 : entry;
      setDown(formatInput(next === "percent" ? euros / base * 100 : euros));
    }
    setDownMode(next);
  }

  function switchResidual(next: MoneyMode) {
    const base = read(acquisition);
    const entry = read(residual);
    if (base != null && base > 0 && entry != null && next !== residualMode) {
      const euros = residualMode === "percent" ? base * entry / 100 : entry;
      setResidual(formatInput(next === "percent" ? euros / base * 100 : euros));
    }
    setResidualMode(next);
  }

  function choose(next: SaleBasis) {
    setBasis(next);
    setOverride(null);
  }

  function reset() {
    setBasis("gross");
    setOverride(null);
    setLife(String(PROVIDER_LEASE.usefulLifeMonths));
    setAmortisation("partial");
    setDownMode("euro");
    setDown("0");
    setTerm("60");
    setResidualMode("percent");
    setResidual("10");
    setEstimate(false);
  }

  const mail = offerMail(prices, draft, result, override == null ? basis : null);

  return (
    <section className="offer-section lease-sheet">
      <h2>Leasing</h2>
      <div className="panel lease-calc">
        <fieldset className="lease-basis">
          <legend>Anschaffungswert aus</legend>
          <label>
            <input type="radio" name="sale-basis" checked={basis === "gross"} onChange={() => choose("gross")} />
            Summe VK brutto
            <strong>{sums.gross == null ? "–" : euro(sums.gross)}</strong>
          </label>
          <label>
            <input type="radio" name="sale-basis" checked={basis === "net"} onChange={() => choose("net")} />
            Summe VK netto
            <strong>{sums.net == null ? "–" : euro(sums.net)}</strong>
          </label>
        </fieldset>
        <p className="lease-note">Der gewählte Betrag ist der Anschaffungswert. Es gibt keine weitere Steuerumrechnung.</p>

        <h3>Kalkulationsgrundlage</h3>
        <div className="lease-grid">
          <label>
            Anschaffungswert (€)
            <input inputMode="decimal" value={acquisition} onChange={(event) => setOverride(event.target.value)} />
          </label>
          <label>
            Nutzungsdauer (Monate)
            <input inputMode="decimal" value={life} onChange={(event) => setLife(event.target.value)} />
          </label>
        </div>
        <div className="lease-mode" role="group" aria-label="Amortisationsart">
          <button type="button" className={amortisation === "full" ? "active" : ""} onClick={() => setAmortisation("full")}>Vollamortisation</button>
          <button type="button" className={amortisation === "partial" ? "active" : ""} onClick={() => setAmortisation("partial")}>Teilamortisation</button>
        </div>
        <div className="lease-grid">
          <div>
            <div className="lease-mode" role="group" aria-label="Mietsonderzahlung Einheit">
              <button type="button" className={downMode === "euro" ? "active" : ""} onClick={() => switchDown("euro")}>€</button>
              <button type="button" className={downMode === "percent" ? "active" : ""} onClick={() => switchDown("percent")}>%</button>
            </div>
            <label>
              Mietsonderzahlung ({downMode === "euro" ? "€" : "%"})
              <input inputMode="decimal" value={down} onChange={(event) => setDown(event.target.value)} />
            </label>
            {result.downPayment != null && <small>{moneyAndPercent(result.downPayment, result.downPercent)}</small>}
          </div>
          <div>
            <div className="lease-mode" role="group" aria-label="Laufzeit">
              {verified.map((months) => (
                <button type="button" key={months} className={term === String(months) ? "active" : ""} onClick={() => setTerm(String(months))}>{months}</button>
              ))}
            </div>
            <label>
              Laufzeit (Monate)
              <input inputMode="decimal" value={term} onChange={(event) => setTerm(event.target.value)} />
            </label>
          </div>
        </div>
        <div className="lease-grid">
          <div>
            <div className="lease-mode" role="group" aria-label="Restwert Einheit">
              <button type="button" className={residualMode === "euro" ? "active" : ""} disabled={amortisation === "full"} onClick={() => switchResidual("euro")}>€</button>
              <button type="button" className={residualMode === "percent" ? "active" : ""} disabled={amortisation === "full"} onClick={() => switchResidual("percent")}>%</button>
            </div>
            <label>
              Restwert ({residualMode === "euro" ? "€" : "%"})
              <input inputMode="decimal" value={residual} disabled={amortisation === "full"} onChange={(event) => setResidual(event.target.value)} />
            </label>
            {amortisation === "full" ? <small>Vollamortisation: Restwert 0 €</small> : <small>{moneyAndPercent(result.residualValue, result.residualPercent)}</small>}
          </div>
          <label className="lease-check">
            <input type="checkbox" checked={estimate} onChange={(event) => setEstimate(event.target.checked)} />
            Schätzung für andere Laufzeiten
          </label>
        </div>
        <p className="lease-note">Verifiziert für {verified.join(", ")} Monate. Nutzungsdauer {PROVIDER_LEASE.usefulLifeMonths} Monate, Kalkulationsgrundlage {PROVIDER_LEASE.basis}, Verkäuferschlüssel {PROVIDER_LEASE.sellerKey}. {PROVIDER_LEASE.use}.</p>

        <h3>Finanzierung</h3>
        <div className="lease-line"><span>Finanzierungswert</span><strong>{result.financed == null ? "–" : euro(result.financed)}</strong></div>
        <p className="lease-note">Der Leasingfaktor FW wird aus der Rate gerechnet. Er ist kein Zinssatz. Der Restwert bezieht sich auf den Anschaffungswert.</p>

        <h3>Kalkulationsergebnis</h3>
        <div className="lease-hero">
          <span>Lineare Leasingrate</span>
          <strong>{result.monthly == null ? "–" : euro(result.monthly)}</strong>
        </div>
        <div className="lease-line"><span>Leasingfaktor FW</span><strong>{result.ok && result.factorPercent != null ? `${formatFactor(result.factorPercent)} %` : "–"}</strong></div>
        <div className="lease-line"><span>Anschaffungswert</span><span>{draft.acquisition == null ? "–" : euro(draft.acquisition)}</span></div>
        <div className="lease-line"><span>Finanzierungswert</span><span>{result.financed == null ? "–" : euro(result.financed)}</span></div>
        <div className="lease-line"><span>Mietsonderzahlung</span><span>{moneyAndPercent(result.downPayment, result.downPercent)}</span></div>
        <div className="lease-line"><span>Restwert</span><span>{moneyAndPercent(result.residualValue, result.residualPercent)}</span></div>
        <div className="lease-line"><span>Laufzeit</span><span>{draft.termMonths == null ? "–" : `${draft.termMonths} Monate${result.verified ? "" : result.ok ? " · Schätzung" : ""}`}</span></div>
        <div className="lease-line"><span>Summe der Leasingraten</span><span>{result.totalRates == null ? "–" : euro(result.totalRates)}</span></div>
        <div className="lease-line"><span>Gesamtzahlungen</span><span>{result.totalPayments == null ? "–" : euro(result.totalPayments)}</span></div>
        {started && result.errors.map((message) => <p className="error" key={message}>{message}</p>)}
        {result.warnings.map((message) => <p className="lease-note" key={message}>{message}</p>)}

        <div className="actions no-print">
          <button type="button" onClick={reset}>Zurücksetzen</button>
          <button type="button" onClick={() => window.print()}>Drucken</button>
          <a className="secondary" href={`mailto:?subject=${encodeURIComponent("Angebot")}&body=${encodeURIComponent(mail)}`}>Angebot anfragen</a>
        </div>
      </div>
    </section>
  );
}

function offerMail(prices: PriceItem[], draft: LeaseDraft, result: ReturnType<typeof calculateLease>, basis: SaleBasis | null) {
  const devices = prices.map((item) => {
    const lines = [item.name, `Liste: ${euro(item.listGross)}`];
    if (item.saleGross != null) lines.push(`VK: ${euro(item.saleGross)}`);
    return lines.join("\n");
  });
  const lease = result.ok && result.monthly != null && result.factorPercent != null && result.financed != null && result.downPayment != null && result.residualValue != null && result.totalRates != null && result.totalPayments != null && draft.acquisition != null && draft.termMonths != null
    ? [
      result.verified ? "" : "Schätzung. Keine verifizierten Anbieterkoeffizienten für diese Laufzeit.",
      `Anschaffungswert${basis == null ? "" : basis === "gross" ? " (Summe VK brutto)" : " (Summe VK netto)"}: ${euro(draft.acquisition)}`,
      `Finanzierungswert: ${euro(result.financed)}`,
      `Mietsonderzahlung: ${moneyAndPercent(result.downPayment, result.downPercent)}`,
      `Restwert: ${moneyAndPercent(result.residualValue, result.residualPercent)}`,
      `Laufzeit: ${draft.termMonths} Monate`,
      `Leasingfaktor FW: ${formatFactor(result.factorPercent)} %`,
      `Lineare Leasingrate: ${euro(result.monthly)}`,
      `Summe der Leasingraten: ${euro(result.totalRates)}`,
      `Gesamtzahlungen: ${euro(result.totalPayments)}`,
    ].filter(Boolean).join("\n")
    : "Leasingrechnung unvollständig.";
  return `Geräte\n\n${devices.join("\n\n") || "—"}\n\nLeasing\n\n${lease}`;
}
