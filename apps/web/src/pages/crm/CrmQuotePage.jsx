import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Copy, Eye, FilePlus2, Percent, Plus, Send, Trash2 } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { AcceptDialog } from '@/components/crm/StageDialogs';
import { quoteContext, sendPatch, useQuoteData } from '@/components/crm/useQuoteData';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { contactDisplayName } from '@/lib/crm/contacts';
import { shortDate } from '@/lib/crm/format';
import { crmErrorMessage } from '@/lib/crm/pipeline';
import {
  EDITABLE_STATUSES, LANGS, QUOTE_STATUS_TONE, UNIT_LABEL, VAT6_LABEL, VAT_RATES, blockDef, contentErrors, duplicatePayload, emptyFormula, formulaTotals,
  freeLine, lineFromProduct, lineTotals, maxFormulas, money, nextVersionPayload, quoteAmount, renderQuote, translationStatus, trancheQty, validateDiscount,
} from '@/lib/crm/quotes';
import { todayIso } from '@/lib/crm/tasks';

const EDIT_FIELDS = ['title', 'language', 'template_id', 'template_version', 'variant', 'vat_rate', 'validity_date', 'validity_reason', 'clean_roof_guarantee', 'owner_id', 'internal_note', 'formulas', 'vat6_attestation'];
const pick = (q) => Object.fromEntries(EDIT_FIELDS.map((k) => [k, q[k] ?? (k === 'formulas' ? [] : ['clean_roof_guarantee', 'vat6_attestation'].includes(k) ? false : null)]));
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(',', '.')));

/** Remise par palier (CA-TAC-7 / CA-DEV-14) ; la phrase de prix est notée sur la transaction. */
const DiscountDialog = ({ open, onOpenChange, value, onSave, deal, bonusText, onPricePhrase }) => {
  const crm = useCrm();
  const tiers = crm.settings.discount_tiers || [];
  const [form, setForm] = useState({ tier: '', pct: '', counterpart: '' });
  const [phrase, setPhrase] = useState('');
  useEffect(() => {
    if (!open) return;
    setForm(value ? { tier: String(value.tier), pct: String(value.pct ?? ''), counterpart: value.counterpart || '' } : { tier: '', pct: '', counterpart: '' });
    setPhrase(deal?.price_phrase || '');
  }, [open, value, deal]);
  const discount = form.tier === '' ? null : { tier: Number(form.tier), pct: numOrNull(form.pct) ?? 0, counterpart: form.counterpart.trim() };
  const error = form.tier === '' ? 'Palier obligatoire' : validateDiscount(discount, { tiers, pricePhrase: phrase, bonusText });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Remise par palier</DialogTitle>
          <DialogDescription>Palier 0 = bonus sans baisse de prix. Une baisse exige une contrepartie (autre que le bonus déjà inclus) et une « phrase de prix » notée sur la transaction.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="disc-tier" label="Palier" required>
            <ListSelect id="disc-tier" value={form.tier} onChange={(v) => setForm((f) => ({ ...f, tier: v }))}
              options={tiers.map((t) => ({ value: String(t.tier), label: `${t.tier} · ${t.label} (max ${t.max_pct} %)` }))} />
          </FormField>
          <TextField id="disc-pct" label="Remise %" inputMode="decimal" value={form.pct} onChange={(v) => setForm((f) => ({ ...f, pct: v }))} />
          <TextField id="disc-counterpart" className="sm:col-span-2" label="Contrepartie (ou bonus accordé au palier 0)" required value={form.counterpart} onChange={(v) => setForm((f) => ({ ...f, counterpart: v }))} />
          <FormField id="disc-phrase" label="Phrase de prix (transaction)" className="sm:col-span-2">
            <Textarea id="disc-phrase" rows={2} value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="Ce que le client a dit du prix" />
          </FormField>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter className="gap-2">
          {value && <Button variant="outline" onClick={() => { onSave(null); onOpenChange(false); }}>Retirer la remise</Button>}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!!error} onClick={async () => {
            if ((phrase || '') !== (deal?.price_phrase || '')) await onPricePhrase(phrase.trim() || null);
            onSave(discount);
            onOpenChange(false);
          }}>Appliquer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const ProductPicker = ({ open, onOpenChange, products, lang, onPick }) => {
  const [q, setQ] = useState('');
  const shown = products.filter((p) => p.active && `${p.code} ${p.names?.[lang] || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Ajouter un produit du catalogue</DialogTitle></DialogHeader>
        <Input aria-label="Rechercher un produit" placeholder="Code ou libellé" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {shown.map((p) => (
            <button key={p.id} type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent" onClick={() => { onPick(p); onOpenChange(false); }}>
              <span className="w-16 font-mono text-xs">{p.code}</span>
              <span className="flex-1">{p.names?.[lang] || p.names?.fr}</span>
              <span className="text-xs text-muted-foreground">{p.price_ht !== null && p.price_ht !== undefined ? money(p.price_ht) : 'PU à saisir'}</span>
            </button>
          ))}
          {!shown.length && <p className="text-sm text-muted-foreground">Aucun produit.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const ExtendDialog = ({ open, onOpenChange, quote, onSave }) => {
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) {
      setDate('');
      setReason('');
    }
  }, [open]);
  const minDate = quote?.validity_date && quote.validity_date > todayIso() ? quote.validity_date : todayIso();
  const ok = date && date > minDate && reason.trim();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Prolonger la validité</DialogTitle>
          <DialogDescription>La date et le motif sont tracés dans l’historique. Un devis expiré redevient « Envoyé ».</DialogDescription>
        </DialogHeader>
        <TextField id="ext-date" type="date" label="Nouvelle date de validité" required min={minDate} value={date} onChange={setDate} />
        <TextField id="ext-reason" label="Motif" required value={reason} onChange={setReason} placeholder="ex. réunion du conseil reportée" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!ok} onClick={() => onSave(date, reason.trim())}>Prolonger</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const DuplicateDialog = ({ open, onOpenChange, quote, onDone }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [deals, setDeals] = useState([]);
  const [dealId, setDealId] = useState('');
  useEffect(() => {
    if (!open) return;
    setDealId(quote.deal_id);
    crm.records.listDeals().then(setDeals).catch(() => setDeals([]));
  }, [open, quote, crm.records]);
  const submit = async () => {
    try {
      const deal = deals.find((d) => d.id === dealId) || null;
      const created = await crm.records.createQuote(duplicatePayload(quote, deal));
      toast({ title: `Brouillon ${created.number} créé` });
      onOpenChange(false);
      onDone(created);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Duplication refusée', description: crmErrorMessage(error) });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Dupliquer le devis</DialogTitle><DialogDescription>Crée un brouillon, dans cette transaction ou une autre.</DialogDescription></DialogHeader>
        <FormField id="dup-deal" label="Transaction">
          <ListSelect id="dup-deal" value={dealId} onChange={setDealId} options={deals.map((d) => ({ value: d.id, label: d.name }))} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!dealId} onClick={submit}>Dupliquer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const BlocksPanel = ({ template, quote, blockers }) => (
  <Card>
    <CardHeader className="pb-2"><CardTitle className="text-base">Blocs du modèle{template ? ` · ${template.name} v${template.version}` : ''}</CardTitle></CardHeader>
    <CardContent className="space-y-1.5">
      {!template && <p className="text-sm text-muted-foreground">Aucun modèle choisi.</p>}
      {(template?.blocks || []).map((b) => {
        const def = blockDef(b.key);
        if (!def) return null;
        const tr = translationStatus(b);
        const pending = (b.items || []).filter((i) => i.to_confirm && !i.hide_unconfirmed).length;
        const off = !b.active || (b.key === 'faq' && quote.variant !== 'syndic');
        return (
          <div key={b.key} className={`flex items-center gap-2 rounded border border-dashed px-2 py-1.5 text-xs ${off ? 'opacity-50' : ''}`} data-block-key={b.key}>
            <span className="w-5 font-semibold">{def.num}</span>
            <span className="flex-1">{def.label}</span>
            {b.key === 'internal_note' && <Badge variant="outline">hors PDF</Badge>}
            {b.key === 'guarantee' && quote.clean_roof_guarantee && <Badge variant="secondary">toit propre</Badge>}
            {pending > 0 && !off && <Badge variant="destructive">{pending} à confirmer</Badge>}
            <span className="text-muted-foreground">{LANGS.map((l) => `${l.toUpperCase()}${tr[l] ? '✓' : '✗'}`).join(' ')}</span>
            {off && <span className="text-muted-foreground">inactif</span>}
          </div>
        );
      })}
      {blockers.length > 0 ? (
        <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="blockers">
          <p className="font-semibold">Envoi bloqué (PDF « BROUILLON ») :</p>
          <ul className="list-disc pl-4">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      ) : (
        <p className="mt-2 rounded-md border border-emerald-300 bg-emerald-50 p-2 text-xs text-emerald-900">Prêt à envoyer : aucun élément bloquant visible.</p>
      )}
    </CardContent>
  </Card>
);

/** Écran 09 : éditeur de devis par blocs (CA-DEV-1 à 18). */
const CrmQuotePage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { loading, quote, templates, products, reload } = useQuoteData(id);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [active, setActive] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [discountTarget, setDiscountTarget] = useState(null);
  const [blockedSend, setBlockedSend] = useState(null);

  useEffect(() => {
    if (quote) {
      setDraft(pick(quote));
      setDirty(false);
      setActive((a) => Math.min(a, Math.max(0, (quote.formulas || []).length - 1)));
    }
  }, [quote]);

  const editable = !!quote && EDITABLE_STATUSES.includes(quote.status);
  const ctx = useMemo(() => (quote && draft ? quoteContext(crm, quote, templates, draft) : null), [crm, quote, templates, draft]);
  const rendered = useMemo(() => (ctx ? renderQuote(ctx) : null), [ctx]);
  const deal = quote?.deal || {};
  const lang = draft?.language || 'fr';

  if (loading || !draft) return <CrmShell title="Éditeur de devis"><p className="text-sm text-muted-foreground">Chargement…</p></CrmShell>;
  if (!quote) return <CrmShell title="Devis introuvable"><p className="text-sm">Ce devis n’existe pas ou n’est pas accessible.</p></CrmShell>;

  const set = (key) => (value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setDirty(true);
  };
  const setFormulas = (fn) => {
    setDraft((d) => ({ ...d, formulas: fn(d.formulas) }));
    setDirty(true);
  };
  const setFormula = (fi, patch) => setFormulas((fs) => fs.map((f, i) => (i === fi ? { ...f, ...patch } : f)));
  const setLine = (fi, li, patch) => setFormulas((fs) => fs.map((f, i) => (i === fi ? { ...f, lines: f.lines.map((l, j) => (j === li ? { ...l, ...patch } : l)) } : f)));
  const pickTemplate = (tid) => {
    const tpl = templates.find((t) => t.id === tid);
    const patch = { template_id: tid, template_version: tpl?.version ?? null, variant: tpl?.variant || 'standard' };
    // Variante syndic : la date de réunion du conseil est proposée comme validité (CA-DEV-1/12).
    if (tpl?.variant === 'syndic' && deal.meeting_date && deal.meeting_date >= todayIso()) Object.assign(patch, { validity_date: deal.meeting_date, validity_reason: 'réunion du conseil' });
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const errors = contentErrors(draft, { settings: crm.settings, pricePhrase: deal.price_phrase, bonusText: rendered?.vars.bonus });
  const patchToSave = () => ({ ...draft, template_version: ctx.template?.version ?? draft.template_version, amount_ht: quoteAmount(draft.formulas, draft.vat_rate, deal.surface_m2) });

  const run = async (fn, okText) => {
    try {
      const result = await fn();
      if (okText) toast({ title: okText });
      return result;
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: crmErrorMessage(error) });
      return null;
    }
  };
  const save = async () => {
    if (errors.length) {
      toast({ variant: 'destructive', title: 'Devis non enregistré', description: errors[0] });
      return false;
    }
    const row = await run(() => crm.records.updateQuote(quote.id, patchToSave()), 'Devis enregistré');
    if (row) await reload();
    return !!row;
  };
  const preview = async () => {
    if (editable && dirty && !(await save())) return;
    navigate(crm.path(`/devis/${quote.id}/apercu`));
  };
  const dossier = async () => {
    if (editable && dirty && !(await save())) return;
    navigate(crm.path(`/devis/${quote.id}/dossier`));
  };
  const send = async () => {
    const { blockers, patch } = sendPatch(ctx);
    if (blockers.length) {
      setBlockedSend(blockers);
      return;
    }
    const row = await run(() => crm.records.updateQuote(quote.id, { ...patchToSave(), ...patch }), 'Devis marqué « Envoyé » : contenu et PDF figés, relances de cadence créées');
    if (row) await reload();
  };
  const setStatus = async (status, text) => {
    const row = await run(() => crm.records.updateQuote(quote.id, editable ? { ...patchToSave(), status } : { status }), text);
    if (row) await reload();
  };
  const newVersion = async () => {
    const row = await run(() => crm.records.createQuote(nextVersionPayload(quote)), 'Nouvelle version créée ; l’ancienne est « Remplacé »');
    if (row) navigate(crm.path(`/devis/${row.id}`));
  };
  const extend = async (date, reason) => {
    const row = await run(() => crm.records.updateQuote(quote.id, { validity_date: date, extension_reason: reason }), 'Validité prolongée');
    setDialog(null);
    if (row) await reload();
  };

  const formula = draft.formulas[active];
  const fTotals = formula ? formulaTotals(formula, draft.vat_rate, deal.surface_m2) : null;
  const statusLabel = crm.label('quote_status', quote.status);
  const max = maxFormulas(crm.settings);

  return (
    <CrmShell
      title="Éditeur de devis"
      breadcrumb={<><Link to={crm.path('/transactions')} className="hover:underline">Transactions</Link> › <Link to={crm.path(`/transactions/${quote.deal_id}`)} className="hover:underline">{deal.name}</Link> › Devis {quote.number}</>}
      actions={(
        <>
          {editable && <Button variant="outline" disabled={!dirty} onClick={save}>Enregistrer</Button>}
          <Button variant="outline" onClick={preview}><Eye className="mr-1 h-4 w-4" />Aperçu PDF</Button>
          {draft.variant === 'syndic' && <Button variant="outline" onClick={dossier}>Dossier conseil</Button>}
          {quote.status === 'brouillon' && <Button variant="outline" onClick={() => setStatus('pret', 'Devis « Prêt »')}>Marquer prêt</Button>}
          {editable && <Button onClick={send}><Send className="mr-1 h-4 w-4" />Marquer envoyé</Button>}
          {quote.status === 'envoye' && <Button onClick={() => setDialog('accept')}>Enregistrer l’acceptation</Button>}
          {['envoye', 'expire'].includes(quote.status) && <Button variant="outline" onClick={() => setDialog('extend')}>Prolonger la validité</Button>}
          {['envoye', 'expire'].includes(quote.status) && <Button variant="outline" onClick={() => setStatus('refuse', 'Devis « Refusé » ; cadence arrêtée')}>Refusé</Button>}
          {['envoye', 'expire', 'refuse'].includes(quote.status) && <Button variant="outline" onClick={newVersion}><FilePlus2 className="mr-1 h-4 w-4" />Nouvelle version</Button>}
          <Button variant="outline" onClick={() => setDialog('duplicate')}><Copy className="mr-1 h-4 w-4" />Dupliquer</Button>
        </>
      )}
    >
      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={QUOTE_STATUS_TONE[quote.status]} data-testid="quote-status">{statusLabel}</Badge>
            <span className="font-semibold">{quote.number}</span>
            {quote.version > 1 && <Badge variant="outline">v{quote.version}</Badge>}
            <span className="text-muted-foreground">· Transaction : {deal.name} · Contact : {contactDisplayName(quote.contact || {})}{quote.company ? ` (${quote.company.name})` : ''}</span>
            {quote.sent_at && <span className="text-muted-foreground">· envoyé le {shortDate(quote.sent_at)}</span>}
            {quote.status === 'expire' && <Badge variant="destructive">devis expiré : prolonger pour renvoyer ou accepter</Badge>}
          </div>
          {!editable && <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">Devis {statusLabel.toLowerCase()} : texte, prix, TVA et PDF sont figés. Toute modification passe par « Nouvelle version ».</p>}
          <div className="grid gap-3 md:grid-cols-4">
            <FormField id="q-template" label="Modèle">
              <ListSelect id="q-template" value={draft.template_id || ''} onChange={editable ? pickTemplate : () => {}}
                options={templates.filter((t) => t.active || t.id === draft.template_id).map((t) => ({ value: t.id, label: `${t.name} v${t.version}` }))} />
            </FormField>
            <FormField id="q-lang" label="Langue">
              <ListSelect id="q-lang" value={draft.language} onChange={editable ? set('language') : () => {}} options={LANGS.map((l) => ({ value: l, label: l.toUpperCase() }))} />
            </FormField>
            <FormField id="q-validity" label="Valide jusqu’au" required>
              <div className="flex gap-1">
                <Input id="q-validity" type="date" disabled={!editable} value={draft.validity_date || ''} onChange={(e) => set('validity_date')(e.target.value || null)} />
                <Input aria-label="Motif de validité" disabled={!editable} placeholder="motif" value={draft.validity_reason || ''} onChange={(e) => set('validity_reason')(e.target.value)} />
              </div>
            </FormField>
            <FormField id="q-vat" label="Taux de TVA">
              <ListSelect id="q-vat" value={String(draft.vat_rate)} onChange={editable ? (v) => set('vat_rate')(Number(v)) : () => {}} options={VAT_RATES.map((r) => ({ value: String(r.value), label: r.label }))} />
            </FormField>
            <TextField id="q-title" className="md:col-span-2" label="Titre (nom d’offre + adresse)" disabled={!editable} value={draft.title} onChange={set('title')} />
            <FormField id="q-owner" label="Signataire (owner)">
              <ListSelect id="q-owner" value={draft.owner_id || ''} onChange={editable ? set('owner_id') : () => {}} options={crm.owners} />
            </FormField>
            {Number(draft.vat_rate) === 6 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 md:col-span-2" data-testid="vat6">
                <p>TVA 6 % : uniquement pour un logement de plus de 10 ans, sur attestation signée du client. Sinon 21 %.</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Checkbox id="q-vat6" disabled={!editable} checked={!!draft.vat6_attestation} onCheckedChange={(v) => set('vat6_attestation')(!!v)} />
                  <Label htmlFor="q-vat6" className="text-xs font-medium">{VAT6_LABEL} <span className="text-destructive">*</span></Label>
                </div>
                {quote.vat6_attested_at && <p className="mt-1 text-muted-foreground">Enregistrée le {shortDate(quote.vat6_attested_at)}{quote.vat6_attested_by ? ` par ${crm.profileName(quote.vat6_attested_by)}` : ''}.</p>}
              </div>
            )}
            <div className="flex items-end gap-2 pb-2">
              <Checkbox id="q-clean-roof" disabled={!editable} checked={!!draft.clean_roof_guarantee} onCheckedChange={(v) => set('clean_roof_guarantee')(!!v)} />
              <Label htmlFor="q-clean-roof" className="text-sm">Garantie « toit propre » sur ce devis</Label>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr,360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Formules ({max === 3 ? '1 à 3' : '1 ou 2'}) — l’abonnement n’est jamais une formule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className={`grid gap-3 ${draft.formulas.length > 1 ? 'md:grid-cols-2' : ''} ${draft.formulas.length > 2 ? 'xl:grid-cols-3' : ''}`}>
                {draft.formulas.map((f, fi) => {
                  const t = formulaTotals(f, draft.vat_rate, deal.surface_m2);
                  return (
                    <div key={fi} role="button" tabIndex={0} onClick={() => setActive(fi)} onKeyDown={(e) => e.key === 'Enter' && setActive(fi)} data-formula={fi}
                      className={`space-y-1 rounded-lg border p-3 ${fi === active ? 'border-2 border-primary' : ''}`}>
                      <div className="flex items-center gap-2">
                        <Input aria-label={`Nom de la formule ${fi + 1}`} className="h-8" disabled={!editable} value={f.name} onChange={(e) => setFormula(fi, { name: e.target.value })} />
                        {f.recommended && <Badge variant="secondary">recommandée</Badge>}
                      </div>
                      <p className="text-2xl font-bold">{money(t.ht)}</p>
                      <p className="text-xs text-muted-foreground">
                        HTVA{deal.surface_m2 ? ` · ${deal.surface_m2} m² · ${money(t.per_m2)}/m²` : ''} · TVA {draft.vat_rate} % {money(t.tva)} · TVAC {money(t.ttc)}
                        {t.discount > 0 ? ` · remise ${money(t.discount)}` : ''}
                      </p>
                      {editable && (
                        <div className="flex flex-wrap gap-1">
                          {!f.recommended && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setFormulas((fs) => fs.map((x, i) => ({ ...x, recommended: i === fi }))); }}>Marquer recommandée</Button>}
                          <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setDiscountTarget({ fi, li: null }); }}><Percent className="mr-1 h-3 w-3" />{f.discount ? `Remise ${f.discount.pct} %` : 'Remise formule'}</Button>
                          {draft.formulas.length > 1 && <Button size="sm" variant="ghost" aria-label={`Supprimer la formule ${fi + 1}`} onClick={(e) => { e.stopPropagation(); setFormulas((fs) => fs.filter((_, i) => i !== fi)); setActive(0); }}><Trash2 className="h-3 w-3" /></Button>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {editable && draft.formulas.length < max && (
                <Button size="sm" variant="outline" onClick={() => { setFormulas((fs) => [...fs, emptyFormula(`Formule ${fs.length + 1}`)]); setActive(draft.formulas.length); }}>
                  <Plus className="mr-1 h-4 w-4" />Ajouter une formule
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                {max === 3 ? '3e formule activée dans les paramètres.' : '3e formule : désactivée (activable dans Paramètres, sans développement).'}
                {deal.surface_m2 ? ` Aide de quantité : ${deal.surface_m2} m² → ${trancheQty(deal.surface_m2, 20)} tranches de 20 m².` : ' Surface mesurée absente sur la transaction : quantités à saisir.'}
              </p>
            </CardContent>
          </Card>

          {formula && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-base">Lignes de la formule {active + 1}</CardTitle>
                {editable && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setFormula(active, { lines: [...formula.lines, freeLine(lang)] })}><Plus className="mr-1 h-4 w-4" />Ligne libre</Button>
                    <Button size="sm" variant="outline" onClick={() => setDialog('product')}><Plus className="mr-1 h-4 w-4" />Produit</Button>
                  </div>
                )}
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-20">Code</TableHead>
                      <TableHead>Libellé ({lang.toUpperCase()})</TableHead>
                      <TableHead className="w-24 text-right">Qté</TableHead>
                      <TableHead className="w-28 text-right">PU HTVA</TableHead>
                      <TableHead className="w-28">Remise</TableHead>
                      <TableHead className="w-28 text-right">Total HTVA</TableHead>
                      {editable && <TableHead className="w-24" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {formula.lines.length === 0 && <TableRow><TableCell colSpan={7} className="text-sm text-muted-foreground">Aucune ligne : ajoutez un produit du catalogue ou une ligne libre.</TableCell></TableRow>}
                    {formula.lines.map((l, li) => {
                      const lt = lineTotals(l, draft.vat_rate);
                      const hint = l.unit === 'm2_tranche' && l.tranche_m2 && deal.surface_m2 ? `${deal.surface_m2} m² → ${trancheQty(deal.surface_m2, l.tranche_m2)} × ${l.tranche_m2} m²` : '';
                      return (
                        <TableRow key={l.id || li} data-line={`${active}-${li}`}>
                          <TableCell className="font-mono text-xs">{l.code || 'libre'}</TableCell>
                          <TableCell>
                            <Input aria-label={`Libellé ligne ${li + 1}`} className="h-8" disabled={!editable} value={l.labels?.[lang] || ''} onChange={(e) => setLine(active, li, { labels: { ...l.labels, [lang]: e.target.value } })} />
                            {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
                          </TableCell>
                          <TableCell>
                            <Input aria-label={`Quantité ligne ${li + 1}`} className="h-8 text-right" inputMode="decimal" disabled={!editable} value={l.qty ?? ''} onChange={(e) => setLine(active, li, { qty: numOrNull(e.target.value) })} />
                            <p className="text-right text-[11px] text-muted-foreground">{UNIT_LABEL[l.unit] || ''}</p>
                          </TableCell>
                          <TableCell>
                            <Input aria-label={`PU ligne ${li + 1}`} className={`h-8 text-right ${l.unit_price === null ? 'border-amber-400' : ''}`} inputMode="decimal" placeholder="à saisir" disabled={!editable}
                              value={l.unit_price ?? ''} onChange={(e) => setLine(active, li, { unit_price: numOrNull(e.target.value) })} />
                          </TableCell>
                          <TableCell>
                            {editable ? (
                              <Button size="sm" variant="ghost" onClick={() => setDiscountTarget({ fi: active, li })}>{l.discount ? `P${l.discount.tier} · ${l.discount.pct} %` : 'Remise…'}</Button>
                            ) : (l.discount ? `P${l.discount.tier} · ${l.discount.pct} %` : '—')}
                          </TableCell>
                          <TableCell className="text-right">{money(lt.ht)}</TableCell>
                          {editable && (
                            <TableCell className="whitespace-nowrap">
                              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Monter" disabled={li === 0} onClick={() => setFormula(active, { lines: formula.lines.map((x, j) => (j === li - 1 ? formula.lines[li] : j === li ? formula.lines[li - 1] : x)) })}><ArrowUp className="h-3 w-3" /></Button>
                              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Descendre" disabled={li === formula.lines.length - 1} onClick={() => setFormula(active, { lines: formula.lines.map((x, j) => (j === li + 1 ? formula.lines[li] : j === li ? formula.lines[li + 1] : x)) })}><ArrowDown className="h-3 w-3" /></Button>
                              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Supprimer la ligne ${li + 1}`} onClick={() => setFormula(active, { lines: formula.lines.filter((_, j) => j !== li) })}><Trash2 className="h-3 w-3" /></Button>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                    <TableRow>
                      <TableCell colSpan={5} className="text-right text-sm">HTVA / TVA {draft.vat_rate} % / TVAC{fTotals.discount > 0 ? ` (remise formule ${money(fTotals.discount)})` : ''}</TableCell>
                      <TableCell colSpan={editable ? 2 : 1} className="text-right text-sm font-semibold" data-testid="formula-totals">
                        {money(fTotals.ht)} / {money(fTotals.tva)} / {money(fTotals.ttc)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
                {errors.length > 0 && (
                  <ul className="mt-2 list-disc rounded-md border border-destructive/40 bg-destructive/5 p-2 pl-6 text-xs text-destructive" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
                )}
                <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                  Une remise en % exige un palier, une « phrase de prix » sur la transaction et une contrepartie autre que le bonus déjà inclus. Palier 0 = bonus sans baisse.
                  Aucune grille ni aucun prix Toit Tranquille dans le devis : seule la garantie 24 mois (bloc 5).
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <BlocksPanel template={ctx.template} quote={draft} blockers={rendered?.blockers || []} />
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">16 · Note interne <Badge variant="outline" className="ml-1">jamais imprimée</Badge></CardTitle></CardHeader>
            <CardContent>
              <Textarea aria-label="Note interne" rows={3} disabled={!editable} value={draft.internal_note || ''} onChange={(e) => set('internal_note')(e.target.value)} />
            </CardContent>
          </Card>
        </div>
      </div>

      <ProductPicker open={dialog === 'product'} onOpenChange={(o) => !o && setDialog(null)} products={products} lang={lang}
        onPick={(p) => setFormula(active, { lines: [...formula.lines, lineFromProduct(p, { settings: crm.settings, surface: deal.surface_m2 })] })} />
      <DiscountDialog open={!!discountTarget} onOpenChange={(o) => !o && setDiscountTarget(null)} deal={deal} bonusText={rendered?.vars.bonus}
        value={discountTarget ? (discountTarget.li === null ? draft.formulas[discountTarget.fi]?.discount : draft.formulas[discountTarget.fi]?.lines[discountTarget.li]?.discount) : null}
        onPricePhrase={async (phrase) => { await run(() => crm.records.updateDeal(quote.deal_id, { price_phrase: phrase }), 'Phrase de prix notée sur la transaction'); await reload(); }}
        onSave={(d) => (discountTarget.li === null ? setFormula(discountTarget.fi, { discount: d }) : setLine(discountTarget.fi, discountTarget.li, { discount: d }))} />
      <ExtendDialog open={dialog === 'extend'} onOpenChange={(o) => !o && setDialog(null)} quote={quote} onSave={extend} />
      <DuplicateDialog open={dialog === 'duplicate'} onOpenChange={(o) => !o && setDialog(null)} quote={quote} onDone={(row) => navigate(crm.path(`/devis/${row.id}`))} />
      <AcceptDialog deal={dialog === 'accept' ? deal : null} open={dialog === 'accept'} quoteId={quote.id} onOpenChange={(o) => !o && setDialog(null)} onDone={reload} />
      <Dialog open={!!blockedSend} onOpenChange={(o) => !o && setBlockedSend(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>« Envoyé » refusé</DialogTitle><DialogDescription>Le PDF reste « BROUILLON » tant que ces points ne sont pas réglés :</DialogDescription></DialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm" data-testid="send-blockers">{(blockedSend || []).map((b) => <li key={b}>{b}</li>)}</ul>
          <DialogFooter><Button onClick={() => setBlockedSend(null)}>Compris</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </CrmShell>
  );
};

export default CrmQuotePage;
