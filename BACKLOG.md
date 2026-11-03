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

## AI-assisted capture inbox

- Treat AI as an interpreter and actuator only: application code owns business rules, pricing, validation, permissions, and workflow transitions; a person approves every CRM mutation.
- Add one structured inbox for voice recordings, pasted text, emails, business-card OCR, trade-fair notes, and other unstructured lead input.
- Preserve each original input and its raw text or speech-to-text transcript alongside the structured draft.
- Let a local LLM propose the mentioned customer, matching CRM contacts, contact details, note, device, price, dates, follow-ups, and applicable workflow actions.
- Save all proposals as drafts with `new`, `reviewed`, `converted`, or `dismissed` status; never update a contact automatically.
- Let the reviewer select an existing contact or create a lead, correct extracted fields, choose proposed actions, and approve conversion into CRM entries.
- Validate contact IDs, duplicate matches, products, prices, dates, permissions, and workflow transitions deterministically before conversion.
- Support quick mobile capture through the private VPN so input can be recorded immediately and reviewed later.
- Prioritize arbitrary-text extraction and the structured inbox first, local speech-to-text second, and contact/action suggestions third.
- Later, support one-sentence offer preparation as an inbox action draft; require human price verification and approval before generating or sending anything.

## Future company platform

- Evolve the personal MiniCRM into one coherent modular application for the roughly 20-person company; keep one login, shared database, design system, and audit history while maintaining clear module boundaries.
- Add users, roles, permissions, and personal dashboards. Keep all leads visible to sales management and focus each representative on assigned customers, tasks, and territory.
- Route incoming leads deterministically by normalized postcode, with an unassigned queue, manual overrides, holiday coverage, reassignment history, and organization-wide duplicate detection.
- Make the customer and contacts the shared core. Separate sales opportunities, installed devices, service cases, appointments, documents, time entries, expenses, and inventory transactions from that core.
- Add a distinct service workflow for installed devices, serial numbers, faults, appointments, repairs, parts, maintenance, and resolution while preserving relevant shared customer history.
- Add inventory visibility for devices and parts, including availability, assignment, trial devices, movement history, and links to sales and service workflows.
- Replace manual offer PDFs incrementally with deterministic templates populated from governed customer, product, configuration, and verified pricing data; retain human approval before generation or sending.
- Give every employee a personal operational calendar linked to customers, sales opportunities, service cases, visits, follow-ups, travel, and absences; synchronize external calendars per user only when needed.
- Add compliant time management with start/end, breaks, corrections, working-time accounts, overtime, absences, approvals, immutable changes, and payroll export. Run it in parallel with the existing system before migration.
- Add expenses later with receipt capture, mileage, allowances, approvals, reimbursement status, and accounting export; keep statutory calculations and approval rules deterministic.
- Replace the current Power BI sales overview with role-based management dashboards for pipeline, assignments, activity, service workload, inventory, and operational status.
- Replace legacy tools by proven workflow rather than feature parity: migrate one validated module at a time, retain fallbacks during parallel operation, and remove subscriptions only after acceptance.
- Keep application, database, documents, and local AI infrastructure private. Prefer company-managed split-tunnel WireGuard access for mobile use, routing only internal subnets through the VPN so ordinary internet traffic and phone services remain unaffected.
