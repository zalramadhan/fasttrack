"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, LogOut, Receipt, Settings, ShieldCheck } from "lucide-react";
import { createOrReusePendingOrder } from "@/lib/firebase/data";
import { useFirebase } from "@/lib/firebase/provider";
import { useI18n } from "@/lib/i18n";

type OrderState = {
  code: string;
  whatsappUrl: string | null;
};

const copy = {
  en: {
    signIn: "Sign in",
    signingIn: "Signing in…",
    menu: "Account",
    openWorkspace: "Open editor",
    orders: "Order history",
    help: "Help guide",
    upgrade: "Upgrade lifetime",
    upgrading: "Creating…",
    logout: "Sign out",
    free: "Free",
    lifetime: "Lifetime",
    admin: "Admin",
    pending: "Waiting for activation",
    upgradeError: "Could not create the order. Try again.",
  },
  id: {
    signIn: "Masuk Google",
    signingIn: "Masuk…",
    menu: "Akun",
    openWorkspace: "Buka editor",
    orders: "Riwayat pesanan",
    help: "Panduan bantuan",
    upgrade: "Upgrade lifetime",
    upgrading: "Membuat…",
    logout: "Keluar",
    free: "Gratis",
    lifetime: "Lifetime",
    admin: "Admin",
    pending: "Menunggu aktivasi",
    upgradeError: "Gagal membuat pesanan. Coba lagi.",
  },
};

export default function AccountMenu() {
  const { lang } = useI18n();
  const { profile, signingIn, authError, settings, signInWithGoogle, signOut } =
    useFirebase();
  const t = copy[lang];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!profile) {
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={signingIn}
          className="btn min-h-[38px] px-3 py-1.5 text-[12px] whitespace-nowrap"
        >
          {signingIn ? t.signingIn : t.signIn}
        </button>
        {authError && (
          <p className="absolute right-0 top-11 z-50 w-56 rounded-lg border border-red-500/30 bg-surface p-2 text-[10.5px] text-red-600 shadow-lg dark:text-red-400">
            {authError}
          </p>
        )}
      </div>
    );
  }

  const initial = (profile.name || profile.email).slice(0, 1).toUpperCase();
  const paid = profile.plan === "lifetime";

  async function upgrade() {
    if (busy || !profile) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createOrReusePendingOrder({
        uid: profile.id,
        email: profile.email,
        name: profile.name,
        settings,
      });
      setOrder({
        code: created.code,
        whatsappUrl: created.whatsappUrl,
      });
    } catch {
      setError(t.upgradeError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={t.menu}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        className={`grid h-9 w-9 place-items-center rounded-full border text-[12px] font-bold transition cursor-pointer ${
          paid
            ? "border-accent/60 bg-accent/15 text-accent"
            : "border-line bg-surface text-ink hover:border-line-strong"
        }`}
      >
        {initial}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-11 z-[60] w-[260px] rounded-2xl border border-line bg-surface p-3 text-ink shadow-2xl"
        >
          <p className="truncate text-[11.5px] font-medium text-ink">{profile.email}</p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <span
              className={`chip ${
                paid ? "border-accent/40 bg-accent/10 text-accent" : ""
              }`}
            >
              {paid ? t.lifetime : t.free}
            </span>
            {profile.role === "admin" && (
              <a href="/admin" className="chip hover:border-line-strong hover:text-ink">
                {t.admin}
              </a>
            )}
          </div>

          <a
            href="/"
            className="mt-3 flex items-center justify-between rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-2 text-[11.5px] font-semibold text-accent transition hover:bg-accent/15"
          >
            {t.openWorkspace}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>

          <a
            href="/orders"
            className="mt-1.5 flex items-center justify-between rounded-lg px-2.5 py-2 text-[11.5px] font-medium text-ink/85 transition hover:bg-ink/[0.04] hover:text-ink"
          >
            <span className="flex items-center gap-2">
              <Receipt className="h-3.5 w-3.5 text-muted" />
              {t.orders}
            </span>
            <span aria-hidden="true">→</span>
          </a>

          <a
            href="/help"
            className="mt-0.5 flex items-center justify-between rounded-lg px-2.5 py-2 text-[11.5px] font-medium text-ink/85 transition hover:bg-ink/[0.04] hover:text-ink"
          >
            <span className="flex items-center gap-2">
              <Settings className="h-3.5 w-3.5 text-muted" />
              {t.help}
            </span>
            <span aria-hidden="true">→</span>
          </a>

          {!paid && (
            <button
              type="button"
              onClick={() => void upgrade()}
              disabled={busy}
              className="btn btn-primary mt-2.5 w-full"
            >
              <ShieldCheck className="h-4 w-4" />
              {busy ? t.upgrading : t.upgrade}
            </button>
          )}

          {order && (
            <div className="mt-2 rounded-lg border border-line bg-paper p-2.5 text-[10.5px] leading-relaxed text-muted">
              <p className="font-mono font-semibold text-ink">{order.code}</p>
              <p>{t.pending}</p>
              {order.whatsappUrl && (
                <a
                  href={order.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block font-semibold text-accent underline underline-offset-4"
                >
                  WhatsApp
                </a>
              )}
            </div>
          )}

          {error && <p className="alert mt-2">{error}</p>}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="btn mt-2.5 w-full"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.logout}
          </button>
        </div>
      )}
    </div>
  );
}
