import React, { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Download, Plus, Save, Trash2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import {
  CadenceStepsEditor, CadenceTaskEditor, ChoiceSelect, Field, NumberInput, SwitchRow,
} from '@/components/crm/SettingsFields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { EXPORT_TABLES, fetchAllRows, loadCrmSettings, saveCrmSettings, saveListValue } from '@/lib/crm/api';
import { downloadCsv } from '@/lib/crm/csv';
import {
  DEPOSIT_CHOICES, LOSS_CLASSES, LOSS_REQUIREMENTS, PRICING_MODES, SYNDIC_EXIT_MODES, TASK_TYPES, TT_MOMENTS,
  changedSettings, crmRoleFor, isPending, normalizeSettingsDraft, validateLossReason,
} from '@/lib/crm/settings';

const CLASS_OPTIONS = LOSS_CLASSES.map((c) => ({ value: c, label: c }));
const ROLE_LABEL = { admin: 'Admin CRM', commercial: 'Commercial' };
const empty = (v) => v === null || v === undefined || v === '';

const CrmSettingsPage = ({ preview = null }) => {
  const { toast } = useToast();
  const [data, setData] = useState(preview);
  const [draft, setDraft] = useState(preview?.settings ?? null);
  const [reasons, setReasons] = useState(() => (preview?.lists || []).filter((l) => l.list === 'loss_reason'));
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(null);

  useEffect(() => {
    if (preview) return undefined;
    let cancelled = false;
    loadCrmSettings()
      .then((loaded) => {
        if (cancelled) return;
        setData(loaded);
        setDraft(loaded.settings);
        setReasons(loaded.lists.filter((l) => l.list === 'loss_reason'));
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [preview]);

  const { values, errors } = useMemo(() => (draft ? normalizeSettingsDraft(draft) : { values: {}, errors: {} }), [draft]);
  const patch = useMemo(() => (data ? changedSettings(data.settings, values) : {}), [data, values]);
  const savedReasons = useMemo(() => (data?.lists || []).filter((l) => l.list === 'loss_reason'), [data]);
  const dirtyReasons = reasons.filter((r) => {
    const saved = savedReasons.find((s) => s.id && s.id === r.id);
    return !saved || JSON.stringify(saved) !== JSON.stringify(r);
  });
  const reasonErrors = dirtyReasons.flatMap((r) => validateLossReason(r, savedReasons.filter((s) => s.id !== r.id)).errors);
  const hasErrors = Object.keys(errors).length > 0 || reasonErrors.length > 0;
  const dirty = Object.keys(patch).length > 0 || dirtyReasons.length > 0;

  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const setIn = (key, inner, value) => setDraft((current) => ({ ...current, [key]: { ...(current[key] || {}), [inner]: value } }));
  const setReason = (index, next) => setReasons((current) => current.map((r, i) => (i === index ? next : r)));

  const save = async () => {
    if (hasErrors || !dirty) return;
    setSaving(true);
    try {
      const withCodes = reasons.map((r) => ({
        ...r,
        list: 'loss_reason',
        code: r.code || validateLossReason(r, savedReasons.filter((x) => x.id !== r.id)).code,
      }));
      let next;
      if (preview) {
        next = {
          ...data,
          settings: { ...data.settings, ...patch },
          lists: [...data.lists.filter((l) => l.list !== 'loss_reason'), ...withCodes],
        };
      } else {
        await saveCrmSettings(patch);
        for (let i = 0; i < reasons.length; i += 1) {
          if (dirtyReasons.includes(reasons[i])) await saveListValue(withCodes[i]);
        }
        next = await loadCrmSettings();
      }
      setData(next);
      setDraft(next.settings);
      setReasons(next.lists.filter((l) => l.list === 'loss_reason'));
      toast({ title: 'Paramètres enregistrés', description: 'Ils s’appliquent aux devis, cadences et tâches futurs.' });
    } catch (error) {
      console.error(error);
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: error.message });
    } finally {
      setSaving(false);
    }
  };

  const exportTable = async ({ table, file }) => {
    setExporting(table);
    try {
      const rows = preview ? [] : await fetchAllRows(table);
      downloadCsv(`novacam-${file}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Export impossible', description: error.message });
    } finally {
      setExporting(null);
    }
  };

  let body;
  if (failed) {
    body = <p className="text-sm text-destructive">Impossible de charger les paramètres du CRM.</p>;
  } else if (!draft) {
    body = <p className="text-sm text-muted-foreground">Chargement…</p>;
  } else {
    const syndic = draft.cadence_syndic || { steps: [], exit: {} };
    const templateOptions = [...new Map((data?.messageTemplates || []).filter((m) => m.code && m.active !== false)
      .sort((a, b) => (a.language === 'fr' ? -1 : 1) - (b.language === 'fr' ? -1 : 1))
      .map((m) => [m.code, { value: m.code, label: m.name }])).values()].sort((a, b) => a.label.localeCompare(b.label));
    body = (
      <Tabs defaultValue="offre" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="offre">Offre et conditions</TabsTrigger>
          <TabsTrigger value="cadences">Cadences de relance</TabsTrigger>
          <TabsTrigger value="motifs">Motifs de perte</TabsTrigger>
          <TabsTrigger value="paliers">Paliers de remise</TabsTrigger>
          <TabsTrigger value="alertes">Validité et alertes</TabsTrigger>
          <TabsTrigger value="roles">Rôles</TabsTrigger>
          <TabsTrigger value="import">Import / export</TabsTrigger>
        </TabsList>

        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Principe :</strong> aucune valeur commerciale n'est figée dans le code. Les valeurs sont préremplies
          quand elles sont tranchées, vides si elles restent à confirmer, et s'appliquent aux devis, cadences et tâches futurs.
        </div>

        <TabsContent value="offre" className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Devis et conditions</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field id="validity" label="Validité par défaut (particulier)" pending={empty(draft.default_validity_days)} error={errors.default_validity_days}
                hint="Variante syndic : la date de réunion du conseil prime.">
                <NumberInput id="validity" value={draft.default_validity_days} suffix="jours" onChange={(v) => set('default_validity_days', v)} />
              </Field>
              <Field id="pricing" label="Mode de prix / facturation" pending={isPending(draft.pricing_mode)} error={errors.pricing_mode}>
                <ChoiceSelect id="pricing" value={draft.pricing_mode} options={PRICING_MODES} onChange={(v) => set('pricing_mode', v)} />
              </Field>
              <Field id="tolerance" label="Tolérance d'écart de mesure" pending={empty(draft.measure_tolerance_pct)} error={errors.measure_tolerance_pct}
                hint="Tant que vide, la clause de tolérance n'est pas imprimée et ne bloque pas l'envoi.">
                <NumberInput id="tolerance" value={draft.measure_tolerance_pct} suffix="%" onChange={(v) => set('measure_tolerance_pct', v)} />
              </Field>
              <Field id="payment" label="Délai de paiement" pending={empty(draft.payment_delay_days)} error={errors.payment_delay_days}>
                <NumberInput id="payment" value={draft.payment_delay_days} suffix="jours" onChange={(v) => set('payment_delay_days', v)} />
              </Field>
              <Field id="deposit" label="Acompte autorisé" pending={isPending(draft.deposit)} error={errors.deposit}>
                <div className="grid grid-cols-[1fr_8rem] gap-2">
                  <ChoiceSelect id="deposit" value={draft.deposit?.allowed} options={DEPOSIT_CHOICES} onChange={(v) => setIn('deposit', 'allowed', v)} />
                  {draft.deposit?.allowed === 'yes' && (
                    <NumberInput id="deposit-pct" value={draft.deposit?.pct} suffix="%" onChange={(v) => setIn('deposit', 'pct', v)} />
                  )}
                </div>
              </Field>
              <Field id="insurance" label="N° de police RC professionnelle" pending={empty(draft.insurance_policy)}
                hint="Imprimé dans le bloc 9 et la FAQ syndic ({{assurance.police}}). Vide : la mention d'assurance n'est pas imprimée.">
                <Input id="insurance" value={draft.insurance_policy ?? ''} placeholder="vide" onChange={(event) => set('insurance_policy', event.target.value)} />
              </Field>
              <p className="text-xs text-muted-foreground">
                Ces champs alimentent le bloc 14 du modèle de devis ({'{{conditions.paiement}}'}), lu par le bloc 1 et la FAQ.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Catalogue et formules</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field id="gut-high" label="Prix gouttières hautes (HTVA / m)" pending={empty(draft.gutter_price_high)} error={errors.gutter_price_high}
                hint="Tant que vide, le prix unitaire se saisit à la main sur la ligne de devis.">
                <NumberInput id="gut-high" value={draft.gutter_price_high} suffix="€ / m" onChange={(v) => set('gutter_price_high', v)} />
              </Field>
              <Field id="gut-acc" label="Prix gouttières accessibles (HTVA / m)" pending={empty(draft.gutter_price_accessible)} error={errors.gutter_price_accessible}>
                <NumberInput id="gut-acc" value={draft.gutter_price_accessible} suffix="€ / m" onChange={(v) => set('gutter_price_accessible', v)} />
              </Field>
              <Field id="third" label="3e formule d'ancrage" error={errors.third_formula}
                hint="Désactivée : l'éditeur propose 1 ou 2 formules. Jamais un abonnement Toit Tranquille.">
                <div className="space-y-2">
                  <SwitchRow id="third" checked={draft.third_formula?.enabled} label="Activer la 3e formule" onChange={(v) => setIn('third_formula', 'enabled', v)} />
                  {draft.third_formula?.enabled && (
                    <Input aria-label="Libellé de la 3e formule" placeholder="Libellé" value={draft.third_formula?.label ?? ''}
                      onChange={(event) => setIn('third_formula', 'label', event.target.value)} />
                  )}
                </div>
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cadences" className="grid gap-4 2xl:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Cadence Standard (particulier &lt; seuil)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <CadenceStepsEditor idPrefix="std" steps={draft.cadence_standard || []} templateOptions={templateOptions} onChange={(v) => set('cadence_standard', v)} />
              {errors.cadence_standard && <p className="text-xs text-destructive">{errors.cadence_standard}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Cadence Syndic / devis ≥ seuil</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field id="threshold" label="Seuil de la cadence (HTVA)" error={errors.syndic_threshold_ht}>
                <NumberInput id="threshold" value={draft.syndic_threshold_ht} suffix="€" onChange={(v) => set('syndic_threshold_ht', v)} />
              </Field>
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Étapes avant la sortie (J+N après l'envoi)</p>
                <CadenceStepsEditor idPrefix="syn" allowExit={false} steps={syndic.steps || []} templateOptions={templateOptions}
                  onChange={(steps) => set('cadence_syndic', { ...syndic, steps })} />
                <p className="text-xs text-muted-foreground">Une étape qui tomberait après la sortie n'est pas créée.</p>
              </div>
              <Field id="syndic-exit" label="Message de sortie" pending={isPending(syndic.exit)} error={errors.cadence_syndic}
                hint="Tant que « à confirmer », la tâche de sortie n'est pas créée.">
                <div className="space-y-2">
                  <div className="grid grid-cols-[1fr_8rem] gap-2">
                    <ChoiceSelect id="syndic-exit" value={syndic.exit?.mode} options={SYNDIC_EXIT_MODES}
                      onChange={(v) => set('cadence_syndic', { ...syndic, exit: { ...syndic.exit, mode: v } })} />
                    <NumberInput id="syndic-exit-days" value={syndic.exit?.days} suffix="jours"
                      onChange={(v) => set('cadence_syndic', { ...syndic, exit: { ...syndic.exit, days: v === '' ? null : Number(v) } })} />
                  </div>
                  <CadenceTaskEditor idPrefix="syndic-exit-task" task={syndic.exit || {}} templateOptions={templateOptions}
                    onChange={(exit) => set('cadence_syndic', { ...syndic, exit })} />
                </div>
              </Field>
              <Field id="syndic-nomeeting" label="Sans date de réunion"
                hint="Cadence Standard + cette tâche (J+N après l'envoi). Renseignez la date de réunion sur la transaction pour la cadence Syndic.">
                <CadenceTaskEditor idPrefix="syndic-nomeeting" dayKey="day" task={syndic.no_meeting || { day: 0, type: 'email', title: 'Demander la date de réunion' }}
                  templateOptions={templateOptions} onChange={(no_meeting) => set('cadence_syndic', { ...syndic, no_meeting })} />
              </Field>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Après le message de sortie</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Field id="closing" label="Proposer la clôture (J+N après la sortie faite)" error={errors.cadence_closing}
                hint="Tâche créée quand la sortie est marquée faite et que la transaction est encore ouverte. Aucune clôture automatique.">
                <CadenceTaskEditor idPrefix="closing" dayKey="days" task={draft.cadence_closing || { days: 7, type: 'call', title: 'Proposer la clôture : pas de réponse' }}
                  templateOptions={templateOptions} onChange={(v) => set('cadence_closing', v)} />
              </Field>
              <p className="text-xs text-muted-foreground">« Réponse reçue » sur la transaction, l'acceptation, le refus, la perte ou le parquage arrêtent la cadence. Rien n'est envoyé automatiquement.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Proposer Toit Tranquille</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field id="tt-moment" label="Moment" pending={isPending(draft.tt_proposal)}
                hint="Tâche créée au passage à « Réalisé ». Toit Tranquille n'est jamais une ligne ni une formule du devis.">
                <ChoiceSelect id="tt-moment" value={draft.tt_proposal?.moment} options={TT_MOMENTS} onChange={(v) => setIn('tt_proposal', 'moment', v)} />
              </Field>
              <Field id="tt-channel" label="Canal par défaut">
                <ChoiceSelect id="tt-channel" value={draft.tt_proposal?.channel} options={TASK_TYPES} onChange={(v) => setIn('tt_proposal', 'channel', v)} />
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="motifs" className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Motifs de perte</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Motif</TableHead>
                    <TableHead className="w-28">Classe</TableHead>
                    <TableHead className="w-64">Précision</TableHead>
                    <TableHead className="w-24">Actif</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reasons.map((reason, index) => (
                    <TableRow key={reason.id || `new-${index}`}>
                      <TableCell>
                        <Input aria-label="Libellé du motif" value={reason.label} disabled={reason.meta?.import_only}
                          onChange={(event) => setReason(index, { ...reason, label: event.target.value })} />
                        {reason.meta?.import_only && <p className="mt-1 text-xs text-muted-foreground">Réservé à l'import, non sélectionnable.</p>}
                        {reason.meta?.exclude_kpi && <p className="mt-1 text-xs text-muted-foreground">Exclu des KPI du tableau de bord.</p>}
                      </TableCell>
                      <TableCell>
                        <ChoiceSelect id={`class-${index}`} value={reason.meta?.class} options={CLASS_OPTIONS}
                          onChange={(v) => setReason(index, { ...reason, meta: { ...reason.meta, class: v } })} />
                      </TableCell>
                      <TableCell>
                        <ChoiceSelect id={`req-${index}`} value={reason.meta?.requires || 'none'}
                          options={LOSS_REQUIREMENTS.map((o) => ({ ...o, value: o.value || 'none' }))}
                          onChange={(v) => setReason(index, { ...reason, meta: { ...reason.meta, requires: v === 'none' ? undefined : v } })} />
                      </TableCell>
                      <TableCell>
                        <SwitchRow id={`active-${index}`} checked={reason.active} label="" disabled={reason.meta?.import_only}
                          onChange={(v) => setReason(index, { ...reason, active: v })} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {reasonErrors.length > 0 && <p className="text-xs text-destructive">{reasonErrors.join(' · ')}</p>}
              <Button type="button" variant="outline" size="sm"
                onClick={() => setReasons((current) => [...current, { list: 'loss_reason', label: '', sort: (current.length + 1) * 10, active: true, meta: { class: 'KEEP' } }])}>
                <Plus className="h-4 w-4" /> Ajouter un motif
              </Button>
              <p className="text-xs text-muted-foreground">
                Un motif désactivé disparaît des nouvelles clôtures mais reste affiché sur les transactions déjà clôturées.
                La case « raison non confirmée par le client » est toujours disponible.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Zones « hors zone »</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field id="zone-countries" label="Pays dans la zone (codes ISO)" hint="Adresse de chantier hors de ces pays : le motif Hors zone (DQ) est suggéré.">
                <Input id="zone-countries" value={Array.isArray(draft.out_of_zone?.countries) ? draft.out_of_zone.countries.join(', ') : draft.out_of_zone?.countries ?? ''}
                  onChange={(event) => setIn('out_of_zone', 'countries', event.target.value)} />
              </Field>
              <Field id="zone-communes" label="Communes exclues (optionnel)">
                <Input id="zone-communes" value={Array.isArray(draft.out_of_zone?.communes) ? draft.out_of_zone.communes.join(', ') : draft.out_of_zone?.communes ?? ''}
                  onChange={(event) => setIn('out_of_zone', 'communes', event.target.value)} />
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="paliers">
          <Card>
            <CardHeader><CardTitle className="text-base">Paliers de remise</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {(draft.discount_tiers || []).map((tier, index) => (
                <div key={index} className="grid grid-cols-[4rem_1fr_9rem_auto] items-center gap-2">
                  <Badge variant="secondary" className="justify-center">P{index}</Badge>
                  <Input aria-label={`Libellé du palier ${index}`} value={tier.label ?? ''}
                    onChange={(event) => set('discount_tiers', draft.discount_tiers.map((t, i) => (i === index ? { ...t, label: event.target.value } : t)))} />
                  <NumberInput id={`tier-${index}`} value={tier.max_pct} suffix="% max"
                    onChange={(v) => set('discount_tiers', draft.discount_tiers.map((t, i) => (i === index ? { ...t, max_pct: v } : t)))} />
                  {index === 0 ? <span className="w-9" /> : (
                    <Button type="button" variant="ghost" size="icon" aria-label="Supprimer le palier"
                      onClick={() => set('discount_tiers', draft.discount_tiers.filter((_, i) => i !== index))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
              {errors.discount_tiers && <p className="text-xs text-destructive">{errors.discount_tiers}</p>}
              <Button type="button" variant="outline" size="sm"
                onClick={() => set('discount_tiers', [...(draft.discount_tiers || []), { label: '', max_pct: '' }])}>
                <Plus className="h-4 w-4" /> Ajouter un palier
              </Button>
              <p className="text-xs text-muted-foreground">
                Palier 0 = bonus sans baisse de prix. Une baisse en % exige une « phrase de prix » sur la transaction et une
                contrepartie autre que le bonus déjà inclus dans le devis.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="alertes">
          <Card>
            <CardHeader><CardTitle className="text-base">Alertes</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field id="alert-expiry" label="Alerte avant expiration du devis" error={errors.validity_alert_days}>
                <NumberInput id="alert-expiry" value={draft.validity_alert_days} suffix="jours avant" onChange={(v) => set('validity_alert_days', v)} />
              </Field>
              <Field id="dormant" label="Seuil « dormante » (sans contact réel)" error={errors.dormant_days}>
                <NumberInput id="dormant" value={draft.dormant_days} suffix="jours" onChange={(v) => set('dormant_days', v)} />
              </Field>
              <Field id="unsent" label="Devis prêt non envoyé" error={errors.ready_unsent_hours}>
                <NumberInput id="unsent" value={draft.ready_unsent_hours} suffix="heures" onChange={(v) => set('ready_unsent_hours', v)} />
              </Field>
              <Field id="won-stale" label="« Probablement gagnée, étape à mettre à jour »" error={errors.won_stale_days}>
                <NumberInput id="won-stale" value={draft.won_stale_days} suffix="jours" onChange={(v) => set('won_stale_days', v)} />
              </Field>
            </CardContent>
          </Card>
          <Card className="mt-4">
            <CardHeader><CardTitle className="text-base">Tableau de bord hebdomadaire</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field id="dash-target" label="Objectif € signés par devis créé" pending={draft.dashboard_target_per_quote === null || draft.dashboard_target_per_quote === undefined || draft.dashboard_target_per_quote === ''}
                hint="Affiché en comparaison sur le tableau de bord (CA-TDB-4)." error={errors.dashboard_target_per_quote}>
                <NumberInput id="dash-target" value={draft.dashboard_target_per_quote} suffix="€ HTVA / devis" onChange={(v) => set('dashboard_target_per_quote', v)} />
              </Field>
              <Field id="dash-baseline" label="Baseline (définition retenue)" pending={draft.dashboard_baseline?.value === null || draft.dashboard_baseline?.value === undefined || draft.dashboard_baseline?.value === ''}
                hint="Valeur de référence de la transition (CA-TDB-3), à saisir." error={errors.dashboard_baseline}>
                <NumberInput id="dash-baseline" value={draft.dashboard_baseline?.value} suffix="€ / devis" onChange={(v) => setIn('dashboard_baseline', 'value', v)} />
              </Field>
              <Field id="dash-baseline-quotes" label="Baseline : devis non brouillon de la cohorte">
                <NumberInput id="dash-baseline-quotes" value={draft.dashboard_baseline?.quotes} suffix="devis" onChange={(v) => setIn('dashboard_baseline', 'quotes', v)} />
              </Field>
              <Field id="dash-baseline-amount" label="Baseline : € HTVA signés de la cohorte">
                <NumberInput id="dash-baseline-amount" value={draft.dashboard_baseline?.amount_ht} suffix="€ HTVA" onChange={(v) => setIn('dashboard_baseline', 'amount_ht', v)} />
              </Field>
              <Field id="dash-baseline-period" label="Baseline : période de la cohorte">
                <Input id="dash-baseline-period" value={draft.dashboard_baseline?.period ?? ''} placeholder="ex. JJ/MM–JJ/MM/AAAA" onChange={(e) => setIn('dashboard_baseline', 'period', e.target.value)} />
              </Field>
              <Field id="dash-baseline-old" label="Ancienne définition (clones inclus)">
                <NumberInput id="dash-baseline-old" value={draft.dashboard_baseline?.old_value} suffix="€ / devis" onChange={(v) => setIn('dashboard_baseline', 'old_value', v)} />
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roles">
          <Card>
            <CardHeader><CardTitle className="text-base">Rôles CRM (profils existants)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Utilisateur</TableHead>
                    <TableHead>Rôle Novacam</TableHead>
                    <TableHead>Accès CRM</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.profiles || []).map((profile) => {
                    const role = crmRoleFor(profile.role);
                    return (
                      <TableRow key={profile.id}>
                        <TableCell>{profile.full_name || profile.email}</TableCell>
                        <TableCell>{profile.role}</TableCell>
                        <TableCell>{role ? <Badge>{ROLE_LABEL[role]}</Badge> : <span className="text-muted-foreground">Aucun</span>}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <p className="text-xs text-muted-foreground">
                Admin = admin CRM (paramètres, listes, modèles). Manager = commercial (tout le CRM sauf les paramètres).
                Les autres rôles n'ont pas accès au CRM. Pour ajouter un commercial, donnez-lui le rôle Manager dans la gestion
                des utilisateurs : aucun compte n'est créé ici.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="import">
          <Card>
            <CardHeader><CardTitle className="text-base">Export CSV complet (préparation de l'import HubSpot)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {EXPORT_TABLES.map((entry) => (
                  <Button key={entry.table} type="button" variant="outline" size="sm" disabled={exporting === entry.table} onClick={() => exportTable(entry)}>
                    <Download className="h-4 w-4" /> {entry.label}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Chaque export contient toutes les colonnes, dont hubspot_id, hubspot_created_at, hubspot_source et import_batch_id.
                UTF-8, séparateur « ; », lisible dans Excel. L'import lui-même est un lot ultérieur.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    );
  }

  return (
    <DashboardLayout>
      <Helmet><title>Paramètres du CRM | Novacam</title></Helmet>
      <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">CRM › Paramètres</p>
            <h1 className="text-2xl font-semibold tracking-tight">Paramètres du CRM</h1>
          </div>
          <div className="flex items-center gap-3">
            {dirty && !hasErrors && <span className="text-xs text-muted-foreground">Modifications non enregistrées</span>}
            {hasErrors && <span className="text-xs text-destructive">Corrigez les champs en erreur</span>}
            <Button type="button" onClick={save} disabled={!dirty || hasErrors || saving}>
              <Save className="h-4 w-4" /> {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
        {body}
      </div>
    </DashboardLayout>
  );
};

export default CrmSettingsPage;
