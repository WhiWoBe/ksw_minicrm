import { useEffect, useState } from "react";
import { TrashButton } from "./TrashButton";
import { api, deDateTime, euro, percent, type Deal, type DealItem, type DealLease, type DevicePreset, type Settings } from "./api";
import { margin, offerNet, parseAmount, percentToRate, rateToPercent, roundMoney } from "../shared/pricing";

function requestAddress(value: string) {
  const address = value.trim();
  return /^[^\s@]+@[^\s@]+$/.test(address) ? address : "";
}

function moneyInput(value: number) {
  return String(value).replace(".", ",");
}

function quotedSale(item: DealItem) {
  if (item.saleGross != null) return item.saleGross;
  if (item.offerGross !== item.listGross) return item.offerGross;
  return null;
}

function CustomerPriceRow({ item, presets, vatRate, onChange }: { item: DealItem; presets: DevicePreset[]; vatRate: number; onChange: (deal: Deal) => void }) {
  const savedGross = quotedSale(item);
  const savedNet = savedGross == null ? null : offerNet(savedGross, vatRate);
  const [grossText, setGrossText] = useState(savedGross == null ? "" : moneyInput(savedGross));
  const [netText, setNetText] = useState(savedNet == null ? "" : moneyInput(savedNet));
  useEffect(() => {
    setGrossText(savedGross == null ? "" : moneyInput(savedGross));
    setNetText(savedNet == null ? "" : moneyInput(savedNet));
  }, [savedGross, savedNet]);
  const typedGross = parseAmount(grossText);
  const rate = grossText.trim() && typedGross != null ? margin({ ...item, offerGross: typedGross }, vatRate) : null;
  function save(patch: Record<string, unknown>) {
    api<Deal>(`/api/deal-items/${item.id}`, { method: "PATCH", body: JSON.stringify(patch) }).then(onChange).catch(() => undefined);
  }
  function saveGross(raw: string) {
    if (!raw.trim()) {
      if (savedGross != null) save({ saleGross: null });
      return;
    }
    const amount = parseAmount(raw);
    if (amount == null || amount === savedGross) return;
    save({ saleGross: amount });
  }
  return (
    <tr>
      <td>
        <select value={item.devicePresetId ?? ""} onChange={(event) => save({ devicePresetId: event.target.value || null })}>
          <option value="">—</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name} {euro(preset.listPrice)}</option>)}
        </select>
      </td>
      <td>
        <select value={item.kind} onChange={(event) => save({ kind: event.target.value })}>
          <option value="device">Gerät</option>
          <option value="accessory">Zubehör</option>
        </select>
      </td>
      <td><input defaultValue={item.name} onBlur={(event) => event.target.value !== item.name && save({ name: event.target.value })} /></td>
      <td className="locked">{euro(item.purchaseNet)}</td>
      <td><input defaultValue={moneyInput(item.accessoryAmount)} onBlur={(event) => { const amount = parseAmount(event.target.value); if (amount != null) save({ accessoryAmount: amount }); }} /></td>
      <td className="locked">{euro(item.listGross)}</td>
      <td>
        <input
          aria-label="VK netto"
          inputMode="decimal"
          value={netText}
          onChange={(event) => {
            const next = event.target.value;
            setNetText(next);
            const net = parseAmount(next);
            setGrossText(net == null ? "" : moneyInput(roundMoney(net * (1 + vatRate))));
          }}
          onBlur={() => {
            if (!netText.trim()) {
              saveGross("");
              return;
            }
            const net = parseAmount(netText);
            if (net == null) return;
            saveGross(moneyInput(roundMoney(net * (1 + vatRate))));
          }}
        />
      </td>
      <td>
        <input
          aria-label="VK brutto"
          inputMode="decimal"
          value={grossText}
          onChange={(event) => {
            const next = event.target.value;
            setGrossText(next);
            const gross = parseAmount(next);
            setNetText(gross == null ? "" : moneyInput(offerNet(gross, vatRate)));
          }}
          onBlur={() => saveGross(grossText)}
        />
        {rate != null && <small>Marge {percent(rate)}</small>}
      </td>
      <td><TrashButton onClick={() => api<Deal>(`/api/deal-items/${item.id}`, { method: "DELETE" }).then(onChange)} /></td>
    </tr>
  );
}

function OfferTotals({ items, vatRate }: { items: DealItem[]; vatRate: number }) {
  const purchaseNet = roundMoney(items.reduce((sum, item) => sum + item.purchaseNet, 0));
  const accessory = roundMoney(items.reduce((sum, item) => sum + item.accessoryAmount, 0));
  const listGross = roundMoney(items.reduce((sum, item) => sum + item.listGross, 0));
  const quoted = items.filter((item) => quotedSale(item) != null);
  const saleGross = quoted.length ? roundMoney(quoted.reduce((sum, item) => sum + (quotedSale(item) ?? 0), 0)) : null;
  const saleNet = quoted.length ? roundMoney(quoted.reduce((sum, item) => sum + offerNet(quotedSale(item) ?? 0, vatRate), 0)) : null;
  const rate = saleGross == null ? null : margin({
    purchaseNet: quoted.reduce((sum, item) => sum + item.purchaseNet, 0),
    accessoryAmount: quoted.reduce((sum, item) => sum + item.accessoryAmount, 0),
    offerGross: saleGross,
  }, vatRate);
  return (
    <tfoot>
      <tr>
        <td colSpan={3}>Summe</td>
        <td>{euro(purchaseNet)}</td>
        <td>{euro(accessory)}</td>
        <td>{euro(listGross)}</td>
        <td>{saleNet == null ? "–" : euro(saleNet)}</td>
        <td>
          {saleGross == null ? "–" : euro(saleGross)}
          {rate != null && <small>Marge {percent(rate)}</small>}
        </td>
        <td />
      </tr>
    </tfoot>
  );
}

export function CustomerOffer({
  deal,
  presets,
  settings,
  onChange,
}: {
  deal: Deal;
  presets: DevicePreset[];
  settings: Settings;
  onChange: (deal: Deal) => void;
}) {
  const items = deal.items ?? [];
  const leases = deal.leases ?? [];
  const vatRate = settings.vatRate;
  const quoted = items.filter((item) => quotedSale(item) != null);
  const saleGross = quoted.length ? roundMoney(quoted.reduce((sum, item) => sum + (quotedSale(item) ?? 0), 0)) : null;
  const mail = offerRequest(deal, items, vatRate, leases);
  const vkReady = items.length > 0 && items.every((item) => quotedSale(item) != null);
  const deviceReady = (deal.products ?? []).length > 0 && (deal.products ?? []).every((product) => product.devicePresetId);
  const requestReady = vkReady && deviceReady;
  const requestHref = `mailto:${requestAddress(settings.offerRequestTo)}?subject=${encodeURIComponent(`Angebot ${deal.name}`)}&body=${encodeURIComponent(mail)}`;

  return (
    <section className="panel" id="angebot-vorbereiten">
      <h2 className="panel-title">Angebot vorbereiten</h2>
      <h2>Geräte</h2>
      <div className="table-scroll">
        <table className="price-table">
          <thead>
            <tr>
              <th>Gerät</th>
              <th>Art</th>
              <th>Name</th>
              <th>EK netto</th>
              <th>Zubehör</th>
              <th>Liste brutto</th>
              <th>VK netto</th>
              <th>VK brutto</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <CustomerPriceRow key={item.id} item={item} presets={presets} vatRate={vatRate} onChange={onChange} />
            ))}
          </tbody>
          <OfferTotals items={items} vatRate={vatRate} />
        </table>
      </div>
      <div className="actions">
        <button className="secondary" type="button" onClick={() => api<Deal>(`/api/deals/${deal.id}/items`, { method: "POST", body: JSON.stringify({}) }).then(onChange)}>
          Position hinzufügen
        </button>
      </div>
      <h2>Leasing</h2>
      <p className="lease-note">Anschaffungswert ist die Summe VK brutto{saleGross == null ? "" : `: ${euro(saleGross)}`}.</p>
      {leases.map((row) => (
        <LeaseTerm key={row.id} row={row} canDelete={leases.length > 1} onChange={onChange} />
      ))}
      <div className="actions">
        <button
          className="secondary"
          type="button"
          onClick={() => api<Deal>(`/api/deals/${deal.id}/leases`, {
            method: "POST",
            body: JSON.stringify({ months: settings.leaseMonths, residual: settings.leaseResidual, downPayment: 0 }),
          }).then(onChange)}
        >
          Laufzeit hinzufügen
        </button>
        {requestReady ? (
          <a
            className="primary"
            href={requestHref}
            onClick={(event) => {
              event.preventDefault();
              const href = requestHref;
              api<Deal>(`/api/deals/${deal.id}/offer-request`, { method: "POST" })
                .then(onChange)
                .catch(() => undefined)
                .finally(() => { window.location.href = href; });
            }}
          >
            Angebot anfragen
          </a>
        ) : (
          <button type="button" className="primary" disabled>Angebot anfragen</button>
        )}
      </div>
      {!deviceReady && <p className="error">Kein Gerät ausgewählt.</p>}
      {deviceReady && !vkReady && <p className="error">Jede Position braucht VK netto oder VK brutto.</p>}
    </section>
  );
}

function LeaseTerm({ row, canDelete, onChange }: { row: DealLease; canDelete: boolean; onChange: (deal: Deal) => void }) {
  const [months, setMonths] = useState(String(row.months));
  const [residual, setResidual] = useState(moneyInput(rateToPercent(row.residual)));
  const [down, setDown] = useState(moneyInput(row.downPayment));
  useEffect(() => {
    setMonths(String(row.months));
    setResidual(moneyInput(rateToPercent(row.residual)));
    setDown(moneyInput(row.downPayment));
  }, [row.months, row.residual, row.downPayment]);
  function save(patch: Record<string, unknown>) {
    api<Deal>(`/api/deal-leases/${row.id}`, { method: "PATCH", body: JSON.stringify(patch) }).then(onChange).catch(() => undefined);
  }
  return (
    <div className="offer-lease">
      <label>
        Laufzeit (Monate)
        <input
          inputMode="decimal"
          value={months}
          onChange={(event) => setMonths(event.target.value)}
          onBlur={() => {
            const value = parseAmount(months);
            if (value != null) save({ months: Math.round(value) });
          }}
        />
      </label>
      <label>
        Restwert %
        <input
          inputMode="decimal"
          value={residual}
          onChange={(event) => setResidual(event.target.value)}
          onBlur={() => {
            const value = parseAmount(residual);
            if (value != null) save({ residual: percentToRate(value) });
          }}
        />
      </label>
      <label>
        Mietsonderzahlung €
        <input
          inputMode="decimal"
          value={down}
          onChange={(event) => setDown(event.target.value)}
          onBlur={() => {
            const value = parseAmount(down);
            if (value != null) save({ downPayment: value });
          }}
        />
      </label>
      {canDelete ? <TrashButton onClick={() => api<Deal>(`/api/deal-leases/${row.id}`, { method: "DELETE" }).then(onChange)} /> : <span />}
    </div>
  );
}

function offerRequest(deal: Deal, items: DealItem[], vatRate: number, leases: DealLease[]) {
  const devices = items.map((item) => {
    const lines = [item.name, `Liste: ${euro(item.listGross)}`];
    const gross = quotedSale(item);
    if (gross != null) {
      lines.push(`VK netto: ${euro(offerNet(gross, vatRate))}`);
      lines.push(`VK brutto: ${euro(gross)}`);
    }
    return lines.join("\n");
  });
  const lease = leases.flatMap((row, index) => [
    leases.length > 1 ? `Variante ${index + 1}` : "",
    `Laufzeit: ${row.months} Monate`,
    `Restwert: ${moneyInput(rateToPercent(row.residual))} %`,
    `Mietsonderzahlung: ${euro(row.downPayment)}`,
  ].filter(Boolean));
  const who = [deal.name, deal.practice, deal.street, deal.city, deal.phone, deal.email].filter(Boolean).join("\n");
  const trial = !deal.probeAt
    ? "Probestellung: noch offen."
    : [
      `Probestellung: ${deDateTime(deal.probeAt)}`,
      `Gerät: ${deal.productName || "Kein Gerät ausgewählt"}`,
      deal.deviceSource === "stock" ? "Eigenes Lager, bitte buchen." : deal.deviceSource === "delivery" ? "Lieferung, bitte liefern." : "Geräteherkunft noch offen.",
    ].join("\n");
  return `${who}\n\nBitte Angebot erstellen.\n\nGeräte\n\n${devices.join("\n\n") || "—"}\n\nLeasing, falls gewünscht\n\n${lease.join("\n") || "Kein Leasing."}\n\n${trial}`;
}
