import { useEffect, useRef, useState } from "react";
import { euro, type DevicePreset } from "./api";
import { TrashButton } from "./TrashButton";
import { EXAMPLE_COSTS, EXAMPLE_IMPULSES, EXAMPLE_REVISION_COST, EXAMPLE_REVISION_MILLION, EXAMPLE_VISITS, EXAMPLE_WEEKS, treatmentsPerRevision, wearCost, yearlyCosts, yearlyEarnings, yearlyLeft } from "../shared/economics";
import { GOAE_EXTRA, boundedFactor, factorChoices, formatFactor, goaeBand, goaeFee, searchGoae, type GoaeCode } from "../shared/goae";
import { parseAmount, roundMoney } from "../shared/pricing";

type HonorLine = GoaeCode & { id: number; factor: string; count: string };
type CoverMode = "buy" | "lease";
type CostKind = "service" | "custom";
type CostRow = { id: number; kind: CostKind; name: string; yearly: string };

export function PracticeCalculator({ presets, onClose }: { presets: DevicePreset[]; onClose: () => void }) {
  const [visits, setVisits] = useState(String(EXAMPLE_VISITS));
  const [weeks, setWeeks] = useState(String(EXAMPLE_WEEKS));
  const [lines, setLines] = useState<HonorLine[]>(() => [
    { id: 1, ...GOAE_EXTRA[0], factor: "2,3", count: "1" },
  ]);
  const [costs, setCosts] = useState<CostRow[]>(() =>
    EXAMPLE_COSTS.map((cost, index) => ({ id: index + 1, kind: "service" as const, name: cost.name, yearly: String(cost.yearly) })),
  );
  const [revisionMillion, setRevisionMillion] = useState(String(EXAMPLE_REVISION_MILLION));
  const [revisionCost, setRevisionCost] = useState(String(EXAMPLE_REVISION_COST));
  const [impulses, setImpulses] = useState(String(EXAMPLE_IMPULSES));
  const [mode, setMode] = useState<CoverMode>("buy");
  const [price, setPrice] = useState("20000");
  const [years, setYears] = useState("5");
  const [rate, setRate] = useState("400");
  const nextId = useRef(EXAMPLE_COSTS.length + 1);
  const filled = useRef(false);

  useEffect(() => {
    const first = presets[0];
    if (!first || filled.current) return;
    filled.current = true;
    setPrice(String(first.listPrice));
    setRevisionCost(String(first.revisionCost));
    setRevisionMillion(String(first.revisionMillion));
    setImpulses(String(first.impulses));
    setRate(String(first.leaseMonthly));
    setCosts([
      { id: 1, kind: "service", name: "Geräteservice", yearly: String(first.serviceYearly) },
    ]);
    nextId.current = 2;
  }, [presets]);

  const fee = roundMoney(lines.reduce((sum, line) => {
    const count = parseAmount(line.count) ?? 0;
    return sum + goaeFee(line.points, boundedFactor(line.ziffer, parseAmount(line.factor) ?? 0)) * Math.max(0, count);
  }, 0));
  const visitCount = parseAmount(visits) ?? 0;
  const weekCount = parseAmount(weeks) ?? 0;
  const earnings = yearlyEarnings(visitCount, fee, weekCount);
  const treatmentsPerYear = Math.max(0, visitCount) * Math.max(0, weekCount);
  const wear = wearCost(treatmentsPerYear, parseAmount(impulses) ?? 0, parseAmount(revisionMillion) ?? 0, parseAmount(revisionCost) ?? 0);
  const perRevision = treatmentsPerRevision(parseAmount(impulses) ?? 0, parseAmount(revisionMillion) ?? 0);
  const costRows = costs.map((cost) => ({ name: cost.name, yearly: parseAmount(cost.yearly) ?? 0 }));
  const operating = roundMoney(yearlyCosts(costRows) + wear);
  const left = yearlyLeft(earnings, operating);
  const priceValue = parseAmount(price) ?? 0;
  const yearValue = Math.max(0, parseAmount(years) ?? 0);
  const rateValue = parseAmount(rate) ?? 0;
  const picture = reimbursementPicture({
    mode,
    earnings,
    treatmentsPerYear,
    perRevision,
    revisionCost: parseAmount(revisionCost) ?? 0,
    rows: costRows,
    price: priceValue,
    years: yearValue,
    rate: rateValue,
  });

  function addCode(code: GoaeCode) {
    const id = nextId.current;
    nextId.current += 1;
    setLines((rows) => [...rows, { id, ...code, factor: formatFactor(goaeBand(code.ziffer).standard), count: "1" }]);
  }

  return (
    <div className="show-room">
      <div className="show-sheet">
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Zurück zur Pipeline</button>
        </div>
        <h1>Amortisationsrechner</h1>
        <section>
          <h2>Abrechnung</h2>
          <GoaeSearch onPick={addCode} />
          <div className="bill">
            {lines.length === 0 && <p className="bill-title">Ziffern hinzufügen. Die Summe gilt je Behandlung.</p>}
            {lines.map((line) => {
              const band = goaeBand(line.ziffer);
              const amount = roundMoney(goaeFee(line.points, boundedFactor(line.ziffer, parseAmount(line.factor) ?? 0)) * Math.max(0, parseAmount(line.count) ?? 0));
              return (
                <article className="bill-line" key={line.id}>
                  <div className="bill-id">
                    <strong>{line.ziffer}</strong>
                    <span>{euro(amount)}</span>
                  </div>
                  <p className="bill-title">{line.title}</p>
                  <div className="bill-edit">
                    <label>
                      Faktor
                      <input
                        inputMode="decimal"
                        value={line.factor}
                        onChange={(event) => updateLine(setLines, line.id, { factor: event.target.value })}
                        onBlur={() => {
                          const raw = parseAmount(line.factor);
                          const next = raw == null || raw < 1 ? band.standard : Math.min(raw, band.max);
                          updateLine(setLines, line.id, { factor: formatFactor(next) });
                        }}
                      />
                    </label>
                    <label>
                      Anzahl
                      <input inputMode="decimal" value={line.count} onChange={(event) => updateLine(setLines, line.id, { count: event.target.value })} />
                    </label>
                  </div>
                  <div className="factor-picks">
                      {factorChoices(line.ziffer).map((factor) => (
                        <button type="button" key={factor} className={parseAmount(line.factor) === factor ? "active" : "ghost"} onClick={() => updateLine(setLines, line.id, { factor: formatFactor(factor) })}>{formatFactor(factor)}</button>
                      ))}
                      <span className="bill-cap">bis {formatFactor(band.max)}</span>
                      <TrashButton onClick={() => setLines((rows) => rows.filter((row) => row.id !== line.id))} />
                    </div>
                </article>
              );
            })}
            <div className="bill-sum">
              <span>Summe je Behandlung</span>
              <strong>{euro(fee)}</strong>
            </div>
          </div>
        </section>
        <div className="grid2">
          <label>
            Behandlungen / Woche
            <input inputMode="decimal" value={visits} onChange={(event) => setVisits(event.target.value)} />
          </label>
          <label>
            Wochen / Jahr
            <input inputMode="decimal" value={weeks} onChange={(event) => setWeeks(event.target.value)} />
          </label>
        </div>
        <section>
          <div className="show-line">
            <span>Ertrag im Jahr</span>
            <strong>{euro(earnings)}</strong>
          </div>
          <h2 className="as-written">Revision</h2>
          <div className="grid2">
            <label>
              Revision nach Mio. Impulse
              <PresetSelect
                label="Revision nach Mio. Impulse"
                options={presets.map((preset) => ({ id: preset.id, label: `${preset.name} ${countText(preset.revisionMillion)} Mio.` }))}
                onPick={(id) => {
                  const preset = presets.find((item) => item.id === id);
                  if (preset) setRevisionMillion(String(preset.revisionMillion));
                }}
              />
              <input inputMode="decimal" value={revisionMillion} onChange={(event) => setRevisionMillion(event.target.value)} />
            </label>
            <label>
              Revisionskosten brutto €
              <PresetSelect
                label="Revisionskosten"
                options={presets.map((preset) => ({ id: preset.id, label: `${preset.name} ${euro(preset.revisionCost)}` }))}
                onPick={(id) => {
                  const preset = presets.find((item) => item.id === id);
                  if (!preset) return;
                  setRevisionCost(String(preset.revisionCost));
                  setRevisionMillion(String(preset.revisionMillion));
                }}
              />
              <input inputMode="decimal" value={revisionCost} onChange={(event) => setRevisionCost(event.target.value)} />
            </label>
            <label>
              Impulse / Behandlung
              <PresetSelect
                label="Impulse / Behandlung"
                options={presets.map((preset) => ({ id: preset.id, label: `${preset.name} ${countText(preset.impulses)}` }))}
                onPick={(id) => {
                  const preset = presets.find((item) => item.id === id);
                  if (preset) setImpulses(String(preset.impulses));
                }}
              />
              <input inputMode="decimal" value={impulses} onChange={(event) => setImpulses(event.target.value)} />
            </label>
          </div>
          {perRevision != null && (
            <p className="goae-title">Eine Revision nach {countText(perRevision)} Behandlungen.</p>
          )}
          <div className="show-line">
            <span>Revision brutto im Jahr</span>
            <strong>{euro(wear)}</strong>
          </div>
          {costs.map((cost) => (
            <div className="cost-edit" key={cost.id}>
              <PresetSelect
                label={cost.name}
                options={costOptions(presets, cost.kind)}
                onPick={(id) => {
                  const picked = pickCost(presets, id, cost.kind);
                  if (!picked) return;
                  setCosts((rows) => rows.map((row) => row.id === cost.id ? { ...row, ...picked } : row));
                }}
              />
              <input aria-label="Kostenname" value={cost.name} onChange={(event) => setCosts((rows) => rows.map((row) => row.id === cost.id ? { ...row, name: event.target.value } : row))} />
              <input aria-label="Kosten im Jahr" inputMode="decimal" value={cost.yearly} onChange={(event) => setCosts((rows) => rows.map((row) => row.id === cost.id ? { ...row, yearly: event.target.value } : row))} />
              <TrashButton onClick={() => setCosts((rows) => rows.filter((row) => row.id !== cost.id))} />
            </div>
          ))}
          <div className="show-line total">
            <span>Nach laufenden Kosten</span>
            <strong>{euro(left)}</strong>
          </div>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const id = nextId.current;
              nextId.current += 1;
              setCosts((rows) => [...rows, { id, kind: "custom", name: "Weitere Kosten", yearly: "0" }]);
            }}
          >
            Kosten hinzufügen
          </button>
        </section>
        <section className={mode === "buy" ? "chart-buy" : "chart-lease"}>
          <div className="mode-toggle">
            <button type="button" className={mode === "buy" ? "active" : "ghost"} onClick={() => setMode("buy")}>Kaufen</button>
            <button type="button" className={mode === "lease" ? "active" : "ghost"} onClick={() => setMode("lease")}>Leasing</button>
          </div>
          <div className="grid2">
            {mode === "buy" ? (
              <label>
                Kaufpreis €
                <PresetSelect
                  label="Listenpreis"
                  options={presets.map((preset) => ({ id: preset.id, label: `${preset.name} ${euro(preset.listPrice)}` }))}
                  onPick={(id) => {
                    const preset = presets.find((item) => item.id === id);
                    if (preset) setPrice(String(preset.listPrice));
                  }}
                />
                <input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} />
              </label>
            ) : (
              <label>
                Rate € / Monat
                <PresetSelect
                  label="Rate"
                  options={presets.map((preset) => ({ id: preset.id, label: `${preset.name} ${euro(preset.leaseMonthly)}` }))}
                  onPick={(id) => {
                    const preset = presets.find((item) => item.id === id);
                    if (preset) setRate(String(preset.leaseMonthly));
                  }}
                />
                <input inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
              </label>
            )}
            <label>
              Jahre
              <input inputMode="decimal" value={years} onChange={(event) => setYears(event.target.value)} />
            </label>
          </div>
          <p className="roi-kicker">{picture.kicker}</p>
          <p className={picture.gap < 0 ? "roi-figure down" : "roi-figure"}>{picture.headline}</p>
          <div className="kpi-row">
            <p className="kpi"><span>Erstattung</span><strong>{euro(picture.income)}</strong></p>
            <p className="kpi"><span>Kosten</span><strong>{euro(picture.cost)}</strong></p>
            <p className="kpi"><span>{picture.fixedLabel}</span><strong>{euro(picture.fixed)}</strong></p>
          </div>
          <p className="roi-note">{picture.note}</p>
          <FlowChart months={picture.months} />
        </section>
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Schließen</button>
        </div>
      </div>
    </div>
  );
}

function costOptions(presets: DevicePreset[], kind: CostKind) {
  return presets.map((preset) => ({
    id: preset.id,
    label: kind === "service" ? `${preset.name} ${euro(preset.serviceYearly)}` : `${preset.name} Geräteservice ${euro(preset.serviceYearly)}`,
  }));
}

function pickCost(presets: DevicePreset[], id: string, kind: CostKind): Partial<CostRow> | null {
  const preset = presets.find((item) => item.id === id);
  if (!preset) return null;
  if (kind === "service") return { yearly: String(preset.serviceYearly) };
  return { name: "Geräteservice", yearly: String(preset.serviceYearly) };
}

function PresetSelect({ label, options, onPick }: { label: string; options: { id: string; label: string }[]; onPick: (id: string) => void }) {
  if (options.length === 0) return null;
  return (
    <select className="preset-select" aria-label={label} value="" onChange={(event) => event.target.value && onPick(event.target.value)}>
      <option value="">{label}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
  );
}

function countText(value: number): string {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(value);
}

type FlowDrop = { name: string; amount: number; tone: "fixed" | "revision" | "service" | "lease" };
type FlowMonth = { up: number; drops: FlowDrop[] };

function reimbursementPicture({
  mode,
  earnings,
  treatmentsPerYear,
  perRevision,
  revisionCost,
  rows,
  price,
  years,
  rate,
}: {
  mode: CoverMode;
  earnings: number;
  treatmentsPerYear: number;
  perRevision: number | null;
  revisionCost: number;
  rows: { name: string; yearly: number }[];
  price: number;
  years: number;
  rate: number;
}) {
  const horizon = years > 0 ? Math.max(1, Math.round(years * 12)) : 0;
  const perMonth = treatmentsPerYear / 12;
  const services = rows.filter((row) => row.name.trim() && row.yearly > 0);
  let done = 0;
  let nextRevision = perRevision ?? Number.POSITIVE_INFINITY;
  const months: FlowMonth[] = [];
  for (let month = 1; month <= horizon; month += 1) {
    const drops: FlowDrop[] = [];
    if (month === 1 && mode === "buy" && price > 0) drops.push({ name: "Kauf", amount: price, tone: "fixed" });
    if (mode === "lease" && rate > 0) drops.push({ name: "Leasing", amount: rate, tone: "lease" });
    done += perMonth;
    if (perRevision != null && perRevision > 0 && revisionCost > 0) {
      let revision = 0;
      while (done + 1e-6 >= nextRevision) {
        revision += revisionCost;
        nextRevision += perRevision;
      }
      if (revision > 0) drops.push({ name: "Revision", amount: revision, tone: "revision" });
    }
    for (const row of services) {
      const full = month % 12 === 0;
      const tail = month === horizon && horizon % 12 !== 0;
      const share = full ? 1 : tail ? (horizon % 12) / 12 : 0;
      if (share > 0) drops.push({ name: row.name, amount: row.yearly * share, tone: "service" });
    }
    months.push({ up: earnings / 12, drops });
  }
  const income = roundMoney(months.reduce((sum, month) => sum + month.up, 0));
  const cost = roundMoney(months.reduce((sum, month) => sum + month.drops.reduce((part, drop) => part + drop.amount, 0), 0));
  const gap = roundMoney(income - cost);
  const fixed = roundMoney(mode === "buy" ? price : rate * horizon);
  return {
    months,
    income,
    cost,
    gap,
    fixed,
    fixedLabel: mode === "buy" ? "davon Kauf" : "davon Leasing",
    kicker: `In ${countText(horizon / 12)} Jahren`,
    headline: gap >= 0 ? `${euro(gap)} bleiben` : `${euro(-gap)} fehlen`,
    note: "X ist die Zeit, Y der aufgelaufene Betrag. Die Gewinnschwelle ist der Schnitt von Erstattung und Kosten.",
  };
}

function updateLine(setLines: (value: HonorLine[] | ((rows: HonorLine[]) => HonorLine[])) => void, id: number, patch: Partial<HonorLine>) {
  setLines((rows) => rows.map((row) => row.id === id ? { ...row, ...patch } : row));
}

function GoaeSearch({ onPick }: { onPick: (code: GoaeCode) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = query.trim() ? searchGoae(query) : GOAE_EXTRA;

  function choose(code: GoaeCode) {
    onPick(code);
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  }

  return (
    <div className="goae-search">
      <label>
        GOÄ Ziffer
        <input
          ref={inputRef}
          value={query}
          placeholder="Ziffer oder Leistung, dann Eingabe"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results[0]) {
              event.preventDefault();
              choose(results[0]);
            }
            if (event.key === "Escape") setOpen(false);
          }}
        />
      </label>
      {open && (
        <div className="goae-results" role="listbox">
          {results.length === 0 && <p className="goae-title">Keine Ziffer</p>}
          {results.map((code) => (
            <button
              type="button"
              className="goae-hit"
              key={code.ziffer}
              onClick={() => choose(code)}
            >
              <strong>{code.ziffer}</strong>
              <span>{code.title}</span>
              <em>{euro(goaeFee(code.points, goaeBand(code.ziffer).standard))}<small>bis {formatFactor(goaeBand(code.ziffer).max)}</small></em>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type BalancePoint = { x: number; income: number; cost: number };

function balanceSeries(months: FlowMonth[]): BalancePoint[] {
  const series: BalancePoint[] = [{ x: 0, income: 0, cost: 0 }];
  let income = 0;
  let cost = 0;
  months.forEach((month, index) => {
    for (const drop of month.drops) {
      if (index === 0 && drop.tone === "fixed") {
        cost += drop.amount;
        series.push({ x: 0, income, cost });
      }
    }
    for (const drop of month.drops) {
      if (!(index === 0 && drop.tone === "fixed")) cost += drop.amount;
    }
    income += month.up;
    series.push({ x: index + 1, income, cost });
  });
  return series;
}

function breakEven(series: BalancePoint[]): { x: number; y: number } | null {
  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1];
    const next = series[index];
    if (!previous || !next) continue;
    const before = previous.income - previous.cost;
    const after = next.income - next.cost;
    if (before >= 0 || after < 0) continue;
    const span = after - before;
    const share = span === 0 ? 1 : -before / span;
    return {
      x: previous.x + (next.x - previous.x) * share,
      y: previous.income + (next.income - previous.income) * share,
    };
  }
  return null;
}

function FlowChart({ months }: { months: FlowMonth[] }) {
  const width = 640;
  const height = 300;
  const pad = { l: 58, r: 16, t: 22, b: 36 };
  const series = balanceSeries(months);
  const horizon = Math.max(1, months.length);
  const peak = Math.max(1, ...series.map((point) => Math.max(point.income, point.cost)));
  const max = peak * 1.08;
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const xOf = (month: number) => pad.l + (month / horizon) * innerW;
  const yOf = (value: number) => pad.t + ((max - value) / max) * innerH;
  const line = (pick: (point: BalancePoint) => number) => series
    .map((point, index) => `${index === 0 ? "M" : "L"}${xOf(point.x).toFixed(1)},${yOf(pick(point)).toFixed(1)}`)
    .join(" ");
  const even = breakEven(series);
  const ticks: number[] = [];
  const step = horizon > 18 ? 12 : 1;
  for (let month = 0; month <= horizon; month += step) ticks.push(month);
  const yTicks = [0, peak / 2, peak];
  const labelOnRight = even != null && even.x < horizon * 0.72;

  return (
    <figure className="chart-frame">
      <svg className="roi-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="XY-Diagramm mit Gewinnschwelle">
        <line x1={pad.l} x2={width - pad.r} y1={yOf(0)} y2={yOf(0)} className="roi-axis-line" />
        <line x1={pad.l} x2={pad.l} y1={pad.t} y2={yOf(0)} className="roi-axis-line" />
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={yOf(tick)} y2={yOf(tick)} className="roi-grid" />
            <text x={pad.l - 8} y={yOf(tick) + 4} textAnchor="end" className="roi-axis">{axisEuro(tick)}</text>
          </g>
        ))}
        <path d={line((point) => point.cost)} className="roi-costs" />
        <path d={line((point) => point.income)} className="roi-line" />
        {even && (
          <g>
            <line x1={xOf(even.x)} x2={xOf(even.x)} y1={yOf(0)} y2={pad.t} className="roi-even" />
            <line x1={pad.l} x2={width - pad.r} y1={yOf(even.y)} y2={yOf(even.y)} className="roi-even" />
            <circle cx={xOf(even.x)} cy={yOf(even.y)} r="4.5" className="roi-cross" />
            <text x={xOf(even.x) + (labelOnRight ? 8 : -8)} y={pad.t + 12} textAnchor={labelOnRight ? "start" : "end"} className="roi-even-label">Gewinnschwelle</text>
          </g>
        )}
        {ticks.map((month) => (
          <text key={month} x={xOf(month)} y={height - 22} textAnchor="middle" className="roi-axis">
            {horizon > 18 ? month / 12 : month}
          </text>
        ))}
        <text x={width - pad.r} y={height - 6} textAnchor="end" className="roi-axis">{horizon > 18 ? "Jahre" : "Monate"}</text>
      </svg>
      <div className="chart-legend">
        <span><i className="swatch income" />Erstattung</span>
        <span><i className="swatch costs" />Kosten</span>
        <span><i className="swatch even" />Gewinnschwelle{even ? ` nach ${countText(even.x)} Monaten` : " nicht erreicht"}</span>
      </div>
    </figure>
  );
}

function axisEuro(value: number): string {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1000) return `${sign}${new Intl.NumberFormat("de-DE", { maximumFractionDigits: abs >= 10000 ? 0 : 1 }).format(abs / 1000)} T€`;
  return `${sign}${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(abs)} €`;
}
