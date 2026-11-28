import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Eye, History, Plus } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import MessageTemplatesTab from '@/components/crm/MessageTemplatesTab';
import QuoteDocument from '@/components/crm/QuoteDocument';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { dateTime } from '@/lib/crm/format';
import { crmErrorMessage } from '@/lib/crm/pipeline';
import {
  BLOCKS, LANGS, SAMPLE_CONTEXT, UNIT_LABEL, VARIABLES, blockDef, lineFromProduct, moveBlock, renderQuote, templateErrors, translationStatus,
} from '@/lib/crm/quotes';
import { addDays, todayIso } from '@/lib/crm/tasks';

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Éditeur des éléments d'un bloc : textes FR/NL/EN et drapeau « À confirmer » par élément. */
const BlockItems = ({ block, readOnly, onChange }) => (
  <div className="space-y-3 border-t bg-muted/30 p-3">
    {(block.items || []).length === 0 && <p className="text-xs text-muted-foreground">{block.key === 'internal_note' ? 'Contenu saisi sur chaque devis ; jamais imprimé.' : 'Bloc sans texte propre (contenu calculé depuis le devis).'}</p>}
    {(block.items || []).map((item, ii) => {
      const setItem = (patch) => onChange({ ...block, items: block.items.map((x, j) => (j === ii ? { ...x, ...patch } : x)) });
      return (
        <div key={item.key} className="space-y-1.5 rounded border bg-background p-2" data-item={item.key}>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold">{item.label || item.key}</span>
            {item.condition === 'clean_roof' && <Badge variant="outline">imprimé si la case « toit propre » est cochée</Badge>}
            {item.condition === 'tolerance' && <Badge variant="outline">imprimé si la tolérance % est saisie</Badge>}
            {['deposit_yes', 'deposit_no'].includes(item.condition) && <Badge variant="outline">selon le paramètre « acompte »</Badge>}
            <label className="ml-auto flex items-center gap-1"><Checkbox disabled={readOnly} checked={!!item.to_confirm} onCheckedChange={(v) => setItem({ to_confirm: !!v })} aria-label={`À confirmer : ${item.label}`} />À confirmer</label>
            {item.to_confirm && (
              <label className="flex items-center gap-1"><Checkbox disabled={readOnly} checked={!!item.hide_unconfirmed} onCheckedChange={(v) => setItem({ hide_unconfirmed: !!v })} />non imprimé tant que non confirmé</label>
            )}
          </div>
          {item.title && (
            <div className="grid gap-1 md:grid-cols-3">
              {LANGS.map((l) => <Input key={l} aria-label={`${item.label} question ${l}`} disabled={readOnly} value={item.title[l] || ''} placeholder={`Question ${l.toUpperCase()}`} onChange={(e) => setItem({ title: { ...item.title, [l]: e.target.value } })} />)}
            </div>
          )}
          <div className="grid gap-1 md:grid-cols-3">
            {LANGS.map((l) => (
              <Textarea key={l} rows={2} aria-label={`${item.label} ${l.toUpperCase()}`} disabled={readOnly} value={item.text?.[l] || ''} placeholder={l.toUpperCase()}
                className={!String(item.text?.[l] || '').trim() ? 'border-amber-400' : ''} onChange={(e) => setItem({ text: { ...item.text, [l]: e.target.value } })} />
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

const TemplateEditor = ({ template, products, readOnly, onSaved, onDuplicate }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [draft, setDraft] = useState(clone(template));
  const [open, setOpen] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [versions, setVersions] = useState([]);
  const [lang, setLang] = useState('fr');
  useEffect(() => {
    setDraft(clone(template));
    setOpen(null);
  }, [template]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(template);
  const errors = templateErrors(draft);

  const save = async () => {
    if (errors.length) {
      toast({ variant: 'destructive', title: 'Modèle non enregistré', description: errors.join(' · ') });
      return;
    }
    try {
      await crm.records.updateQuoteTemplate(template.id, { name: draft.name, variant: draft.variant, active: draft.active, blocks: draft.blocks });
      toast({ title: 'Modèle enregistré', description: 'Nouvelle version ; les devis déjà envoyés ne changent pas.' });
      onSaved(template.id);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: crmErrorMessage(error) });
    }
  };
  const openHistory = async () => {
    setVersions(await crm.records.templateVersions(template.id));
    setDialog('history');
  };
  const restore = async (v) => {
    try {
      await crm.records.updateQuoteTemplate(template.id, { blocks: v.blocks });
      toast({ title: `Version ${v.version} restaurée`, description: 'Elle devient la version courante (la précédente est archivée).' });
      setDialog(null);
      onSaved(template.id);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Restauration refusée', description: crmErrorMessage(error) });
    }
  };

  // Aperçu sur données fictives (CA-MOD-1).
  const sample = useMemo(() => {
    const prods = products.filter((p) => ['SC', 'SPRE', 'GUT'].includes(p.code));
    const lines = prods.map((p) => ({ ...lineFromProduct(p, { surface: SAMPLE_CONTEXT.deal.surface_m2 }), unit_price: p.price_ht ?? 1 }));
    const quote = {
      number: 'D-0000-0000', title: 'Exemple fictif', language: lang, vat_rate: 6, variant: draft.variant, validity_date: addDays(todayIso(), 90), validity_reason: '',
      clean_roof_guarantee: true, formulas: [{ name: 'Formule 1', lines: lines.slice(0, 2) }, { name: 'Formule 2', recommended: true, lines }],
    };
    return renderQuote({ quote, template: draft, settings: crm.settings, ...SAMPLE_CONTEXT, lang });
  }, [products, draft, crm.settings, lang]);

  const setBlock = (index, block) => setDraft((d) => ({ ...d, blocks: d.blocks.map((b, i) => (i === index ? block : b)) }));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 pb-2">
        <CardTitle className="text-base">{template.name} · v{template.version}</CardTitle>
        {readOnly && <Badge variant="outline">lecture seule (rôle commercial)</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openHistory}><History className="mr-1 h-4 w-4" />Historique des versions</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('preview')}><Eye className="mr-1 h-4 w-4" />Aperçu (données fictives)</Button>
          {!readOnly && <Button size="sm" variant="outline" onClick={() => onDuplicate(draft)}><Copy className="mr-1 h-4 w-4" />Dupliquer</Button>}
          {!readOnly && <Button size="sm" disabled={!dirty} onClick={save}>Enregistrer (v{template.version + 1})</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <TextField id="tpl-name" label="Nom" disabled={readOnly} value={draft.name} onChange={(v) => setDraft((d) => ({ ...d, name: v }))} />
          <FormField id="tpl-variant" label="Variante">
            <ListSelect id="tpl-variant" value={draft.variant} onChange={readOnly ? () => {} : (v) => setDraft((d) => ({ ...d, variant: v }))}
              options={[{ value: 'standard', label: 'Standard particulier' }, { value: 'syndic', label: 'Syndic / copropriété' }]} />
          </FormField>
          <div className="flex items-end gap-2 pb-2">
            <Checkbox id="tpl-active" disabled={readOnly} checked={!!draft.active} onCheckedChange={(v) => setDraft((d) => ({ ...d, active: !!v }))} />
            <Label htmlFor="tpl-active">Proposé dans l’éditeur de devis</Label>
          </div>
        </div>
        <div className="space-y-1.5">
          {draft.blocks.map((b, i) => {
            const def = blockDef(b.key);
            const tr = translationStatus(b);
            const pending = (b.items || []).filter((x) => x.to_confirm).length;
            return (
              <div key={b.key} className="rounded border border-dashed" data-block-row={b.key}>
                <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
                  <button type="button" className="flex flex-1 items-center gap-2 text-left" onClick={() => setOpen(open === b.key ? null : b.key)} aria-expanded={open === b.key}>
                    {open === b.key ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    <span className="w-6 font-semibold">{def?.num}</span>
                    <span>{def?.label || b.key}</span>
                  </button>
                  {b.key === 'guarantee' && <Badge variant="secondary">garantie 24 mois</Badge>}
                  {b.key === 'internal_note' && <Badge variant="outline">hors PDF</Badge>}
                  {b.key === 'faq' && <Badge variant="outline">variante syndic</Badge>}
                  {pending > 0 && <Badge variant="destructive">{pending} à confirmer</Badge>}
                  <span className="text-xs text-muted-foreground">{LANGS.map((l) => `${l.toUpperCase()}${tr[l] ? '✓' : '✗'}`).join(' ')}</span>
                  {!readOnly && (
                    <>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Monter le bloc ${def?.num}`} disabled={i === 0} onClick={() => setDraft((d) => ({ ...d, blocks: moveBlock(d.blocks, i, -1) }))}><ArrowUp className="h-3 w-3" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Descendre le bloc ${def?.num}`} disabled={i === draft.blocks.length - 1} onClick={() => setDraft((d) => ({ ...d, blocks: moveBlock(d.blocks, i, 1) }))}><ArrowDown className="h-3 w-3" /></Button>
                    </>
                  )}
                  <Checkbox aria-label={`Bloc ${def?.num} actif`} disabled={readOnly} checked={!!b.active} onCheckedChange={(v) => setBlock(i, { ...b, active: !!v })} />
                </div>
                {open === b.key && <BlockItems block={b} readOnly={readOnly} onChange={(nb) => setBlock(i, nb)} />}
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">Les ex-blocs 8 et 13 (grille et prix Toit Tranquille) sont hors lot 1 et n’existent pas dans le devis.</p>
        </div>
        {errors.length > 0 && <ul className="list-disc rounded-md border border-destructive/40 bg-destructive/5 p-2 pl-6 text-xs text-destructive" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      </CardContent>

      <Dialog open={dialog === 'history'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Historique des versions</DialogTitle><DialogDescription>Version courante : v{template.version}.</DialogDescription></DialogHeader>
          {!versions.length && <p className="text-sm text-muted-foreground">Aucune version antérieure.</p>}
          <div className="space-y-1">
            {versions.map((v) => (
              <div key={v.id} className="flex items-center gap-2 rounded border px-2 py-1.5 text-sm">
                <span className="font-semibold">v{v.version}</span><span className="text-muted-foreground">{dateTime(v.created_at)}</span>
                {!readOnly && <Button size="sm" variant="outline" className="ml-auto" onClick={() => restore(v)}>Restaurer</Button>}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === 'preview'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90vh] max-w-[880px] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Aperçu du modèle (données fictives)</DialogTitle>
            <div className="flex gap-1">{LANGS.map((l) => <Button key={l} size="sm" variant={lang === l ? 'default' : 'outline'} onClick={() => setLang(l)}>{l.toUpperCase()}</Button>)}</div>
          </DialogHeader>
          {sample.blockers.length > 0 && <p className="text-xs text-amber-800">Bloquerait l’envoi : {sample.blockers.join(' · ')}</p>}
          <div className="bg-slate-200 p-3"><QuoteDocument doc={sample} number="D-0000-0000" /></div>
          <DialogFooter><Button onClick={() => setDialog(null)}>Fermer</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

/** Catalogue produits : codes et libellés préchargés, prix saisis par l'admin (jamais dans le code). */
const ProductsTab = ({ products, readOnly, onChanged }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [rows, setRows] = useState(products);
  useEffect(() => setRows(products), [products]);
  const setRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const save = async (row) => {
    try {
      const price = row.price_ht === '' || row.price_ht === null || row.price_ht === undefined ? null : Number(String(row.price_ht).replace(',', '.'));
      if (price !== null && (Number.isNaN(price) || price < 0)) throw new Error('Prix invalide');
      const patch = { names: row.names, unit: row.unit, tranche_m2: row.tranche_m2 === '' ? null : row.tranche_m2, price_ht: price, active: row.active };
      if (row.id.startsWith('new-')) await crm.records.createProduct({ code: row.code.trim().toUpperCase(), descriptions: {}, ...patch });
      else await crm.records.updateProduct(row.id, patch);
      toast({ title: `Produit ${row.code} enregistré` });
      onChanged();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: crmErrorMessage(error) });
    }
  };
  return (
    <Card>
      <CardContent className="space-y-2 pt-4">
        <p className="text-xs text-muted-foreground">
          Prix HTVA saisis ici par l’admin (aucun prix dans le code). GUT / GUTH lisent d’abord les paramètres « prix gouttières accessibles / hautes » ; vides = PU saisi sur la ligne.
          Toit Tranquille n’est pas un produit du devis.
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Code</TableHead><TableHead>Libellé FR</TableHead><TableHead>NL</TableHead><TableHead>EN</TableHead>
              <TableHead className="w-28">Unité</TableHead><TableHead className="w-24">Tranche m²</TableHead><TableHead className="w-28">Prix HTVA</TableHead><TableHead className="w-16">Actif</TableHead>
              {!readOnly && <TableHead className="w-24" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} data-product={r.code}>
                <TableCell>{r.id.startsWith('new-') ? <Input aria-label="Code" className="h-8" value={r.code} onChange={(e) => setRow(r.id, { code: e.target.value })} /> : <span className="font-mono text-xs">{r.code}</span>}</TableCell>
                {LANGS.map((l) => (
                  <TableCell key={l}><Input aria-label={`${r.code} ${l}`} className="h-8" disabled={readOnly} value={r.names?.[l] || ''} onChange={(e) => setRow(r.id, { names: { ...r.names, [l]: e.target.value } })} /></TableCell>
                ))}
                <TableCell>
                  <ListSelect value={r.unit} onChange={readOnly ? () => {} : (v) => setRow(r.id, { unit: v })} options={Object.entries(UNIT_LABEL).map(([value, label]) => ({ value, label }))} />
                </TableCell>
                <TableCell><Input aria-label={`${r.code} tranche`} className="h-8" disabled={readOnly || r.unit !== 'm2_tranche'} value={r.tranche_m2 ?? ''} onChange={(e) => setRow(r.id, { tranche_m2: e.target.value })} /></TableCell>
                <TableCell><Input aria-label={`${r.code} prix`} className="h-8" inputMode="decimal" placeholder={['GUT', 'GUTH'].includes(r.code) ? 'paramètres' : 'à saisir'} disabled={readOnly} value={r.price_ht ?? ''} onChange={(e) => setRow(r.id, { price_ht: e.target.value })} /></TableCell>
                <TableCell><Checkbox aria-label={`${r.code} actif`} disabled={readOnly} checked={!!r.active} onCheckedChange={(v) => setRow(r.id, { active: !!v })} /></TableCell>
                {!readOnly && <TableCell><Button size="sm" variant="outline" onClick={() => save(r)}>Enregistrer</Button></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!readOnly && (
          <Button size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, { id: `new-${Date.now()}`, code: '', names: {}, unit: 'piece', tranche_m2: null, price_ht: null, active: true }])}>
            <Plus className="mr-1 h-4 w-4" />Produit
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

/** Écrans 12 et 13 : modèles de devis (14 blocs, FR/NL/EN, versions), modèles de messages et catalogue produits. */
const CrmTemplatesPage = () => {
  const crm = useCrm();
  const [tab, setTab] = useState(() => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('onglet')) || 'templates');
  const { toast } = useToast();
  const [templates, setTemplates] = useState(null);
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState(null);
  const readOnly = !crm.isAdmin;
  const load = useCallback(async (keep) => {
    const [t, p] = await Promise.all([crm.records.listQuoteTemplates(), crm.records.listProducts()]);
    setTemplates(t);
    setProducts(p);
    setSelected((s) => keep || s || t[0]?.id || null);
  }, [crm.records]);
  useEffect(() => {
    load().catch((e) => {
      console.error(e);
      setTemplates([]);
    });
  }, [load]);
  const duplicate = async (source) => {
    try {
      const row = await crm.records.createQuoteTemplate({ name: `${source.name} (copie)`, variant: source.variant, blocks: source.blocks, active: false });
      toast({ title: 'Modèle dupliqué', description: 'Inactif tant que vous ne le proposez pas.' });
      await load(row.id);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Duplication refusée', description: crmErrorMessage(error) });
    }
  };
  const createBlank = () => duplicate({
    name: 'Nouveau modèle', variant: 'standard',
    blocks: BLOCKS.map((b) => ({ key: b.key, active: b.key !== 'faq', items: (templates.find((t) => t.variant === 'standard')?.blocks.find((x) => x.key === b.key)?.items || []) })),
  });
  const template = templates?.find((t) => t.id === selected);

  return (
    <CrmShell title={tab === 'messages' ? 'Modèles de messages' : tab === 'products' ? 'Catalogue produits' : 'Modèles de devis'} breadcrumb="CRM › Modèles">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="templates">Modèles de devis</TabsTrigger>
          <TabsTrigger value="messages">Modèles de messages</TabsTrigger>
          <TabsTrigger value="products">Catalogue produits</TabsTrigger>
        </TabsList>
        <TabsContent value="templates">
          {templates === null ? <p className="text-sm text-muted-foreground">Chargement…</p> : (
            <div className="grid gap-4 lg:grid-cols-[260px,1fr]">
              <div className="space-y-4">
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-base">Modèles</CardTitle></CardHeader>
                  <CardContent className="space-y-1.5">
                    {templates.map((t) => (
                      <button key={t.id} type="button" onClick={() => setSelected(t.id)}
                        className={`flex w-full items-center justify-between rounded border px-2 py-1.5 text-left text-sm ${t.id === selected ? 'border-primary bg-primary/5' : 'border-dashed'}`}>
                        <span className={t.active ? 'font-medium' : 'text-muted-foreground'}>{t.name}{t.active ? '' : ' (inactif)'}</span>
                        <Badge variant="secondary">v{t.version}</Badge>
                      </button>
                    ))}
                    {!readOnly && <Button size="sm" variant="outline" onClick={createBlank}><Plus className="mr-1 h-4 w-4" />Nouveau</Button>}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-base">Variables</CardTitle></CardHeader>
                  <CardContent className="text-xs text-muted-foreground">{VARIABLES.map((v) => `{{${v}}}`).join(' ')} {'{{formule[1].nom}} {{formule[1].prix_htva}}'}…</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-base">Toit Tranquille dans le devis</CardTitle></CardHeader>
                  <CardContent className="text-xs text-muted-foreground">Aucune grille, aucun prix. Seulement la garantie 24 mois et ce qu’elle inclut (texte éditable, bloc 5). Grille interne hors lot 1.</CardContent>
                </Card>
              </div>
              {template ? <TemplateEditor template={template} products={products} readOnly={readOnly} onSaved={load} onDuplicate={duplicate} /> : <p className="text-sm text-muted-foreground">Aucun modèle.</p>}
            </div>
          )}
        </TabsContent>
        <TabsContent value="messages">
          <MessageTemplatesTab readOnly={readOnly} />
        </TabsContent>
        <TabsContent value="products">
          <ProductsTab products={products} readOnly={readOnly} onChanged={() => load(selected)} />
        </TabsContent>
      </Tabs>
    </CrmShell>
  );
};

export default CrmTemplatesPage;
