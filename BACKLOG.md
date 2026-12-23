# Backlog

## Implementation priorities for the MiniCRM playground

The MiniCRM is a requirements and workflow-validation playground, not the production foundation for the future company platform. Prioritize work that proves essential business behavior, exposes missing rules, or prevents contradictory test data. Defer broad platform infrastructure and low-value polish unless it is needed to validate a workflow with real users.

### P0 — essential business-rule validation

1. **Canonical workflows and pipeline integrity:** complete the workflow consistency audit, shared transition rules, and consolidated lead progression before adding more launch points. Start with the direct verbal-commitment bypass, direct stage mutations, product/device assignment, and appointment/next-action ownership.
2. **Offer truth and history:** implement explicit offer-position selection followed by immutable, versioned offers. Separate back-office request, prepared offer, and confirmed customer dispatch; snapshot communicated prices, discounts, terms, and updates.
3. **Product and pricing source of truth:** establish governed device/product identities and clarify `Rate € / Monat` before expanding calculations. Ensure current deal/offer values are snapshots rather than mutable references to later preset changes.
4. **Contact/customer data foundation:** define the professional organization/contact/address structure and one canonical contact editor before adding more OCR, table, search, or import entry points that would multiply the current ambiguous fields.

### P1 — required to make the validated workflows usable

5. **Contact documentation and follow-up:** merge standalone notes into the canonical contact-documentation flow while preserving historical notes and the required next action.
6. **Offer calculation completeness:** add governed Gerätewagen compatibility and custom calculations with EK discount only after the product/pricing source of truth is stable.
7. **Governed settings:** make VAT and device presets read-only by default, permission-ready, validated, and explicitly editable; include preset ordering where it affects every product selector.
8. **Data-quality notifications:** add advisory missing-data and inconsistency rules after canonical workflows exist, so every notification can open the correct shared editor instead of introducing another mutation path.
9. **Customer form UX:** simplify the lead detail around one contextual primary action, current pending work, and history once the underlying workflow ownership is settled.

### P2 — useful access and usability improvements

10. **Pipeline table actions:** add editable/actionable table access only by launching the completed canonical workflows.
11. **Mobile and capture UX:** improve layout, button labels, action order, and crop flow where physical-device testing shows real friction; do not fork mobile business logic.
12. **AI-assisted capture inbox:** keep as a later prototype experiment after customer, product, workflow, and permission contracts are stable enough to validate AI proposals deterministically.

### Outside the MiniCRM implementation scope

The `Future company platform` section is requirement input for the separate greenfield project. Users, organization-wide permissions, service, inventory, time, expenses, infrastructure, and replacement of legacy systems should be designed in that project rather than incrementally turning this playground into the production platform.

## Workflow access principle

- Maintain one canonical implementation for each business action or field-editing workflow. Multiple screens may provide entry points, but every entry point must open the same established modal, editor, handler, validation path, and API operation.
- Treat reusable workflows like one tool kept in a shared drawer: the drawer may be opened from the lead detail, Kanban card, table cell, calendar, exception list, or dashboard, but the tool and its behavior remain the same.
- Pass focused launch context to the canonical workflow, such as the lead ID, relevant field/section, action, or appointment ID, instead of reimplementing the operation at the calling location.
- Keep business rules, valid choices, required information, confirmation steps, side effects, audit entries, and completion behavior inside the canonical workflow rather than in its individual launchers.
- Entry points may adapt their label, icon, compactness, and placement to their surrounding view, but must not silently change the meaning or result of the action.
- After a workflow closes, notify all callers through one consistent result contract so the originating view can refresh and restore its local view state without owning the mutation logic.
- Prefer shared commands or typed launch parameters over copied callbacks and view-specific API requests.
- When an existing workflow is unsuitable from a new location, improve the shared workflow to support that context instead of creating a parallel shortcut.
- Tests should prove that different entry points reach the same workflow and produce the same validation, mutation, audit, cancellation, and error behavior.

## Data-quality and workflow notifications

- Add a compact notification/issue system that gives users a quick view of missing, incomplete, stale, or contradictory data without turning normal CRM work into a sequence of hard denials.
- Show a visible issue count in the main navigation and a concise lead-level `Hinweise` summary. Let users open a quick panel that groups issues by lead and importance without covering the primary workflow.
- Use three clearly different levels:
  - `Hinweis` for useful but optional completeness improvements;
  - `Prüfen` for likely workflow or data-quality problems that should be reviewed;
  - `Erforderlich` only for a genuinely mandatory condition at the point where a specific irreversible or governed action is attempted.
- Do not disable an entire lead, phase, or form merely because advisory data is missing. Users may continue working and return to the issue later; only the exact action that truly requires a value may block, with a direct explanation and correction path.
- Derive issues from centralized deterministic rules and the lead's current context. Examples include missing contact method, no next action, product without a governed preset, selected offer position without a price, offer update not resent, missing communicated-price snapshot, trial without a confirmed appointment, or closing documents still outstanding.
- Make every actionable issue open the existing canonical editor or workflow focused on the missing field or affected record. The notification must never introduce a second mutation path.
- Phrase messages as concrete potential issues rather than accusations: state what is missing, why it may matter, and the shortest available action, for example `Keine E-Mail-Adresse – für den Angebotsversand prüfen`.
- Recalculate issue state after every relevant save and remove resolved items automatically. Avoid permanent duplicate notifications for the same rule and entity.
- Allow advisory items to be dismissed or snoozed with an optional reason where appropriate, but do not allow mandatory action requirements to be hidden. Preserve dismissal/snooze state per user without changing the underlying lead data.
- Keep global notifications permission-aware and assignment-aware so users see issues relevant to their work. Managers may later receive team-level filters without exposing restricted lead details.
- Keep this separate from transient success/error toasts and from scheduled follow-up reminders: toasts describe an operation result, reminders describe time-based work, and these issues describe current data/workflow health.
- Start with deterministic rules rather than AI judgments. AI may later explain or prioritize issues, but it must not invent missing facts, silently change severity, or become the authority for workflow blocking.
- Add tests for severity, contextual rule activation, advisory non-blocking behavior, exact-action blocking, canonical workflow links, automatic resolution, deduplication, snooze/dismiss behavior, permissions, and separation from reminders/toasts.

## Workflow consistency audit

- Treat this as an audit and consolidation pass before adding more table, dashboard, or mobile shortcuts. Inventory every mutation entry point, assign one canonical workflow/command to it, and remove or redirect launchers that perform their own version of the operation.
- **High priority — verbal commitment:** remove the direct `onPatch({ verbal: true, chance: 90 })` path from the lead detail. It currently coexists with the canonical `verbal` progression action and can bypass its required follow-up date, transition behavior, side effects, and outcome log. Every `Mündliche Zusage` entry point must launch the existing progression dialog with the `verbal` action.
- **High priority — stage changes:** keep keyboard shortcuts, Kanban drag, table stage cells, phase controls, and detail actions as launchers for the same progression dialog. None may patch `stage`, infer missing answers, or reproduce transition rules locally; `progressActionForTarget` may select the canonical action, but the progression workflow must collect and validate its required inputs.
- **High priority — product/device editing:** reconcile the legacy single-device `onPatch({ devicePresetId })` path with the `deal-products` mutation paths. Establish one reusable product/device editor and one server-side product-assignment service, then open that editor from lead detail, table cells, offer preparation, and incomplete-status prompts.
- **High priority — appointments and next actions:** formalize `PlanModal` as the canonical create/reschedule editor and define the canonical completion workflow for each appointment type. Calendar entries, table cells, reminders, `Ohne nächsten Schritt`, lead detail, and follow-up cards should open those workflows with an appointment ID/action rather than issue their own plan mutations.
- Review the current split between `ContactDialog`, `PlanModal`, and `ProgressDialog`: keep distinct dialogs only where they represent genuinely different operations, and route trial completion, contact completion, rescheduling, and progression through one clearly owned command each.
- Consolidate lead contact-field editing into one reusable focused editor. The detail view, search results, customer list, and future table cells may open it at `name`, `practice`, `address`, `phone`, or `email`, but duplicate detection, save/cancel behavior, validation, and the deal patch must remain shared.
- Consolidate operational document-state changes (`Gerät vor Ort`, signed offer, briefing documents, leasing document) behind shared commands/components because these flags affect closing eligibility. Additional access points must not patch the flags with different validation or omit the same refresh/error behavior.
- Review offer and trial side actions such as offer request, probe papers, office mail, invoice, leasing contract, exchange, pickup, and decline. Classify each as either a canonical workflow action or a communication/export side effect, and ensure no side button can record a business outcome that conflicts with `Vorgang fortsetzen`.
- Centralize pipeline removal, return, bin, and restore launchers so list, detail, keyboard, and bin views share the same confirmation text, command, error handling, and post-action navigation even when they call the same existing endpoint today.
- Review delete actions for notes, products, documents, offer rows, leases, presets, prices, and lookups. Reuse a consistent confirmation/result pattern and ensure dependent business records cannot be removed through a less restrictive entry point.
- Keep lead capture, voice capture, pasted lead parsing, business-card OCR, and AI extraction as inputs to the same reviewed lead-creation workflow. None should grow its own direct create/update path; all proposals must end in the existing capture form and explicit creation action.
- Add a typed workflow launcher contract, for example `{ dealId, workflow, action?, entityId?, focus? }`, so new access points request a workflow instead of importing mutation details.
- Add an audit matrix to tests or developer documentation with columns for business operation, canonical UI, canonical server command/route, allowed launchers, required inputs, side effects, audit record, cancellation behavior, and refresh result.
- Add equivalence tests for at least verbal commitment, stage progression, product selection, appointment editing/completion, document-state changes, and archive/restore so every supported launcher reaches the same command and produces identical validation and side effects.

### Fix: unify verbal commitment

- Remove the lead-detail button's direct `onPatch({ verbal: true, chance: 90 })` mutation and remove `verbal` handling from the generic deal patch route once no supported caller depends on it.
- Make every `Mündliche Zusage` launcher open the canonical `ProgressDialog` with `action: "verbal"`; reuse the same launcher from lead detail, Kanban/table status actions, keyboard access, and any future dashboard entry point.
- Require the existing follow-up date in that dialog and submit only through `POST /api/deals/:id/progress` with the `verbal` action.
- Preserve the canonical effects in one transaction: validate that the action is currently allowed, move the deal to `Abschluss`, set the chance to 90, record the verbal-commitment outcome, create/update the required follow-up plan, and set the next action/date.
- Prevent duplicate or conflicting commitment records when the workflow is opened or submitted repeatedly; reopening the launcher should represent the saved state and use the established reschedule/edit workflow for later date changes.
- Keep `chance === 90` editable/displayable as probability data but never use it alone as proof that a verbal commitment exists.
- After success, refresh the deal and pipeline through the shared workflow result, close the dialog, and show `Mündliche Zusage · Abschluss ausstehend` wherever the derived pending-completion status is displayed.
- On validation failure, network failure, or cancellation, leave the deal, stage, chance, logs, and plans unchanged and keep the user in the canonical dialog with a useful error where applicable.
- Add regression tests proving that every verbal-commitment launcher opens the same workflow, a missing follow-up date cannot be submitted, the direct patch route cannot create a commitment, all canonical side effects occur together, and a repeated submission does not create duplicate logs or plans.

### Fix: merge notes into contact documentation

- Remove the standalone `Notiz` composer as a separate way to record lead activity. New activity documentation should use the canonical `Kontakt dokumentieren` workflow.
- Keep `Notiz` as an optional text field inside `Kontakt dokumentieren` so a user can record the substance of the interaction while completing the same required follow-up flow.
- Require the established follow-up action/date before the contact documentation can be completed; do not allow the merged UI to recreate a note-only shortcut that bypasses the next step.
- Save the contact result, optional note, completed current action, and required follow-up through the existing canonical contact command/transaction so they either succeed together or leave the deal unchanged.
- Open this same contact workflow from the lead detail, table next-action cell, calendar/follow-up entry, `Ohne nächsten Schritt`, and any future dashboard launcher, passing the relevant deal and appointment/action context.
- Preserve existing historical note entries and continue displaying them in `Verlauf`; do not rewrite or delete old notes during this consolidation.
- Remove or deprecate the direct `POST /api/deals/:id/notes` creation route after all supported callers use the canonical contact workflow. Keep only any narrowly justified administrative/import path, protected by the same validation and audit rules.
- Distinguish contact documentation from internal system/status events: system-generated audit entries may still be written by their owning workflows, but users should not have multiple general-purpose activity writers.
- If a genuinely non-contact internal annotation is needed later, define it explicitly as a different governed operation instead of restoring an ambiguous free-form note shortcut.
- Add tests proving the optional note is stored with contact documentation, follow-up remains mandatory, failure rolls back note and plan together, old notes remain readable, and every launcher opens the same contact workflow.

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

## Investigate device preset `Rate € / Monat`

- Trace and document the meaning, ownership, and consumers of `device_presets.lease_monthly` before changing its label or behavior.
- Current finding: the device-preset value is loaded into the practice/amortization calculator as the preset monthly `Rate`, while the dedicated leasing calculator computes its monthly payment from financing inputs and does not appear to use this preset value directly.
- Determine whether the value represents an indicative customer leasing payment, a default financing assumption, a practice-cost example, or a manually maintained sales figure. Do not keep the ambiguous `Rate € / Monat` label without an explicit definition.
- Compare it with the global `settings.lease_rate` annual interest/rate assumption and the per-deal leasing fields (`leaseMonths`, `leaseResidual`, `leaseDown`, `leaseRate`) so similarly named values are not confused or allowed to drift silently.
- Identify every current and intended consumer: device settings, amortization calculator, offer preparation, leasing alternatives, customer-facing documents, exports, AI context, and any seeded defaults.
- Decide on one source-of-truth model:
  - derive a monthly payment from governed financing terms;
  - store an explicitly named indicative monthly payment per device; or
  - remove the preset field if the calculator should always derive it.
- If retained as an indicative value, rename it to a precise label such as `Beispielrate pro Monat` or `Monatliche Vergleichsrate`, show its assumptions nearby, and prevent it from being presented as a binding leasing offer.
- If derived, display the inputs and calculation date/version, and update all consumers through a shared calculation helper rather than copying formulas.
- Review the seeded default of 400 and existing saved values before migration. Preserve them until their business meaning has been confirmed; do not silently reinterpret historical numbers.
- Add validation for negative, zero, implausibly large, stale, or missing values according to the chosen meaning.
- Add tests proving which setting drives each calculator and offer output, and proving that similarly named interest, factor, and monthly-payment fields cannot be substituted accidentally.

## Custom device calculations with EK discount

- Add a `Individuelle Kalkulation` mode that starts from a governed device template instead of requiring every value to be entered from scratch.
- Let the user choose a device from the existing ordered device-presets dropdown. On selection, copy the preset's current default calculation values into a local calculation draft, including the governed device identity, EK netto, list price, and relevant standard assumptions.
- Keep the preset itself unchanged. Overrides belong only to the current calculation and must never write an adjusted EK back into `Geräte Voreinstellungen`.
- Add an explicit `EK-Rabatt` input to the calculation. Support a clearly labelled percentage and, if needed, an equivalent euro amount while maintaining one canonical stored representation and preventing conflicting simultaneous inputs.
- Show the calculation transparently: `Standard-EK netto`, `EK-Rabatt`, and `Effektiver EK netto`. Keep this internal purchase discount distinct from a customer-facing `VK-Rabatt` or reduced sale price.
- Recalculate margin, contribution, VK comparisons, totals, and any dependent practice/leasing figures from the effective EK through shared calculation helpers. VAT must not be applied to a net EK discount incorrectly.
- Validate the discount range, reject negative effective EK values, use the established currency-rounding rules, and flag unusually large discounts as a warning rather than silently accepting ambiguous input.
- Allow other calculation-specific overrides only as explicitly labelled draft fields. Always retain and display the original preset values so users can understand what differs from the template.
- Provide `Zurücksetzen auf Vorlage` to restore the chosen preset defaults without changing the preset or other saved calculations.
- Keep a custom calculation as an unsaved draft until the user explicitly applies or saves it. Cancelling must not alter the lead, device preset, offer positions, or historical offer versions.
- When applied to a lead or offer position, snapshot the preset identity, original standard EK, EK discount, effective EK, calculation inputs, and resulting customer-facing values. Later preset changes must not rewrite that snapshot.
- Respect pricing permissions: users may be allowed to run calculations while only authorized roles may persist overrides or include them in an offer request. Never expose internal EK values in customer-facing exports.
- Reuse this calculation from the existing calculator and offer workflow through one canonical component/command rather than creating separate formulas for standalone calculations and lead offers.
- Add tests for device selection, preset loading, percentage/euro conversion, rounding, reset, invalid and unusually large discounts, margin recalculation, cancellation, permission enforcement, snapshot persistence, and preset changes after saving.

## Gerätewagen presets and device compatibility

- Add `Gerätewagen` as a governed optional accessory for device presets rather than embedding an unstructured surcharge directly in each device.
- Create reusable Gerätewagen presets with at least an ID, name, description, stage/tier count where meaningful, purchase price, list price, active state, and sort order. Use the same VAT and pricing conventions as other governed price data.
- Model compatibility between device presets and Gerätewagen presets explicitly. A device may allow no cart, one compatible cart, or several compatible carts.
- Let each device define one optional default Gerätewagen. Selecting the device on a deal product should propose that cart automatically, but the user must be able to remove it or choose another compatible cart before offer completion.
- Do not interpret “default” as mandatory. If a cart is required for a particular device or commercial package, model that as a separate explicit requirement with validation and explanatory UI.
- Determine and document the initial compatibility rules with product owners before seeding data. Expected examples to verify include:
  - combined shockwave system → two-stage Gerätewagen;
  - single FSW system → single-stage Gerätewagen;
  - other devices → no cart, a different cart, or a selectable alternative depending on the actual product configuration.
- Do not hardcode compatibility from device-name string matching. Store explicit device-to-cart mappings that administrators can maintain in settings.
- Keep cart pricing in reusable presets so a price change is governed in one place. When a cart is added to an existing deal/offer, snapshot the relevant price into the deal item according to the same historical-pricing rules as devices and accessories.
- Decide whether the Gerätewagen appears as its own offer line, part of a device package, or both depending on configuration. Keep internal costing and customer-facing presentation deterministic and auditable.
- Extend the canonical product/device editor to show the proposed cart immediately after device selection, with a concise compatibility explanation and explicit remove/change actions.
- Reuse that same editor from lead detail, table product cells, offer preparation, and incomplete-configuration prompts; do not create a separate Gerätewagen workflow for each view.
- Ensure changing a device revalidates the selected cart. Preserve it when still compatible; otherwise ask the user to accept the new default, select another compatible cart, or continue without one when allowed.
- Include the selected cart in offer totals, margin calculations, leasing acquisition value, documents, exports, summaries, and AI context only through the established product/pricing model.
- Add settings UI for maintaining cart presets, prices, active state, compatible devices, default mappings, and any required-versus-optional rule.
- Plan migration for any existing Gerätewagen represented as free-text price items or accessories; avoid duplicate offer lines and preserve historical deal prices.
- Add tests for no default, optional default, required cart, multiple compatible choices, incompatible device changes, price snapshots, offer totals, leasing totals, removal, inactive presets, migration, and identical behavior from every product-editor launcher.

## Guard Mehrwertsteuer changes in settings

- Show the configured Mehrwertsteuer rate as a read-only value in settings instead of an always-editable inline field.
- Provide one explicit button labelled `Mehrwertsteuer ändern` that opens the canonical VAT edit dialog. Do not save or enable editing merely by focusing or clicking the displayed value.
- In the dialog, show the current rate, accept the new percentage, validate it, explain which future calculations use it, and require an explicit `Mehrwertsteuer speichern` confirmation.
- Keep `Abbrechen` non-destructive and return to the unchanged read-only setting.
- Do not retroactively rewrite historical deal-item, offer, invoice, or calculation snapshots when the global rate changes. Document exactly which new or recalculated values use the new rate.
- Warn before saving if changing the rate affects currently open unsaved calculators or draft offers, and refresh dependent current views through the normal shared settings result.
- Reuse the same guarded dialog from any future administration entry point; do not add alternate inline VAT mutations or direct client-side settings patches.
- Consider recording who changed the rate, old value, new value, and timestamp once user accounts/audit history are available.
- Add tests for read-only default presentation, explicit dialog opening, invalid rates, cancel behavior, confirmed save, dependent-view refresh, and preservation of historical values.

## Adjustable device preset order

- Make the order of devices under `Geräte Voreinstellungen` explicitly adjustable by the user instead of relying on creation order or an inaccessible sort value.
- Use the existing preset `sort` field as the single canonical order and persist reordering through one dedicated server command/route with validation and transactional updates.
- Provide drag-and-drop handles on desktop and touch devices, plus accessible `Nach oben` and `Nach unten` controls for keyboard and screen-reader users.
- Show a clear saved or failed state after reordering; on failure, restore the last confirmed order rather than leaving the UI and database inconsistent.
- Reuse this canonical order everywhere device presets are presented: lead capture, product/device editor, offer preparation, practice calculator, price assignment, settings mappings, Gerätewagen compatibility, and other dropdowns or lists.
- Keep currently selected devices stable when the order changes; reordering must not alter IDs, prices, compatibility, deal products, offers, or historical records.
- Define how inactive/archived device presets participate in ordering. Prefer a separate inactive section while preserving their stored position for restoration.
- Avoid firing one API request for every drag movement. Submit the final ordered list after drop or after an explicit move action, and reject missing, duplicate, unknown, or unauthorized IDs.
- Preserve the current scroll position and focus after a move, especially on mobile settings screens.
- Add tests for drag reorder, keyboard reorder, persistence after reload, invalid payload rollback, identical ordering across consumers, inactive presets, and no changes to device data beyond `sort`.

### Guard device preset editing

- Show `Geräte Voreinstellungen` in a read-only presentation by default. Values must not become editable merely by clicking a number, label, device card, or table cell.
- Provide one explicit button labelled `Geräte bearbeiten` that enters the canonical preset edit mode.
- Keep the current authorization behavior unchanged for now, but design this workflow for a future explicit permission such as `device_presets:write`; not every user may change these governed values.
- When permissions are introduced, show edit controls only to authorized users and enforce the same permission on every server mutation endpoint. Hiding the button in the UI alone is not sufficient protection.
- Unauthorized users must retain full read access to the preset values needed for normal CRM work, while direct or crafted update, reorder, add, archive, restore, and delete requests receive a consistent forbidden response without changing data.
- In edit mode, expose device names, governed prices/cost assumptions, Gerätewagen mappings, active state, and ordering controls according to their established permissions and validation.
- Use clear `Änderungen speichern` and `Abbrechen` actions. Cancellation must restore the last confirmed preset values and order without sending partial mutations.
- Prefer editing a local draft and saving a validated change set rather than issuing hidden API patches on blur for every individual field. If some operations must remain immediate, identify them clearly and provide equivalent rollback/confirmation behavior.
- Warn before leaving edit mode with unsaved changes and distinguish validation errors from network/save failures.
- Keep adding, archiving, restoring, deleting, and reordering devices inside the same guarded preset-management workflow; destructive actions still require their own specific confirmation.
- After save, return to read-only mode and refresh all consumers through the normal shared settings result without changing existing deal snapshots.
- On mobile, keep the read-only list compact and make the edit-mode actions reachable without filling every device card with permanent input controls.
- Add tests for read-only default state, explicit entry into edit mode, draft changes, cancellation, confirmed save, unsaved-change protection, reorder within edit mode, validation rollback, destructive confirmations, and—once permissions exist—authorized versus forbidden server mutations.

### Professional contact data model and form

- Redesign contact capture around a clear separation between organization/customer (`Praxis`, clinic, company) and contact person (`Ansprechpartner`) instead of using one ambiguous `Name` field for both.
- Structure the primary contact person into salutation, optional title, first name, last name, position/function, and preferred form of address while still allowing incomplete leads to be captured quickly.
- Structure the postal address into street, house number, address addition, postal code, city, and country. Use `PLZ` as its own validated field rather than storing `PLZ Ort` together in `Ort`.
- Keep a compact display formatter that presents structured names and addresses naturally throughout Kanban, table, search, calendar, exports, mail drafts, offers, and AI context without making every caller reconstruct them.
- Support organization name, department/location, website, central phone, and central email separately from a contact person's direct phone/mobile and email where the distinction is known.
- Start with one primary contact person in the UI, but design the schema so additional contacts can be added later without duplicating the organization or sales opportunity.
- Add explicit labels and suitable input attributes: `Anrede`, `Titel`, `Vorname`, `Nachname`, `Funktion`, `Praxis/Unternehmen`, `Straße`, `Hausnummer`, `Adresszusatz`, `PLZ`, `Ort`, `Land`, `Telefon`, `Mobil`, `E-Mail`, and `Website`.
- Use appropriate `autocomplete`, `inputMode`, and input types so browsers and mobile keyboards assist entry correctly; do not disable autofill globally.
- Normalize email, website, phone, mobile, country, and postal-code values for matching while preserving a user-friendly display form. Do not silently rewrite meaningful user formatting without review.
- Validate German postal codes as five digits when the country is Germany, while allowing appropriate international formats for other countries.
- Normalize websites to a safe clickable URL for display while preserving the entered domain; reject unsafe schemes such as `javascript:`.
- Make phone and website values actionable with `tel:` and safe external links in read-only contact views, but keep edit controls explicit and separate.
- Improve duplicate detection to consider normalized organization name, contact name, email, phone/mobile, street, and postal code without automatically merging records.
- Let business-card OCR and AI propose the same structured fields, including contact person versus organization and separate postal code/city. Require review before creation as today.
- Update pasted-lead parsing, search, exports, mail addressing, offer documents, calendar descriptions, customer lists, summaries, and backup/import formats to use the structured model consistently.
- Preserve the workflow-access principle: the lead detail, capture form, search/table shortcuts, and future customer module must open the same canonical contact editor with an optional focused field.
- Plan a non-destructive migration from existing `name`, `practice`, `street`, and `city` data. Preserve original values, propose splits where reliable, and require review for ambiguous names or combined `PLZ Ort` values.
- Maintain compatibility during migration through centralized read/format helpers rather than scattering fallbacks across views; remove compatibility fields only after migrated records and exports have been verified.
- Add tests for German and international addresses, titled names, organizations without a named contact, contacts without an organization, normalization, duplicate candidates, OCR proposals, safe website links, migration ambiguity, and display formatting.

### Select positions for an offer request

- In `Angebot erstellen`, place a checkbox to the left of every available product/device position and make inclusion in the current offer request explicit.
- Do not infer that every product the customer is interested in belongs in the same offer. Product interest remains attached to the lead independently of whether that position is selected for this request.
- Send only the checked positions to the back office and show the selected set clearly in the confirmation/preview. Unchecked positions must not appear as combined offer positions, notes, or hidden payload data.
- Require at least one selected position before the request can be submitted and show a concise validation message when none is selected.
- Treat `Art` as a governed fixed property of the position and define it in `Geräte Voreinstellungen`. It is displayed read-only in `Angebot erstellen` and cannot be changed for an individual offer request.
- Treat the position `Name` as governed preset data as well. Display it read-only and require changes to go through the permission-controlled device-preset editor rather than allowing an offer-specific rename.
- Add one editable line below each position for offer-specific comments or additions. Keep that text separate from `Art` and `Name`, label it clearly (for example `Zusatz/Bemerkung`), and include it only with that position in the back-office request.
- Keep configuration, quantity, accessories, Gerätewagen, pricing context, and the offer-specific addition associated with their respective position so selecting one position cannot accidentally pull in options from another.
- Allow a later offer request to select a different combination without removing products from the lead or rewriting an earlier request.
- Use the existing canonical offer-request workflow and endpoint; this is a selection step within that workflow, not a separate way to create or complete an offer.
- Add tests for one of multiple positions selected, multiple selected intentionally, none selected, read-only preset `Art` and `Name`, position-specific additions, correct back-office payload, preserved lead interest, and repeated requests with different selections.

### Versioned offer lifecycle and communicated prices

- Replace the single `offerSentAt` milestone as the sole source of truth with an immutable offer-version history. A lead may remain in `Angebot & Probestellung` for a long time and must still show exactly which offer versions were communicated.
- Make the lead detail's existing `Angebot`/`Angebot vorbereiten` panel the canonical home for the current offer status, latest version, preparation, update, and history. `Vorgang fortsetzen`, milestone indicators, and other shortcuts may open this same workflow but must not create separate send/update paths.
- Keep `Angebot beim Backoffice anfragen` distinct from `Angebot an Kunden versendet`. Creating a mail draft, downloading an `.eml`, or requesting the document from the back office must not by itself claim that the customer received it.
- After the first offer exists, expose `Angebot aktualisieren` in that canonical panel regardless of how long the lead remains in the phase. The controlled progression/closing flow may launch the same action when an update is the required next step.
- Starting `Angebot aktualisieren` creates a new draft version based on the latest version. It must not overwrite the previously sent version or its communicated prices.
- Snapshot every customer-relevant value per version: selected positions, fixed `Art` and `Name`, quantities, configuration, accessories, Gerätewagen, position additions, VK netto/brutto, VAT rate, totals, leasing alternatives/terms, discounts, and any other price-bearing line.
- For every offer version, compare the offered `VK brutto` with the snapshotted `Liste brutto` for each position. When they differ, show the price deviation explicitly in the offer preparation view, back-office request, confirmation preview, and saved version history.
- When the offered price is below list, label it as `Rabatt` and show both the euro amount and percentage, calculated from the same gross price basis. Do not confuse this customer-facing VK discount with the internal EK discount used for margin calculations.
- If the offered price is above list, show an `Aufpreis` or neutral `Abweichung` rather than displaying a negative discount. If no reliable list-price basis exists, label the discount as unavailable instead of inventing one.
- Show an overall offer discount only from eligible positions with comparable list and offer prices, using total list versus total offered value rather than averaging position percentages. Keep non-comparable positions visibly excluded from that total.
- Record each version with a sequential version number, creation time, author, status (`Entwurf`, `beim Backoffice angefragt`, `bereit`, `versendet`, or `ersetzt`), and—when sent—communication time, channel, recipient, and an optional attached/exported document reference.
- Provide an explicit `Versand dokumentieren`/`Als versendet markieren` confirmation only after the user has the final customer-facing offer. Show a read-only preview of the version and prices being confirmed before saving the event.
- Display the latest communicated offer prominently with date, version, total, and status. Below it, provide a compact history where every older version can be opened read-only and compared with the new draft.
- When updating, show a concise difference summary such as added/removed positions, changed VK, changed discount versus `Liste brutto`, changed leasing terms, or changed additions. Compare the new discount with the previous sent version so the user can verify both the new price and how the communicated concession changed.
- Preserve the existing stage and follow-up rules, but derive `Angebot versendet` from a confirmed sent version rather than a loose timestamp. Sending an updated version clears the revision requirement while retaining all earlier versions.
- Never replace historical offer snapshots when device presets, VAT, list prices, lead products, or current calculator values change later.
- Add migration handling for existing leads with `offerSentAt`: retain their known send date as a legacy offer event, label price details as unavailable when they cannot be reconstructed reliably, and never fabricate historical prices from current mutable rows.
- Add tests for request-versus-send separation, first send, per-position and total discounts, above-list pricing, unavailable list basis, updated discount comparisons, update from the latest version, immutable historical prices, version differences, long-lived phase history, permissions, failed confirmation rollback, preset/VAT changes, and legacy migration.

## Pipeline board and table actions

- Move `Ohne nächsten Schritt` below the active Kanban or table view and present it as a smaller, secondary exception list so it does not dominate the pipeline header.
- Keep the Kanban/table toggle as two views over the same pipeline data, filters, workflow rules, and mutations; changing views must not create a second implementation of deal progression.
- Make operational cells in the table actionable without turning the table into a separate editable CRM or adding new completion paths.
- Let the next-appointment cell open the existing appointment/next-action editor for that lead, focused on the relevant entry.
- Let the product cell open the existing lead product/device section in its current edit mode, focused on the relevant entry.
- Let the next-action cell open the existing follow-up or progression UI that owns that action, focused on the relevant entry.
- Let the stage cell invoke the existing controlled `Vorgang fortsetzen`/transition workflow and show only transitions already valid for the lead; never patch the stage directly from the table.
- Reuse the same client handlers, dialogs, API routes, validation, side effects, audit logs, confirmation requirements, and refresh behavior used from the lead detail view.
- Do not add table-only API endpoints, direct field mutations, alternative sale/loss/offer/trial flows, or shortcuts that bypass required workflow information.
- After an action completes or is cancelled, return to the same pipeline view and preserve the current open/closed selection, table sort, and scroll position where practical.
- Make actionable cells identifiable and keyboard accessible while keeping ordinary row selection available for opening the full lead detail.

## Mobile layout and controls

- Treat mobile as the same application and workflow with responsive presentation; do not create separate mobile-only business logic, API routes, or progression paths.
- Audit every primary screen at narrow phone widths, including login, pipeline Kanban/table, lead capture, card crop/OCR, lead detail, workflow dialogs, calendar, calculators, settings, and document actions.
- Give interactive controls reliable touch targets of at least 44 by 44 CSS pixels while keeping their visible labels and padding proportionate; avoid both tiny icon targets and unnecessarily tall full-width buttons.
- Establish a consistent mobile button hierarchy: one clearly visible primary action, compact secondary actions, and destructive/rare actions behind appropriate confirmation or overflow controls.
- Let action rows wrap cleanly with predictable gaps; prevent clipped labels, overlapping buttons, horizontal page overflow, and controls pushed off-screen.
- Use full-width buttons only when they materially improve the primary mobile action; keep short related controls, such as rotate/crop or previous/next, in compact responsive groups.
- Keep important save/continue actions reachable when forms or dialogs are long, using a restrained sticky action area where appropriate and respecting iOS/Android safe-area insets.
- Make dialogs fit the viewport with internal scrolling, visible headings and actions, sensible margins, and no content hidden behind browser chrome or the on-screen keyboard.
- Ensure inputs use mobile-appropriate types and keyboard hints where applicable, including telephone, email, dates, numeric values, and search.
- Keep form labels, validation messages, loading states, and AI/OCR review warnings close to the controls they describe and readable without zooming.
- Adapt the Kanban view for horizontal touch scrolling with stable column widths and no accidental card drag while the user intends to scroll.
- Keep the table semantically intact, allow deliberate horizontal scrolling, freeze only the most useful identifiers where practical, and ensure actionable cells remain large enough to tap.
- Make `Ohne nächsten Schritt` a compact section below the active pipeline view on mobile as well as desktop.
- Make crop handles and the crop rectangle easy to manipulate by touch without obscuring the selected image; keep rotate, reset, cancel, and confirm controls visible and clearly separated.
- Respect `env(safe-area-inset-*)`, visible focus styles, reduced-motion preferences, text scaling, and landscape orientation.
- Test representative widths and physical-device behavior rather than relying only on desktop browser emulation; include at least one iPhone-sized viewport and one common Android-sized viewport.

### Button and action labels

- Audit all visible button, menu, dialog, table-action, empty-state, retry, and destructive-action labels for short, descriptive German wording.
- Prefer a clear verb plus object or outcome, generally two or three words: `Lead anlegen`, `Kontakt speichern`, `Termin planen`, `Angebot senden`, `Karte lesen`, `Verkauf abschließen`, `Absage erfassen`.
- Name buttons after the immediate action they perform, not the section they belong to, implementation terminology, or a vague continuation such as `OK`, `Weiter`, `Ausführen`, or `Bearbeiten` without context.
- Use the same label for the same canonical workflow at every launch point. Compact views may shorten surrounding helper text or use an icon, but must not rename the underlying action inconsistently.
- Distinguish navigation and dismissal consistently: use `Zurück` to return to the previous step, `Abbrechen` to discard an unfinished operation, and `Schließen` to dismiss a completed or read-only view without implying data loss.
- Distinguish creation and saving consistently: use `Anlegen` for a new record, `Speichern` for edits, and a domain-specific verb such as `Dokumentieren`, `Planen`, `Senden`, `Abschließen`, or `Wiederherstellen` when that better describes the business result.
- Keep confirmation labels specific to the consequence: for example `Lead trotzdem anlegen`, `Notiz löschen`, `Aus Pipeline entfernen`, or `Änderungen verwerfen` instead of a generic `Ja`.
- Keep retry labels scoped to the failed stage where useful: `OCR erneut versuchen`, `KI erneut versuchen`, `Upload wiederholen`; use generic `Erneut versuchen` only when the surrounding status makes the target unambiguous.
- Avoid encoding status and action in one long button. Put explanatory state in nearby text or a badge, and keep the button focused on the available action.
- Avoid punctuation, trailing ellipses, abbreviations, English terms, and inconsistent capitalization in action labels unless the product/domain term requires them.
- For icon-only controls, provide an unambiguous German `aria-label` and tooltip; do not use icon-only presentation for unfamiliar, destructive, or workflow-changing actions.
- Check labels at mobile widths and with increased text size. Shortness must not come at the cost of ambiguity, and labels must not be truncated without an accessible full name.
- Create a small shared action-label map for canonical workflows where it prevents drift, but do not centralize one-off prose merely for abstraction's sake.
- Add UI tests for the main canonical labels and semantic cancel/close behavior so alternate launchers cannot silently introduce different terminology.

### Lead capture action order

- Reorder the `Lead erfassen` modal actions to follow the user's task sequence instead of mixing input methods, submission, and dismissal.
- Present card input choices together first: `Foto aufnehmen` followed by `Aus Mediathek wählen`; both must launch the same crop/OCR/AI/review workflow.
- Keep `Felder aus dem Text füllen` next to the pasted-text input as a contextual secondary action rather than placing it among final form actions.
- Place the final actions at the end of the form with `Als Neu anlegen` as the single primary action and `Schließen` as a secondary action; when duplicate confirmation is active, keep `Trotzdem anlegen` in the same primary position.
- On mobile, let source buttons and final actions wrap or stack in the same logical order, with adequate touch targets and no change to keyboard/tab order.
- Keep processing, retry, crop confirmation, and discard controls inside their respective status/crop areas rather than adding them to the modal's general action row.
- Offer the camera and library as separate launchers: the camera input uses `capture="environment"`, the library input omits `capture`, and both pass the selected original file into the same canonical `onCard` path.
- Continue reading EXIF from the original selected file. Explain that library photos may contain GPS metadata but do not guarantee it; absence of GPS must leave `Erfasst in` editable and must not block capture.
- Add UI tests for the visual/DOM order, keyboard order, camera/library input attributes, shared handler, duplicate-submit label, and responsive action grouping.

### Simplify mobile photo and crop flow

- Replace the current crowded crop section inside `Lead erfassen` with one focused mobile capture step: take/select photo, adjust if necessary, then continue to recognition and review.
- On phones, present cropping as a full-screen or near-full-screen workspace instead of nesting a small crop area inside the long lead form.
- Start with a generous crop around most of the image and make the adjustment optional; a user who framed the card well should be able to confirm immediately.
- Keep the primary path visually obvious: `Foto neu aufnehmen` or `Zurück`, then one primary `Karte lesen` action. Move `Zurücksetzen` and less common rotation choices into compact secondary controls without hiding essential recovery actions.
- Use large, high-contrast crop handles and allow dragging the crop area directly. Keep handles away from browser edges and respect safe-area insets.
- Fit the image into the available viewport without requiring page scrolling while cropping; prevent crop gestures from accidentally scrolling the underlying modal.
- Preserve natural image orientation automatically where possible. Keep manual 90-degree rotation available, but do not make rotation a required step or present multiple competing confirmation buttons.
- Show a concise instruction such as `Karte einrahmen und Karte lesen wählen`; avoid exposing implementation phases or technical image terminology before processing begins.
- After confirmation, leave the crop workspace immediately, show the cropped preview and processing status in the review form, and never make the user confirm the same image twice.
- On crop/export failure, keep the photo and crop selection in place with a single `Erneut versuchen` action; do not force another trip through the camera or library chooser.
- When the camera launcher is used, provide `Foto neu aufnehmen`; when the library launcher is used, provide `Anderes Foto wählen`, while both still feed the same canonical crop and recognition workflow.
- Do not add automatic edge detection in this cleanup unless it is demonstrably reliable. Manual cropping should remain predictable; automatic card detection can be evaluated as a later enhancement.
- Test the complete flow on a physical iPhone and Android-sized device for portrait and landscape photos, including rotate, retake, retry, cancel, keyboard focus, safe areas, and accidental background scrolling.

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

- Use the validated MiniCRM workflows and backlog as requirement input for a new greenfield modular application for the roughly 20-person company. Do not treat the playground's code, schema, API, or interface as the production foundation; design the new platform around one login, shared data ownership, a coherent design system, and an audit history with clear module boundaries.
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
