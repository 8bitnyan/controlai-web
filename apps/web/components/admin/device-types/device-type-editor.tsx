'use client';

import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, FormProvider, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BreakingChangeModal } from './breaking-change-modal';
import { trpc } from '@/lib/trpc/client';
import { PortSectionsEditor } from './port-sections-editor';
import { TagChipInput } from '@/components/ui/tag-chip-input';
import { ConfigSchemaFieldBuilder } from './config-schema-field-builder';
import { NodeLivePreview } from './node-live-preview';
import { DeviceTypeSchema } from '@controlai-web/shared-types';
import { cn } from '@/lib/utils';
import IconPicker from '@/components/ui/icon-picker';
import { DeviceTypeMultiSelect } from './device-type-multi-select';

const DEFAULT_NEW_VALUE: any = { id: '', displayName: '', manufacturer: '', model: '', category: 'sensor', source: 'CUSTOM', tags: [], ports: [], defaultSignal: undefined, visual: { icon: 'Cpu', color: '#6366f1' }, constraints: { minIntervalMs: 100 }, registrationHints: { expectedChildTypeIds: [] }, configSchema: { fields: [] }, displayNameI18n: { ko: '', en: '' } };
const sections = ['identity', 'ports', 'tags-connections', 'visual', 'default-signal', 'constraints', 'config-schema', 'i18n', 'history'] as const;

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function DeviceTypeEditor({ mode, initialValue }: { mode: 'new' | 'edit'; initialValue: any; knownTags?: string[] }) {
  const router = useRouter();
  const normalizedInitial = useMemo(() => {
    if (mode === 'new') return DEFAULT_NEW_VALUE;
    const m = initialValue?.manifest ?? initialValue;
    return { ...m, visual: { icon: m?.visual?.icon ?? m?.visual?.iconRef ?? 'Cpu', color: m?.visual?.color ?? m?.visual?.accentColor ?? '#6366f1' }, displayNameI18n: { ko: m?.displayNameI18n?.ko ?? '', en: m?.displayNameI18n?.en ?? '', ...(m?.displayNameI18n ?? {}) } };
  }, [initialValue, mode]);
  // No zodResolver here: the editor carries admin-UI-only fields (source, tags, configSchema, visual.icon/color)
  // that the strict DeviceTypeSchema would reject. We sanitize + validate at the save boundary instead.
  const form = useForm<any>({ defaultValues: normalizedInitial });
  const value = useWatch({ control: form.control });
  useFieldArray({ control: form.control, name: 'ports' });
  const [open, setOpen] = useState(false);
  const [openSections, setOpenSections] = useState(['identity', 'ports', 'tags-connections']);
  const [issues, setIssues] = useState<any[]>([]);
  const createMutation = trpc.deviceType.create.useMutation();
  const updateMutation = trpc.deviceType.update.useMutation();
  const versionsQuery = (trpc.deviceType.listVersions.useQuery as any)({ id: value?.id ?? '' }, { enabled: mode === 'edit' && Boolean(value?.id) });
  const restoreVersionMutation = (trpc.deviceType.restoreVersion.useMutation as any)();

  const openErrorSection = () => {
    const errorKeys = Object.keys(form.formState.errors ?? {});
    const sectionFieldMap: Record<string, string[]> = {
      identity: ['id', 'displayName', 'manufacturer', 'model', 'category', 'source'],
      ports: ['ports'],
      'tags-connections': ['tags'],
      visual: ['visual'],
      'default-signal': ['defaultSignal'],
      constraints: ['constraints', 'registrationHints'],
      'config-schema': ['configSchema'],
      i18n: ['displayNameI18n'],
      history: [],
    };
    const firstKey = sections.find((key) =>
      (sectionFieldMap[key] ?? []).some((field) => errorKeys.includes(field)),
    );
    if (!firstKey) return;
    if (!openSections.includes(firstKey)) setOpenSections((prev) => [...prev, firstKey]);
    document.getElementById(`section-${firstKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const save = async (confirmBreaking = false, changeNote?: string) => {
    // Strip admin-UI-only fields not in DeviceTypeSchema (strict).
    const { source, tags, configSchema, ...rest } = value ?? {};
    void source; void tags; void configSchema;
    // Strip empty/NaN numeric constraints so optional fields stay optional.
    const cleanConstraints = Object.fromEntries(
      Object.entries(rest.constraints ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined && !(typeof v === 'number' && Number.isNaN(v))),
    );
    if (cleanConstraints.minIntervalMs === undefined) cleanConstraints.minIntervalMs = 100;
    const cleanRegHints = Object.fromEntries(
      Object.entries(rest.registrationHints ?? {}).filter(([, v]) => {
        if (Array.isArray(v)) return v.length > 0;
        return v !== '' && v !== null && v !== undefined && !(typeof v === 'number' && Number.isNaN(v));
      }),
    );
    const payload = {
      ...rest,
      visual: { iconRef: value?.visual?.icon, accentColor: value?.visual?.color },
      constraints: cleanConstraints,
      registrationHints: cleanRegHints,
    };
    if (mode === 'new') {
      await createMutation.mutateAsync({ manifest: payload });
      router.push('/admin/device-types');
      return;
    }

    await updateMutation.mutateAsync({ id: value?.id ?? initialValue?.id ?? initialValue?.deviceTypeId, manifest: payload, confirmBreaking, changeNote });
    router.push('/admin/device-types');
  };

  return (
    <FormProvider {...form}>
      <div className="space-y-6">
        <div className="sticky top-0 z-20 -mx-6 border-b bg-background/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex items-center justify-end gap-2">
          <Button onClick={async () => {
            try {
              await save();
            } catch (e: any) {
              const code = e?.data?.code ?? e?.data?.zodError?.code;
              if (code === 'BREAKING_CHANGE_REQUIRES_CONFIRM') {
                const payload = e?.data ?? e?.shape?.data ?? {};
                setIssues(payload.breakingIssues ?? []);
                setOpen(true);
                return;
              }
              const zodIssues: Array<{ path: (string | number)[]; message: string }> = e?.data?.zodError?.issues ?? e?.shape?.data?.zodError?.issues ?? [];
              if (zodIssues.length > 0) {
                console.error('[deviceType save] validation errors', zodIssues);
                window.alert(zodIssues.map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('\n'));
                openErrorSection();
                return;
              }
              console.error('[deviceType save] unexpected error', e);
              window.alert(`Save failed: ${e?.message ?? 'Unknown error'}`);
            }
          }} disabled={createMutation.isPending || updateMutation.isPending}>Save</Button>
          <Button variant="outline" asChild><Link href="/admin/device-types">Cancel</Link></Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="space-y-4">
            <Accordion type="multiple" value={openSections} onValueChange={setOpenSections}>
              <AccordionItem className="rounded-lg border bg-card" value="identity" id="section-identity"><AccordionTrigger className="px-5 py-4 text-base font-semibold">Identity</AccordionTrigger><AccordionContent className="space-y-5 px-5 pb-5 pt-1"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="id"><Input {...form.register('id')} /></Field><Field label="displayName"><Input {...form.register('displayName')} /></Field><Field label="manufacturer"><Input {...form.register('manufacturer')} /></Field><Field label="model"><Input {...form.register('model')} /></Field><Field label="category" className="sm:col-span-2"><Select value={value?.category} onValueChange={(next) => form.setValue('category', next)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring'].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></Field><Field label="source" className="sm:col-span-2"><Input readOnly value={value?.source ?? ''} /></Field></div></AccordionContent></AccordionItem>
              <AccordionItem className="rounded-lg border bg-card" value="ports" id="section-ports"><AccordionTrigger className="px-5 py-4 text-base font-semibold">Ports</AccordionTrigger><AccordionContent className="px-5 pb-5 pt-1"><PortSectionsEditor /></AccordionContent></AccordionItem>
              <AccordionItem className="rounded-lg border bg-card" value="tags-connections" id="section-tags-connections"><AccordionTrigger className="px-5 py-4 text-base font-semibold">Tags & Connections</AccordionTrigger><AccordionContent className="space-y-5 px-5 pb-5 pt-1"><Field label="Tags" hint="Top-level tags categorize this device type (e.g., 'industrial', 'vibration')."><TagChipInput value={value?.tags ?? []} onChange={(next) => form.setValue('tags', next)} /></Field></AccordionContent></AccordionItem>
              <AccordionItem className="rounded-lg border bg-card" value="visual" id="section-visual"><AccordionTrigger className="px-5 py-4 text-base font-semibold">Visual</AccordionTrigger><AccordionContent className="space-y-5 px-5 pb-5 pt-1"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="icon" hint="Pick a Lucide icon"><IconPicker value={value?.visual?.icon ?? 'Cpu'} onChange={(name) => form.setValue('visual.icon', name)} /></Field><Field label="color"><div className="flex items-center gap-2"><Input type="color" className="h-10 w-14 p-1" value={value?.visual?.color ?? '#6366f1'} onChange={(e) => form.setValue('visual.color', e.target.value)} /><Input {...form.register('visual.color')} /></div></Field></div></AccordionContent></AccordionItem>
              {value?.category === 'sensor' ? (
                <AccordionItem className="rounded-lg border bg-card" value="default-signal" id="section-default-signal">
                  <AccordionTrigger className="px-5 py-4 text-base font-semibold">Default Signal</AccordionTrigger>
                  <AccordionContent className="space-y-5 px-5 pb-5 pt-1">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Field label="rateMs" hint="Sample rate in milliseconds">
                        <Input type="number" min={1} placeholder="1000" {...form.register('defaultSignal.rateMs', { valueAsNumber: true })} />
                      </Field>
                      <Field label="format" hint="Wire payload format">
                        <Select value={value?.defaultSignal?.format ?? ''} onValueChange={(next) => form.setValue('defaultSignal.format', next)}>
                          <SelectTrigger><SelectValue placeholder="Choose…" /></SelectTrigger>
                          <SelectContent>
                            {['json', 'cbor', 'binary'].map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field label="units" hint="e.g. V, °C, kPa">
                        <Input placeholder="V" {...form.register('defaultSignal.units')} />
                      </Field>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <Field label="range min">
                        <Input type="number" {...form.register('defaultSignal.range.min', { valueAsNumber: true })} />
                      </Field>
                      <Field label="range max">
                        <Input type="number" {...form.register('defaultSignal.range.max', { valueAsNumber: true })} />
                      </Field>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ) : null}
              <AccordionItem className="rounded-lg border bg-card" value="constraints" id="section-constraints">
                <AccordionTrigger className="px-5 py-4 text-base font-semibold">Constraints & Registration</AccordionTrigger>
                <AccordionContent className="space-y-5 px-5 pb-5 pt-1">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field label="Min interval (ms)" hint="Minimum send interval">
                      <Input type="number" min={1} {...form.register('constraints.minIntervalMs', { valueAsNumber: true })} />
                    </Field>
                    <Field label="Max simulated rate (ms)" hint="Optional ceiling for sim">
                      <Input type="number" min={100} {...form.register('constraints.maxSimulatedRateMs', { valueAsNumber: true })} />
                    </Field>
                    <Field label="Max payload bytes" hint="Optional MQTT payload cap">
                      <Input type="number" min={1} {...form.register('constraints.maxPayloadBytes', { valueAsNumber: true })} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Auto-match signature" hint="Substring matched against incoming registration payloads">
                      <Input placeholder="e.g. DAEJAK_VM_" {...form.register('registrationHints.autoMatchSignature')} />
                    </Field>
                    <Field label="Expected child count" hint="How many children this device usually has">
                      <Input type="number" min={0} {...form.register('registrationHints.expectedChildCount', { valueAsNumber: true })} />
                    </Field>
                  </div>
                  <Field label="Expected child device types" hint="Device types this parent typically auto-creates">
                    <DeviceTypeMultiSelect
                      value={value?.registrationHints?.expectedChildTypeIds ?? []}
                      onChange={(next) => form.setValue('registrationHints.expectedChildTypeIds', next)}
                      excludeId={value?.id}
                    />
                  </Field>
                </AccordionContent>
              </AccordionItem>
              <AccordionItem className="rounded-lg border bg-card" value="config-schema" id="section-config-schema"><AccordionTrigger className="px-5 py-4 text-base font-semibold">Config Schema</AccordionTrigger><AccordionContent className="px-5 pb-5 pt-1"><ConfigSchemaFieldBuilder value={value?.configSchema} onChange={(v) => form.setValue('configSchema', v)} /></AccordionContent></AccordionItem>
              <AccordionItem className="rounded-lg border bg-card" value="i18n" id="section-i18n"><AccordionTrigger className="px-5 py-4 text-base font-semibold">i18n</AccordionTrigger><AccordionContent className="space-y-5 px-5 pb-5 pt-1"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="ko"><Input value={value?.displayNameI18n?.ko ?? ''} onChange={(e) => form.setValue('displayNameI18n.ko', e.target.value)} /></Field><Field label="en"><Input value={value?.displayNameI18n?.en ?? ''} onChange={(e) => form.setValue('displayNameI18n.en', e.target.value)} /></Field></div><div className="flex justify-end"><Button type="button" variant="ghost" size="sm" onClick={() => { const locale = globalThis.prompt('Locale key'); if (locale) form.setValue(`displayNameI18n.${locale}`, ''); }}>Add locale</Button></div></AccordionContent></AccordionItem>
              {mode === 'edit' ? <AccordionItem className="rounded-lg border bg-card" value="history" id="section-history"><AccordionTrigger className="px-5 py-4 text-base font-semibold">History</AccordionTrigger><AccordionContent className="px-5 pb-5 pt-1"><Table className="text-sm"><TableHeader><TableRow><TableHead>version</TableHead><TableHead>isBreaking</TableHead><TableHead>changeNote</TableHead><TableHead>createdAt</TableHead><TableHead /></TableRow></TableHeader><TableBody>{(versionsQuery.data ?? []).map((row: any) => <TableRow className="hover:bg-muted/50" key={row.version}><TableCell>{row.version}</TableCell><TableCell>{String(row.isBreaking)}</TableCell><TableCell>{row.changeNote ?? '-'}</TableCell><TableCell>{String(row.createdAt)}</TableCell><TableCell><Button type="button" size="sm" variant="outline" onClick={async () => restoreVersionMutation.mutateAsync({ id: value?.id, version: row.version })}>Restore</Button></TableCell></TableRow>)}</TableBody></Table></AccordionContent></AccordionItem> : null}
            </Accordion>
          </div>
          <div className="h-fit min-h-[400px] rounded-lg border bg-card p-4 lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)]"><NodeLivePreview manifest={{ ...value, visual: { iconRef: value?.visual?.icon, accentColor: value?.visual?.color, icon: value?.visual?.icon, color: value?.visual?.color } }} /></div>
        </div>
      </div>
      <BreakingChangeModal
        open={open}
        issues={issues}
        onClose={() => setOpen(false)}
        onConfirm={async (changeNote) => {
          await save(true, changeNote);
          setOpen(false);
        }}
      />
    </FormProvider>
  );
}
