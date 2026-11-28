import React, { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { quoteContext, useQuoteData } from '@/components/crm/useQuoteData';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EDITABLE_STATUSES, money, renderQuote, snapshotDoc } from '@/lib/crm/quotes';

// Intitulés propres à l'écran ; tous les textes viennent du modèle de devis (variante syndic).
const HEAD = {
  fr: { kicker: 'Dossier pour le conseil de copropriété', decide: 'Décision à prendre par le conseil', surface: 'Surface mesurée', vat: 'TVA', payment: 'Paiement',
    option: 'Option', ht: 'HTVA', ttc: 'TVAC', guarantee: 'Garanties', insurance: 'Assurance et références', faq: 'Questions fréquentes du conseil', draft: 'BROUILLON', rec: 'recommandée' },
  nl: { kicker: 'Dossier voor de raad van mede-eigendom', decide: 'Beslissing van de raad', surface: 'Gemeten oppervlakte', vat: 'Btw', payment: 'Betaling',
    option: 'Optie', ht: 'excl. btw', ttc: 'incl. btw', guarantee: 'Garanties', insurance: 'Verzekering en referenties', faq: 'Veelgestelde vragen van de raad', draft: 'ONTWERP', rec: 'aanbevolen' },
  en: { kicker: 'File for the co-ownership board', decide: 'Decision for the board', surface: 'Measured area', vat: 'VAT', payment: 'Payment',
    option: 'Option', ht: 'excl. VAT', ttc: 'incl. VAT', guarantee: 'Guarantees', insurance: 'Insurance and references', faq: 'Board FAQ', draft: 'DRAFT', rec: 'recommended' },
};

const block = (doc, key) => doc.blocks.find((b) => b.key === key);
const item = (doc, key, itemKey) => block(doc, key)?.items.find((i) => i.key === itemKey)?.text || '';

/** CA-DEV-12 : dossier conseil d'une page A4, généré depuis le même devis (variante syndic). */
export const DossierDocument = ({ doc, logo }) => {
  const lang = doc.lang || 'fr';
  const h = HEAD[lang] || HEAD.fr;
  const v = doc.vars || {};
  const guarantee = block(doc, 'guarantee')?.items || [];
  const proofs = block(doc, 'proofs')?.items || [];
  const faq = block(doc, 'faq')?.items || [];
  return (
    <section className="dossier-print quote-page relative mx-auto flex min-h-[1123px] w-[794px] flex-col gap-4 bg-white p-12 text-[13px] leading-snug text-slate-800 shadow print:shadow-none" data-testid="dossier-page">
      {doc.draft && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" aria-hidden>
          <span className="rotate-[-30deg] text-[120px] font-black tracking-widest text-red-500/15">{h.draft}</span>
        </div>
      )}
      <header className="flex items-center justify-between border-b pb-3">
        {logo ? <img src={logo} alt="Novakleen" className="h-7" /> : <span className="font-bold">NOVAKLEEN</span>}
        <span className="text-xs uppercase tracking-wide text-slate-500">{h.kicker} · {v.numero}</span>
      </header>
      <div className="space-y-1">
        <p className="text-xs uppercase tracking-wide text-slate-500">{h.decide}</p>
        <h2 className="text-2xl font-black uppercase leading-tight">{item(doc, 'result', 'offer_name') || v.nom_offre}<br />{v.adresse}</h2>
        <p>{item(doc, 'result', 'result_phrase')}</p>
      </div>
      {(item(doc, 'result', 'banner') || item(doc, 'validity', 'validity')) && (
        <div className="rounded bg-blue-700 px-4 py-2 font-semibold text-white">{item(doc, 'result', 'banner') || item(doc, 'validity', 'validity')}</div>
      )}
      <div className="grid grid-cols-[3fr,2fr] gap-3">
        <div className="flex min-h-[90px] items-center justify-center rounded border border-dashed bg-slate-50 p-2 text-center text-xs text-slate-500">{item(doc, 'measure', 'measure') || '—'}</div>
        <div className="space-y-1 rounded border p-3 text-xs">
          {v.surface_m2 !== '' && <p>{h.surface} : <b>{v.surface_m2} m²</b></p>}
          <p>{h.payment} : {v['conditions.paiement']}</p>
          <p>{h.vat} <b>{v.taux_tva}</b></p>
        </div>
      </div>
      <div className={`grid gap-3 ${doc.formulas.length > 2 ? 'grid-cols-3' : doc.formulas.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {doc.formulas.map((f, i) => (
          <div key={i} className={`rounded border p-3 ${f.recommended ? 'border-2 border-blue-700' : ''}`}>
            <p className="text-xs uppercase text-slate-500">{h.option} {i + 1} · {f.name}{f.recommended ? ` · ${h.rec}` : ''}</p>
            <p className="text-xl font-bold">{money(f.totals.ht, lang)} <span className="text-xs font-normal">{h.ht} · {h.ttc} {money(f.totals.ttc, lang)}</span></p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="rounded border p-3">
          <p className="mb-1 font-semibold uppercase">{h.guarantee}</p>
          {guarantee.map((i) => <p key={i.key}>{i.text}</p>)}
        </div>
        <div className="rounded border p-3">
          <p className="mb-1 font-semibold uppercase">{h.insurance}</p>
          {proofs.map((i) => <p key={i.key}>{i.text}</p>)}
        </div>
      </div>
      {faq.length > 0 && (
        <div className="text-xs">
          <p className="mb-1 font-semibold uppercase">{h.faq}</p>
          <table className="w-full">
            <tbody>
              {faq.map((i) => (
                <tr key={i.key} className="border-b align-top">
                  <td className="w-2/5 py-1 pr-3 font-medium">{i.title}</td>
                  <td className="py-1">{i.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <footer className="mt-auto flex justify-between border-t pt-2 text-xs text-slate-500">
        <span>Novakleen</span><span>{v.numero}</span>
      </footer>
    </section>
  );
};

/** Écran 11 : dossier conseil (variante syndic), téléchargement via l'impression du navigateur. */
const CrmQuoteDossierPage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { loading, quote, templates, logo } = useQuoteData(id);
  const frozen = !!quote && !EDITABLE_STATUSES.includes(quote.status) && !!quote.snapshot?.blocks;
  const ctx = useMemo(() => (quote ? quoteContext(crm, quote, templates) : null), [crm, quote, templates]);
  const doc = useMemo(() => {
    if (!quote) return null;
    return frozen ? snapshotDoc(quote.snapshot, quote) : renderQuote({ ...ctx, lang: quote.language });
  }, [quote, frozen, ctx]);

  if (loading) return <CrmShell title="Dossier conseil"><p className="text-sm text-muted-foreground">Chargement…</p></CrmShell>;
  if (!quote) return <CrmShell title="Devis introuvable"><p className="text-sm">Ce devis n’existe pas.</p></CrmShell>;

  return (
    <CrmShell
      title="Dossier conseil (variante syndic)"
      breadcrumb={<><Link className="hover:underline" to={crm.path(`/devis/${quote.id}`)}>Devis {quote.number}</Link> › Dossier conseil</>}
      actions={(
        <>
          <Button variant="outline" onClick={() => window.print()}><Download className="mr-1 h-4 w-4" />Télécharger le PDF</Button>
          <Button variant="ghost" onClick={() => navigate(crm.path(`/devis/${quote.id}`))}>Retour à l’éditeur</Button>
        </>
      )}
    >
      <style>{'@media print { @page { size: A4; margin: 0 } body * { visibility: hidden } .dossier-print, .dossier-print * { visibility: visible } .dossier-print { position: absolute; left: 0; top: 0 } }'}</style>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{quote.variant === 'syndic' ? 'Variante Syndic / copropriété' : 'Variante standard'}</Badge>
        <span>Généré depuis le devis {quote.number} · 1 page A4 · langue {quote.language.toUpperCase()}{frozen ? ' · contenu figé à l’envoi' : ''}</span>
      </div>
      {quote.variant !== 'syndic' && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Ce devis n’est pas en variante syndic : le dossier conseil est prévu pour les copropriétés (pas de FAQ du conseil).</p>}
      {doc.draft && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <p className="font-semibold">Dossier « BROUILLON » — mêmes éléments bloquants que le devis :</p>
          <ul className="list-disc pl-4">{doc.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg bg-slate-200 p-6">
        <DossierDocument doc={doc} logo={logo} />
      </div>
    </CrmShell>
  );
};

export default CrmQuoteDossierPage;
