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
  onClose,
  onSaved,
}: {
  dealId: string;
  lead: ContactLead;
  plan: DealPlan | null;
  onClose: () => void;
  onSaved: (deal: Deal) => void;
}) {
  const outcomes = CONTACT_OUTCOMES.filter((outcome) => contactOptions(outcome, lead).length > 0);
  const [outcome, setOutcome] = useState<ContactOutcome>(outcomes[0] ?? "reached");
  const options = contactOptions(outcome, lead);
  const [next, setNext] = useState<ContactNext>(options[0]?.next ?? "stay");
  const selected = options.some((option) => option.next === next) ? next : options[0]?.next ?? "stay";
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("09:00");
  const followActions = followUpActionChoices();
  const [action, setAction] = useState(plan && followActions.includes(plan.action as typeof followActions[number]) ? plan.action as typeof followActions[number] : "CONTACT");
  const [error, setError] = useState("");
  const ready = note.trim().length > 0 && Boolean(date);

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
              followUp: { action, date, time },
            }),
          })
            .then(onSaved)
            .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Der Kontakt konnte nicht gespeichert werden."));
        }}
      >
        <h2>Kontakt dokumentieren</h2>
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
          <textarea value={note} onChange={(event) => setNote(event.target.value)} autoFocus required />
        </label>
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
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="primary" disabled={!ready}>Speichern</button>
        </div>
      </form>
    </div>
  );
}
