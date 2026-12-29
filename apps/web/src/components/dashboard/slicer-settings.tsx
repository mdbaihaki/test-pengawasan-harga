'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Settings, X } from 'lucide-react';
import { famaApi } from '@/lib/api';
import { useSettingsStore } from '@/lib/settings-store';
import { useSlicerVisibility } from '@/lib/use-slicer-visibility';
import { cn } from '@/lib/utils';

/** Checkbox that can show a "some selected" state. */
function Check({
  checked,
  indeterminate,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      className="h-4 w-4 shrink-0 rounded border-slate-300 accent-teal-600"
    />
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { groups, hiddenSet, catalogLoading, catalogError } = useSlicerVisibility();
  const save = useSettingsStore((s) => s.save);

  // Edit a copy; nothing changes until "Simpan".
  const [draft, setDraft] = useState<Set<string>>(() => new Set(hiddenSet));
  const [search, setSearch] = useState('');
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = search.trim().toUpperCase();

  // Groups that match the search. `varieti` is what the search leaves visible;
  // `all` is the whole jenis, which the group tick and count always refer to.
  const shown = useMemo(() => {
    if (!q) return groups.map((g) => ({ jenis: g.jenis, varieti: g.varieti, all: g.varieti }));
    return groups
      .map((g) => {
        if (g.jenis.toUpperCase().includes(q)) return { jenis: g.jenis, varieti: g.varieti, all: g.varieti };
        const varieti = g.varieti.filter((v) => v.toUpperCase().includes(q));
        return varieti.length ? { jenis: g.jenis, varieti, all: g.varieti } : null;
      })
      .filter((g): g is { jenis: string; varieti: string[]; all: string[] } => g !== null);
  }, [groups, q]);

  const allVarieties = useMemo(() => groups.flatMap((g) => g.varieti), [groups]);
  const shownCount = allVarieties.filter((v) => !draft.has(v)).length;
  const shownVarieties = useMemo(() => shown.flatMap((g) => g.varieti), [shown]);

  const setMany = (names: string[], visible: boolean) =>
    setDraft((prev) => {
      const next = new Set(prev);
      for (const n of names) {
        if (visible) next.delete(n);
        else next.add(n);
      }
      return next;
    });

  const toggleExpanded = (jenis: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(jenis)) next.delete(jenis);
      else next.add(jenis);
      return next;
    });

  const canSave = !catalogLoading && !catalogError && shownCount > 0 && pin.length > 0 && !saving;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      // Keep only names that exist in the catalog, so old entries don't pile up.
      const known = new Set(allVarieties);
      await save([...draft].filter((v) => known.has(v)), pin);
      onClose();
    } catch (e: any) {
      const status = e?.response?.status;
      setError(
        e?.response?.data?.error ??
          (status ? `Gagal menyimpan (${status}).` : 'Pelayan tidak dapat dihubungi.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="slicer-settings-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="slicer-settings-title" className="text-base font-semibold text-slate-800">
              Tetapan Slicer
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pilih Jenis Komoditi dan Varieti yang dipaparkan dalam slicer. Tetapan disimpan di pelayan dan terpakai untuk semua pengguna.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-3 border-b border-slate-100 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari jenis atau varieti"
              className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">
              {shownCount} daripada {allVarieties.length} varieti dipaparkan
            </span>
            <span className="flex gap-3">
              <button
                onClick={() => setMany(shownVarieties, true)}
                className="font-medium text-teal-700 hover:underline"
              >
                {q ? 'Papar semua yang dicari' : 'Papar semua'}
              </button>
              <button
                onClick={() => setMany(shownVarieties, false)}
                className="font-medium text-slate-500 hover:underline"
              >
                {q ? 'Sembunyi semua yang dicari' : 'Sembunyi semua'}
              </button>
            </span>
          </div>
        </div>

        <div className="min-h-[12rem] flex-1 overflow-y-auto px-2 py-2">
          {catalogLoading ? (
            <p className="p-6 text-center text-sm text-slate-400">Memuat senarai...</p>
          ) : catalogError ? (
            <p className="p-6 text-center text-sm text-rose-600">Gagal memuat senarai komoditi.</p>
          ) : shown.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-400">Tiada padanan.</p>
          ) : (
            <ul>
              {shown.map((g) => {
                const visibleCount = g.all.filter((v) => !draft.has(v)).length;
                const open = !!q || expanded.has(g.jenis);
                return (
                  <li key={g.jenis} className="rounded-lg">
                    <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                      <button
                        onClick={() => toggleExpanded(g.jenis)}
                        aria-label={open ? `Tutup ${g.jenis}` : `Buka ${g.jenis}`}
                        aria-expanded={open}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                      <Check
                        label={`Jenis ${g.jenis}`}
                        checked={visibleCount === g.all.length}
                        indeterminate={visibleCount > 0}
                        onChange={() => setMany(g.all, visibleCount !== g.all.length)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">{g.jenis}</span>
                      <span className="text-xs text-slate-400">
                        {visibleCount}/{g.all.length}
                      </span>
                    </div>

                    {open && (
                      <ul className="ml-9 border-l border-slate-100 pl-3">
                        {g.varieti.map((v) => (
                          <li key={v}>
                            <label
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50',
                                draft.has(v) ? 'text-slate-400' : 'text-slate-700'
                              )}
                            >
                              <Check
                                label={v}
                                checked={!draft.has(v)}
                                onChange={() => setMany([v], draft.has(v))}
                              />
                              <span className="truncate">{v}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          <span
            className={cn('text-xs', shownCount === 0 || error ? 'text-rose-600' : 'text-slate-400')}
            role={error ? 'alert' : undefined}
          >
            {error ??
              (shownCount === 0
                ? 'Sekurang-kurangnya satu varieti mesti dipaparkan.'
                : 'Jenis dipaparkan jika ada varietinya.')}
          </span>
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && canSave && handleSave()}
              placeholder="PIN admin"
              autoComplete="off"
              aria-label="PIN admin"
              className="h-9 w-28 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              onClick={onClose}
              className="h-9 rounded-lg border border-slate-200 px-4 text-sm text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              onClick={handleSave}
              disabled={!canSave}
              className="h-9 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Asks for the admin PIN before the settings open. Calls onUnlock only when the server accepts it. */
function PinDialog({ onClose, onUnlock }: { onClose: () => void; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const check = async () => {
    if (!pin || checking) return;
    setChecking(true);
    setError(null);
    try {
      await famaApi.verifyPin(pin);
      onUnlock();
    } catch (e: any) {
      const status = e?.response?.status;
      setError(
        e?.response?.data?.error ?? (status ? `Gagal menyemak PIN (${status}).` : 'Pelayan tidak dapat dihubungi.')
      );
      setPin('');
      inputRef.current?.focus();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="slicer-pin-title"
        className="w-full max-w-sm rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="slicer-pin-title" className="text-base font-semibold text-slate-800">
              Tetapan Slicer
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">Masukkan PIN admin untuk membuka tetapan.</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="space-y-2 px-5 py-4">
          <input
            ref={inputRef}
            type="password"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && check()}
            placeholder="PIN admin"
            autoComplete="off"
            aria-label="PIN admin"
            className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
          />
          {error && (
            <p role="alert" className="text-xs text-rose-600">
              {error}
            </p>
          )}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 px-4 text-sm text-slate-600 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            onClick={check}
            disabled={!pin || checking}
            className="h-9 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {checking ? 'Menyemak...' : 'Buka'}
          </button>
        </footer>
      </div>
    </div>
  );
}

/**
 * Small gear button for the slicer settings. It asks for the admin PIN first;
 * the list opens only after the server accepts it. Saving asks for the PIN
 * again. A dot shows when something is hidden.
 */
export function SlicerSettingsButton() {
  const [step, setStep] = useState<'closed' | 'pin' | 'open'>('closed');
  const { hiddenSet } = useSlicerVisibility();

  return (
    <>
      <button
        onClick={() => setStep('pin')}
        aria-label="Tetapan slicer"
        title="Tetapan slicer"
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-teal-700"
      >
        <Settings className="h-4 w-4" />
        {hiddenSet.size > 0 && (
          <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
        )}
      </button>
      {step === 'pin' && <PinDialog onClose={() => setStep('closed')} onUnlock={() => setStep('open')} />}
      {step === 'open' && <SettingsDialog onClose={() => setStep('closed')} />}
    </>
  );
}
