import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

/**
 * Choix d'une fiche par recherche (liaison contact ↔ entreprise, fusion).
 * `search(q)` renvoie des lignes ; `describe(row)` → { title, subtitle }.
 */
const PickRecordDialog = ({ open, onOpenChange, title, description, search, describe, excludeIds = [], withRole = false, confirmLabel = 'Valider', onPick, children }) => {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [role, setRole] = useState('');

  useEffect(() => {
    if (!open) {
      setQ('');
      setSelected(null);
      setRole('');
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      search(q).then((r) => !cancelled && setRows((r || []).filter((x) => !excludeIds.includes(x.id)).slice(0, 20))).catch(() => {});
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, q, search, excludeIds]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <Input aria-label="Rechercher" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {rows.map((row) => {
            const d = describe(row);
            return (
              <li key={row.id}>
                <button type="button" onClick={() => setSelected(row)}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm ${selected?.id === row.id ? 'border-primary bg-primary/5' : 'hover:bg-accent'}`}>
                  <span className="font-medium">{d.title}</span>
                  {d.subtitle && <span className="block text-xs text-muted-foreground">{d.subtitle}</span>}
                </button>
              </li>
            );
          })}
          {rows.length === 0 && <li className="text-sm text-muted-foreground">Aucun résultat.</li>}
        </ul>
        {withRole && <Input aria-label="Rôle" placeholder="Rôle (ex. gestionnaire, gérant)" value={role} onChange={(e) => setRole(e.target.value)} />}
        {selected && children?.(selected)}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!selected} onClick={() => onPick(selected, role.trim())}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PickRecordDialog;
