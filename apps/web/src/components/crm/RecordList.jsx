import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Bookmark, Columns3, Download, Search, Share2, Trash2 } from 'lucide-react';
import { useCrm } from '@/components/crm/CrmContext';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { IMPORT_COLUMNS, downloadCsv } from '@/lib/crm/csv';
import { exportRows, nextSort, sortRows, viewConfig } from '@/lib/crm/views';

const SaveViewDialog = ({ open, onOpenChange, onSave, canShare }) => {
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  useEffect(() => {
    if (open) {
      setName('');
      setShared(false);
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Enregistrer la vue</DialogTitle></DialogHeader>
        <Input aria-label="Nom de la vue" placeholder="Nom de la vue" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        {canShare && (
          <div className="flex items-center gap-2">
            <Checkbox id="view-shared" checked={shared} onCheckedChange={(v) => setShared(!!v)} />
            <Label htmlFor="view-shared" className="text-sm font-normal">Partager avec l&apos;équipe</Label>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!name.trim()} onClick={() => onSave(name.trim(), shared)}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Liste filtrable : recherche, colonnes au choix, tri, vues enregistrées,
 * export CSV des lignes et colonnes affichées (CA-REC-1/3/4/5).
 * columns: [{ key, label, value(row) → texte, render?(row) }]
 */
const RecordList = ({ object, columns, defaultColumns, rows, loading, filters, onFiltersChange, filterControls, rowHref, exportName, emptyText }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [visible, setVisible] = useState(defaultColumns);
  const [sort, setSort] = useState(null);
  const [views, setViews] = useState([]);
  const [activeView, setActiveView] = useState(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [q, setQ] = useState(filters.q || '');

  useEffect(() => setQ(filters.q || ''), [filters.q]);
  useEffect(() => {
    const timer = setTimeout(() => q !== (filters.q || '') && onFiltersChange({ ...filters, q }), 250);
    return () => clearTimeout(timer);
  }, [q, filters, onFiltersChange]);

  const loadViews = () => crm.records.listViews(object).then(setViews).catch(() => setViews([]));
  useEffect(() => {
    loadViews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object, crm.records]);

  const shownColumns = columns.filter((c) => visible.includes(c.key));
  const byKey = useMemo(() => Object.fromEntries(columns.map((c) => [c.key, c])), [columns]);
  const sorted = sortRows(rows, sort, (row, key) => byKey[key]?.value(row));

  const applyView = (view) => {
    const cfg = viewConfig(view.config || {}, columns.map((c) => c.key));
    setActiveView(view.id);
    setVisible(cfg.columns.length ? cfg.columns : defaultColumns);
    setSort(cfg.sort);
    onFiltersChange(cfg.filters);
  };

  const saveView = async (name, shared) => {
    try {
      const config = viewConfig({ filters, columns: visible, sort }, columns.map((c) => c.key));
      const view = await crm.records.saveView({ object, name, config, shared: crm.isAdmin && shared });
      setSaveOpen(false);
      setActiveView(view.id);
      toast({ title: 'Vue enregistrée', description: name });
      loadViews();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Vue non enregistrée', description: error.message });
    }
  };

  const removeView = async (view) => {
    try {
      await crm.records.deleteView(view.id);
      if (activeView === view.id) setActiveView(null);
      loadViews();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Suppression refusée', description: error.message });
    }
  };

  const exportCsv = () => {
    const out = exportRows(sorted, shownColumns, (row, key) => byKey[key].value(row), IMPORT_COLUMNS);
    downloadCsv(`${exportName}-${new Date().toISOString().slice(0, 10)}.csv`, out);
  };

  const current = views.find((v) => v.id === activeView);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Rechercher dans la liste" className="pl-9" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {filterControls}
        <div className="ml-auto flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm"><Bookmark className="mr-1.5 h-4 w-4" />{current ? current.name : 'Vues'}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Vues enregistrées</DropdownMenuLabel>
              {views.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Aucune vue.</p>}
              {views.map((view) => (
                <DropdownMenuItem key={view.id} onSelect={() => applyView(view)} className="flex items-center gap-2">
                  <span className="truncate">{view.name}</span>
                  {view.shared && <Share2 className="h-3.5 w-3.5 text-muted-foreground" aria-label="Partagée" />}
                  {(view.owner_id === crm.userId || crm.isAdmin) && (
                    <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" aria-label={`Supprimer la vue ${view.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        removeView(view);
                      }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSaveOpen(true)}>Enregistrer la vue actuelle…</DropdownMenuItem>
              {current && (
                <DropdownMenuItem onSelect={() => {
                  setActiveView(null);
                  setVisible(defaultColumns);
                  setSort(null);
                  onFiltersChange({});
                }}>Réinitialiser</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm"><Columns3 className="mr-1.5 h-4 w-4" />Colonnes</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {columns.map((c) => (
                <DropdownMenuCheckboxItem key={c.key} checked={visible.includes(c.key)} onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(on) => setVisible((v) => (on ? columns.map((x) => x.key).filter((k) => k === c.key || v.includes(k)) : v.filter((k) => k !== c.key)))}>
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!sorted.length}><Download className="mr-1.5 h-4 w-4" />Exporter CSV</Button>
        </div>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {shownColumns.map((c) => (
                <TableHead key={c.key}>
                  <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => setSort((s) => nextSort(s, c.key))}>
                    {c.label}
                    {sort?.key === c.key && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && <TableRow><TableCell colSpan={shownColumns.length} className="text-muted-foreground">Chargement…</TableCell></TableRow>}
            {!loading && sorted.length === 0 && (
              <TableRow><TableCell colSpan={shownColumns.length} className="text-muted-foreground">{emptyText}</TableCell></TableRow>
            )}
            {!loading && sorted.map((row) => (
              <TableRow key={row.id} className={`cursor-pointer ${row.archived_at ? 'opacity-60' : ''}`} onClick={() => navigate(rowHref(row))}>
                {shownColumns.map((c) => <TableCell key={c.key}>{c.render ? c.render(row) : c.value(row)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">{sorted.length} ligne{sorted.length > 1 ? 's' : ''}{sorted.length >= 500 ? ' (500 premières, affinez la recherche)' : ''}</p>
      <SaveViewDialog open={saveOpen} onOpenChange={setSaveOpen} onSave={saveView} canShare={crm.isAdmin} />
    </div>
  );
};

export default RecordList;
