import { useState } from "react";
import { api, todayIso, type Deal, type DealPlan } from "./api";
import {
  contactOptions,
  CONTACT_OUTCOMES,
  CONTACT_OUTCOME_LABEL,
  type ContactLead,
  type ContactNext,
  type ContactOutcome,
} from "../shared/contact";
import { followUpActionChoices } from "../shared/form";
import { NEXT_ACTION_LABEL } from "../shared/stages";

export function ContactDialog({
  dealId,
  lead,
  plan,
  devices,
  deviceId,
  onClose,
  onSaved,
}: {
  dealId: string;
  lead: ContactLead;
  plan: DealPlan | null;
  devices: { id: string; name: string }[];
  deviceId: string;
  onClose: () => void;
  onSaved: (deal: Deal, result?: { office: boolean }) => void;
}) {
  const outcomes = CONTACT_OUTCOMES.filter((outcome) => contactOptions(outcome, lead).length > 0);
  const openedTrial = plan?.action === "TRIAL" && outcomes.includes("trial");
  const [outcome, setOutcome] = useState<ContactOutcome>(openedTrial ? "trial" : outcomes[0] ?? "reached");
  const options = contactOptions(outcome, lead);
  const [next, setNext] = useState<ContactNext>(options[0]?.next ?? "stay");
  const selected = options.some((option) => option.next === next) ? next : options[0]?.next ?? "stay";
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("09:00");
  const followActions = followUpActionChoices(lead.stage);
  const [action, setAction] = useState(plan && followActions.includes(plan.action as typeof followActions[number]) ? plan.action as typeof followActions[number] : "CONTACT");
  const [lossReason, setLossReason] = useState("");
  const [signed, setSigned] = useState(false);
  const [trialDate, setTrialDate] = useState(todayIso());
  const [trialTime, setTrialTime] = useState("09:00");
  const [trialDevice, setTrialDevice] = useState(deviceId);
  const [trialSource, setTrialSource] = useState("");
  const [error, setError] = useState("");
  const ready = (selected === "trial" || note.trim().length > 0)
    && (selected !== "stay" || Boolean(date))
    && (selected !== "lost" || Boolean(lossReason.trim()))
    && (selected !== "sold" || signed)
    && (selected !== "trial" || Boolean(trialDate && trialTime && trialDevice && (trialSource === "stock" || trialSource === "delivery")));

  return (
    <div className="modal-back" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          setError("");
          void api<Deal>(`/api/deals/${dealId}/plan/done`, {
            method: "POST",
            body: JSON.stringify({
              uid: plan?.uid,
              outcome,
              note: note.trim(),
              next: selected,
              followUp: selected === "stay" ? { action, date, time } : undefined,
              lossReason: selected === "lost" ? lossReason.trim() : undefined,
              signed: selected === "sold" ? true : undefined,
              trial: selected === "trial" ? { date: trialDate, time: trialTime, devicePresetId: trialDevice, source: trialSource } : undefined,
            }),
          })
            .then((saved) => onSaved(saved, { office: selected === "trial" }))
            .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Kontakt konnte nicht gespeichert werden."));
        }}
      >
        <h2>{openedTrial ? "Probestellung vereinbaren" : "Kontakt dokumentieren"}</h2>
        <div className="choice" role="radiogroup" aria-label="Ausgang">
          {outcomes.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="outcome"
                checked={outcome === value}
                onChange={() => {
                  setOutcome(value);
                  const first = contactOptions(value, lead)[0];
                  if (first) setNext(first.next);
                }}
              />
              {CONTACT_OUTCOME_LABEL[value]}
            </label>
          ))}
        </div>
        <label>
          Notiz
          <textarea value={note} onChange={(event) => setNote(event.target.value)} autoFocus required={selected !== "trial"} />
        </label>
        <div className="choice" role="radiogroup" aria-label="Nächster Schritt">
          {options.map((option) => (
            <label key={option.next}>
              <input type="radio" name="next" checked={selected === option.next} onChange={() => setNext(option.next)} />
              {option.label}
            </label>
          ))}
        </div>
        {selected === "stay" && (
          <div className="grid2">
            <label>
              Folgeaktion
              <select value={action} onChange={(event) => { if (followActions.includes(event.target.value as typeof followActions[number])) setAction(event.target.value as typeof followActions[number]); }}>
                {followActions.map((value) => <option key={value} value={value}>{NEXT_ACTION_LABEL[value]}</option>)}
              </select>
            </label>
            <label>
              Datum
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </label>
            <label>
              Uhrzeit
              <input type="time" value={time} onChange={(event) => setTime(event.target.value)} required />
            </label>
          </div>
        )}
        {selected === "lost" && (
          <label>
            Grund
            <textarea value={lossReason} onChange={(event) => setLossReason(event.target.value)} required />
          </label>
        )}
        {selected === "sold" && (
          <label className="check">
            <input type="checkbox" checked={signed} onChange={(event) => setSigned(event.target.checked)} />
            Unterschriebenes Angebot erhalten
          </label>
        )}
        {selected === "trial" && (
          <div className="grid2">
            <label>
              Termin
              <input type="date" value={trialDate} onChange={(event) => setTrialDate(event.target.value)} required />
            </label>
            <label>
              Uhrzeit
              <input type="time" value={trialTime} onChange={(event) => setTrialTime(event.target.value)} required />
            </label>
            <label>
              Gerät
              <select value={trialDevice} onChange={(event) => setTrialDevice(event.target.value)} required>
                <option value="">Kein Gerät ausgewählt</option>
                {devices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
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
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="primary" disabled={!ready}>Speichern</button>
        </div>
      </form>
    </div>
  );
}
