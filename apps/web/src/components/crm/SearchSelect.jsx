import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** Champ de choix par recherche (contact, entreprise). `search(q)` → lignes ; `labelOf(row)` → texte. */
const SearchSelect = ({ id, value, selectedLabel, search, labelOf, onChange, placeholder = 'Rechercher…', invalid }) => {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => search(q).then((r) => !cancelled && setRows((r || []).slice(0, 12))).catch(() => {}), 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, open, search]);

  useEffect(() => {
    const close = (event) => box.current && !box.current.contains(event.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (value && !open) {
    return (
      <div className="flex h-10 items-center justify-between rounded-md border px-3 text-sm">
        <span className="truncate">{selectedLabel}</span>
        <button type="button" aria-label="Changer" className="text-muted-foreground hover:text-foreground"
          onClick={() => {
            onChange(null);
            setOpen(true);
          }}>
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  return (
    <div ref={box} className="relative">
      <Input id={id} value={q} placeholder={placeholder} aria-invalid={invalid || undefined} className={invalid ? 'border-destructive' : ''}
        onFocus={() => setOpen(true)} onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }} />
      {open && (
        <ul className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md">
          {rows.length === 0 && <li className="px-3 py-2 text-muted-foreground">Aucun résultat</li>}
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" className="w-full rounded px-3 py-2 text-left hover:bg-accent"
                onClick={() => {
                  onChange(row);
                  setOpen(false);
                  setQ('');
                }}>
                {labelOf(row)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SearchSelect;
