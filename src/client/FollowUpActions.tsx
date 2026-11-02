import { useEffect, useRef, useState } from "react";
import { deDateTime, type DealPlan } from "./api";
import { NEXT_ACTION_LABEL } from "../shared/stages";

function planLabel(item: DealPlan) {
  const name = item.uid.endsWith(":probe") || item.uid.endsWith(":probe-end") || item.uid.endsWith(":pickup")
    ? item.summary
    : (NEXT_ACTION_LABEL[item.action as keyof typeof NEXT_ACTION_LABEL] ?? item.summary);
  return `${name} · ${deDateTime(item.dtstart)}`;
}

function confirmedPlans(plans: DealPlan[]) {
  return plans
    .filter((item) => item.status === "CONFIRMED")
    .sort((left, right) => left.dtstart.localeCompare(right.dtstart) || left.uid.localeCompare(right.uid));
}

export function FollowUpActions({
  plans,
  onDocument,
  onEdit,
  onAdd,
  onRemove,
}: {
  plans: DealPlan[];
  onDocument: (item: DealPlan) => void;
  onEdit: (item: DealPlan) => void;
  onAdd: () => void;
  onRemove: (item: DealPlan) => void;
}) {
  const confirmed = confirmedPlans(plans);
  const current = confirmed[0];
  const rest = confirmed.slice(1);
  const [showRest, setShowRest] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    function close(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpenMenu(null);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [openMenu]);

  if (!current) return null;

  return (
    <div className="follow-ups" ref={box}>
      <FollowUpRow
        item={current}
        menuOpen={openMenu === current.uid}
        onToggleMenu={() => setOpenMenu((value) => value === current.uid ? null : current.uid)}
        onDocument={onDocument}
        onEdit={onEdit}
        onAdd={onAdd}
        onRemove={onRemove}
        onCloseMenu={() => setOpenMenu(null)}
      />
      {rest.length > 0 && (
        <button
          type="button"
          className="ghost follow-count"
          aria-expanded={showRest}
          onClick={() => {
            setShowRest((value) => !value);
            setOpenMenu(null);
          }}
        >
          {rest.length === 1 ? "1 weitere" : `${rest.length} weitere`}
        </button>
      )}
      {showRest && rest.map((item) => (
        <FollowUpRow
          key={item.uid}
          item={item}
          menuOpen={openMenu === item.uid}
          onToggleMenu={() => setOpenMenu((value) => value === item.uid ? null : item.uid)}
          onDocument={onDocument}
          onEdit={onEdit}
          onAdd={onAdd}
          onRemove={onRemove}
          onCloseMenu={() => setOpenMenu(null)}
        />
      ))}
    </div>
  );
}

function FollowUpRow({
  item,
  menuOpen,
  onToggleMenu,
  onDocument,
  onEdit,
  onAdd,
  onRemove,
  onCloseMenu,
}: {
  item: DealPlan;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onDocument: (item: DealPlan) => void;
  onEdit: (item: DealPlan) => void;
  onAdd: () => void;
  onRemove: (item: DealPlan) => void;
  onCloseMenu: () => void;
}) {
  return (
    <div className="follow-up">
      <button type="button" className="follow-hit" onClick={() => onDocument(item)}>{planLabel(item)}</button>
      <button type="button" className="icon-btn" aria-label="Kontakt dokumentieren" onClick={() => onDocument(item)}>✓</button>
      <div className="menu">
        <button type="button" className="ghost" aria-expanded={menuOpen} aria-haspopup="menu" onClick={onToggleMenu}>
          Weitere Aktionen
        </button>
        {menuOpen && (
          <div className="menu-pop follow-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { onCloseMenu(); onEdit(item); }}>Bearbeiten</button>
            <button type="button" role="menuitem" onClick={() => { onCloseMenu(); onEdit(item); }}>Verschieben</button>
            <button type="button" role="menuitem" onClick={() => { onCloseMenu(); onRemove(item); }}>Entfernen</button>
            <button type="button" role="menuitem" onClick={() => { onCloseMenu(); onAdd(); }}>Weitere Aktion</button>
          </div>
        )}
      </div>
    </div>
  );
}
