import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { TASK_TYPES } from '@/lib/crm/settings';

export const PendingBadge = ({ show }) =>
  show ? (
    <Badge variant="outline" className="ml-2 border-amber-300 bg-amber-50 text-amber-800 font-normal">
      à confirmer
    </Badge>
  ) : null;

export const Field = ({ id, label, pending = false, hint, error, children }) => (
  <div className="space-y-1.5">
    <Label htmlFor={id} className="flex items-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {label}
      <PendingBadge show={pending} />
    </Label>
    {children}
    {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
    {error && <p className="text-xs text-destructive">{error}</p>}
  </div>
);

export const NumberInput = ({ id, value, onChange, placeholder = 'vide', suffix }) => (
  <div className="flex items-center gap-2">
    <Input
      id={id}
      inputMode="decimal"
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
    {suffix && <span className="text-sm text-muted-foreground whitespace-nowrap">{suffix}</span>}
  </div>
);

export const ChoiceSelect = ({ id, value, options, onChange }) => (
  <Select value={value ?? ''} onValueChange={onChange}>
    <SelectTrigger id={id}>
      <SelectValue placeholder="Choisir" />
    </SelectTrigger>
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value}>
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

export const SwitchRow = ({ id, checked, onChange, label, disabled = false }) => (
  <div className="flex items-center gap-3">
    <Switch id={id} checked={!!checked} onCheckedChange={onChange} disabled={disabled} aria-label={label || undefined} />
    <Label htmlFor={id} className="text-sm font-normal">{label}</Label>
  </div>
);

/** Éditeur des étapes d'une cadence (délai, type, titre, sortie). */
export const CadenceStepsEditor = ({ idPrefix, steps, onChange, allowExit = true }) => {
  const update = (index, patch) => onChange(steps.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  return (
    <div className="space-y-2">
      {steps.length === 0 && <p className="text-sm text-muted-foreground">Aucune étape.</p>}
      {steps.map((step, index) => (
        <div key={index} className="grid grid-cols-[5.5rem_8rem_1fr_auto_auto] items-center gap-2">
          <NumberInput
            id={`${idPrefix}-day-${index}`}
            value={step.day}
            suffix="j"
            onChange={(v) => update(index, { day: v === '' ? null : Number(v) })}
          />
          <ChoiceSelect id={`${idPrefix}-type-${index}`} value={step.type} options={TASK_TYPES} onChange={(v) => update(index, { type: v })} />
          <Input
            aria-label={`Titre de l'étape ${index + 1}`}
            value={step.title ?? ''}
            onChange={(event) => update(index, { title: event.target.value })}
          />
          {allowExit ? (
            <SwitchRow id={`${idPrefix}-exit-${index}`} checked={step.exit} label="sortie" onChange={(v) => update(index, { exit: v })} />
          ) : <span />}
          <Button type="button" variant="ghost" size="icon" aria-label="Supprimer l'étape" onClick={() => onChange(steps.filter((_, i) => i !== index))}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...steps, { day: null, type: 'email', title: '' }])}>
        <Plus className="h-4 w-4" /> Ajouter une étape
      </Button>
    </div>
  );
};
