import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus, Trash2, X } from "lucide-react";
import { SavedContact } from "../lib/contacts";
import { formatPhone, normalizePhone } from "../lib/phone";

interface Props {
  value: string; // phone number, "" when none
  contacts: SavedContact[];
  onChange: (phone: string) => void;
  onAdd: (name: string, phone: string) => Promise<void>;
  role: string; // field's AlertContacts key; list shows contacts of this role (or role-less ones)
  onDelete: (contact: SavedContact) => Promise<void>;
  hasError?: boolean;
}

export const ContactSelect: React.FC<Props> = ({ value, contacts: all, role, onChange, onAdd, onDelete, hasError }) => {
  const contacts = all.filter((c) => !c.role || c.role === role);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const selected = all.find((c) => c.phone === value);
  const label = value ? (selected ? `${selected.name} · ${formatPhone(value)}` : formatPhone(value)) : "Select contact";

  const submit = async () => {
    const normalized = normalizePhone(phone);
    if (!name.trim()) return setErr("Enter a name.");
    if (!normalized) return setErr("Not a valid Indian mobile number.");
    setBusy(true);
    setErr(null);
    try {
      await onAdd(name.trim(), normalized);
      onChange(normalized);
      setName("");
      setPhone("");
      setAdding(false);
      setOpen(false);
    } catch (e: any) {
      setErr(e?.message || "Could not save contact.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`input-field text-xs w-full flex items-center justify-between text-left ${
          hasError ? "border-danger" : ""
        } ${value ? "" : "text-sub"}`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="w-4 h-4 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full bg-white border-2 border-ink rounded-lg shadow-[3px_3px_0px_#111827] max-h-72 overflow-y-auto">
          {value && (
            <button
              type="button"
              onClick={() => { onChange(""); setOpen(false); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs text-sub hover:bg-off cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> None
            </button>
          )}
          {contacts.map((c) => (
            <div key={c.id} className="flex items-center hover:bg-off">
              <button
                type="button"
                onClick={() => { onChange(c.phone); setOpen(false); }}
                className="flex-1 text-left px-3 py-2 text-xs cursor-pointer min-w-0"
              >
                <span className="font-bold text-ink block truncate">{c.name}</span>
                <span className="text-sub">{formatPhone(c.phone)}</span>
              </button>
              <button
                type="button"
                title="Delete contact"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm(`Delete ${c.name} from saved contacts?`)) return;
                  setBusy(true);
                  try { await onDelete(c); } finally { setBusy(false); }
                }}
                className="p-2 text-sub hover:text-danger cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {contacts.length === 0 && !adding && <p className="px-3 py-2 text-xs text-sub">No saved contacts yet.</p>}

          <div className="border-t-1.5 border-line p-2">
            {adding ? (
              <div className="space-y-2">
                <input className="input-field text-xs" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
                <input className="input-field text-xs" type="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
                {err && <p className="text-[11px] text-danger font-medium">{err}</p>}
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={submit} className="btn-primary text-xs py-1.5 px-3">Save</button>
                  <button type="button" onClick={() => { setAdding(false); setErr(null); }} className="btn-secondary text-xs py-1.5 px-3">Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="w-full flex items-center gap-1.5 text-xs font-bold text-ink hover:underline cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add contact
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ContactSelect;
