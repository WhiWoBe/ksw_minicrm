# Backlog

## Pipeline integrity

- Define valid stage transitions in one shared rule set.
- Enforce transition rules in the API and reflect them in the UI.
- Prevent leads from skipping required stages or reaching closing/sale while still unqualified.
- Add tests for valid, invalid, forward, backward, sale, loss, and reopened-loss transitions.

## Consolidated lead progression

- Add one primary `Vorgang fortsetzen` menu in `Aktionen` that shows only valid next steps for the current stage.
- Use one shared workflow dialog and transition service for qualification, offer sent, trial agreement, offer acceptance, sale, and loss.
- Keep `Kontakt dokumentieren` focused on communication outcomes, notes, and follow-up planning; offer progression afterward through the shared workflow.
- Make the phase bar a read-only progress indicator.
- Make pipeline drag-and-drop open the shared transition workflow instead of changing stages directly.
- Remove duplicate trial, acceptance, sale, loss, and stage-change controls.
- Reject or route generic API stage patches through the same transition service so every entry point applies identical validation and side effects.
- Make incomplete workflow indicators actionable through the existing workflow dialogs. For example, `Keine Probestellung` opens the same flow as `Probestellung vereinbaren`; completed indicators remain informational.
- After a trial date is saved, mark `Probestellung vereinbart` as complete and make `Abschluss dokumentieren` the next action in `Vorgang fortsetzen`.
- In the closing workflow, offer exactly these outcomes:
  - `Angebot aktualisieren`: move to `Abschluss`, flag the offer for revision, then make updating and resending it the next action.
  - `Mündliche Zusage`: move to `Abschluss`, keep the lead open, and require a follow-up date while awaiting the customer or signed offer.
  - `Verkauf`: close as won only when a signed offer has been recorded.
  - `Absage`: close immediately when no trial device is with the customer; otherwise keep the case open until `Abholung organisieren` is completed.
- Derive the next `Vorgang fortsetzen` action from the saved closing outcome so the workflow cannot bypass offer revision, follow-up, signed-offer validation, or device pickup.

## Customer form UX

- Add a compact customer summary showing stage, device, contact details, and next action.
- Show `Kontakt` metadata as read-only by default. Add an explicit `Kontakt bearbeiten` button that enables the fields, with clear save and cancel actions.
- Present one contextual primary action based on the current stage.
- Separate pending actions from history: show only the current next action and its primary outcome controls, then move the completed result into `Verlauf` without repeating the full action UI.
- Replace each action's large set of visible buttons with one primary outcome and a compact secondary menu for edit, reschedule, mailbox, callback, and removal.
- Replace duplicate stage controls with one controlled workflow.
- Make saving consistent and clearly distinguish saved from unsaved changes.
- Show offer, trial, closing, and back-office actions only when relevant.
- Collapse secondary sections such as history, notes, documents, and calculations.
- Move pipeline removal and bin actions into a secondary overflow menu.
- Reduce repeated customer, device, chance, appointment, and document information.
