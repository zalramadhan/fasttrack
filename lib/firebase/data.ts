"use client";

import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import type { SavedPreset, SavedProject, SfxBookmark, SfxCategory, UserOrder, UserPlan, UserRole } from "@/lib/types";
import { auth, db } from "./client";
import { handleFirestoreError, OperationType } from "./errors";
import type { AppPublicSettings } from "./provider";
import {
  buildWhatsAppOrderUrl,
  DEFAULT_LIFETIME_PRICE,
  generateOrderCode,
  isSafeHttpUrl,
  sanitizeOrderNote,
  sanitizeString,
  sanitizeWhatsapp,
  VALIDATION_LIMITS,
} from "./validation";

function tsToMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

export type AdminUserRow = {
  id: string;
  email: string;
  name: string;
  whatsapp: string;
  role: UserRole;
  plan: UserPlan;
  status: "active" | "suspended";
  createdAt: number;
  activatedAt: number | null;
  projectUpdatedAt: number | null;
  pendingCode: string | null;
  pendingSince: number | null;
};

export type AdminOrderRow = {
  id: string;
  code: string;
  userId: string;
  amount: number;
  status: "pending" | "paid" | "cancelled";
  note: string;
  createdAt: number;
  confirmedAt: number | null;
  userEmail: string;
  userName: string;
};

export type AdminAuditRow = {
  id: string;
  action: string;
  targetId: string;
  detail: string;
  createdAt: number;
  adminEmail: string;
};

export type AdminStatsData = {
  users: number;
  lifetime: number;
  free: number;
  suspended: number;
  pendingOrders: number;
  paidOrders: number;
  cancelledOrders: number;
  revenue: number;
  projects: number;
};

const LOCAL_PROJECT_KEY = "fasttrack-local-project";

export function readLocalProject(): { project: SavedProject; updatedAt: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { project?: SavedProject; updatedAt?: number };
    if (
      parsed?.project?.version === 1 &&
      Array.isArray(parsed.project.clips) &&
      parsed.project.clips.length > 0
    ) {
      return {
        project: parsed.project,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalProject(project: SavedProject): number {
  const updatedAt = Date.now();
  if (typeof window !== "undefined") {
    window.localStorage.setItem(LOCAL_PROJECT_KEY, JSON.stringify({ project, updatedAt }));
  }
  return updatedAt;
}

/**
 * Remove undefined properties recursively so Firestore native maps accept the payload cleanly.
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) next[k] = stripUndefined(v);
    }
    return next as T;
  }
  return value;
}

export async function loadCloudProject(
  uid: string,
): Promise<{ project: SavedProject; updatedAt: number } | null> {
  const path = `projects/${uid}`;
  try {
    const snap = await getDoc(doc(db, "projects", uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    if (!Array.isArray(data.clips) || data.clips.length === 0) return null;
    const project: SavedProject = {
      version: 1,
      clips: data.clips as SavedProject["clips"],
      music: (data.music as SavedProject["music"]) ?? null,
      videoFrame: data.videoFrame as SavedProject["videoFrame"],
      ratio: data.ratio as SavedProject["ratio"],
      layers: Array.isArray(data.layers) ? (data.layers as SavedProject["layers"]) : [],
      selectedId: typeof data.selectedId === "string" ? data.selectedId : null,
      time: typeof data.time === "number" ? data.time : 0,
      resolution: (data.resolution as SavedProject["resolution"]) ?? 720,
      quality: (data.quality as SavedProject["quality"]) ?? "standard",
      step: (data.step as SavedProject["step"]) ?? "trim",
      sourceVolume: typeof data.sourceVolume === "number" ? data.sourceVolume : 1,
      muted: Boolean(data.muted),
      musicVolume: typeof data.musicVolume === "number" ? data.musicVolume : 0.7,
      musicOffset: typeof data.musicOffset === "number" ? data.musicOffset : 0,
      previewQuality: (data.previewQuality as SavedProject["previewQuality"]) ?? "full",
      overlays: Array.isArray(data.overlays) ? (data.overlays as SavedProject["overlays"]) : [],
      sfxClips: Array.isArray(data.sfxClips) ? (data.sfxClips as SavedProject["sfxClips"]) : [],
      sfxVolume: typeof data.sfxVolume === "number" ? data.sfxVolume : 1,
      sfxMuted: Boolean(data.sfxMuted),
      adjustmentLayers: Array.isArray(data.adjustmentLayers)
        ? (data.adjustmentLayers as SavedProject["adjustmentLayers"])
        : [],
      nestedSequences:
        data.nestedSequences && typeof data.nestedSequences === "object"
          ? (data.nestedSequences as SavedProject["nestedSequences"])
          : {},
    };
    return {
      project,
      updatedAt: tsToMs(data.updatedAt) ?? Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudProject(uid: string, project: SavedProject): Promise<void> {
  const projectRef = doc(db, "projects", uid);
  const userRef = doc(db, "users", uid);
  const path = `projects/${uid}`;
  const clips = project.clips.slice(0, VALIDATION_LIMITS.MAX_CLIPS);
  const layers = project.layers.slice(0, VALIDATION_LIMITS.MAX_LAYERS);
  const payload = stripUndefined({
    ownerId: uid,
    version: 1,
    clips,
    music: project.music ?? null,
    videoFrame: project.videoFrame,
    ratio: project.ratio,
    layers,
    selectedId: project.selectedId ? sanitizeString(project.selectedId, VALIDATION_LIMITS.ID_MAX) : null,
    time: Math.max(0, Math.min(180, Number.isFinite(project.time) ? project.time : 0)),
    resolution: project.resolution,
    quality: project.quality,
    step: project.step,
    sourceVolume: Math.max(0, Math.min(1, Number.isFinite(project.sourceVolume) ? project.sourceVolume : 1)),
    muted: Boolean(project.muted),
    musicVolume: Math.max(0, Math.min(1, Number.isFinite(project.musicVolume) ? project.musicVolume : 0.7)),
    musicOffset: Math.max(0, Math.min(3600, Number.isFinite(project.musicOffset) ? project.musicOffset : 0)),
    previewQuality: project.previewQuality ?? "full",
    overlays: (project.overlays ?? []).slice(0, VALIDATION_LIMITS.MAX_OVERLAYS),
    sfxClips: (project.sfxClips ?? []).slice(0, VALIDATION_LIMITS.MAX_SFX_CLIPS),
    sfxVolume: Math.max(0, Math.min(1.5, Number.isFinite(project.sfxVolume ?? 1) ? (project.sfxVolume ?? 1) : 1)),
    sfxMuted: Boolean(project.sfxMuted),
    adjustmentLayers: (project.adjustmentLayers ?? []).slice(0, VALIDATION_LIMITS.MAX_ADJUSTMENT_LAYERS),
    nestedSequences: project.nestedSequences ?? {},
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(projectRef, payload);
    batch.update(userRef, {
      projectUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserOrders(
  uid: string,
  email: string,
  whatsappNumber: string,
): Promise<UserOrder[]> {
  try {
    const q = query(
      collection(db, "orders"),
      where("userId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((item) => {
      const data = item.data() as Record<string, unknown>;
      const status = (data.status as UserOrder["status"]) ?? "pending";
      const code = String(data.code ?? "");
      const amount = Number(data.amount ?? DEFAULT_LIFETIME_PRICE);
      return {
        id: item.id,
        code,
        amount,
        status,
        note: String(data.note ?? ""),
        createdAt: tsToMs(data.createdAt) ?? Date.now(),
        confirmedAt: tsToMs(data.confirmedAt),
        whatsappUrl:
          status === "pending"
            ? buildWhatsAppOrderUrl({ whatsappNumber, email, code, amount })
            : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "orders");
  }
}

export async function createOrReusePendingOrder(input: {
  uid: string;
  email: string;
  name: string;
  settings: AppPublicSettings;
}): Promise<{ code: string; amount: number; whatsappUrl: string | null }> {
  const existingQ = query(
    collection(db, "orders"),
    where("userId", "==", input.uid),
    where("status", "==", "pending"),
    orderBy("createdAt", "desc"),
    limit(1),
  );
  try {
    const existingSnap = await getDocs(existingQ);
    if (!existingSnap.empty) {
      const data = existingSnap.docs[0].data() as Record<string, unknown>;
      const code = String(data.code ?? "");
      const amount = Number(data.amount ?? input.settings.lifetimePrice);
      return {
        code,
        amount,
        whatsappUrl: buildWhatsAppOrderUrl({
          whatsappNumber: input.settings.whatsappNumber,
          email: input.email,
          code,
          amount,
        }),
      };
    }

    const orderId = crypto.randomUUID();
    const code = generateOrderCode();
    const amount = Math.max(0, Math.round(input.settings.lifetimePrice || DEFAULT_LIFETIME_PRICE));
    await setDoc(doc(db, "orders", orderId), {
      id: orderId,
      code,
      userId: input.uid,
      userEmail: sanitizeString(input.email, VALIDATION_LIMITS.EMAIL_MAX),
      userName: sanitizeString(input.name, VALIDATION_LIMITS.NAME_MAX),
      amount,
      status: "pending",
      note: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      confirmedAt: null,
      confirmedBy: null,
    });

    return {
      code,
      amount,
      whatsappUrl: buildWhatsAppOrderUrl({
        whatsappNumber: input.settings.whatsappNumber,
        email: input.email,
        code,
        amount,
      }),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, "orders");
  }
}

export async function loadAdminDashboard(): Promise<{
  users: AdminUserRow[];
  orders: AdminOrderRow[];
  audit: AdminAuditRow[];
  stats: AdminStatsData;
  settings: AppPublicSettings;
}> {
  try {
    const [usersSnap, ordersSnap, auditSnap, settingsSnap, projectsCount] =
      await Promise.all([
        getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(250))),
        getDocs(query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(250))),
        getDocs(query(collection(db, "admin_audit"), orderBy("createdAt", "desc"), limit(30))),
        getDoc(doc(db, "public_settings", "app")),
        getCountFromServer(collection(db, "projects")).catch(() => null),
      ]);

    const orders: AdminOrderRow[] = ordersSnap.docs.map((item) => {
      const d = item.data() as Record<string, unknown>;
      return {
        id: item.id,
        code: String(d.code ?? ""),
        userId: String(d.userId ?? ""),
        amount: Number(d.amount ?? 0),
        status: (d.status as AdminOrderRow["status"]) ?? "pending",
        note: String(d.note ?? ""),
        createdAt: tsToMs(d.createdAt) ?? Date.now(),
        confirmedAt: tsToMs(d.confirmedAt),
        userEmail: String(d.userEmail ?? ""),
        userName: String(d.userName ?? ""),
      };
    });

    const pendingByUser = new Map<string, AdminOrderRow>();
    for (const order of orders) {
      if (order.status === "pending" && !pendingByUser.has(order.userId)) {
        pendingByUser.set(order.userId, order);
      }
    }

    const users: AdminUserRow[] = usersSnap.docs.map((item) => {
      const d = item.data() as Record<string, unknown>;
      const pending = pendingByUser.get(item.id);
      return {
        id: item.id,
        email: String(d.email ?? ""),
        name: String(d.name ?? ""),
        whatsapp: String(d.whatsapp ?? ""),
        role: d.role === "admin" ? "admin" : "user",
        plan: d.plan === "lifetime" ? "lifetime" : "free",
        status: d.status === "suspended" ? "suspended" : "active",
        createdAt: tsToMs(d.createdAt) ?? Date.now(),
        activatedAt: tsToMs(d.activatedAt),
        projectUpdatedAt: tsToMs(d.projectUpdatedAt),
        pendingCode: pending?.code ?? null,
        pendingSince: pending?.createdAt ?? null,
      };
    });

    const audit: AdminAuditRow[] = auditSnap.docs.map((item) => {
      const d = item.data() as Record<string, unknown>;
      return {
        id: item.id,
        action: String(d.action ?? ""),
        targetId: String(d.targetId ?? ""),
        detail: String(d.detail ?? ""),
        createdAt: tsToMs(d.createdAt) ?? Date.now(),
        adminEmail: String(d.adminEmail ?? ""),
      };
    });

    const settingsData = settingsSnap.exists()
      ? (settingsSnap.data() as Record<string, unknown>)
      : {};
    const settings: AppPublicSettings = {
      shopeeUrl: typeof settingsData.shopeeUrl === "string" ? settingsData.shopeeUrl : "",
      lifetimePrice:
        typeof settingsData.lifetimePrice === "number"
          ? settingsData.lifetimePrice
          : DEFAULT_LIFETIME_PRICE,
      whatsappNumber:
        typeof settingsData.whatsappNumber === "string"
          ? settingsData.whatsappNumber
          : "",
    };

    const stats: AdminStatsData = {
      users: users.length,
      lifetime: users.filter((u) => u.plan === "lifetime").length,
      free: users.filter((u) => u.plan === "free").length,
      suspended: users.filter((u) => u.status === "suspended").length,
      pendingOrders: orders.filter((o) => o.status === "pending").length,
      paidOrders: orders.filter((o) => o.status === "paid").length,
      cancelledOrders: orders.filter((o) => o.status === "cancelled").length,
      revenue: orders
        .filter((o) => o.status === "paid")
        .reduce((sum, o) => sum + o.amount, 0),
      projects: projectsCount?.data().count ?? users.filter((u) => Boolean(u.projectUpdatedAt)).length,
    };

    return { users, orders, audit, stats, settings };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "admin");
  }
}

export async function adminActivateLifetime(input: {
  userId: string;
  note: string;
  pendingOrderIds: string[];
}): Promise<void> {
  const admin = auth.currentUser;
  if (!admin?.email) throw new Error("Akses admin diperlukan.");
  const cleanNote = sanitizeOrderNote(input.note);
  const auditId = crypto.randomUUID();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "users", input.userId), {
      plan: "lifetime",
      activatedAt: serverTimestamp(),
      activatedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });
    for (const orderId of input.pendingOrderIds) {
      batch.update(doc(db, "orders", orderId), {
        status: "paid",
        note: cleanNote,
        confirmedAt: serverTimestamp(),
        confirmedBy: admin.uid,
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, "admin_audit", auditId), {
      id: auditId,
      adminId: admin.uid,
      adminEmail: sanitizeString(admin.email, VALIDATION_LIMITS.EMAIL_MAX),
      action: "user.activate_lifetime",
      targetId: sanitizeString(input.userId, VALIDATION_LIMITS.ID_MAX),
      detail: sanitizeString(cleanNote || "Activated lifetime plan", VALIDATION_LIMITS.AUDIT_DETAIL_MAX),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${input.userId}`);
  }
}

export async function adminSetUserStatus(
  userId: string,
  status: "active" | "suspended",
): Promise<void> {
  const admin = auth.currentUser;
  if (!admin?.email) throw new Error("Akses admin diperlukan.");
  const auditId = crypto.randomUUID();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "users", userId), {
      status,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "admin_audit", auditId), {
      id: auditId,
      adminId: admin.uid,
      adminEmail: sanitizeString(admin.email, VALIDATION_LIMITS.EMAIL_MAX),
      action: status === "suspended" ? "user.suspend" : "user.reactivate",
      targetId: sanitizeString(userId, VALIDATION_LIMITS.ID_MAX),
      detail: status,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function adminCancelOrder(orderId: string): Promise<void> {
  const admin = auth.currentUser;
  if (!admin?.email) throw new Error("Akses admin diperlukan.");
  const auditId = crypto.randomUUID();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "orders", orderId), {
      status: "cancelled",
      note: "Cancelled by admin",
      confirmedAt: serverTimestamp(),
      confirmedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "admin_audit", auditId), {
      id: auditId,
      adminId: admin.uid,
      adminEmail: sanitizeString(admin.email, VALIDATION_LIMITS.EMAIL_MAX),
      action: "order.cancel",
      targetId: sanitizeString(orderId, VALIDATION_LIMITS.ID_MAX),
      detail: "cancelled",
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminSaveSettings(input: AppPublicSettings): Promise<void> {
  const admin = auth.currentUser;
  if (!admin?.email) throw new Error("Akses admin diperlukan.");
  const shopeeUrl = sanitizeString(input.shopeeUrl, VALIDATION_LIMITS.SHOPEE_URL_MAX);
  if (!isSafeHttpUrl(shopeeUrl)) {
    throw new Error("Link Shopee tidak valid.");
  }
  const lifetimePrice = Math.max(
    0,
    Math.min(100_000_000, Math.round(Number(input.lifetimePrice) || 0)),
  );
  const whatsappNumber = sanitizeWhatsapp(input.whatsappNumber);
  const auditId = crypto.randomUUID();

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "public_settings", "app"), {
      shopeeUrl,
      lifetimePrice,
      whatsappNumber,
      updatedAt: serverTimestamp(),
      updatedBy: admin.uid,
    });
    batch.set(doc(db, "admin_audit", auditId), {
      id: auditId,
      adminId: admin.uid,
      adminEmail: sanitizeString(admin.email, VALIDATION_LIMITS.EMAIL_MAX),
      action: "settings.update",
      targetId: "app",
      detail: sanitizeString(shopeeUrl || "cleared", VALIDATION_LIMITS.AUDIT_DETAIL_MAX),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "public_settings/app");
  }
}

/* -------------------------------------------------------------------------- */
/* Cloud-Synced Saved Presets (Text Properties, Animation & Sound)             */
/* -------------------------------------------------------------------------- */

const LOCAL_PRESETS_KEY = "fasttrack-saved-presets-v2";

export function readLocalSavedPresets(): SavedPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is SavedPreset =>
        Boolean(p) && typeof (p as SavedPreset).id === "string" && typeof (p as SavedPreset).name === "string",
    );
  } catch {
    return [];
  }
}

export function writeLocalSavedPresets(presets: SavedPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_PRESETS_KEY, JSON.stringify(presets.slice(0, VALIDATION_LIMITS.MAX_PRESETS)));
  } catch {
    // Ignore storage quota errors.
  }
}

export async function listCloudPresets(uid: string): Promise<SavedPreset[]> {
  const path = `users/${uid}/presets`;
  try {
    const q = query(
      collection(db, "users", uid, "presets"),
      where("ownerId", "==", uid),
      orderBy("updatedAt", "desc"),
      limit(VALIDATION_LIMITS.MAX_PRESETS),
    );
    const snap = await getDocs(q);
    return snap.docs.map((item) => {
      const d = item.data() as Record<string, unknown>;
      return {
        id: item.id,
        ownerId: String(d.ownerId ?? uid),
        name: String(d.name ?? "Preset"),
        includesText: Boolean(d.includesText),
        includesAnimation: Boolean(d.includesAnimation),
        includesSound: Boolean(d.includesSound),
        textPatch: d.textPatch && typeof d.textPatch === "object" ? (d.textPatch as SavedPreset["textPatch"]) : undefined,
        animation: d.animation && typeof d.animation === "object" ? (d.animation as SavedPreset["animation"]) : undefined,
        sound: d.sound && typeof d.sound === "object" ? (d.sound as SavedPreset["sound"]) : undefined,
        createdAt: tsToMs(d.createdAt) ?? Date.now(),
        updatedAt: tsToMs(d.updatedAt) ?? Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudPreset(uid: string, preset: SavedPreset): Promise<SavedPreset> {
  const cleanId = sanitizeString(preset.id, VALIDATION_LIMITS.ID_MAX).replace(/[^a-zA-Z0-9_\-]/g, "_") || `pr_${Date.now().toString(36)}`;
  const cleanName = sanitizeString(preset.name, VALIDATION_LIMITS.PRESET_NAME_MAX) || "Preset";
  const path = `users/${uid}/presets/${cleanId}`;
  const docRef = doc(db, "users", uid, "presets", cleanId);
  const existsSnap = await getDoc(docRef).catch(() => null);
  const isUpdate = Boolean(existsSnap?.exists());

  const payload = stripUndefined({
    id: cleanId,
    ownerId: uid,
    name: cleanName,
    includesText: Boolean(preset.includesText),
    includesAnimation: Boolean(preset.includesAnimation),
    includesSound: Boolean(preset.includesSound),
    textPatch: preset.includesText ? (preset.textPatch ?? null) : null,
    animation: preset.includesAnimation ? (preset.animation ?? null) : null,
    sound: preset.includesSound ? (preset.sound ?? null) : null,
    createdAt: isUpdate ? existsSnap?.data()?.createdAt ?? serverTimestamp() : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    if (isUpdate) {
      const updatePayload = stripUndefined({
        name: cleanName,
        includesText: Boolean(preset.includesText),
        includesAnimation: Boolean(preset.includesAnimation),
        includesSound: Boolean(preset.includesSound),
        textPatch: preset.includesText ? (preset.textPatch ?? null) : null,
        animation: preset.includesAnimation ? (preset.animation ?? null) : null,
        sound: preset.includesSound ? (preset.sound ?? null) : null,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(docRef, updatePayload);
    } else {
      await setDoc(docRef, payload);
    }
    return {
      ...preset,
      id: cleanId,
      ownerId: uid,
      name: cleanName,
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudPreset(uid: string, presetId: string): Promise<void> {
  const path = `users/${uid}/presets/${presetId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "presets", presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/* Cloud-Synced SFX Bookmarks (metadata only; no audio blobs)                  */
/* -------------------------------------------------------------------------- */

const LOCAL_SFX_BOOKMARKS_KEY = "fasttrack-sfx-bookmarks-v1";

export function readLocalSfxBookmarks(): SfxBookmark[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_SFX_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is SfxBookmark =>
        Boolean(b) && typeof (b as SfxBookmark).id === "string" && typeof (b as SfxBookmark).label === "string",
    );
  } catch {
    return [];
  }
}

export function writeLocalSfxBookmarks(bookmarks: SfxBookmark[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCAL_SFX_BOOKMARKS_KEY,
      JSON.stringify(bookmarks.slice(0, VALIDATION_LIMITS.MAX_SFX_BOOKMARKS)),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

function normalizeSfxCategory(raw: unknown): SfxCategory {
  if (raw === "transition" || raw === "ui" || raw === "impact" || raw === "glitch" || raw === "custom") {
    return raw;
  }
  return "custom";
}

export async function listCloudSfxBookmarks(uid: string): Promise<SfxBookmark[]> {
  const path = `users/${uid}/sfxBookmarks`;
  try {
    const q = query(
      collection(db, "users", uid, "sfxBookmarks"),
      where("ownerId", "==", uid),
      orderBy("updatedAt", "desc"),
      limit(VALIDATION_LIMITS.MAX_SFX_BOOKMARKS),
    );
    const snap = await getDocs(q);
    return snap.docs.map((item) => {
      const d = item.data() as Record<string, unknown>;
      return {
        id: item.id,
        ownerId: String(d.ownerId ?? uid),
        label: String(d.label ?? "SFX"),
        category: normalizeSfxCategory(d.category),
        source: d.source === "builtin" ? "builtin" : "upload",
        builtinId: typeof d.builtinId === "string" ? d.builtinId : undefined,
        assetId: typeof d.assetId === "string" ? d.assetId : undefined,
        url: typeof d.url === "string" ? d.url : undefined,
        duration: typeof d.duration === "number" && Number.isFinite(d.duration) ? d.duration : 0,
        createdAt: tsToMs(d.createdAt) ?? Date.now(),
        updatedAt: tsToMs(d.updatedAt) ?? Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudSfxBookmark(uid: string, bookmark: SfxBookmark): Promise<SfxBookmark> {
  const cleanId =
    sanitizeString(bookmark.id, VALIDATION_LIMITS.ID_MAX).replace(/[^a-zA-Z0-9_\-]/g, "_") ||
    `bm_${Date.now().toString(36)}`;
  const cleanLabel = sanitizeString(bookmark.label, VALIDATION_LIMITS.SFX_BOOKMARK_LABEL_MAX) || "SFX";
  const category = normalizeSfxCategory(bookmark.category);
  const source: "builtin" | "upload" = bookmark.source === "builtin" ? "builtin" : "upload";
  const duration = Math.max(0, Math.min(300, Number(bookmark.duration) || 0));
  const path = `users/${uid}/sfxBookmarks/${cleanId}`;
  const docRef = doc(db, "users", uid, "sfxBookmarks", cleanId);
  const existsSnap = await getDoc(docRef).catch(() => null);
  const isUpdate = Boolean(existsSnap?.exists());

  const cleanBuiltinId = bookmark.builtinId ? sanitizeString(bookmark.builtinId, 64) : null;
  const cleanAssetId = bookmark.assetId ? sanitizeString(bookmark.assetId, 128) : null;
  const cleanUrl = bookmark.url ? sanitizeString(bookmark.url, 500) : null;

  try {
    if (isUpdate) {
      await updateDoc(docRef, {
        label: cleanLabel,
        category,
        source,
        builtinId: cleanBuiltinId,
        assetId: cleanAssetId,
        url: cleanUrl,
        duration,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        id: cleanId,
        ownerId: uid,
        label: cleanLabel,
        category,
        source,
        builtinId: cleanBuiltinId,
        assetId: cleanAssetId,
        url: cleanUrl,
        duration,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...bookmark,
      id: cleanId,
      ownerId: uid,
      label: cleanLabel,
      category,
      source,
      builtinId: cleanBuiltinId ?? undefined,
      assetId: cleanAssetId ?? undefined,
      url: cleanUrl ?? undefined,
      duration,
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudSfxBookmark(uid: string, bookmarkId: string): Promise<void> {
  const path = `users/${uid}/sfxBookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "sfxBookmarks", bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Keep unused import check clean when callers only use updateDoc later.
export { updateDoc };
