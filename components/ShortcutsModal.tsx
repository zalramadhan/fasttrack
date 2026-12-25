"use client";

import { useEffect, useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { KeyboardIcon, XIcon } from "./icons";

interface ShortcutItem {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export default function ShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { lang } = useI18n();
  const isId = lang === "id";

  const isMac = useMemo(
    () =>
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent),
    [],
  );

  const mod = isMac ? "Cmd" : "Ctrl";

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const groups: ShortcutGroup[] = [
    {
      title: isId ? "Pemutaran & Navigasi" : "Playback & Navigation",
      items: [
        { keys: ["Space"], label: isId ? "Putar / Jeda" : "Play / Pause" },
        { keys: ["K"], label: isId ? "Jeda pemutaran" : "Pause playback" },
        { keys: ["J", "L"], label: isId ? "Lompat -1d / +1d" : "Seek -1s / +1s" },
        { keys: ["Shift", "J / L"], label: isId ? "Lompat -2d / +2d" : "Seek -2s / +2s" },
        { keys: ["←", "→"], label: isId ? "Lompat -0,5d / +0,5d" : "Seek -0.5s / +0.5s" },
        { keys: ["Shift", "← / →"], label: isId ? "Lompat -2d / +2d" : "Seek -2s / +2s" },
        { keys: [",", "."], label: isId ? "Geser -1 / +1 frame" : "Step -1 / +1 frame" },
        { keys: ["↑", "↓"], label: isId ? "Lompat titik potong klip" : "Jump to prev / next cut" },
        { keys: ["Home", "End"], label: isId ? "Awal / akhir timeline" : "Start / end of timeline" },
      ],
    },
    {
      title: isId ? "Editing" : "Editing",
      items: [
        { keys: ["S"], label: isId ? "Split klip di playhead" : "Split clip at playhead" },
        { keys: [mod, "B"], label: isId ? "Split klip di playhead" : "Split clip at playhead" },
        { keys: ["Delete"], label: isId ? "Hapus item terpilih" : "Delete selected item" },
        { keys: [mod, "D"], label: isId ? "Duplikat item terpilih" : "Duplicate selected item" },
        { keys: ["M"], label: isId ? "Bisukan klip / master audio" : "Toggle mute (clip or master)" },
        { keys: ["T"], label: isId ? "Tambah teks di playhead" : "Add text layer at playhead" },
        { keys: [mod, "Z"], label: "Undo" },
        { keys: [mod, "Shift", "Z"], label: "Redo" },
      ],
    },
    {
      title: isId ? "Project & Tampilan" : "Project & View",
      items: [
        { keys: [mod, "S"], label: isId ? "Simpan project" : "Save project" },
        { keys: [mod, "E"], label: isId ? "Buka jendela export" : "Open export dialog" },
        { keys: ["Esc"], label: isId ? "Tutup modal / batal pilih" : "Close modal / deselect" },
        { keys: ["?"], label: isId ? "Tampilkan daftar pintasan" : "Toggle shortcuts guide" },
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        data-modal-dialog
        role="dialog"
        aria-modal="true"
        aria-label={isId ? "Pintasan keyboard" : "Keyboard shortcuts"}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-2xl"
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <div className="flex items-center gap-2">
            <KeyboardIcon className="h-4 w-4 text-accent" />
            <span className="font-display text-[15px] font-bold text-ink">
              {isId ? "Pintasan keyboard" : "Keyboard shortcuts"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isId ? "Tutup" : "Close"}
            className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-ink/[0.06] hover:text-ink cursor-pointer"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          <div className="divide-y divide-line">
            {groups.map((group) => (
              <section key={group.title} className="py-3.5 first:pt-1 last:pb-1">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  {group.title}
                </h3>
                <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                  {group.items.map((item, idx) => (
                    <div
                      key={`${group.title}-${idx}`}
                      className="flex items-center justify-between gap-3 border-b border-line/60 py-2 last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
                    >
                      <span className="text-[12.5px] text-ink">{item.label}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {item.keys.map((keycap, kIdx) => (
                          <kbd
                            key={`${keycap}-${kIdx}`}
                            className="inline-flex min-w-[22px] items-center justify-center rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[10.5px] font-semibold leading-none text-ink"
                          >
                            {keycap}
                          </kbd>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-line bg-paper/40 px-4 py-2.5 text-[11px] text-muted sm:px-5">
          <span>
            {isId
              ? "Pintasan otomatis nonaktif saat mengetik di kolom teks."
              : "Shortcuts pause automatically while typing in text fields."}
          </span>
          <span className="hidden items-center gap-1 sm:flex">
            {isId ? "Tekan" : "Press"}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
              ?
            </kbd>
            {isId ? "untuk tutup" : "to toggle"}
          </span>
        </div>
      </div>
    </div>
  );
}
