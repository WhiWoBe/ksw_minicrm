# Backlog

## Pipeline integrity

- Define valid stage transitions in one shared rule set.
- Enforce transition rules in the API and reflect them in the UI.
- Prevent leads from skipping required stages or reaching closing/sale while still unqualified.
- Add tests for valid, invalid, forward, backward, sale, loss, and reopened-loss transitions.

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
