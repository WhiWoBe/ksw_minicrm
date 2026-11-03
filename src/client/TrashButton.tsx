import { useState } from "react";

export function TrashButton({ onClick, label = "Löschen", ask = true }: { onClick: () => void; label?: string; ask?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="trash danger"
        aria-label={label}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          if (!ask) onClick();
          else setOpen(true);
        }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path fill="currentColor" d="M9 3h6a1 1 0 0 1 1 1v1h4v2H4V5h4V4a1 1 0 0 1 1-1zm-3 6h12l-1 12a1 1 0 0 1-1 .9H8a1 1 0 0 1-1-.9L6 9zm4 2v8h2v-8h-2zm4 0v8h2v-8h-2z" />
        </svg>
      </button>
      {open && (
        <div className="modal-back" onMouseDown={() => setOpen(false)}>
          <form
            className="modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              setOpen(false);
              onClick();
            }}
          >
            <h2>{label}</h2>
            <p>Das wird entfernt.</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setOpen(false)}>Abbrechen</button>
              <button type="submit" className="primary">{label}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
