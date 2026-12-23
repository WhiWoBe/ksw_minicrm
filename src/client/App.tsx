import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { TrashButton } from "./TrashButton";
import {
  api,
  AuthError,
  deDate,
  deDateTime,
  euro,
  percent,
  todayIso,
  type Deal,
  type DealPlan,
  type DevicePreset,
  type StoredDocument,
  type Meta,
  type PriceItem,
  type Settings,
} from "./api";
import { CARD_FIELD_LABEL, cardFieldsFromReading, parseCard, type CardProposal } from "../shared/card";
import { ContactDialog } from "./ContactDialog";
import { CustomerOffer } from "./CustomerOffer";
import { FollowUpActions } from "./FollowUpActions";
import { LeasingCalculator } from "./LeasingCalculator";
import { PracticeCalculator } from "./PracticeCalculator";
import { leadListText, type ExportLead } from "../shared/export";
import { FAIR_SAMPLE, SUPPLIER_SAMPLE } from "../shared/paste";
import { CardCrop } from "./CardCrop";
import { CardSourceLaunch } from "./card-source";
import { CARD_PHASE_TEXT, HANDOFF_ERROR, handoffExportedBlob, mergeProposal, noteCardBoundary, settleRecognizedCard, type CardStep } from "./card-read";
import { lookupCapturedPlace, placeForCapture } from "./place-lookup";
import { readCard } from "./ocr";
import exifr from "exifr";
import { margin, offerNet, parseAmount, percentToRate, rateToPercent, roundMoney } from "../shared/pricing";
import { hasFutureAction, planActionChoices, trialDetailsReady, trialOfficeDraft } from "../shared/form";
import { PROGRESS_LABEL, milestoneLines, nextProgressLabel, progressActionForTarget, progressChoices, type ProgressAction } from "../shared/progress";
import { CHANCES, CLOSE_CHANCES, LOOKUP_KINDS, LOOKUP_LABEL, NEXT_ACTION_LABEL, OPEN_STAGES, chanceLabel, stageHistoryText, stageLabel, type LookupKind, type NextAction } from "../shared/stages";

type View = "board" | "today" | "customers" | "prices" | "settings" | "bin";

type Draft = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  website: string;
  productId: string;
  devicePresetId: string;
  nextDate: string;
  leadDate: string;
  capturedPlace: string;
  note: string;
  priceItemId: string;
  text: string;
};

const emptyDraft = (): Draft => ({
  name: "",
  practice: "",
  city: "",
  street: "",
  phone: "",
  email: "",
  website: "",
  productId: "",
  devicePresetId: "",
  nextDate: "",
  leadDate: todayIso(),
  capturedPlace: "",
  note: "",
  priceItemId: "",
  text: "",
});

function typingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [prices, setPrices] = useState<PriceItem[]>([]);
  const [presets, setPresets] = useState<DevicePreset[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [view, setView] = useState<View>("board");
  const [showClosed, setShowClosed] = useState(false);
  const [deal, setDeal] = useState<Deal | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [progress, setProgress] = useState<{ id: string; action?: ProgressAction; uid?: string } | null>(null);
  const [binAsk, setBinAsk] = useState<{ id: string; name: string } | null>(null);
  const [pipeAsk, setPipeAsk] = useState<{ id: string; name: string } | null>(null);
  const [customerTick, setCustomerTick] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showOpen, setShowOpen] = useState(false);
  const [leader, setLeader] = useState(false);
  const [error, setError] = useState("");
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const planRef = useRef<(() => void) | null>(null);
  const tryLeaveRef = useRef<(action: () => void) => void>((action) => action());

  const refresh = useCallback(async () => {
    const [nextMeta, nextPrices, nextPresets, nextDeals] = await Promise.all([
      api<Meta>("/api/meta"),
      api<PriceItem[]>("/api/prices"),
      api<DevicePreset[]>("/api/device-presets"),
      api<Deal[]>(`/api/deals?closed=${showClosed ? "1" : "0"}`),
    ]);
    setMeta(nextMeta);
    setPrices(nextPrices);
    setPresets(nextPresets);
    setDeals(nextDeals);
  }, [showClosed]);

  useEffect(() => {
    api("/api/session")
      .then(() => setAuthed(true))
      .catch((reason: unknown) => {
        if (reason instanceof AuthError) setAuthed(false);
        else setError(reason instanceof Error ? reason.message : "Fehler");
      });
  }, []);

  useEffect(() => {
    if (!authed) return;
    refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Fehler"));
  }, [authed, refresh]);

  const loadDeal = useCallback(async (id: string) => {
    try {
      const next = await api<Deal>(`/api/deals/${id}`);
      setSearchOpen(false);
      setCaptureOpen(false);
      setDeal(next);
      setError("");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Lead konnte nicht geöffnet werden");
    }
  }, []);

  const openDeal = useCallback((id: string) => {
    tryLeaveRef.current(() => { void loadDeal(id); });
  }, [loadDeal]);

  const patchDeal = useCallback(async (id: string, body: Record<string, unknown>, open = true) => {
    const next = await api<Deal>(`/api/deals/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    if (open) setDeal(next);
    await refresh();
    return next;
  }, [refresh]);

  useEffect(() => {
    let armed = false;
    let timer = 0;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setCaptureOpen(false);
        setVoiceOpen(false);
        setLeader(false);
        armed = false;
        return;
      }
      if (typingTarget(event.target)) return;
      if (event.key === " " && !armed && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        armed = true;
        setLeader(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          armed = false;
          setLeader(false);
        }, 1200);
        return;
      }
      if (!armed) return;
      armed = false;
      setLeader(false);
      window.clearTimeout(timer);
      const key = event.key.toLowerCase();
      if (key === "c") setCaptureOpen(true);
      if (key === "s") setSearchOpen(true);
      if (key === "t") tryLeaveRef.current(() => { setDeal(null); setView("today"); });
      if (key === "n") noteRef.current?.focus();
      if (key === "d") planRef.current?.();
      if ("12345".includes(key) && deal) {
        const stage = OPEN_STAGES[Number(key) - 1];
        const action = stage ? progressActionForTarget(deal, stage) : null;
        if (action) setProgress({ id: deal.id, action });
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deal]);

  if (authed === null) return <p className="page">Laden…</p>;
  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;
  if (!meta) return <p className="page">Laden…</p>;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">Mini CRM</div>
        <nav className="nav">
          <button className={view === "board" && !deal ? "active" : ""} onClick={() => tryLeaveRef.current(() => { setDeal(null); setView("board"); })}>Pipeline</button>
          <button className={view === "today" && !deal ? "active" : ""} onClick={() => tryLeaveRef.current(() => { setDeal(null); setView("today"); })}>Kalender</button>
          <button className={view === "customers" && !deal ? "active" : ""} onClick={() => tryLeaveRef.current(() => { setDeal(null); setView("customers"); })}>Kunden</button>
        </nav>
        <div className="spacer" />
        <PlusMenu onLead={() => setCaptureOpen(true)} onVoice={() => setVoiceOpen(true)} />
        <ToolsMenu
          active={(view === "prices" && !deal) || showOpen}
          onPrices={() => tryLeaveRef.current(() => { setDeal(null); setView("prices"); })}
          onPractice={() => setShowOpen(true)}
        />
        <button className="secondary" onClick={() => setSearchOpen(true)}>Suche</button>
        <CogMenu
          active={(view === "settings" || view === "bin") && !deal}
          onSettings={() => tryLeaveRef.current(() => { setDeal(null); setView("settings"); })}
          onExport={() => setExportOpen(true)}
          onBin={() => tryLeaveRef.current(() => { setDeal(null); setView("bin"); })}
        />
      </header>
      {leader && <div className="leader">c erfassen · s suche · t kalender · n notiz · d aktion · 1–5 stufe</div>}
      {error && <p className="error page">{error}</p>}
      {deal ? (
        <DealView
          deal={deal}
          meta={meta}
          presets={presets}
          noteRef={noteRef}
          planRef={planRef}
          onChange={setDeal}
          onPatch={(body) => patchDeal(deal.id, body)}
          onProgress={(action, uid) => setProgress({ id: deal.id, action, uid })}
          onClose={() => setDeal(null)}
          onLeavePipeline={() => setPipeAsk({ id: deal.id, name: deal.name })}
          onReturnPipeline={async () => {
            const next = await api<Deal>(`/api/deals/${deal.id}/pipeline`, { method: "POST", body: JSON.stringify({ active: true }) });
            setDeal(next);
            await refresh();
          }}
          onRestore={async () => {
            const next = await api<Deal>(`/api/deals/${deal.id}/restore`, { method: "POST" });
            setDeal(next);
            await refresh();
          }}
          tryLeaveRef={tryLeaveRef}
        />
      ) : view === "board" ? (
        <Board deals={deals} showClosed={showClosed} onToggleClosed={() => setShowClosed((value) => !value)} onOpen={(id) => void openDeal(id)} onMove={(id, stage) => { const row = deals.find((item) => item.id === id); const action = row ? progressActionForTarget(row, stage) : null; if (action) setProgress({ id, action }); }} />
      ) : view === "today" ? (
        <Calendar onOpen={(id) => void openDeal(id)} />
      ) : view === "customers" ? (
        <Customers tick={customerTick} onOpen={(id) => void openDeal(id)} onFlag={(row) => setBinAsk({ id: row.id, name: row.name })} />
      ) : view === "bin" ? (
        <Bin onOpen={(id) => void openDeal(id)} />
      ) : view === "prices" ? (
        <Prices meta={meta} prices={prices} presets={presets} onChange={refresh} />
      ) : (
        <DeviceSettings meta={meta} presets={presets} onChange={refresh} />
      )}
      <p className="hint">Leertaste, dann c erfassen, s suchen, t Kalender, n Notiz, d Aktion, 1 bis 5 Stufe.</p>
      {showOpen && <PracticeCalculator presets={presets} onClose={() => setShowOpen(false)} />}
      {voiceOpen && (
        <VoiceNote
          dealId={deal?.id ?? ""}
          onClose={() => setVoiceOpen(false)}
          onSaved={(next) => {
            if (deal?.id === next.id) setDeal(next);
            setVoiceOpen(false);
          }}
        />
      )}
      {captureOpen && (
        <Capture
          meta={meta}
          prices={prices}
          presets={presets}
          onClose={() => setCaptureOpen(false)}
          onCreated={async (id) => {
            setCaptureOpen(false);
            await refresh();
            await openDeal(id);
          }}
        />
      )}
      {exportOpen && <ExportList onClose={() => setExportOpen(false)} />}
      {searchOpen && <Search onClose={() => setSearchOpen(false)} onOpen={(id) => void openDeal(id)} />}
      {progress && (
        <ProgressDialog
          dealId={progress.id}
          presets={presets}
          settings={meta.settings}
          initial={progress.action}
          planUid={progress.uid}
          onClose={() => setProgress(null)}
          onSaved={(next) => {
            setProgress(null);
            if (deal?.id === next.id) setDeal(next);
            void refresh();
          }}
        />
      )}
      {pipeAsk && (
        <div className="modal-back" onMouseDown={() => setPipeAsk(null)}>
          <form
            className="modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const asked = pipeAsk;
              setPipeAsk(null);
              void api<Deal>(`/api/deals/${asked.id}/pipeline`, { method: "POST", body: JSON.stringify({ active: false }) }).then(async (next) => {
                if (deal?.id === asked.id) setDeal(next);
                await refresh();
              });
            }}
          >
            <h2>Aus der Pipeline nehmen</h2>
            <p>{askedName(pipeAsk.name)} bleibt unter Kunden. Die Pipeline zeigt diesen Vorgang nicht mehr.</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setPipeAsk(null)}>Abbrechen</button>
              <button type="submit" className="primary">Aus der Pipeline nehmen</button>
            </div>
          </form>
        </div>
      )}
      {binAsk && (
        <div className="modal-back" onMouseDown={() => setBinAsk(null)}>
          <form
            className="modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const asked = binAsk;
              setBinAsk(null);
              void api(`/api/deals/${asked.id}/bin`, { method: "POST" }).then(async () => {
                if (deal?.id === asked.id) {
                  setDeal(null);
                  setView("bin");
                }
                setCustomerTick((value) => value + 1);
                await refresh();
              });
            }}
          >
            <h2>Zum Löschen vormerken</h2>
            <p>{askedName(binAsk.name)} wird als Kunde in den Papierkorb gelegt. Die Daten bleiben gespeichert und werden nicht gelöscht.</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setBinAsk(null)}>Abbrechen</button>
              <button type="submit" className="primary">In den Papierkorb</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function ProgressDialog({
  dealId,
  presets,
  settings,
  initial,
  planUid,
  onClose,
  onSaved,
}: {
  dealId: string;
  presets: DevicePreset[];
  settings: Meta["settings"];
  initial?: ProgressAction;
  planUid?: string;
  onClose: () => void;
  onSaved: (deal: Deal) => void;
}) {
  const [deal, setDeal] = useState<Deal | null>(null);
  const [action, setAction] = useState<ProgressAction | "">(initial ?? "");
  const [followUpDate, setFollowUpDate] = useState("");
  const [trialDate, setTrialDate] = useState(todayIso());
  const [trialTime, setTrialTime] = useState("09:00");
  const [trialDevice, setTrialDevice] = useState("");
  const [trialSource, setTrialSource] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const [signed, setSigned] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [office, setOffice] = useState<Deal | null>(null);
  useEffect(() => {
    api<Deal>(`/api/deals/${dealId}`).then((next) => {
      setDeal(next);
      const choices = progressChoices(next);
      setAction((current) => current && choices.includes(current) ? current : choices[0] ?? "");
      setTrialDevice((next.products ?? []).find((product) => product.devicePresetId)?.devicePresetId ?? next.devicePresetId ?? "");
      setFollowUpDate(daysFromToday(settings.followUpDays));
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Vorgang konnte nicht geladen werden."));
  }, [dealId, settings.followUpDays]);
  const choices = deal ? progressChoices(deal) : [];
  const closeout = deal ? nextProgressLabel(deal) === "Abschluss dokumentieren" : false;
  const ready = Boolean(action)
    && (action !== "offer" && action !== "verbal" || Boolean(followUpDate))
    && (action !== "trial" || Boolean(trialDate && trialTime && trialDevice && (trialSource === "stock" || trialSource === "delivery")))
    && (action !== "accept" || confirmed)
    && (action !== "sale" || (closeout ? deal?.docOffer === 1 : signed))
    && (action !== "loss" || Boolean(reason.trim()));
  if (office) {
    const draft = trialOfficeDraft({
      address: settings.offerRequestTo,
      name: office.name,
      practice: office.practice,
      street: office.street,
      city: office.city,
      phone: office.phone,
      email: office.email,
      device: office.productName || "Kein Gerät ausgewählt",
      probeAt: office.probeAt ?? "",
      source: office.deviceSource ?? "",
    });
    return (
      <div className="modal-back" onMouseDown={() => onSaved(office)}>
        <form className="modal" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => event.preventDefault()}>
          <h2>Backoffice informieren</h2>
          <p>Die Probestellung ist gespeichert. Der Entwurf öffnet sich in der Mail und wird nicht als gesendet gespeichert.</p>
          {"error" in draft && <p className="error">{draft.error}</p>}
          <div className="actions">
            <button type="button" className="secondary" onClick={() => onSaved(office)}>Schließen</button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                if ("error" in draft) return;
                officeMailto(settings.offerRequestTo.trim(), draft.subject, draft.body.split("\n"));
              }}
            >
              Backoffice informieren
            </button>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready || !action) return;
          setError("");
          void api<Deal>(`/api/deals/${dealId}/progress`, {
            method: "POST",
            body: JSON.stringify({
              action,
              uid: planUid,
              followUpDate: action === "offer" || action === "verbal" ? followUpDate : undefined,
              note: action === "accept" || action === "trial" ? note.trim() : undefined,
              confirmed: action === "accept" ? true : undefined,
              signed: action === "sale" && !closeout ? true : undefined,
              lossReason: action === "loss" ? reason.trim() : undefined,
              trial: action === "trial" ? { date: trialDate, time: trialTime, devicePresetId: trialDevice, source: trialSource } : undefined,
            }),
          }).then((next) => {
            if (action === "trial") setOffice(next);
            else onSaved(next);
          }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Vorgang konnte nicht fortgesetzt werden."));
        }}
      >
        <h2>Vorgang fortsetzen</h2>
        {deal && nextProgressLabel(deal) && <p>{nextProgressLabel(deal)}</p>}
        {!deal ? <p>Laden…</p> : (
          <div className="choice" role="radiogroup" aria-label="Nächster Schritt">
            {choices.map((value) => (
              <label key={value}>
                <input type="radio" name="progress" checked={action === value} onChange={() => setAction(value)} />
                {PROGRESS_LABEL[value]}
              </label>
            ))}
          </div>
        )}
        {(action === "offer" || action === "verbal") && (
          <label>
            Nächster Termin
            <input type="date" value={followUpDate} onChange={(event) => setFollowUpDate(event.target.value)} required />
          </label>
        )}
        {action === "trial" && (
          <div className="grid2">
            <label>Termin<input type="date" value={trialDate} onChange={(event) => setTrialDate(event.target.value)} required /></label>
            <label>Uhrzeit<input type="time" value={trialTime} onChange={(event) => setTrialTime(event.target.value)} required /></label>
            <label>
              Gerät
              <select value={trialDevice} onChange={(event) => setTrialDevice(event.target.value)} required>
                <option value="">Kein Gerät ausgewählt</option>
                {presets.map((item) => <option key={item.id} value={item.id}>{presetLabel(item)}</option>)}
              </select>
            </label>
            <label>
              Herkunft
              <select value={trialSource} onChange={(event) => setTrialSource(event.target.value)} required>
                <option value="">Offen</option>
                <option value="stock">Eigenes Lager</option>
                <option value="delivery">Lieferung</option>
              </select>
            </label>
            <label>
              Notiz
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
          </div>
        )}
        {action === "accept" && (
          <>
            <label className="check">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              Angebot angenommen
            </label>
            <label>
              Notiz
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
          </>
        )}
        {action === "sale" && (closeout ? (
          deal?.docOffer === 1 ? null : <p className="error">Unterschriebenes Angebot fehlt</p>
        ) : (
          <label className="check">
            <input type="checkbox" checked={signed} onChange={(event) => setSigned(event.target.checked)} />
            Unterschriebenes Angebot erhalten
          </label>
        ))}
        {action === "loss" && (
          <label>
            Grund
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="primary" disabled={!ready}>Speichern</button>
        </div>
      </form>
    </div>
  );
}

function PlusMenu({ onLead, onVoice }: { onLead: () => void; onVoice: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button type="button" className="primary plus" aria-label="Lead oder Sprachnotiz" title="Lead oder Sprachnotiz" aria-expanded={open} onClick={() => setOpen((value) => !value)}>+</button>
      {open && (
        <div className="menu-pop">
          <button type="button" onClick={() => { setOpen(false); onLead(); }}>Lead erfassen</button>
          <button type="button" onClick={() => { setOpen(false); onVoice(); }}>Sprachnotiz</button>
        </div>
      )}
    </div>
  );
}

function ToolsMenu({ active, onPrices, onPractice }: { active: boolean; onPrices: () => void; onPractice: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button type="button" className={active || open ? "secondary active" : "secondary"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>Tools</button>
      {open && (
        <div className="menu-pop">
          <button type="button" onClick={() => { setOpen(false); onPrices(); }}>Angebotsrechner</button>
          <button type="button" onClick={() => { setOpen(false); onPractice(); }}>Amortisationsrechner</button>
        </div>
      )}
    </div>
  );
}

function CogMenu({ active, onSettings, onExport, onBin }: { active: boolean; onSettings: () => void; onExport: () => void; onBin: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button type="button" className={active || open ? "cog active" : "cog"} aria-label="Einstellungen, Export und Papierkorb" title="Einstellungen, Export und Papierkorb" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path fill="currentColor" d="M19.14 12.94a7.43 7.43 0 0 0 .05-.94 7.43 7.43 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.28 7.28 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54a7.28 7.28 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.43 7.43 0 0 0-.05.94 7.43 7.43 0 0 0 .05.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.39 1.05.71 1.63.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.58-.23 1.13-.55 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z" />
        </svg>
      </button>
      {open && (
        <div className="menu-pop">
          <button type="button" onClick={() => { setOpen(false); onSettings(); }}>Einstellungen</button>
          <button type="button" onClick={() => { setOpen(false); onExport(); }}>Export für MyFactory</button>
          <button type="button" onClick={() => { setOpen(false); onBin(); }}>Papierkorb</button>
        </div>
      )}
    </div>
  );
}

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="login">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          api("/api/login", { method: "POST", body: JSON.stringify({ password }) })
            .then(onSuccess)
            .catch(() => setError("Passwort stimmt nicht"));
        }}
      >
        <h1>Mini CRM</h1>
        <label>
          Passwort
          <input type="password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit">Anmelden</button>
      </form>
    </div>
  );
}

function whatsAppHref(phone: string) {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `49${digits.slice(1)}`;
  return digits.length >= 8 ? `https://wa.me/${digits}` : "";
}

function columnTotal(rows: Deal[]) {
  const quoted = rows.flatMap((deal) => (deal.offerTotal == null ? [] : [deal.offerTotal]));
  const money = quoted.length ? euro(quoted.reduce((sum, value) => sum + value, 0)) : "—";
  const count = rows.length === 1 ? "1 Lead" : `${rows.length} Leads`;
  return `${count} · ${money}`;
}

function askedName(name: string) {
  return name.trim() || "Dieser Lead";
}

function QuietLeads({ deals, onOpen }: { deals: Deal[]; onOpen: (id: string) => void }) {
  const quiet = deals.filter((deal) => (
    deal.qualified
    && OPEN_STAGES.includes(deal.stage as (typeof OPEN_STAGES)[number])
    && (!deal.productName || deal.plan?.status !== "CONFIRMED")
  ));
  if (!quiet.length) return null;
  return (
    <div className="quiet">
      <span>Ohne nächsten Schritt</span>
      {quiet.map((deal) => (
        <button type="button" key={deal.id} className="secondary" onClick={() => onOpen(deal.id)}>
          {deal.name}
          <small>{[!deal.productName && "Kein Gerät", deal.plan?.status !== "CONFIRMED" && "Keine Aktion"].filter(Boolean).join(" · ")}</small>
        </button>
      ))}
    </div>
  );
}

function Board({
  deals,
  showClosed,
  onToggleClosed,
  onOpen,
  onMove,
}: {
  deals: Deal[];
  showClosed: boolean;
  onToggleClosed: () => void;
  onOpen: (id: string) => void;
  onMove: (id: string, stage: string) => void;
}) {
  const stages = showClosed ? (["SALE", "NOSALE"] as const) : OPEN_STAGES;
  const today = todayIso();
  const [layout, setLayout] = useState<"board" | "table">("board");
  const stageOrder = stages as readonly string[];
  const tableRows = [...deals].sort((left, right) => stageOrder.indexOf(left.stage) - stageOrder.indexOf(right.stage) || left.name.localeCompare(right.name, "de"));
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ name: string; x: number; y: number } | null>(null);

  function pointStage(x: number, y: number) {
    const hit = document.elementFromPoint(x, y);
    return hit?.closest<HTMLElement>("[data-stage]")?.dataset.stage ?? null;
  }

  function beginDrag(event: PointerEvent<HTMLButtonElement>, deal: Deal) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: deal.id, x: event.clientX, y: event.clientY, moved: false };
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>, deal: Deal) {
    const current = drag.current;
    if (!current || current.id !== deal.id) return;
    const distance = Math.hypot(event.clientX - current.x, event.clientY - current.y);
    if (!current.moved && distance < 8) return;
    current.moved = true;
    event.currentTarget.closest("article")?.classList.add("dragging");
    setHot(pointStage(event.clientX, event.clientY));
    setGhost({ name: deal.name, x: event.clientX, y: event.clientY });
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>, deal: Deal) {
    const current = drag.current;
    drag.current = null;
    event.currentTarget.closest("article")?.classList.remove("dragging");
    const stage = current?.moved ? pointStage(event.clientX, event.clientY) : null;
    setHot(null);
    setGhost(null);
    if (current?.moved && stage && stage !== deal.stage) onMove(deal.id, stage);
  }

  return (
    <div>
      <div className="page board-head">
        <div className="actions">
          <button type="button" className={layout === "board" ? "secondary is-selected" : "secondary"} onClick={() => setLayout("board")}>Kacheln</button>
          <button type="button" className={layout === "table" ? "secondary is-selected" : "secondary"} onClick={() => setLayout("table")}>Tabelle</button>
          <button className="secondary" onClick={onToggleClosed}>{showClosed ? "Nur offene Stufen" : "Verkauf und Absage zeigen"}</button>
        </div>
        <QuietLeads deals={deals} onOpen={onOpen} />
      </div>
      {layout === "table" ? (
        <div className="pipeline-table-wrap">
          <table className="pipeline-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Praxis</th>
                <th>Ort</th>
                <th>Stufe</th>
                <th>Produkt</th>
                <th>Nächste Aktion</th>
                <th>Termin</th>
                <th>Zusage</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((deal) => {
                const pendingVerbal = Boolean(deal.verbalCommitment) && (OPEN_STAGES as readonly string[]).includes(deal.stage);
                return (
                  <tr key={deal.id} onClick={() => onOpen(deal.id)}>
                    <td>{deal.name}</td>
                    <td>{deal.practice || "—"}</td>
                    <td>{deal.city || "—"}</td>
                    <td>{stageLabel(deal.stage)}</td>
                    <td>{deal.productName || "—"}</td>
                    <td>{NEXT_ACTION_LABEL[deal.nextAction as NextAction] ?? deal.nextAction}</td>
                    <td>{deDate(deal.nextDate) || "—"}</td>
                    <td>{pendingVerbal ? `Mündliche Zusage, Abschluss offen${deal.verbalCommitmentAt ? ` seit ${deDate(deal.verbalCommitmentAt)}` : ""}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
      <div className="board" style={{ "--columns": stages.length } as CSSProperties}>
        {stages.map((stage) => (
          <section key={stage} className={hot === stage ? "column hot" : "column"} data-stage={stage}>
            <h2>
              {stageLabel(stage)}
              <small>{columnTotal(deals.filter((deal) => deal.stage === stage))}</small>
            </h2>
            {deals.filter((deal) => deal.stage === stage).map((deal) => {
              const pendingVerbal = Boolean(deal.verbalCommitment) && (OPEN_STAGES as readonly string[]).includes(deal.stage);
              return (
              <article
                key={deal.id}
                className={["card", deal.nextDate && deal.nextDate < today ? "overdue" : "", pendingVerbal ? "verbal-pending" : ""].filter(Boolean).join(" ")}
                onClick={() => onOpen(deal.id)}
              >
                <button
                  type="button"
                  className="grip"
                  aria-label="Verschieben" title="Verschieben"
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => beginDrag(event, deal)}
                  onPointerMove={(event) => moveDrag(event, deal)}
                  onPointerUp={(event) => endDrag(event, deal)}
                  onPointerCancel={() => { drag.current = null; setHot(null); setGhost(null); }}
                >
                  ⋮⋮
                </button>
                <button type="button" className="text-link" onClick={(event) => { event.stopPropagation(); onOpen(deal.id); }}>{deal.name}</button>
                <span>{deal.practice || deal.city || "Ohne Praxis"}</span>
                <small>{deal.productName || "Kein Gerät ausgewählt"}</small>
                {pendingVerbal && <small className="verbal-flag">Mündliche Zusage, Abschluss offen</small>}
                {deal.stage !== "NEW" && deal.stage !== "QUAL" && (
                  <small className="milestones">
                    {milestoneLines(deal).map((line) => <span key={line}>{line}</span>)}
                  </small>
                )}
              </article>
              );
            })}
          </section>
        ))}
      </div>
      )}
      {ghost && <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.name}</div>}
    </div>
  );
}

type CalendarItem = {
  uid: string;
  dealId: string;
  action: string;
  summary: string;
  dtstart: string;
  dealName: string;
  practice: string;
  city: string;
};

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function localStamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

function monthLabel(year: number, month: number) {
  return new Date(year, month, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
}

function dayKey(year: number, month: number, day: number) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function Calendar({ onOpen }: { onOpen: (id: string) => void }) {
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [events, setEvents] = useState<CalendarItem[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api<CalendarItem[]>("/api/calendar").then(setEvents).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Der Kalender konnte nicht geladen werden.");
    });
  }, []);
  const today = todayIso();
  const first = new Date(cursor.year, cursor.month, 1);
  const startPad = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const cells: { key: string; label: number; outside: boolean }[] = [];
  for (let index = 0; index < startPad; index += 1) {
    const date = new Date(cursor.year, cursor.month, index - startPad + 1);
    cells.push({ key: dayKey(date.getFullYear(), date.getMonth(), date.getDate()), label: date.getDate(), outside: true });
  }
  for (let day = 1; day <= daysInMonth; day += 1) cells.push({ key: dayKey(cursor.year, cursor.month, day), label: day, outside: false });
  while (cells.length % 7 !== 0) {
    const date = new Date(cursor.year, cursor.month, daysInMonth + (cells.length - startPad - daysInMonth) + 1);
    cells.push({ key: dayKey(date.getFullYear(), date.getMonth(), date.getDate()), label: date.getDate(), outside: true });
  }
  const monthStart = dayKey(cursor.year, cursor.month, 1);
  const overdue = events.filter((event) => event.dtstart.slice(0, 10) < monthStart && event.dtstart.slice(0, 10) < today);
  const byDay = new Map<string, CalendarItem[]>();
  for (const event of events) {
    const key = event.dtstart.slice(0, 10);
    const list = byDay.get(key) ?? [];
    list.push(event);
    byDay.set(key, list);
  }
  function shift(amount: number) {
    const next = new Date(cursor.year, cursor.month + amount, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  }
  return (
    <div className="page calendar">
      <div className="cal-head">
        <button type="button" className="secondary" onClick={() => shift(-1)}>Vorheriger Monat</button>
        <h1>{monthLabel(cursor.year, cursor.month)}</h1>
        <button type="button" className="secondary" onClick={() => shift(1)}>Nächster Monat</button>
        <button type="button" className="secondary" onClick={() => setCursor({ year: now.getFullYear(), month: now.getMonth() })}>Heute</button>
      </div>
      {error && <p className="error">{error}</p>}
      {overdue.length > 0 && (
        <div className="cal-overdue">
          <h2>Überfällig</h2>
          {overdue.map((event) => (
            <button type="button" key={event.uid} className="cal-event overdue" onClick={() => onOpen(event.dealId)}>
              <strong>{deDateTime(event.dtstart)}</strong>
              <span>{NEXT_ACTION_LABEL[event.action as keyof typeof NEXT_ACTION_LABEL] ?? event.summary}</span>
              <span>{event.dealName}</span>
            </button>
          ))}
        </div>
      )}
      <div className="cal-grid">
        {WEEKDAYS.map((day) => <div key={day} className="cal-weekday">{day}</div>)}
        {cells.map((cell) => {
          const items = byDay.get(cell.key) ?? [];
          return (
            <div key={cell.key} className={cell.outside ? "cal-day outside" : cell.key === today ? "cal-day today" : "cal-day"}>
              <div className="cal-num">{cell.label}</div>
              {items.map((event) => {
                const late = event.dtstart < localStamp();
                const action = NEXT_ACTION_LABEL[event.action as keyof typeof NEXT_ACTION_LABEL] ?? event.action;
                return (
                  <button type="button" key={event.uid} className={late ? "cal-event overdue" : "cal-event"} onClick={() => onOpen(event.dealId)}>
                    <strong>{event.dtstart.slice(11, 16)} {action}</strong>
                    <span>{event.dealName}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bin({ onOpen }: { onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<Deal[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<Deal[]>("/api/bin").then(setRows).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Papierkorb konnte nicht geladen werden."));
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="page">
      <h1>Papierkorb</h1>
      <p className="help">
        Diese Kunden sind zum Entfernen vorgemerkt. Sie bleiben gespeichert.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="list">
        {rows.length === 0 && <p>Der Papierkorb ist leer.</p>}
        {rows.map((deal) => (
          <article key={deal.id} className="row bin-row">
            <button type="button" className="text-link" onClick={() => onOpen(deal.id)}>
              {deal.name || "Lead"}
              <small>{[deal.practice, deal.city].filter(Boolean).join(" · ")}</small>
            </button>
            <span>{deDateTime(deal.binnedAt)}</span>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                api<Deal>(`/api/deals/${deal.id}/restore`, { method: "POST" })
                  .then(() => load())
                  .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Lead konnte nicht wiederhergestellt werden."));
              }}
            >
              Wiederherstellen
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

function Customers({ tick, onOpen, onFlag }: { tick: number; onOpen: (id: string) => void; onFlag: (deal: Deal) => void }) {
  const [rows, setRows] = useState<Deal[]>([]);
  useEffect(() => {
    api<Deal[]>("/api/deals?all=1").then(setRows).catch(() => undefined);
  }, [tick]);
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, "de"));
  return (
    <div className="page">
      <h1>Kunden</h1>
      <p className="help">
        {sorted.length === 1 ? "1 Kunde, offene und abgeschlossene." : `${sorted.length} Kunden, offene und abgeschlossene.`}
      </p>
      <div className="list">
        {sorted.length === 0 && <p>Noch keine Kunden.</p>}
        {sorted.map((deal) => (
          <article key={deal.id} className="row lead-row" onClick={() => onOpen(deal.id)}>
            <button type="button" className="text-link" onClick={(event) => { event.stopPropagation(); onOpen(deal.id); }}>
              {deal.name}
              <small>{[deal.practice, deal.city].filter(Boolean).join(" · ")}</small>
            </button>
            <span>{deal.productName || "Kein Gerät"}</span>
            <span>{deal.offPipelineAt ? "Nicht in der Pipeline" : stageLabel(deal.stage)}</span>
            <span onClick={(event) => event.stopPropagation()}>
              <TrashButton ask={false} label="Zum Löschen vormerken" onClick={() => onFlag(deal)} />
            </span>
          </article>
        ))}
      </div>
    </div>
  );
}

export function Capture({
  meta,
  prices,
  presets,
  onClose,
  onCreated,
}: {
  meta: Meta;
  prices: PriceItem[];
  presets: DevicePreset[];
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [cardPhase, setCardPhase] = useState<CardStep | null>(null);
  const [cardError, setCardError] = useState("");
  const [failedAt, setFailedAt] = useState<"export" | "prepare" | "ocr" | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [placeNote, setPlaceNote] = useState("");
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [closeAsk, setCloseAsk] = useState(false);
  const readingRef = useRef(false);
  const captureGeneration = useRef(0);
  const placeEdited = useRef(false);
  const alive = useRef(true);
  const [cardFile, setCardFile] = useState<File | null>(null);
  const [dupHits, setDupHits] = useState<{ id: string; name: string; where: string }[]>([]);
  const skipDup = useRef(false);
  const [cardPreview, setCardPreview] = useState("");
  const pendingRef = useRef<File | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    // React StrictMode runs an extra setup/cleanup cycle in development. Reset
    // the guard during every setup so the simulated cleanup does not leave the
    // mounted capture workflow permanently marked as dead.
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => () => {
    if (cardPreview) URL.revokeObjectURL(cardPreview);
  }, [cardPreview]);
  function requestClose() {
    if (readingRef.current) {
      setCloseAsk(true);
      return;
    }
    onClose();
  }
  function onCard(file: File | undefined) {
    if (!file || readingRef.current || pendingRef.current) return;
    pendingRef.current = file;
    captureGeneration.current += 1;
    setPlaceNote("");
    if (!placeEdited.current) setDraft((current) => current.capturedPlace ? { ...current, capturedPlace: "" } : current);
    setPendingFile(file);
    setCardError("");
    setFailedAt(null);
  }
  function stopReading() {
    readingRef.current = false;
    if (alive.current) setReading(false);
  }
  function applyPlace(generation: number, place: string) {
    if (!alive.current || generation !== captureGeneration.current) return;
    if (!place.trim()) {
      setPlaceNote("Das Foto enthält keine auslesbaren GPS-Aufnahmedaten.");
      return;
    }
    const next = placeForCapture({
      generation,
      activeGeneration: captureGeneration.current,
      edited: placeEdited.current,
      current: draftRef.current.capturedPlace,
      place,
    });
    if (!next) return;
    setDraft((current) => {
      const confirmed = placeForCapture({
        generation,
        activeGeneration: captureGeneration.current,
        edited: placeEdited.current,
        current: current.capturedPlace,
        place,
      });
      return confirmed ? { ...current, capturedPlace: confirmed } : current;
    });
    setPlaceNote(`Erfasst in ${next}.`);
  }
  async function finishRead(upload: File, source: File | null) {
    noteCardBoundary("finish-read-start", performance.now(), { ok: true });
    const generation = ++captureGeneration.current;
    readingRef.current = true;
    setReading(true);
    setCardError("");
    setCloseAsk(false);
    if (source) {
      void lookupCapturedPlace({
        readGps: () => exifr.gps(source),
        reverse: async (latitude, longitude, signal) => {
          const found = await api<{ place: string }>(`/api/place?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`, { signal });
          return found.place;
        },
      }).then((place) => applyPlace(generation, place));
    }
    try {
      const result = await settleRecognizedCard({
        generation,
        active: () => captureGeneration.current,
        recognize: () => readCard(upload, undefined, { prepared: true }),
        interpret: (text, signal) => api<CardProposal>("/api/ai/business-card", { method: "POST", body: JSON.stringify({ text }), signal }),
        applyText: (text) => {
          if (!alive.current || generation !== captureGeneration.current) return;
          setDraft((current) => ({
            ...current,
            text,
            ...cardFieldsFromReading(current, parseCard(text), null),
            capturedPlace: current.capturedPlace,
          }));
          setUncertain([]);
        },
        applyProposal: (proposal) => {
          if (!alive.current || generation !== captureGeneration.current) return;
          setDraft((current) => ({
            ...current,
            ...mergeProposal(current, proposal),
            capturedPlace: current.capturedPlace,
          }));
          setUncertain((proposal.uncertainFields ?? []).map((field) => CARD_FIELD_LABEL[field]));
        },
        onPhase: (phase) => {
          if (!alive.current || generation !== captureGeneration.current) return;
          if (phase === "failed") setFailedAt("ocr");
          else setFailedAt(null);
          setCardPhase(phase);
        },
        onBoundary: (phase) => noteCardBoundary(phase, performance.now(), { ok: phase !== "ai-request-failed" }),
      });
      if (result.stale || !alive.current || generation !== captureGeneration.current) return;
      if (result.phase === "failed") setCardError(result.error);
      else setCardError("");
    } finally {
      if (generation === captureGeneration.current) stopReading();
    }
  }
  function onCropConfirm(blob: Blob) {
    const source = pendingFile;
    let armed = false;
    const watchdog = window.setTimeout(() => {
      if (armed) return;
      stopReading();
      setFailedAt("prepare");
      setCardPhase("failed");
      setCardError(HANDOFF_ERROR);
    }, 1000);
    const file = handoffExportedBlob({
      blob,
      sourceName: source?.name ?? "karte.jpg",
      reading: readingRef,
      onPhase: () => {
        armed = true;
        window.clearTimeout(watchdog);
        readingRef.current = true;
        setReading(true);
        setCardPhase("ocr");
      },
      onError: (message) => {
        armed = true;
        window.clearTimeout(watchdog);
        setReading(false);
        setFailedAt("prepare");
        setCardPhase("failed");
        setCardError(message);
      },
      startRead: (upload) => {
        if (!source) throw new Error(HANDOFF_ERROR);
        pendingRef.current = null;
        setCardFile(upload);
        setPendingFile(null);
        setCardPreview((current) => {
          if (current) URL.revokeObjectURL(current);
          return URL.createObjectURL(upload);
        });
        void finishRead(upload, source);
      },
    });
    if (file) setCardFile(file);
  }
  async function fill(text: string) {
    try {
      const parsed = await api<Draft & { layout: string; priceItemId: string | null; productId: string | null }>("/api/paste", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setDraft((current) => ({
        ...current,
        text,
        name: parsed.name,
        practice: parsed.practice,
        city: parsed.city,
        street: parsed.street,
        phone: parsed.phone,
        email: parsed.email,
        note: parsed.note,
        leadDate: parsed.leadDate || current.leadDate,
        productId: parsed.productId ?? "",
        priceItemId: parsed.priceItemId ?? "",
      }));
      setMessage(parsed.layout === "fair" ? "Messenotiz gelesen." : "Lieferantenmail gelesen.");
    } catch {
      setMessage("Keine Felder erkannt.");
    }
  }
  return (
    <div className="modal-back" onMouseDown={requestClose}>
      <form
        className="modal"
        aria-busy={reading}
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          const create = () => api<Deal>("/api/deals", {
            method: "POST",
            body: JSON.stringify({
              ...draft,
              productId: draft.productId || null,
              devicePresetId: draft.devicePresetId || null,
              priceItemId: draft.priceItemId || null,
              nextDate: draft.nextDate || null,
              leadDate: draft.leadDate || null,
              capturedPlace: draft.capturedPlace || null,
            }),
          })
            .then(async (created) => {
              if (cardFile) {
                const body = new FormData();
                body.append("file", cardFile);
                await api(`/api/deals/${created.id}/card`, { method: "POST", body });
              }
              return onCreated(created.id);
            })
            .catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : "Fehler"));
          if (skipDup.current) {
            skipDup.current = false;
            create();
            return;
          }
          api<{ id: string; name: string; where: string }[]>(`/api/duplicates?phone=${encodeURIComponent(draft.phone)}&email=${encodeURIComponent(draft.email)}`)
            .then((hits) => {
              if (hits.length) {
                setDupHits(hits);
                setMessage(`Schon vorhanden: ${hits.map((hit) => `${hit.name} (${hit.where})`).join(", ")}.`);
                return;
              }
              setDupHits([]);
              create();
            })
            .catch(() => create());
        }}
      >
        <h2>Lead erfassen</h2>
        {cardPhase && (
          <div className={`capture-status${reading ? " is-busy" : cardPhase === "review" ? " is-review" : cardPhase === "standard" ? " is-standard" : ""}`}>
            {reading && <span className="spinner" aria-hidden="true" />}
            <div>
              <p aria-live="polite">
                {cardPhase === "failed"
                  ? failedAt === "prepare"
                    ? "Die Bildvorbereitung ist fehlgeschlagen."
                    : failedAt === "ocr"
                      ? "Die Texterkennung ist fehlgeschlagen."
                      : failedAt === "export"
                        ? "Das Zuschneiden ist fehlgeschlagen."
                        : CARD_PHASE_TEXT.failed
                  : CARD_PHASE_TEXT[cardPhase]}
              </p>
              {cardError && <p className="error">{cardError}</p>}
              {!reading && failedAt === "ocr" && cardFile && (
                <button type="button" className="secondary" onClick={() => { if (!readingRef.current && cardFile) void finishRead(cardFile, null); }}>Erneut versuchen</button>
              )}
              {!reading && placeNote && <p>{placeNote} Das Foto wird erst beim Anlegen gespeichert.</p>}
              {cardPhase === "review" && <p>Vorschlag zur Prüfung. Die Werte sind nicht geprüft.</p>}
              {cardPhase === "standard" && <p>Die Standarderkennung hat die Felder vorgeschlagen.</p>}
              {uncertain.length > 0 && <p className="error">Unsicher: {uncertain.join(", ")}</p>}
            </div>
          </div>
        )}
        {pendingFile ? (
          <CardCrop
            file={pendingFile}
            onCancel={() => {
              pendingRef.current = null;
              setPendingFile(null);
              stopReading();
              setCardPhase(null);
            }}
            onPhase={(phase) => {
              readingRef.current = true;
              setReading(true);
              setCardPhase(phase);
            }}
            onFail={(message, step) => {
              setCardPhase("failed");
              setFailedAt(step);
              setCardError(message);
              stopReading();
            }}
            onConfirm={onCropConfirm}
          />
        ) : (
        <>
        {closeAsk && (
          <div className="capture-confirm" role="alertdialog" aria-labelledby="capture-close-title">
            <p id="capture-close-title">Die Auswertung läuft noch. Dialog schließen und den Lesevorgang verwerfen?</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setCloseAsk(false)}>Weiter auswerten</button>
              <button type="button" className="danger" onClick={onClose}>Schließen</button>
            </div>
          </div>
        )}
        <div className="grid2">
          <label>Name<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>Praxis<input value={draft.practice} onChange={(event) => setDraft({ ...draft, practice: event.target.value })} /></label>
          <label>Straße<input value={draft.street} onChange={(event) => setDraft({ ...draft, street: event.target.value })} /></label>
          <label>Ort<input value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} /></label>
          <label>Telefon<input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></label>
          <label>E-Mail<input value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></label>
          <label>Website<input inputMode="url" value={draft.website} onChange={(event) => setDraft({ ...draft, website: event.target.value })} /></label>
          <label>Eingang<input type="date" value={draft.leadDate} onChange={(event) => setDraft({ ...draft, leadDate: event.target.value })} /></label>
          <label>Erfasst in<input value={draft.capturedPlace} onChange={(event) => { placeEdited.current = true; setDraft({ ...draft, capturedPlace: event.target.value }); }} /></label>
          <label>Nächster Termin<input type="date" value={draft.nextDate} onChange={(event) => setDraft({ ...draft, nextDate: event.target.value })} /></label>
        </div>
        <label>
          Produkt
          <select value={draft.devicePresetId} onChange={(event) => setDraft({ ...draft, devicePresetId: event.target.value })}>
            <option value="">—</option>
            {presets.map((item) => <option key={item.id} value={item.id}>{presetLabel(item)}</option>)}
          </select>
        </label>
        <label>
          Notiz
          <textarea value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
        </label>
        <label>
          Lieferantenmail oder Messenotiz
          <textarea
            value={draft.text}
            placeholder={`${SUPPLIER_SAMPLE}\n\n${FAIR_SAMPLE}`}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          />
        </label>
        {cardPreview && <img className="card-photo" src={cardPreview} alt="Visitenkarte" />}
        {message && <p>{message}</p>}
        <CardSourceLaunch disabled={reading || Boolean(pendingFile)} onFile={onCard} />
        <div className="actions">
          <button type="button" className="secondary" onClick={() => fill(draft.text)}>Felder aus dem Text füllen</button>
          <button type="submit" className="primary" onClick={() => { if (dupHits.length) skipDup.current = true; }}>{dupHits.length ? "Trotzdem anlegen" : "Als Neu anlegen"}</button>
          <button type="button" className="secondary" onClick={requestClose}>Schließen</button>
        </div>
        </>
        )}
      </form>
    </div>
  );
}

function downloadText(text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `leads-${todayIso()}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

async function forwardText(text: string) {
  const file = new File([text], `leads-${todayIso()}.txt`, { type: "text/plain" });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Leads für MyFactory" });
      return;
    }
    if (navigator.share) {
      await navigator.share({ title: "Leads für MyFactory", text });
      return;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
  }
  downloadText(text);
}

function ExportList({ onClose }: { onClose: () => void }) {
  const [includeClosed, setIncludeClosed] = useState(false);
  const [text, setText] = useState("Laden…");
  useEffect(() => {
    api<ExportLead[]>(`/api/export?closed=${includeClosed ? "1" : "0"}`)
      .then((leads) => setText(leadListText(leads, deDate(todayIso()))))
      .catch((reason: unknown) => setText(reason instanceof Error ? reason.message : "Fehler"));
  }, [includeClosed]);
  return (
    <div className="modal-back export-root" onMouseDown={onClose}>
      <div className="modal wide" onMouseDown={(event) => event.stopPropagation()}>
        <h2>Export für MyFactory</h2>
        <label className="check">
          <input type="checkbox" checked={includeClosed} onChange={(event) => setIncludeClosed(event.target.checked)} />
          Verkauf und Absage einschließen
        </label>
        <pre className="doc">{text}</pre>
        <div className="actions export-controls">
          <button type="button" className="primary" onClick={() => void forwardText(text)}>Weiterleiten</button>
          <button type="button" className="secondary" onClick={() => downloadText(text)}>Datei speichern</button>
          <button type="button" className="secondary" onClick={() => window.print()}>Drucken</button>
          <button type="button" className="secondary" onClick={onClose}>Schließen</button>
        </div>
      </div>
    </div>
  );
}

function Search({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; practice: string; city: string; stage: string }[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (!query.trim()) {
        setHits([]);
        return;
      }
      api<typeof hits>(`/api/search?q=${encodeURIComponent(query)}`).then((rows) => {
        setHits(rows);
        setActive(0);
      }).catch(() => setHits([]));
    }, 80);
    return () => window.clearTimeout(handle);
  }, [query]);
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <input
          autoFocus
          placeholder="Name, Praxis, Straße, Ort, Telefon, E-Mail"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((value) => Math.min(value + 1, Math.max(hits.length - 1, 0)));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((value) => Math.max(value - 1, 0));
            }
            if (event.key === "Enter" && hits[active]) onOpen(hits[active].id);
          }}
        />
        {hits.map((hit, index) => (
          <button type="button" key={hit.id} className={index === active ? "search-hit active" : "search-hit"} onClick={() => onOpen(hit.id)}>
            <strong>{hit.name}</strong>
            <span> {hit.practice} {hit.city}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const CONTACT_FIELDS = [
  ["name", "Name"],
  ["practice", "Praxis"],
  ["street", "Straße"],
  ["city", "Ort"],
  ["phone", "Telefon"],
  ["email", "E-Mail"],
  ["website", "Website"],
  ["leadDate", "Eingang"],
  ["capturedPlace", "Erfasst in"],
] as const satisfies readonly (readonly [keyof LeadForm, string])[];

function contactText(key: (typeof CONTACT_FIELDS)[number][0], form: LeadForm) {
  if (key === "leadDate") return deDate(form.leadDate);
  return form[key];
}

function lookupName(options: { id: string; name: string }[] | undefined, id: string) {
  return options?.find((option) => option.id === id)?.name ?? "";
}

function MetaValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="meta-value">
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

type LeadForm = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  website: string;
  leadDate: string;
  capturedPlace: string;
  chance: string;
  sourceId: string;
  ownerId: string;
  specialtyId: string;
  competitorId: string;
};

function leadForm(deal: Deal): LeadForm {
  return {
    name: deal.name,
    practice: deal.practice,
    city: deal.city,
    street: deal.street,
    phone: deal.phone,
    email: deal.email,
    website: deal.website ?? "",
    leadDate: deal.leadDate ?? "",
    capturedPlace: deal.capturedPlace ?? "",
    chance: String(deal.chance ?? ""),
    sourceId: deal.sourceId ?? "",
    ownerId: deal.ownerId ?? "",
    specialtyId: deal.specialtyId ?? "",
    competitorId: deal.competitorId ?? "",
  };
}

function sameLead(left: LeadForm, right: LeadForm) {
  return (Object.keys(left) as (keyof LeadForm)[]).every((key) => left[key] === right[key]);
}

function PlanModal({
  deal,
  plan,
  onClose,
  onSaved,
}: {
  deal: Deal;
  plan: DealPlan | null;
  onClose: () => void;
  onSaved: (deal: Deal) => void;
}) {
  const [action, setAction] = useState(plan?.action || "CONTACT");
  const [date, setDate] = useState(plan?.dtstart.slice(0, 10) || todayIso());
  const [time, setTime] = useState(plan?.dtstart.slice(11, 16) || "09:00");
  const [error, setError] = useState("");
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          api<Deal>(`/api/deals/${deal.id}/plan`, { method: "POST", body: JSON.stringify({ action, date, time, uid: plan?.uid }) })
            .then(onSaved)
            .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Die Aktion konnte nicht geplant werden."));
        }}
      >
        <h2>{plan ? "Aktion bearbeiten" : "Erinnerung planen"}</h2>
        <p>{plan ? "Datum und Art der bestehenden Aktion." : "Kontakt oder Warten, mit Datum und Uhrzeit."}</p>
        <div className="actions">
          {planActionChoices(plan?.action).map((value) => (
            <button type="button" key={value} className={action === value ? "secondary is-selected" : "secondary"} onClick={() => setAction(value)}>
              {NEXT_ACTION_LABEL[value]}
            </button>
          ))}
        </div>
        <div className="grid2">
          <label>
            Datum
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          </label>
          <label>
            Uhrzeit
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} required />
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="primary">Aktion speichern</button>
        </div>
      </form>
    </div>
  );
}

type LogRow = NonNullable<Deal["logs"]>[number];

function salesProcessViews(logs: LogRow[], processes: { id: string; status: "open" | "sale" | "loss" }[]) {
  const known = processes.filter((process) => logs.some((entry) => entry.processId === process.id));
  if (known.length) {
    return known.map((process) => ({
      id: process.id,
      outcome: process.status === "open" ? null : process.status,
      entries: logs.filter((entry) => entry.processId === process.id),
    }));
  }
  return [{ id: "", outcome: null as "sale" | "loss" | null, entries: logs }];
}

function processCode(id: string) {
  return id.slice(0, 8);
}

function processMeta(entries: LogRow[], device: string | null, reason: string, id: string) {
  const first = entries[0]?.createdAt ?? "";
  const last = entries[entries.length - 1]?.createdAt ?? "";
  const span = deDate(first) === deDate(last) ? deDate(first) : `${deDate(first)} – ${deDate(last)}`;
  const count = entries.length === 1 ? "1 Eintrag" : `${entries.length} Einträge`;
  return [id ? `Vorgang ${processCode(id)}` : "", device, span, count, reason].filter(Boolean).join(" · ");
}

function stageText(body: string) {
  return stageHistoryText(body);
}

function stagePath(entries: LogRow[]) {
  const parts: string[] = [];
  for (const entry of entries) {
    const bits = stageText(entry.body).split(" → ");
    if (!parts.length) parts.push(...bits);
    else parts.push(...bits.slice(1));
  }
  return parts.join(" → ");
}

function LogStream({ entries, onChange }: { entries: LogRow[]; onChange: (deal: Deal) => void }) {
  const groups: { stage: boolean; entries: LogRow[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    const quiet = (entry.kind === "stage" || entry.kind === "state") && entry.body !== "Mündliche Zusage";
    if (quiet && last?.stage) last.entries.push(entry);
    else groups.push({ stage: quiet, entries: [entry] });
  }
  return groups.map((group) => group.stage ? (
    <details className="stage-fold" key={group.entries[0].id}>
      <summary>{stagePath(group.entries)}</summary>
      <ul>
        {group.entries.map((entry) => (
          <li key={entry.id}><time>{deDate(entry.createdAt)}</time> {stageText(entry.body)}</li>
        ))}
      </ul>
    </details>
  ) : (
    <LogArticles key={group.entries[0].id} entries={group.entries} onChange={onChange} />
  ));
}

function LogArticles({ entries, onChange }: { entries: LogRow[]; onChange: (deal: Deal) => void }) {
  return entries.map((entry) => (
    <article key={entry.id}>
      <div className="log-head">
        <time>{(entry.kind === "note" || entry.kind === "voice" || entry.kind === "card" || entry.kind === "outcome" ? deDateTime(entry.createdAt) : deDate(entry.createdAt))} {entry.body === "Mündliche Zusage" ? "Zusage" : entry.kind === "stage" ? "Stufe" : entry.kind === "voice" ? "Sprachnotiz" : entry.kind === "mail" ? "Kommunikation" : entry.kind === "loss" ? "Absage" : entry.kind === "card" ? "Visitenkarte" : entry.kind === "outcome" ? "Erledigt" : entry.kind === "state" ? "Status" : "Notiz"}</time>
        {(entry.kind === "note" || entry.kind === "voice" || entry.kind === "card") && (
          <TrashButton onClick={() => api<Deal>(`/api/logs/${entry.id}`, { method: "DELETE" }).then(onChange).catch(() => undefined)} />
        )}
      </div>
      {entry.body ? <p>{entry.body}</p> : null}
      {entry.kind === "card" && entry.filePath && (
        <a href={`/api/documents/${entry.filePath}`} target="_blank" rel="noreferrer">
          <img className="card-photo" src={`/api/documents/${entry.filePath}`} alt="Visitenkarte" />
        </a>
      )}
      {entry.kind === "mail" && entry.filePath && (
        <p><a href={`/api/logs/${entry.id}/mail.eml`}>Gesendete E-Mail</a></p>
      )}
      {entry.audioPath && <audio controls src={`/api/audio/${entry.audioPath}`} />}
    </article>
  ));
}

export function DealView({
  deal,
  meta,
  presets,
  noteRef,
  planRef,
  onChange,
  onPatch,
  onProgress,
  onClose,
  onLeavePipeline,
  onReturnPipeline,
  onRestore,
  tryLeaveRef,
}: {
  deal: Deal;
  meta: Meta;
  presets: DevicePreset[];
  noteRef: RefObject<HTMLTextAreaElement | null>;
  planRef: RefObject<(() => void) | null>;
  onChange: (deal: Deal) => void;
  onPatch: (body: Record<string, unknown>) => Promise<Deal>;
  onProgress: (action?: ProgressAction, uid?: string) => void;
  onClose: () => void;
  onLeavePipeline: () => void;
  onReturnPipeline: () => Promise<void>;
  onRestore: () => Promise<void>;
  tryLeaveRef: RefObject<(action: () => void) => void>;
}) {
  const [note, setNote] = useState("");
  const [offerTick, setOfferTick] = useState(0);
  const [baseline, setBaseline] = useState(() => leadForm(deal));
  const [form, setForm] = useState(() => leadForm(deal));
  const [editing, setEditing] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const [planEdit, setPlanEdit] = useState<DealPlan | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [planRemove, setPlanRemove] = useState<DealPlan | null>(null);
  const [contactPlan, setContactPlan] = useState<DealPlan | null | "new">(null);
  const [saveError, setSaveError] = useState("");
  const [dupHits, setDupHits] = useState<{ id: string; name: string; where: string }[]>([]);
  const [probeError, setProbeError] = useState("");
  const [summary, setSummary] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const summaryRequest = useRef(0);
  const [officeAsk, setOfficeAsk] = useState<null | "exchange" | "pickup">(null);
  const [pickupDate, setPickupDate] = useState(daysFromToday(1));
  const confirmed = deal.qualified === 1;
  const dirty = !sameLead(form, baseline);
  useEffect(() => {
    const next = leadForm(deal);
    setBaseline(next);
    setForm(next);
    setEditing(false);
    setSaveError("");
    setDupHits([]);
    setPendingLeave(null);
    setSummary("");
    setSummaryError("");
    setSummarizing(false);
    summaryRequest.current += 1;
  }, [deal.id]);
  useEffect(() => {
    const next = String(deal.chance ?? "");
    setBaseline((current) => current.chance === next ? current : { ...current, chance: next });
    setForm((current) => current.chance === next ? current : { ...current, chance: next });
  }, [deal.chance]);
  function openTrialDraft() {
    const draft = trialOfficeDraft({
      address: meta.settings.offerRequestTo,
      name: deal.name,
      practice: deal.practice,
      street: deal.street,
      city: deal.city,
      phone: deal.phone,
      email: deal.email,
      device: deal.productName || "Kein Gerät ausgewählt",
      probeAt: deal.probeAt ?? "",
      source: deal.deviceSource ?? "",
    });
    if ("error" in draft) {
      setProbeError(draft.error);
      return;
    }
    setProbeError("");
    officeMailto(meta.settings.offerRequestTo.trim(), draft.subject, draft.body.split("\n"));
  }
  function officeTo() {
    const address = meta.settings.offerRequestTo.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setProbeError("Anfrage an fehlt in den Einstellungen.");
      return "";
    }
    setProbeError("");
    return address;
  }
  function customerLines() {
    return [deal.name, deal.practice, deal.street, deal.city, deal.phone, deal.email].filter(Boolean);
  }
  function sendPapers() {
    const address = officeTo();
    if (!address) return;
    void api<Deal>(`/api/deals/${deal.id}/probe-papers`, { method: "POST" }).then((next) => {
      onChange(next);
      officeMailto(address, `Mietvertrag ${deal.name}`, [
        ...customerLines(),
        "",
        `Gerät: ${deal.productName || "Kein Gerät ausgewählt"}`,
        deal.probeAt ? `Termin: ${deDateTime(deal.probeAt)}` : "",
        "",
        "Anbei der unterschriebene Mietvertrag und die Einweisungsunterlagen.",
      ]);
    }).catch(() => undefined);
  }
  function sendOffice(kind: "keep" | "exchange-stock" | "exchange-delivery" | "pickup-us" | "pickup-office" | "declined") {
    const address = officeTo();
    if (!address) return;
    const device = deal.productName || "Kein Gerät ausgewählt";
    const papers = "Bitte prüfen: Einweisungsunterlagen, unterschriebenes Angebot und/oder Leasingvertrag mit Übernahmeerklärung.";
    const lines: Record<typeof kind, string[]> = {
      keep: [...customerLines(), "", `Gerät: ${device} bleibt.`, papers, "Rechnung erst, wenn das Gerät vor Ort ist."],
      "exchange-stock": [...customerLines(), "", "Zusage. Werksneues Gerät.", "Probengerät zurück.", "Neues Gerät: Eigenes Lager, bitte buchen.", papers, "Rechnung oder Leasingvertrag, sobald das neue Gerät vor Ort ist."],
      "exchange-delivery": [...customerLines(), "", "Zusage. Werksneues Gerät.", "Probengerät zurück.", "Neues Gerät: Lieferung, bitte liefern.", papers, "Rechnung oder Leasingvertrag, sobald das neue Gerät vor Ort ist."],
      "pickup-us": [...customerLines(), "", `Angebot abgelehnt.`, `Gerät: ${device}`, deal.probeAt ? `Termin war: ${deDateTime(deal.probeAt)}` : "", `Abholung durch uns am ${deDate(pickupDate)}, 09:00.`],
      "pickup-office": [...customerLines(), "", `Angebot abgelehnt.`, `Gerät: ${device}`, deal.probeAt ? `Termin war: ${deDateTime(deal.probeAt)}` : "", `Bitte das Gerät abholen am ${deDate(pickupDate)}, 09:00.`],
      declined: [...customerLines(), "", "Angebot abgelehnt. Kein Gerät im Einsatz."],
    };
    setOfficeAsk(null);
    void api<Deal>(`/api/deals/${deal.id}/office-mail`, { method: "POST", body: JSON.stringify({ kind, date: pickupDate }) }).then((next) => {
      onChange(next);
      officeMailto(address, kind.startsWith("pickup") ? `Angebot abgelehnt ${deal.name}` : `Zusage ${deal.name}`, lines[kind]);
    }).catch(() => undefined);
  }
  function checkedDocs() {
    return [
      deal.docBriefing ? "Einweisungsunterlagen liegen vor." : "Einweisungsunterlagen fehlen.",
      deal.docOffer ? "Unterschriebenes Angebot liegt vor." : "Unterschriebenes Angebot fehlt.",
      deal.docLease ? "Leasingvertrag mit Übernahmeerklärung liegt vor." : "Leasingvertrag mit Übernahmeerklärung fehlt.",
    ];
  }
  function sendCloseMail(kind: "invoice" | "lease-contract") {
    const address = officeTo();
    if (!address) return;
    const subject = kind === "invoice" ? `Rechnung ${deal.name}` : `Leasingvertrag ${deal.name}`;
    const lead = kind === "invoice" ? "Bitte Rechnung stellen. Das Gerät ist vor Ort." : "Bitte den Leasingvertrag senden.";
    void api<Deal>(`/api/deals/${deal.id}/office-mail`, { method: "POST", body: JSON.stringify({ kind }) }).then((next) => {
      onChange(next);
      officeMailto(address, subject, [...customerLines(), "", `Gerät: ${deal.productName || "Kein Gerät ausgewählt"}`, lead, ...checkedDocs()]);
    }).catch(() => setProbeError(kind === "invoice" ? "Gerät ist nicht vor Ort." : "Die Mail konnte nicht gespeichert werden."));
  }
  async function saveLead(force = false) {
    setSaveError("");
    if (!force) {
      const hits = await api<{ id: string; name: string; where: string }[]>(`/api/duplicates?phone=${encodeURIComponent(form.phone)}&email=${encodeURIComponent(form.email)}&except=${encodeURIComponent(deal.id)}`).catch(() => []);
      if (hits.length) {
        setDupHits(hits);
        setSaveError(`Schon vorhanden: ${hits.map((hit) => `${hit.name} (${hit.where})`).join(", ")}.`);
        return false;
      }
    }
    setDupHits([]);
    try {
      const next = await onPatch({
        name: form.name,
        practice: form.practice,
        city: form.city,
        street: form.street,
        phone: form.phone,
        email: form.email,
        website: form.website,
        leadDate: form.leadDate || null,
        capturedPlace: form.capturedPlace,
        chance: form.chance === "" ? null : Number(form.chance),
        sourceId: form.sourceId || null,
        ownerId: form.ownerId || null,
        specialtyId: form.specialtyId || null,
        competitorId: form.competitorId || null,
      });
      const saved = leadForm(next);
      setBaseline(saved);
      setForm(saved);
      setEditing(false);
      return true;
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : "Die Änderungen konnten nicht gespeichert werden.");
      return false;
    }
  }
  function startEdit() {
    setForm(baseline);
    setSaveError("");
    setDupHits([]);
    setEditing(true);
  }
  function cancelEdit() {
    setForm(baseline);
    setSaveError("");
    setDupHits([]);
    setEditing(false);
  }
  useLayoutEffect(() => {
    tryLeaveRef.current = (action) => {
      if (!dirty) {
        action();
        return;
      }
      setPendingLeave(() => action);
    };
    return () => {
      tryLeaveRef.current = (action) => action();
    };
  });
  useLayoutEffect(() => {
    planRef.current = () => {
      if (hasFutureAction(deal.plans ?? [], todayIso())) return;
      setPlanEdit(null);
      setPlanOpen(true);
    };
    return () => {
      planRef.current = null;
    };
  });
  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  useEffect(() => {
    if (offerTick === 0) return;
    const frame = window.setTimeout(() => {
      document.getElementById("angebot-vorbereiten")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(frame);
  }, [offerTick]);

  return (
    <div className="deal">
      <section className="panel">
        <div className="phase-bar" role="group" aria-label="Phase">
          {OPEN_STAGES.map((stage, index) => {
            const current = deal.stage === stage;
            const openIndex = OPEN_STAGES.indexOf(deal.stage as (typeof OPEN_STAGES)[number]);
            const done = deal.stage === "SALE" || (openIndex >= 0 && index < openIndex);
            return (
              <span key={stage} className={current ? "current" : done ? "done" : ""} aria-current={current ? "step" : undefined}>
                {stageLabel(stage)}
              </span>
            );
          })}
        </div>
        {deal.stage !== "NEW" && deal.stage !== "QUAL" && (
          <p className="milestones">{milestoneLines(deal).map((line) => <span key={line}>{line}</span>)}</p>
        )}
        <div className="actions lead-actions">
          <div className="lead-actions-side">
            <button type="button" className="secondary" onClick={() => tryLeaveRef.current(onClose)}>Zurück</button>
          </div>
          <div className="lead-actions-side">
            {deal.binnedAt ? (
              <button type="button" className="secondary" onClick={() => void onRestore()}>Wiederherstellen</button>
            ) : deal.offPipelineAt ? (
              <button type="button" className="secondary" onClick={() => void onReturnPipeline()}>In die Pipeline</button>
            ) : (
              <button type="button" className="secondary" onClick={onLeavePipeline}>Aus der Pipeline</button>
            )}
          </div>
        </div>
        {deal.binnedAt && <p className="bin-note">Dieser Kunde liegt im Papierkorb und ist zum Entfernen vorgemerkt.</p>}
        {deal.offPipelineAt && !deal.binnedAt && <p className="bin-note">Nicht in der Pipeline. Der Kunde bleibt gespeichert.</p>}
        <div className="deal-head">
          <h1>{baseline.name || "Lead"}</h1>
          {deal.verbalCommitment && (OPEN_STAGES as readonly string[]).includes(deal.stage) && (
            <p className="verbal-flag">Mündliche Zusage, Abschluss offen{deal.verbalCommitmentAt ? ` seit ${deDate(deal.verbalCommitmentAt)}` : ""}.</p>
          )}
        </div>
        <p className="contact-links">
          {baseline.phone ? <a href={`tel:${baseline.phone}`}>{baseline.phone}</a> : <span>Kein Telefon</span>}
          {whatsAppHref(baseline.phone) && <a href={whatsAppHref(baseline.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {baseline.email ? <a href={`mailto:${baseline.email}`}>{baseline.email}</a> : <span>Keine E-Mail</span>}
        </p>
        <h2>Kontakt</h2>
        <div className="actions">
          {editing ? (
            <>
              <button type="button" className="primary" onClick={() => void saveLead()}>Änderungen speichern</button>
              <button type="button" className="secondary" onClick={cancelEdit}>Abbrechen</button>
              {dupHits.length > 0 && <button type="button" className="secondary" onClick={() => void saveLead(true)}>Trotzdem speichern</button>}
            </>
          ) : (
            <button type="button" className="secondary" onClick={startEdit}>Kontakt bearbeiten</button>
          )}
        </div>
        {saveError && <p className="error">{saveError}</p>}
        {editing ? (
          <div className="grid2">
            {CONTACT_FIELDS.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type={key === "leadDate" ? "date" : "text"}
                  value={form[key]}
                  onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                />
              </label>
            ))}
          </div>
        ) : (
          <dl className="meta-read">
            {CONTACT_FIELDS.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{contactText(key, baseline) || "—"}</dd>
              </div>
            ))}
          </dl>
        )}
        <h2>Einordnung</h2>
        <div className="grid2">
          {editing ? (
            <SelectField label="Chance" value={form.chance} options={CHANCES.map((value) => ({ id: String(value), name: chanceLabel(value) }))} onSave={(chance) => { setForm({ ...form, chance }); return Promise.resolve(); }} />
          ) : (
            <MetaValue label="Chance" value={baseline.chance ? chanceLabel(Number(baseline.chance)) : ""} />
          )}
          {(deal.products?.length ? deal.products : [{ id: "slot-1", dealId: deal.id, devicePresetId: deal.devicePresetId, sort: 1 }]).map((product, index) => (
            <label key={product.id}>
              Produkt {index + 1}
              <span className="product-slot">
                <select
                  value={product.devicePresetId ?? ""}
                  onChange={(event) => {
                    const devicePresetId = event.target.value || null;
                    const save = product.id === "slot-1"
                      ? onPatch({ devicePresetId })
                      : api<Deal>(`/api/deal-products/${product.id}`, { method: "PATCH", body: JSON.stringify({ devicePresetId }) }).then(onChange);
                    void save;
                  }}
                >
                  {!product.devicePresetId && <option value="" disabled>Kein Gerät ausgewählt</option>}
                  {presets.map((item) => <option key={item.id} value={item.id}>{presetLabel(item)}</option>)}
                </select>
                {index > 0 && (
                  <TrashButton onClick={() => api<Deal>(`/api/deal-products/${product.id}`, { method: "DELETE" }).then(onChange).catch(() => undefined)} />
                )}
              </span>
            </label>
          ))}
          <div className="actions span-all">
            <button
              type="button"
              className="secondary"
              onClick={() => api<Deal>(`/api/deals/${deal.id}/products`, { method: "POST", body: JSON.stringify({}) }).then(onChange).catch(() => undefined)}
            >
              Produkt hinzufügen
            </button>
          </div>
          {editing ? (
            <>
              <LookupField label="Quelle" value={form.sourceId || null} options={meta.lookups.source} onSave={(sourceId) => { setForm({ ...form, sourceId: sourceId ?? "" }); return Promise.resolve(); }} />
              <LookupField label="Zuständig" value={form.ownerId || null} options={meta.lookups.owner} onSave={(ownerId) => { setForm({ ...form, ownerId: ownerId ?? "" }); return Promise.resolve(); }} />
              <LookupField label="Fachgebiet" value={form.specialtyId || null} options={meta.lookups.specialty} onSave={(specialtyId) => { setForm({ ...form, specialtyId: specialtyId ?? "" }); return Promise.resolve(); }} />
              <LookupField label="Wettbewerb" value={form.competitorId || null} options={meta.lookups.competitor} onSave={(competitorId) => { setForm({ ...form, competitorId: competitorId ?? "" }); return Promise.resolve(); }} />
            </>
          ) : (
            <>
              <MetaValue label="Quelle" value={lookupName(meta.lookups.source, baseline.sourceId)} />
              <MetaValue label="Zuständig" value={lookupName(meta.lookups.owner, baseline.ownerId)} />
              <MetaValue label="Fachgebiet" value={lookupName(meta.lookups.specialty, baseline.specialtyId)} />
              <MetaValue label="Wettbewerb" value={lookupName(meta.lookups.competitor, baseline.competitorId)} />
            </>
          )}
        </div>
        <h2>Verlauf</h2>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={summarizing}
            onClick={() => {
              if (summarizing) return;
              const request = summaryRequest.current + 1;
              summaryRequest.current = request;
              setSummarizing(true);
              setSummary("");
              setSummaryError("");
              api<{ summary: string }>(`/api/deals/${deal.id}/ai-summary`, { method: "POST" })
                .then((result) => {
                  if (summaryRequest.current === request) setSummary(result.summary);
                })
                .catch((reason: unknown) => {
                  if (summaryRequest.current === request) setSummaryError(reason instanceof Error ? reason.message : "Die Zusammenfassung konnte nicht erstellt werden.");
                })
                .finally(() => {
                  if (summaryRequest.current === request) setSummarizing(false);
                });
            }}
          >
            {summarizing ? "Zusammenfassung wird erstellt…" : "KI-Zusammenfassung"}
          </button>
        </div>
        {summaryError && <p className="error">{summaryError}</p>}
        {summary && (
          <aside className="ai-summary" aria-label="KI-Zusammenfassung">
            <div className="ai-summary-head">
              <h2>KI-Zusammenfassung</h2>
              <button type="button" className="secondary" onClick={() => setSummary("")}>Schließen</button>
            </div>
            <p>{summary}</p>
          </aside>
        )}
        <div className="log">
          {salesProcessViews(deal.logs ?? [], deal.processes ?? []).map((process) => {
            if (!process.outcome) {
              return (
                <div className="process open" key={process.id || "open"}>
                  {process.id && <p className="process-id" title={process.id}>Vorgang {processCode(process.id)}</p>}
                  <LogStream entries={process.entries} onChange={onChange} />
                </div>
              );
            }
            const reason = process.outcome === "loss" ? process.entries.find((entry) => entry.kind === "loss")?.body.trim() ?? "" : "";
            return (
              <details className="process" key={process.id}>
                <summary title={process.id}>
                  {process.outcome === "sale" ? "Verkauf" : "Absage"}
                  <span>{processMeta(process.entries, deal.productName ?? null, reason, process.id)}</span>
                </summary>
                <div className="log">
                  <LogStream entries={process.entries} onChange={onChange} />
                </div>
              </details>
            );
          })}
        </div>
        <label>
          Notiz
          <textarea ref={noteRef} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <div className="actions">
          <button
            className="secondary"
            type="button"
            onClick={() => {
              const body = note.trim();
              if (!body) return;
              api<Deal>(`/api/deals/${deal.id}/notes`, { method: "POST", body: JSON.stringify({ body }) })
                .then((next) => {
                  setNote("");
                  onChange(next);
                })
                .catch(() => undefined);
            }}
          >
            Notiz speichern
          </button>
        </div>
        <h2>Aktionen</h2>
        <div className="aktion">
          <div className="aktion-buttons">
            <button type="button" className="primary" onClick={() => onProgress()}>Vorgang fortsetzen</button>
            {(OPEN_STAGES as readonly string[]).includes(deal.stage) && (
              <button type="button" className="secondary" onClick={() => setContactPlan("new")}>Kontakt dokumentieren</button>
            )}
            {confirmed && <button type="button" className="secondary" onClick={() => setOfferTick((tick) => tick + 1)}>Angebot erstellen</button>}
            {trialDetailsReady({
              probeAt: deal.probeAt,
              deviceSource: deal.deviceSource,
              hasDevice: (deal.products ?? []).length > 0 && (deal.products ?? []).every((product) => Boolean(product.devicePresetId)),
            }) && <button type="button" className="secondary" onClick={openTrialDraft}>Backoffice informieren</button>}
            {progressChoices(deal).includes("verbal") && (
              <button type="button" className="secondary" onClick={() => onProgress("verbal")}>Mündliche Zusage</button>
            )}
          </div>
          {!hasFutureAction(deal.plans ?? [], todayIso()) && (
            <button type="button" className="text-link reminder-link" onClick={() => { setPlanEdit(null); setPlanOpen(true); }}>Erinnerung planen</button>
          )}
          <FollowUpActions
            key={deal.id}
            plans={deal.plans ?? []}
            onDocument={(item) => item.action === "TRIAL" ? onProgress("trial", item.uid) : setContactPlan(item)}
            onEdit={(item) => { setPlanEdit(item); setPlanOpen(true); }}
            onRemove={setPlanRemove}
          />
          {confirmed && (deal.trialStatus === "scheduled" || deal.trialStatus === "completed" || deal.stage === "DECIDE" || deal.closeKind === "keep" || deal.closeKind === "exchange") && (
            <div className="aktion-buttons">
              {(deal.trialStatus === "scheduled" || deal.trialStatus === "completed") && (
                <button type="button" className="secondary" onClick={sendPapers}>Mietvertrag und Einweisung zurück</button>
              )}
              {(deal.trialStatus === "scheduled" || deal.trialStatus === "completed" || deal.stage === "DECIDE") && (
                <>
                  <button type="button" className="secondary" onClick={() => sendOffice("keep")}>Zusage, Gerät behalten</button>
                  <button type="button" className="secondary" onClick={() => setOfficeAsk("exchange")}>Zusage, Werksneu</button>
                  <button type="button" className="secondary" onClick={() => deal.probeAt || deal.trialStatus === "scheduled" || deal.trialStatus === "completed" ? setOfficeAsk("pickup") : sendOffice("declined")}>Angebot abgelehnt</button>
                </>
              )}
            </div>
          )}
          {confirmed && (deal.closeKind === "keep" || deal.closeKind === "exchange") && (
            <div className="checks">
              <label className="check"><input type="checkbox" checked={deal.onSite === 1} onChange={(event) => void onPatch({ onSite: event.target.checked })} />Gerät vor Ort</label>
              <label className="check"><input type="checkbox" checked={deal.docBriefing === 1} onChange={(event) => void onPatch({ docBriefing: event.target.checked })} />Einweisungsunterlagen</label>
              <label className="check"><input type="checkbox" checked={deal.docOffer === 1} onChange={(event) => void onPatch({ docOffer: event.target.checked })} />Unterschriebenes Angebot</label>
              <label className="check"><input type="checkbox" checked={deal.docLease === 1} onChange={(event) => void onPatch({ docLease: event.target.checked })} />Leasingvertrag mit Übernahmeerklärung</label>
              <div className="aktion-buttons">
                <button type="button" className="secondary" disabled={deal.onSite !== 1} title={deal.onSite === 1 ? "Rechnung" : "Gerät ist nicht vor Ort"} onClick={() => sendCloseMail("invoice")}>Rechnung</button>
                <button type="button" className="secondary" onClick={() => sendCloseMail("lease-contract")}>Leasingvertrag</button>
              </div>
            </div>
          )}
          {probeError && <p className="error">{probeError}</p>}
        </div>
      </section>
      {confirmed ? (
        <>
          <CustomerOffer deal={deal} presets={presets} settings={meta.settings} onChange={onChange} />
          <Outbox deal={deal} />
        </>
      ) : null}
      {officeAsk && (
        <div className="modal-back" onMouseDown={() => setOfficeAsk(null)}>
          <form className="modal" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => event.preventDefault()}>
            <h2>{officeAsk === "exchange" ? "Werksneues Gerät" : "Gerät abholen"}</h2>
            <p>{officeAsk === "exchange" ? "Woher kommt das neue Gerät? Das Probengerät geht zurück." : "Wer holt das Gerät ab?"}</p>
            {officeAsk === "pickup" && (
              <label>
                Abholung
                <input type="date" value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} required />
              </label>
            )}
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setOfficeAsk(null)}>Abbrechen</button>
              {officeAsk === "exchange" ? (
                <>
                  <button type="button" className="primary" onClick={() => sendOffice("exchange-stock")}>Eigenes Lager</button>
                  <button type="button" className="primary" onClick={() => sendOffice("exchange-delivery")}>Lieferung</button>
                </>
              ) : (
                <>
                  <button type="button" className="primary" disabled={!pickupDate} onClick={() => sendOffice("pickup-us")}>Wir holen ab</button>
                  <button type="button" className="primary" disabled={!pickupDate} onClick={() => sendOffice("pickup-office")}>Backoffice holt ab</button>
                </>
              )}
            </div>
          </form>
        </div>
      )}
      {contactPlan && (
        <ContactDialog
          dealId={deal.id}
          plan={contactPlan === "new" ? null : contactPlan}
          lead={{
            stage: deal.stage,
            hasDevice: (deal.products ?? []).length > 0 && (deal.products ?? []).every((product) => Boolean(product.devicePresetId)),
            probeReady: Boolean(deal.probeAt) && (deal.deviceSource === "stock" || deal.deviceSource === "delivery"),
          }}
          onClose={() => setContactPlan(null)}
          onSaved={(next) => {
            setContactPlan(null);
            onChange(next);
          }}
        />
      )}
      {planRemove && (
        <div className="modal-back" onMouseDown={() => setPlanRemove(null)}>
          <form
            className="modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              api<Deal>(`/api/deals/${deal.id}/plan?uid=${encodeURIComponent(planRemove.uid)}`, { method: "DELETE" })
                .then((next) => {
                  setPlanRemove(null);
                  onChange(next);
                })
                .catch(() => undefined);
            }}
          >
            <h2>Aktion entfernen</h2>
            <p>Die geplante Aktion wird aus dem Kalender genommen. Der Lead bleibt.</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setPlanRemove(null)}>Abbrechen</button>
              <button type="submit" className="primary">Aktion entfernen</button>
            </div>
          </form>
        </div>
      )}
      {planOpen && (
        <PlanModal
          deal={deal}
          plan={planEdit}
          onClose={() => setPlanOpen(false)}
          onSaved={(next) => {
            setPlanOpen(false);
            onChange(next);
          }}
        />
      )}
      {pendingLeave && createPortal(
        <div className="modal-back" onMouseDown={() => setPendingLeave(null)}>
          <form
            className="modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const go = pendingLeave;
              void saveLead().then((ok) => {
                if (!ok) return;
                setPendingLeave(null);
                go();
              });
            }}
          >
            <h2>Änderungen speichern?</h2>
            <p>Name und Kontakt dieses Leads wurden geändert.</p>
            {saveError && <p className="error">{saveError}</p>}
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setPendingLeave(null)}>Abbrechen</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const go = pendingLeave;
                  setPendingLeave(null);
                  go();
                }}
              >
                Verwerfen
              </button>
              <button type="submit" className="primary">Änderungen speichern</button>
              {dupHits.length > 0 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    const go = pendingLeave;
                    void saveLead(true).then((ok) => {
                      if (!ok) return;
                      setPendingLeave(null);
                      go();
                    });
                  }}
                >
                  Trotzdem speichern
                </button>
              )}
            </div>
          </form>
        </div>,
        document.body,
      )}
    </div>
  );
}

function Outbox({ deal }: { deal: Deal }) {
  const deviceReady = (deal.products ?? []).length > 0 && (deal.products ?? []).every((product) => product.devicePresetId);
  const [error, setError] = useState("");
  async function send() {
    setError("");
    try {
      const response = await fetch(`/api/deals/${deal.id}/outbox.eml`);
      if (!response.ok) throw new Error("Die E-Mail ließ sich nicht erstellen.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Angebot ${deal.name}.eml`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Fehler");
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-title">Postausgang</h2>
      <p className="help on-paper">
        Angebot vom Backoffice, Prospekt und die Standardunterlagen. Empfänger ist die E-Mail aus den Kontaktdaten. Der Export speichert eine .eml-Datei mit diesen Anhängen.
      </p>
      <DocumentDrop
        key={`${deal.id}-${(deal.products ?? []).map((product) => product.devicePresetId ?? "").join(",")}`}
        loadPath={`/api/deals/${deal.id}/documents`}
        uploadPath={`/api/deals/${deal.id}/documents`}
        empty="Dateien hier ablegen"
      />
      <div className="actions">
        <button type="button" className="primary" disabled={!deviceReady} onClick={() => void send()}>.eml exportieren</button>
      </div>
      {!deviceReady && <p className="error">Kein Gerät ausgewählt.</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function officeMailto(address: string, subject: string, lines: string[]) {
  window.location.href = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.filter(Boolean).join("\n"))}`;
}

function daysFromToday(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(0, Math.round(days)));
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function DocumentDrop({ loadPath, uploadPath, empty }: { loadPath: string; uploadPath: string; empty: string }) {
  const [files, setFiles] = useState<StoredDocument[]>([]);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    api<StoredDocument[]>(loadPath).then(setFiles).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Fehler"));
  }, [loadPath]);
  useEffect(() => { load(); }, [load]);
  async function add(list: FileList | File[]) {
    setError("");
    try {
      for (const file of list) {
        const body = new FormData();
        body.append("file", file);
        await api(uploadPath, { method: "POST", body });
      }
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Fehler");
    }
  }
  return (
    <div>
      <button
        type="button"
        className={over ? "drop-zone over" : "drop-zone"}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (event.dataTransfer.files.length) void add(event.dataTransfer.files);
        }}
      >
        {empty}
      </button>
      <input ref={inputRef} className="sr" type="file" multiple onChange={(event) => { if (event.target.files?.length) void add(event.target.files); event.target.value = ""; }} />
      {files.map((file) => (
        <div className="doc-row" key={file.id}>
          <a href={`/api/documents/${file.id}`} target="_blank" rel="noreferrer">{file.name}{file.sourceId ? <small>Prospekt</small> : null}</a>
          <TrashButton onClick={() => api(`/api/documents/${file.id}`, { method: "DELETE" }).then(load).catch(() => undefined)} />
        </div>
      ))}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function VoiceNote({ dealId, onClose, onSaved }: { dealId: string; onClose: () => void; onSaved: (deal: Deal) => void }) {
  const [customers, setCustomers] = useState<Deal[]>([]);
  const [chosen, setChosen] = useState(dealId);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    const include = dealId ? `&include=${encodeURIComponent(dealId)}` : "";
    api<Deal[]>(`/api/deals?recent=12${include}`).then(setCustomers).catch(() => setError("Kunden konnten nicht geladen werden."));
  }, [dealId]);
  useEffect(() => () => {
    if (recorder.current && recorder.current.state === "recording") recorder.current.stop();
  }, []);
  async function toggle() {
    if (!chosen) {
      setError("Zuerst einen Kunden wählen.");
      return;
    }
    if (recorder.current && recorder.current.state === "recording") {
      recorder.current.stop();
      return;
    }
    setError("");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const media = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    media.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    media.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      setRecording(false);
      const blob = new Blob(chunks, { type: media.mimeType || "audio/webm" });
      const body = new FormData();
      body.append("file", blob, "note.webm");
      api<Deal>(`/api/deals/${chosen}/voice`, { method: "POST", body }).then(onSaved).catch(() => setError("Die Sprachnotiz konnte nicht gespeichert werden."));
    };
    recorder.current = media;
    media.start();
    setRecording(true);
  }
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <form className="modal" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => event.preventDefault()}>
        <h2>Sprachnotiz</h2>
        <label>
          Kunde
          <select value={chosen} onChange={(event) => setChosen(event.target.value)} disabled={recording}>
            <option value="">—</option>
            {customers.map((item) => <option key={item.id} value={item.id}>{item.name}{item.practice ? ` · ${item.practice}` : item.city ? ` · ${item.city}` : ""}</option>)}
          </select>
          <small>Zuletzt bearbeitete aktive Kontakte</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className={recording ? "record live" : "record"} type="button" onClick={() => void toggle()}>
            {recording ? "Aufnahme beenden" : "Aufnahme starten"}
          </button>
          <button type="button" className="secondary" onClick={onClose}>Schließen</button>
        </div>
      </form>
    </div>
  );
}

function TextField({ label, value, onSave }: { label: string; value: string; onSave: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label>
      {label}
      <input value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => { if (draft !== value) void onSave(draft); }} />
    </label>
  );
}

function NumberField({ label, value, onSave }: { label: string; value: number; onSave: (value: number) => Promise<void> }) {
  return (
    <label>
      {label}
      <input
        defaultValue={String(value).replace(".", ",")}
        key={value}
        onBlur={(event) => {
          const amount = parseAmount(event.target.value);
          if (amount != null && amount !== value) void onSave(amount);
        }}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onSave,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onSave: (value: string) => Promise<void>;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => void onSave(event.target.value)}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
  );
}

function LookupField({
  label,
  value,
  options,
  onSave,
}: {
  label: string;
  value: string | null;
  options: { id: string; name: string }[];
  onSave: (value: string | null) => Promise<void>;
}) {
  return (
    <label>
      {label}
      <select value={value ?? ""} onChange={(event) => void onSave(event.target.value || null)}>
        <option value="">—</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
  );
}

function DeviceSettings({ meta, presets, onChange }: { meta: Meta; presets: DevicePreset[]; onChange: () => Promise<void> }) {
  const vat = meta.settings.vatRate;
  return (
    <div className="page">
      <h1>Einstellungen</h1>
      <section className="settings-block">
        <h2>Grundeinstellungen</h2>
        <KvAmount
          label="Mehrwertsteuer %"
          value={rateToPercent(vat)}
          onSave={(value) => { api("/api/settings", { method: "PATCH", body: JSON.stringify({ vatRate: percentToRate(value) }) }).then(onChange).catch(() => undefined); }}
        />
        <KvAmount
          label="Nachfassen nach Tagen"
          value={meta.settings.followUpDays}
          onSave={(value) => { api("/api/settings", { method: "PATCH", body: JSON.stringify({ followUpDays: value }) }).then(onChange).catch(() => undefined); }}
        />
        <p className="help">Diese Tage stehen in der Rückfrage, wenn ein Angebot als gesendet markiert wird.</p>
        <label>
          E-Mail-Text
          <textarea
            key={meta.settings.mailBody}
            defaultValue={meta.settings.mailBody}
            onBlur={(event) => {
              const mailBody = event.target.value;
              if (mailBody !== meta.settings.mailBody) {
                api("/api/settings", { method: "PATCH", body: JSON.stringify({ mailBody }) }).then(onChange).catch(() => undefined);
              }
            }}
          />
        </label>
        <p className="help">{"Dieser Text steht in der exportierten .eml. {name} wird zum Namen des Kunden."}</p>
        <label>
          Anfrage an
          <input
            key={meta.settings.offerRequestTo}
            type="email"
            defaultValue={meta.settings.offerRequestTo}
            onBlur={(event) => {
              const offerRequestTo = event.target.value.trim();
              if (offerRequestTo !== meta.settings.offerRequestTo) {
                api("/api/settings", { method: "PATCH", body: JSON.stringify({ offerRequestTo }) }).then(onChange).catch(() => undefined);
              }
            }}
          />
        </label>
        <p className="help">Diese Adresse ist der Empfänger von Angebot anfragen.</p>
      </section>
      <section className="settings-block">
        <h2>Geräte Voreinstellungen</h2>
        <p className="help">Netto und brutto rechnen mit der Mehrwertsteuer. Der Listenpreis brutto steht im Angebotsrechner und im Amortisationsrechner.</p>
        {presets.map((preset) => <DevicePresetCard key={preset.id} preset={preset} vatRate={vat} onChange={onChange} />)}
        <div className="actions">
          <button
            className="primary"
            onClick={() => api("/api/device-presets", { method: "POST", body: JSON.stringify({ name: "Neues Gerät" }) }).then(onChange)}
          >
            Gerät hinzufügen
          </button>
        </div>
      </section>
      <section className="settings-block">
        <h2>Standardunterlagen</h2>
        <p className="help">Diese Dateien kommen in den Postausgang, sobald ein Produkt gewählt ist. Der Prospekt des Geräts kommt dazu.</p>
        <div className="panel">
          <DocumentDrop loadPath="/api/standard-documents" uploadPath="/api/standard-documents" empty="Dateien hier ablegen" />
        </div>
      </section>
      <Lists meta={meta} onChange={onChange} />
    </div>
  );
}

function DevicePresetCard({ preset, vatRate, onChange }: { preset: DevicePreset; vatRate: number; onChange: () => Promise<void> }) {
  function save(patch: Partial<DevicePreset>) {
    api(`/api/device-presets/${preset.id}`, { method: "PATCH", body: JSON.stringify(patch) }).then(onChange).catch(() => undefined);
  }
  const purchaseGross = roundMoney(preset.purchaseNet * (1 + vatRate));
  const listNet = offerNet(preset.listPrice, vatRate);
  return (
    <details className="device-fold">
      <summary>{preset.name} · {euro(preset.listPrice)}</summary>
      <KvText label="Name" value={preset.name} onSave={(name) => save({ name })} />
      <KvAmount label="EK netto" value={preset.purchaseNet} onSave={(purchaseNet) => save({ purchaseNet })} />
      <KvAmount label="EK brutto" value={purchaseGross} onSave={(gross) => save({ purchaseNet: offerNet(gross, vatRate) })} />
      <KvAmount label="VK Listenpreis netto" value={listNet} onSave={(net) => save({ listPrice: roundMoney(net * (1 + vatRate)) })} />
      <KvAmount label="VK Listenpreis brutto" value={preset.listPrice} onSave={(listPrice) => save({ listPrice })} />
      <KvAmount label="Geräteservice brutto € / Jahr" value={preset.serviceYearly} onSave={(serviceYearly) => save({ serviceYearly })} />
      <KvAmount label="Revisionskosten brutto €" value={preset.revisionCost} onSave={(revisionCost) => save({ revisionCost })} />
      <KvAmount label="Revision nach Mio. Impulse" value={preset.revisionMillion} onSave={(revisionMillion) => save({ revisionMillion })} />
      <KvAmount label="Impulse / Behandlung" value={preset.impulses} onSave={(impulses) => save({ impulses })} />
      <KvAmount label="Rate € / Monat" value={preset.leaseMonthly} onSave={(leaseMonthly) => save({ leaseMonthly })} />
      <p className="help on-paper">Prospekt. Der Postausgang übernimmt diese Dateien, wenn das Gerät das Produkt ist.</p>
      <DocumentDrop
        loadPath={`/api/device-presets/${preset.id}/documents`}
        uploadPath={`/api/device-presets/${preset.id}/documents`}
        empty="Prospekt hier ablegen"
      />
      <TrashButton onClick={() => api(`/api/device-presets/${preset.id}`, { method: "DELETE" }).then(onChange)} />
    </details>
  );
}

function KvText({ label, value, onSave }: { label: string; value: string; onSave: (value: string) => void }) {
  return (
    <label className="kv">
      <span>{label}</span>
      <input key={value} defaultValue={value} onBlur={(event) => event.target.value.trim() && event.target.value !== value && onSave(event.target.value.trim())} />
    </label>
  );
}

function KvAmount({ label, value, onSave }: { label: string; value: number; onSave: (value: number) => void }) {
  return (
    <label className="kv">
      <span>{label}</span>
      <input
        key={String(value)}
        inputMode="decimal"
        defaultValue={String(value).replace(".", ",")}
        onBlur={(event) => {
          const amount = parseAmount(event.target.value);
          if (amount != null && amount !== value) onSave(amount);
        }}
      />
    </label>
  );
}

function presetLabel(preset: DevicePreset) {
  return `${preset.name} · ${euro(preset.listPrice)}`;
}

function AmountField({ label, value, onSave }: { label: string; value: number; onSave: (value: number) => void }) {
  return (
    <label>
      {label}
      <input
        key={String(value)}
        inputMode="decimal"
        defaultValue={String(value).replace(".", ",")}
        onBlur={(event) => {
          const amount = parseAmount(event.target.value);
          if (amount != null && amount !== value) onSave(amount);
        }}
      />
    </label>
  );
}

function Prices({ meta, prices, presets, onChange }: { meta: Meta; prices: PriceItem[]; presets: DevicePreset[]; onChange: () => Promise<void> }) {
  const settings = meta.settings;
  return (
    <div className="page">
      <h1>Angebotsrechner</h1>
      <p className="help">Beispieldaten. Echte Preise trägst du hier ein. Sie bleiben in der Datenbank.</p>
      <section className="offer-section">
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
            {prices.map((item) => (
              <PriceRow key={`${item.id}-${item.devicePresetId}-${item.name}-${item.listGross}`} item={item} presets={presets} vatRate={settings.vatRate} onChange={onChange} />
            ))}
          </tbody>
          <PriceTotals prices={prices} vatRate={settings.vatRate} />
        </table>
        </div>
        <div className="actions">
          <button
            className="primary"
            onClick={() => api("/api/prices", {
              method: "POST",
              body: JSON.stringify({ kind: "device", name: "Neue Position", purchaseNet: 0, accessoryAmount: 0, listGross: 0 }),
            }).then(onChange)}
          >
            Position hinzufügen
          </button>
        </div>
      </section>
      <LeasingCalculator prices={prices} vatRate={settings.vatRate} />
    </div>
  );
}

function PriceTotals({ prices, vatRate }: { prices: PriceItem[]; vatRate: number }) {
  const purchaseNet = roundMoney(prices.reduce((sum, item) => sum + item.purchaseNet, 0));
  const accessory = roundMoney(prices.reduce((sum, item) => sum + item.accessoryAmount, 0));
  const listGross = roundMoney(prices.reduce((sum, item) => sum + item.listGross, 0));
  const quoted = prices.filter((item) => item.saleGross != null);
  const saleGross = quoted.length ? roundMoney(quoted.reduce((sum, item) => sum + (item.saleGross ?? 0), 0)) : null;
  const saleNet = quoted.length ? roundMoney(quoted.reduce((sum, item) => sum + offerNet(item.saleGross ?? 0, vatRate), 0)) : null;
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

function moneyInput(value: number) {
  return String(value).replace(".", ",");
}

function PriceRow({ item, presets, vatRate, onChange }: { item: PriceItem; presets: DevicePreset[]; vatRate: number; onChange: () => Promise<void> }) {
  const savedNet = item.saleGross == null ? null : offerNet(item.saleGross, vatRate);
  const [grossText, setGrossText] = useState(item.saleGross == null ? "" : moneyInput(item.saleGross));
  const [netText, setNetText] = useState(savedNet == null ? "" : moneyInput(savedNet));
  useEffect(() => {
    setGrossText(item.saleGross == null ? "" : moneyInput(item.saleGross));
    setNetText(savedNet == null ? "" : moneyInput(savedNet));
  }, [item.saleGross, savedNet]);
  const typedGross = parseAmount(grossText);
  const rate = grossText.trim() && typedGross != null ? margin({ ...item, offerGross: typedGross }, vatRate) : null;
  function save(patch: Partial<PriceItem>) {
    api(`/api/prices/${item.id}`, { method: "PATCH", body: JSON.stringify(patch) }).then(onChange).catch(() => undefined);
  }
  function saveGross(raw: string) {
    if (!raw.trim()) {
      if (item.saleGross != null) save({ saleGross: null });
      return;
    }
    const amount = parseAmount(raw);
    if (amount == null || amount === item.saleGross) return;
    save({ saleGross: amount });
  }
  return (
    <tr>
      <td>
        <select value={item.devicePresetId ?? ""} onChange={(event) => save({ devicePresetId: event.target.value || null })}>
          <option value="">—</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{presetLabel(preset)}</option>)}
        </select>
      </td>
      <td>
        <select defaultValue={item.kind} onChange={(event) => save({ kind: event.target.value as PriceItem["kind"] })}>
          <option value="device">Gerät</option>
          <option value="accessory">Zubehör</option>
        </select>
      </td>
      <td><input defaultValue={item.name} onBlur={(event) => event.target.value !== item.name && save({ name: event.target.value })} /></td>
      <td className="locked">{euro(item.purchaseNet)}</td>
      <td><input defaultValue={String(item.accessoryAmount).replace(".", ",")} onBlur={(event) => { const amount = parseAmount(event.target.value); if (amount != null) save({ accessoryAmount: amount }); }} /></td>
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
      <td><TrashButton onClick={() => api(`/api/prices/${item.id}`, { method: "DELETE" }).then(onChange)} /></td>
    </tr>
  );
}

const CLASS_LISTS = LOOKUP_KINDS.filter((kind) => kind !== "product");

function Lists({ meta, onChange }: { meta: Meta; onChange: () => Promise<void> }) {
  const [kind, setKind] = useState<LookupKind>("source");
  const [name, setName] = useState("");
  const rows = meta.lookups[kind] ?? [];
  return (
    <section className="settings-block">
      <h2>Auswahllisten</h2>
      <p className="help">Quelle, Zuständig, Fachgebiet und Wettbewerb auf der Kundenkarte.</p>
      <label>
        Liste
        <select value={kind} onChange={(event) => setKind(event.target.value as LookupKind)}>
          {CLASS_LISTS.map((item) => <option key={item} value={item}>{LOOKUP_LABEL[item]}</option>)}
        </select>
      </label>
      {rows.map((row) => (
        <label key={row.id}>
          {LOOKUP_LABEL[kind]}
          <input defaultValue={row.name} key={row.name} onBlur={(event) => {
            if (event.target.value.trim() && event.target.value !== row.name) {
              api(`/api/lookups/${row.id}`, { method: "PATCH", body: JSON.stringify({ name: event.target.value }) }).then(onChange);
            }
          }} />
        </label>
      ))}
      <div className="actions">
        <input value={name} placeholder="Neu" onChange={(event) => setName(event.target.value)} />
        <button className="secondary" onClick={() => {
          if (!name.trim()) return;
          api(`/api/lookups/${kind}`, { method: "POST", body: JSON.stringify({ name }) }).then(() => {
            setName("");
            return onChange();
          });
        }}>Eintrag hinzufügen</button>
      </div>
    </section>
  );
}
