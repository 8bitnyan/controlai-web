'use client';

import React, { useState, useMemo } from 'react';
import {
  Activity,
  Server,
  Database,
  Cpu,
  HelpCircle,
  ChevronRight,
  ChevronDown,
  Check,
  Minus,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Category } from '@controlai-web/shared-types';
import * as Icons from 'lucide-react';

// ─── Domain types ─────────────────────────────────────────────────────────────

export interface CatalogDevice {
  deviceKey: string;
  deviceTypeId?: string;
  registrationState?: string;
}

export interface DeviceTypeInfo {
  category: string;
  displayName: string;
  iconRef?: string;
  accentColor?: string;
}

export interface Reading {
  deviceKey?: string;
  sensorId?: string;
  value: number;
  ts: string;
}

// Leaf key format: "deviceKey␟sensorId" (empty string for device-level series)
export type LeafKey = string;

export function buildLeafKey(deviceKey: string, sensorId: string | null): LeafKey {
  return `${deviceKey}\u241f${sensorId ?? ''}`;
}

// ─── Tree data model ──────────────────────────────────────────────────────────

interface CatalogLeaf {
  leafKey: LeafKey;
  sensorId: string | null; // null = device-level "(value)" series
  count: number;
}

interface CatalogDeviceNode {
  deviceKey: string;
  registrationState?: string;
  displayName?: string; // from deviceType
  iconRef?: string;
  accentColor?: string;
  leaves: CatalogLeaf[];
}

interface CatalogCategoryNode {
  category: string;
  devices: CatalogDeviceNode[];
}

const CATEGORY_ORDER: readonly string[] = [...Category.options, 'uncategorized'];

function categoryIcon(category: string): React.ReactElement {
  switch (category) {
    case 'sensor':
    case 'monitoring':
      return <Activity className="h-3.5 w-3.5 shrink-0" />;
    case 'gateway':
    case 'broker':
      return <Server className="h-3.5 w-3.5 shrink-0" />;
    case 'tsdb':
      return <Database className="h-3.5 w-3.5 shrink-0" />;
    case 'ingest':
      return <Cpu className="h-3.5 w-3.5 shrink-0" />;
    default:
      return <HelpCircle className="h-3.5 w-3.5 shrink-0" />;
  }
}

function deviceIcon(iconRef: string | undefined, accentColor: string | undefined): React.ReactElement {
  const pascal = (iconRef ?? '').split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
  const Cmp = ((iconRef && (Icons as any)[pascal]) || (iconRef && (Icons as any)[iconRef]) || Icons.Box) as React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  return <Cmp className="h-3.5 w-3.5 shrink-0" style={accentColor ? { color: accentColor } : undefined} />;
}

function statusDotClass(state?: string): string {
  switch (state) {
    case 'REGISTERED':
      return 'bg-green-500';
    case 'ORPHANED':
      return 'bg-amber-500';
    default:
      return 'bg-muted-foreground/40';
  }
}

// ─── Build tree from rows + catalog ──────────────────────────────────────────

export function buildCatalogTree(
  catalogDevices: CatalogDevice[],
  deviceTypeMap: Map<string, DeviceTypeInfo>,
  rows: Reading[],
): CatalogCategoryNode[] {
  // Union of deviceKeys: catalog + rows
  const catalogMap = new Map<string, CatalogDevice>(
    catalogDevices.map((d) => [d.deviceKey, d]),
  );
  const rowDeviceKeys = new Set<string>();
  for (const row of rows) {
    if (row.deviceKey) rowDeviceKeys.add(row.deviceKey);
  }
  const allDeviceKeys = new Set([...catalogMap.keys(), ...rowDeviceKeys]);

  // Count rows per (deviceKey, sensorId)
  const rowCounts = new Map<LeafKey, number>();
  for (const row of rows) {
    if (!row.deviceKey) continue;
    const key = buildLeafKey(row.deviceKey, row.sensorId ?? null);
    rowCounts.set(key, (rowCounts.get(key) ?? 0) + 1);
  }

  // Distinct sensorIds per deviceKey (from rows)
  const sensorsByDevice = new Map<string, Set<string | null>>();
  for (const row of rows) {
    if (!row.deviceKey) continue;
    if (!sensorsByDevice.has(row.deviceKey)) sensorsByDevice.set(row.deviceKey, new Set());
    sensorsByDevice.get(row.deviceKey)!.add(row.sensorId ?? null);
  }

  // Group into categories
  const categoryMap = new Map<string, CatalogDeviceNode[]>();

  for (const deviceKey of allDeviceKeys) {
    const catalogEntry = catalogMap.get(deviceKey);
    const dtInfo = catalogEntry?.deviceTypeId
      ? deviceTypeMap.get(catalogEntry.deviceTypeId)
      : undefined;
    const category = dtInfo?.category ?? 'uncategorized';

    const sensorSet = sensorsByDevice.get(deviceKey) ?? new Set<string | null>([null]);
    // If device has no rows at all, still produce one implicit leaf
    const effectiveSensors: Array<string | null> =
      sensorSet.size === 0 ? [null] : [...sensorSet];

    const leaves: CatalogLeaf[] = effectiveSensors.map((sensorId) => ({
      leafKey: buildLeafKey(deviceKey, sensorId),
      sensorId,
      count: rowCounts.get(buildLeafKey(deviceKey, sensorId)) ?? 0,
    }));

    const deviceNode: CatalogDeviceNode = {
      deviceKey,
      registrationState: catalogEntry?.registrationState,
      displayName: dtInfo?.displayName,
      iconRef: dtInfo?.iconRef,
      accentColor: dtInfo?.accentColor,
      leaves,
    };

    if (!categoryMap.has(category)) categoryMap.set(category, []);
    categoryMap.get(category)!.push(deviceNode);
  }

  // Sort categories by canonical order
  const sortedCategories: CatalogCategoryNode[] = [];
  for (const cat of CATEGORY_ORDER) {
    if (categoryMap.has(cat)) {
      sortedCategories.push({
        category: cat,
        devices: categoryMap.get(cat)!.sort((a, b) => a.deviceKey.localeCompare(b.deviceKey)),
      });
    }
  }
  // Any categories not in the canonical order (shouldn't happen but be safe)
  for (const [cat, devices] of categoryMap) {
    if (!CATEGORY_ORDER.includes(cat)) {
      sortedCategories.push({ category: cat, devices });
    }
  }

  return sortedCategories;
}

// ─── Derive all leaf keys from a tree ────────────────────────────────────────

export function allLeafKeys(tree: CatalogCategoryNode[]): LeafKey[] {
  return tree.flatMap((cat) => cat.devices.flatMap((dev) => dev.leaves.map((l) => l.leafKey)));
}

// ─── Tri-state checkbox ───────────────────────────────────────────────────────

interface TriCheckboxProps {
  checked: boolean | 'indeterminate';
  onToggle: () => void;
  label?: string;
  className?: string;
}

function TriCheckbox({ checked, onToggle, label, className = '' }: TriCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked === 'indeterminate' ? 'mixed' : checked}
      aria-label={label}
      onClick={onToggle}
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border border-muted-foreground/50 bg-background transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${
        checked === true ? 'border-primary bg-primary text-primary-foreground' : ''
      } ${className}`}
    >
      {checked === true && <Check className="h-2.5 w-2.5 stroke-[3]" />}
      {checked === 'indeterminate' && (
        <Minus className="h-2.5 w-2.5 text-muted-foreground stroke-[3]" />
      )}
    </button>
  );
}

// ─── Derive parent checked state ──────────────────────────────────────────────

function deriveCheckedState(leafKeys: LeafKey[], selection: Set<LeafKey>): boolean | 'indeterminate' {
  const selected = leafKeys.filter((k) => selection.has(k)).length;
  if (selected === leafKeys.length) return true;
  if (selected === 0) return false;
  return 'indeterminate';
}

// ─── CatalogTree props ────────────────────────────────────────────────────────

export interface CatalogTreeProps {
  tree: CatalogCategoryNode[];
  selection: Set<LeafKey>;
  onSelectionChange: (next: Set<LeafKey>) => void;
}

// ─── CatalogTree component ────────────────────────────────────────────────────

export function CatalogTree({ tree, selection, onSelectionChange }: CatalogTreeProps) {
  const [search, setSearch] = useState('');
  // Track what is COLLAPSED (inverse of expanded). Default = everything open.
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());
  const [collapsedDevices, setCollapsedDevices] = useState<Set<string>>(new Set());

  // ── Derived: filtered tree (search) ──────────────────────────────────────
  const filteredTree = useMemo<CatalogCategoryNode[]>(() => {
    if (!search.trim()) return tree;
    const needle = search.trim().toLowerCase();
    return tree
      .map((cat) => {
        const matchedDevices = cat.devices
          .map((dev) => {
            const deviceMatch = dev.deviceKey.toLowerCase().includes(needle);
            const matchedLeaves = dev.leaves.filter(
              (l) =>
                deviceMatch ||
                (l.sensorId ?? '').toLowerCase().includes(needle),
            );
            if (deviceMatch) return dev; // keep all leaves if device matches
            if (matchedLeaves.length > 0) return { ...dev, leaves: matchedLeaves };
            return null;
          })
          .filter((d): d is CatalogDeviceNode => d !== null);

        const categoryMatch = cat.category.toLowerCase().includes(needle);
        if (categoryMatch) return cat;
        if (matchedDevices.length > 0) return { ...cat, devices: matchedDevices };
        return null;
      })
      .filter((c): c is CatalogCategoryNode => c !== null);
  }, [tree, search]);

  // When searching, force-expand all matching nodes (ignore collapsed state)
  const searchActive = search.trim().length > 0;

  // ── Bulk actions ─────────────────────────────────────────────────────────
  function selectAll() {
    onSelectionChange(new Set(allLeafKeys(tree)));
  }

  function clearAll() {
    onSelectionChange(new Set());
  }

  function expandAll() {
    setCollapsedCats(new Set());
    setCollapsedDevices(new Set());
  }

  function collapseAll() {
    setCollapsedCats(new Set(tree.map((c) => c.category)));
    setCollapsedDevices(new Set(tree.flatMap((c) => c.devices.map((d) => d.deviceKey))));
  }

  // ── Toggle helpers ────────────────────────────────────────────────────────
  function toggleCategory(cat: CatalogCategoryNode) {
    const leafKeys = cat.devices.flatMap((d) => d.leaves.map((l) => l.leafKey));
    const state = deriveCheckedState(leafKeys, selection);
    const next = new Set(selection);
    if (state === true) {
      leafKeys.forEach((k) => next.delete(k));
    } else {
      leafKeys.forEach((k) => next.add(k));
    }
    onSelectionChange(next);
  }

  function toggleDevice(dev: CatalogDeviceNode) {
    const leafKeys = dev.leaves.map((l) => l.leafKey);
    const state = deriveCheckedState(leafKeys, selection);
    const next = new Set(selection);
    if (state === true) {
      leafKeys.forEach((k) => next.delete(k));
    } else {
      leafKeys.forEach((k) => next.add(k));
    }
    onSelectionChange(next);
  }

  function toggleLeaf(leafKey: LeafKey) {
    const next = new Set(selection);
    if (next.has(leafKey)) {
      next.delete(leafKey);
    } else {
      next.add(leafKey);
    }
    onSelectionChange(next);
  }

  function toggleCatExpand(category: string) {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category); // was collapsed → expand
      else next.add(category); // was expanded → collapse
      return next;
    });
  }

  function toggleDeviceExpand(deviceKey: string) {
    setCollapsedDevices((prev) => {
      const next = new Set(prev);
      if (next.has(deviceKey)) next.delete(deviceKey);
      else next.add(deviceKey);
      return next;
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Search */}
      <div className="px-2 py-2 border-b">
        <Input
          type="text"
          placeholder="Search catalog…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search catalog"
          className="h-7 text-xs px-2 font-mono"
        />
      </div>

      {/* Bulk actions */}
      <div className="flex items-center gap-1 px-2 py-1.5 border-b flex-wrap">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-5 px-1.5 text-xs text-muted-foreground"
          onClick={expandAll}
        >
          Expand all
        </Button>
        <span className="text-muted-foreground/40">·</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-5 px-1.5 text-xs text-muted-foreground"
          onClick={collapseAll}
        >
          Collapse all
        </Button>
        <span className="text-muted-foreground/40">·</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-5 px-1.5 text-xs text-muted-foreground"
          onClick={selectAll}
        >
          Select all
        </Button>
        <span className="text-muted-foreground/40">·</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-5 px-1.5 text-xs text-muted-foreground"
          onClick={clearAll}
        >
          Clear
        </Button>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-auto py-1">
        {filteredTree.length === 0 && (
          <p className="px-3 py-4 text-xs text-muted-foreground">No matching devices.</p>
        )}

        {filteredTree.map((cat) => {
          const catLeafKeys = cat.devices.flatMap((d) => d.leaves.map((l) => l.leafKey));
          const catChecked = deriveCheckedState(catLeafKeys, selection);
          const catExpanded = searchActive || !collapsedCats.has(cat.category);

          return (
            <div key={cat.category}>
              {/* Category row */}
              <div className="flex items-center gap-1 px-2 py-1 hover:bg-muted/30 rounded-sm group">
                <button
                  type="button"
                  onClick={() => toggleCatExpand(cat.category)}
                  className="text-muted-foreground/60 hover:text-foreground transition-colors"
                  aria-label={catExpanded ? `Collapse ${cat.category}` : `Expand ${cat.category}`}
                >
                  {catExpanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
                <TriCheckbox
                  checked={catChecked}
                  onToggle={() => toggleCategory(cat)}
                  label={`Toggle category ${cat.category}`}
                />
                <span className="text-muted-foreground">{categoryIcon(cat.category)}</span>
                <span className="text-xs font-medium capitalize select-none">
                  {cat.category}
                </span>
                <span className="ml-auto text-xs text-muted-foreground/50">
                  {cat.devices.length}
                </span>
              </div>

              {/* Devices */}
              {catExpanded &&
                cat.devices.map((dev) => {
                  const devLeafKeys = dev.leaves.map((l) => l.leafKey);
                  const devChecked = deriveCheckedState(devLeafKeys, selection);
                  const devExpanded = searchActive || !collapsedDevices.has(dev.deviceKey);

                  return (
                    <div key={dev.deviceKey}>
                      {/* Device row */}
                      <div className="flex items-center gap-1 pl-6 pr-2 py-0.5 hover:bg-muted/20 rounded-sm">
                        <button
                          type="button"
                          onClick={() => toggleDeviceExpand(dev.deviceKey)}
                          className="text-muted-foreground/40 hover:text-foreground transition-colors"
                          aria-label={
                            devExpanded
                              ? `Collapse device ${dev.deviceKey}`
                              : `Expand device ${dev.deviceKey}`
                          }
                        >
                          {devExpanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                        <TriCheckbox
                          checked={devChecked}
                          onToggle={() => toggleDevice(dev)}
                          label={`Toggle device ${dev.deviceKey}`}
                        />
                        {/* Status dot */}
                        <span
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusDotClass(dev.registrationState)}`}
                          title={dev.registrationState ?? 'unknown'}
                        />
                        {(dev.iconRef || dev.accentColor) && (
                          <span className="shrink-0 text-muted-foreground">
                            {deviceIcon(dev.iconRef, dev.accentColor)}
                          </span>
                        )}
                        <span className="font-mono text-xs truncate select-none" title={dev.deviceKey}>
                          {dev.deviceKey}
                        </span>
                        {dev.displayName && (
                          <Badge
                            variant="outline"
                            className="ml-1 h-4 px-1 text-[10px] font-normal text-muted-foreground shrink-0"
                          >
                            {dev.displayName}
                          </Badge>
                        )}
                      </div>

                      {/* Sensor leaves */}
                      {devExpanded &&
                        dev.leaves.map((leaf) => (
                          <div
                            key={leaf.leafKey}
                            className="flex items-center gap-1 pl-12 pr-2 py-0.5 hover:bg-muted/10 rounded-sm"
                          >
                            <TriCheckbox
                              checked={selection.has(leaf.leafKey)}
                              onToggle={() => toggleLeaf(leaf.leafKey)}
                              label={`Toggle sensor ${leaf.sensorId ?? '(value)'}`}
                            />
                            <span className="font-mono text-xs text-muted-foreground truncate select-none flex-1">
                              {leaf.sensorId ?? '(value)'}
                            </span>
                            {leaf.count > 0 && (
                              <span className="font-mono text-[10px] text-muted-foreground/50 shrink-0">
                                {leaf.count}
                              </span>
                            )}
                          </div>
                        ))}
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
