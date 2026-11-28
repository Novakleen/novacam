import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { contactDisplayName } from '@/lib/crm/contacts';
import { euro, shortDate } from '@/lib/crm/format';
import { matchesText } from '@/lib/crm/views';

export const InfoCard = ({ title, children }) => (
  <Card>
    <CardHeader className="p-4 pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
    <CardContent className="space-y-2 p-4 pt-0">{children}</CardContent>
  </Card>
);

export const InfoRow = ({ label, value }) => (
  <div>
    <div className="text-xs uppercase leading-5 tracking-wide text-muted-foreground">{label}</div>
    <div className="text-sm leading-5">{value || '—'}</div>
  </div>
);

const FAMILY_VARIANT = { won: 'default', lost: 'destructive', parked: 'outline', open: 'secondary' };

export const StageBadge = ({ deal }) => {
  const crm = useCrm();
  const family = crm.stageFamily(deal.stage);
  const reason = family === 'lost' && deal.loss_reason ? ` · ${crm.label('loss_reason', deal.loss_reason)}` : '';
  return <Badge variant={FAMILY_VARIANT[family] || 'secondary'}>{crm.label('stage', deal.stage)}{reason}</Badge>;
};

const Empty = ({ children }) => <p className="py-4 text-sm text-muted-foreground">{children}</p>;

/** Recherche locale des listes liées (CA-REC-5) : reste sur la fiche. */
export const LinkedSearch = ({ value, onChange, label }) => (
  <Input aria-label={label} className="h-9 w-56" placeholder="Rechercher dans la liste" value={value} onChange={(e) => onChange(e.target.value)} />
);

/** Transactions liées, avec recherche, filtres étape et owner (CA-REC-5) ; clic = fiche transaction. */
export const DealsTable = ({ deals, contactsById = null }) => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [owner, setOwner] = useState('');
  const contactName = (d) => contactDisplayName(contactsById?.[d.contact_id] || d.contact);
  const shown = deals.filter((d) => (!stage || d.stage === stage) && (!owner || d.owner_id === owner)
    && matchesText(q, [d.name, contactName(d), crm.label('stage', d.stage), d.site_city]));
  if (!deals.length) return <Empty>Aucune transaction.</Empty>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <LinkedSearch label="Rechercher une transaction liée" value={q} onChange={setQ} />
        <ListSelect ariaLabel="Filtrer par étape" className="h-9 w-48" value={stage} options={crm.options('stage')} allLabel="Étape : toutes" onChange={setStage} />
        <ListSelect ariaLabel="Filtrer par owner" className="h-9 w-40" value={owner} options={crm.owners} allLabel="Owner : tous" onChange={setOwner} />
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Transaction</TableHead>
              {contactsById && <TableHead>Contact</TableHead>}
              <TableHead>Étape</TableHead>
              <TableHead className="text-right">Montant HTVA</TableHead>
              <TableHead>Owner</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Aucun résultat.</TableCell></TableRow>}
            {shown.map((d) => (
              <TableRow key={d.id} className="cursor-pointer" onClick={() => navigate(crm.path(`/transactions/${d.id}`))}>
                <TableCell className="font-medium">{d.name}{d.is_test && <Badge variant="outline" className="ml-2">test</Badge>}</TableCell>
                {contactsById && <TableCell>{contactName(d)}</TableCell>}
                <TableCell><StageBadge deal={d} /></TableCell>
                <TableCell className="text-right">{d.amount_ht !== null && d.amount_ht !== undefined ? euro(d.amount_ht) : '—'}</TableCell>
                <TableCell>{crm.profileName(d.owner_id)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export const QuotesTable = ({ quotes }) => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  if (!quotes.length) return <Empty>Aucun devis.</Empty>;
  const shown = quotes.filter((x) => matchesText(q, [x.number, x.title, crm.label('quote_status', x.status)]));
  return (
    <div className="space-y-2">
      <LinkedSearch label="Rechercher un devis lié" value={q} onChange={setQ} />
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>N°</TableHead>
            <TableHead>Titre</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead className="text-right">Montant HTVA</TableHead>
            <TableHead>Envoyé le</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.length === 0 && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Aucun résultat.</TableCell></TableRow>}
          {shown.map((q) => (
            <TableRow key={q.id} className="cursor-pointer hover:bg-muted/50" onClick={() => navigate(crm.path(`/devis/${q.id}`))}>
              <TableCell className="font-medium">{q.number || 'brouillon'}{q.version > 1 ? ` (v${q.version})` : ''}</TableCell>
              <TableCell>{q.title}</TableCell>
              <TableCell><Badge variant={['expire', 'refuse'].includes(q.status) ? 'destructive' : 'secondary'}>{crm.label('quote_status', q.status)}</Badge></TableCell>
              <TableCell className="text-right">{q.amount_ht !== null && q.amount_ht !== undefined ? euro(q.amount_ht) : '—'}</TableCell>
              <TableCell>{shortDate(q.sent_at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    </div>
  );
};
