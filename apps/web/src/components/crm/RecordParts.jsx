import React from 'react';
import { useCrm } from '@/components/crm/CrmContext';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { contactDisplayName } from '@/lib/crm/contacts';
import { euro, shortDate } from '@/lib/crm/format';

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

/** Transactions liées (lecture ; la fiche transaction arrive au lot 1.3). */
export const DealsTable = ({ deals, contactsById = null }) => {
  const crm = useCrm();
  if (!deals.length) return <Empty>Aucune transaction.</Empty>;
  return (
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
          {deals.map((d) => (
            <TableRow key={d.id}>
              <TableCell className="font-medium">{d.name}{d.is_test && <Badge variant="outline" className="ml-2">test</Badge>}</TableCell>
              {contactsById && <TableCell>{contactDisplayName(contactsById[d.contact_id])}</TableCell>}
              <TableCell><StageBadge deal={d} /></TableCell>
              <TableCell className="text-right">{d.amount_ht !== null && d.amount_ht !== undefined ? euro(d.amount_ht) : '—'}</TableCell>
              <TableCell>{crm.profileName(d.owner_id)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};

export const QuotesTable = ({ quotes }) => {
  const crm = useCrm();
  if (!quotes.length) return <Empty>Aucun devis.</Empty>;
  return (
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
          {quotes.map((q) => (
            <TableRow key={q.id}>
              <TableCell className="font-medium">{q.number || 'brouillon'}</TableCell>
              <TableCell>{q.title}</TableCell>
              <TableCell><Badge variant="secondary">{crm.label('quote_status', q.status)}</Badge></TableCell>
              <TableCell className="text-right">{q.amount_ht !== null && q.amount_ht !== undefined ? euro(q.amount_ht) : '—'}</TableCell>
              <TableCell>{shortDate(q.sent_at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};

export const TasksList = ({ tasks }) => {
  const crm = useCrm();
  if (!tasks.length) return <Empty>Aucune tâche ouverte.</Empty>;
  return (
    <ul className="space-y-1 text-sm">
      {tasks.map((t) => (
        <li key={t.id} className="flex gap-2 rounded-md border px-3 py-2">
          <span>☐ {t.title}</span>
          <span className="ml-auto text-muted-foreground">{shortDate(t.due_date)} · {crm.profileName(t.owner_id)}</span>
        </li>
      ))}
    </ul>
  );
};
