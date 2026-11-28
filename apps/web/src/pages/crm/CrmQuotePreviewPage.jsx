import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, Send } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import QuoteDocument from '@/components/crm/QuoteDocument';
import { quoteContext, sendPatch, useQuoteData } from '@/components/crm/useQuoteData';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { crmErrorMessage } from '@/lib/crm/pipeline';
import { EDITABLE_STATUSES, LANGS, renderQuote, snapshotDoc } from '@/lib/crm/quotes';

/** Écran 10 : aperçu PDF A4 (FR/NL/EN), téléchargement via l'impression du navigateur. */
const CrmQuotePreviewPage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { loading, quote, templates, logo, reload } = useQuoteData(id);
  const [lang, setLang] = useState(null);
  const frozen = !!quote && !EDITABLE_STATUSES.includes(quote.status) && !!quote.snapshot;
  const current = lang || quote?.language || 'fr';
  const ctx = useMemo(() => (quote ? quoteContext(crm, quote, templates) : null), [crm, quote, templates]);
  const doc = useMemo(() => {
    if (!quote) return null;
    if (frozen) return snapshotDoc(quote.snapshot, quote);
    return renderQuote({ ...ctx, lang: current });
  }, [quote, frozen, ctx, current]);

  if (loading) return <CrmShell title="Aperçu PDF du devis"><p className="text-sm text-muted-foreground">Chargement…</p></CrmShell>;
  if (!quote) return <CrmShell title="Devis introuvable"><p className="text-sm">Ce devis n’existe pas.</p></CrmShell>;

  const editable = EDITABLE_STATUSES.includes(quote.status);
  const send = async () => {
    const { blockers, patch } = sendPatch(ctx);
    if (blockers.length) {
      toast({ variant: 'destructive', title: '« Envoyé » refusé', description: blockers.join(' · ') });
      return;
    }
    try {
      await crm.records.updateQuote(quote.id, patch);
      toast({ title: 'Devis marqué « Envoyé » : contenu et PDF figés' });
      await reload();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: crmErrorMessage(error) });
    }
  };

  return (
    <CrmShell
      title="Aperçu PDF du devis"
      breadcrumb={<><Link className="hover:underline" to={crm.path(`/transactions/${quote.deal_id}`)}>{quote.deal?.name}</Link> › <Link className="hover:underline" to={crm.path(`/devis/${quote.id}`)}>Devis {quote.number}</Link> › Aperçu PDF</>}
      actions={(
        <>
          {LANGS.map((l) => (
            <Button key={l} size="sm" variant={current === l ? 'default' : 'outline'} disabled={frozen && l !== quote.language} onClick={() => setLang(l)}>{l.toUpperCase()}</Button>
          ))}
          <Button variant="outline" onClick={() => window.print()}><Download className="mr-1 h-4 w-4" />Télécharger le PDF</Button>
          {editable && <Button onClick={send}><Send className="mr-1 h-4 w-4" />Marquer envoyé</Button>}
          <Button variant="ghost" onClick={() => navigate(crm.path(`/devis/${quote.id}`))}>Retour à l’éditeur</Button>
        </>
      )}
    >
      <style>{'@media print { @page { size: A4; margin: 0 } body * { visibility: hidden } .quote-print, .quote-print * { visibility: visible } .quote-print { position: absolute; left: 0; top: 0 } .quote-page { break-after: page } }'}</style>
      {frozen ? (
        <p className="rounded-md border bg-muted p-2 text-xs">Devis {crm.label('quote_status', quote.status).toLowerCase()} : PDF figé à l’envoi (langue {quote.language.toUpperCase()}){quote.status === 'expire' ? ' · validité dépassée' : ''}.</p>
      ) : doc.blockers.length ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="preview-blockers">
          <p className="font-semibold">PDF « BROUILLON » — envoi bloqué ({current.toUpperCase()}) :</p>
          <ul className="list-disc pl-4">{doc.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      ) : (
        <p className="w-fit rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs text-emerald-900">
          Prêt à envoyer{quote.clean_roof_guarantee ? ' — garantie « toit propre » cochée' : ''} — pas d’élément bloquant visible ({current.toUpperCase()})
        </p>
      )}
      <div className="overflow-x-auto rounded-lg bg-slate-200 p-6">
        <QuoteDocument doc={doc} number={quote.number} logo={logo} />
      </div>
    </CrmShell>
  );
};

export default CrmQuotePreviewPage;
