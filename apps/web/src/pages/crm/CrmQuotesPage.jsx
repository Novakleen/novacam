import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { contactDisplayName } from '@/lib/crm/contacts';
import { euro, shortDate } from '@/lib/crm/format';
import { QUOTE_STATUS_TONE } from '@/lib/crm/quotes';
import { matchesText } from '@/lib/crm/views';

/** Liste des devis (accès depuis la navigation CRM ; création depuis une transaction). */
const CrmQuotesPage = () => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    crm.records.listQuotes().then(setRows).catch((e) => {
      console.error(e);
      setRows([]);
    });
  }, [crm.records]);
  const shown = (rows || []).filter((r) => (!status || r.status === status)
    && matchesText(q, [r.number, r.title, r.deal?.name, contactDisplayName(r.contact || {}), r.company?.name]));
  return (
    <CrmShell title="Devis" breadcrumb="CRM › Devis">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Rechercher un devis" className="h-9 max-w-xs" placeholder="N°, titre, transaction, contact" value={q} onChange={(e) => setQ(e.target.value)} />
        <ListSelect ariaLabel="Statut" className="h-9 w-44" value={status} options={crm.options('quote_status')} allLabel="Statut : tous" onChange={setStatus} />
        <span className="ml-auto self-center text-sm text-muted-foreground">{shown.length} devis · nouveau devis : depuis la fiche transaction</span>
      </div>
      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>N°</TableHead><TableHead>Titre</TableHead><TableHead>Transaction</TableHead><TableHead>Contact</TableHead>
              <TableHead>Statut</TableHead><TableHead className="text-right">Montant HTVA</TableHead><TableHead>Validité</TableHead><TableHead>Envoyé le</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Chargement…</TableCell></TableRow>}
            {rows && !shown.length && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Aucun devis.</TableCell></TableRow>}
            {shown.map((r) => (
              <TableRow key={r.id} className="cursor-pointer hover:bg-muted/50" onClick={() => navigate(crm.path(`/devis/${r.id}`))}>
                <TableCell className="font-medium">{r.number}{r.version > 1 ? ` (v${r.version})` : ''}</TableCell>
                <TableCell>{r.title}</TableCell>
                <TableCell>{r.deal?.name}</TableCell>
                <TableCell>{contactDisplayName(r.contact || {})}</TableCell>
                <TableCell><Badge variant={QUOTE_STATUS_TONE[r.status]}>{crm.label('quote_status', r.status)}</Badge></TableCell>
                <TableCell className="text-right">{r.amount_ht !== null && r.amount_ht !== undefined ? euro(r.amount_ht) : '—'}</TableCell>
                <TableCell>{r.validity_date ? shortDate(`${r.validity_date}T12:00:00Z`) : '—'}</TableCell>
                <TableCell>{shortDate(r.sent_at)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </CrmShell>
  );
};

export default CrmQuotesPage;
