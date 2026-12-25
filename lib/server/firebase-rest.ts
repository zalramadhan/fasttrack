import firebaseConfig from "@/firebase-applet-config.json";
import { ADMIN_EMAIL } from "@/lib/firebase/validation";
import type { UserPlan, UserRole } from "@/lib/types";

export type VerifiedFirebaseCaller = {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  plan: UserPlan;
};

type LookupUser = {
  localId?: string;
  email?: string;
  emailVerified?: boolean;
};

function readBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 20 ? token : null;
}

function extractStringField(
  fields: Record<string, Record<string, unknown>> | undefined,
  key: string,
): string | null {
  const value = fields?.[key]?.stringValue;
  return typeof value === "string" ? value : null;
}

/**
 * Verify a Firebase ID token using Google Identity Toolkit and read the caller's
 * own Firestore profile document using their Bearer token (no firebase-admin needed).
 */
export async function verifyFirebaseCaller(
  req: Request,
): Promise<VerifiedFirebaseCaller | null> {
  const idToken = readBearerToken(req);
  if (!idToken) return null;

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!lookupRes.ok) return null;
    const lookupJson = (await lookupRes.json()) as { users?: LookupUser[] };
    const user = lookupJson.users?.[0];
    if (!user?.localId || !user.email) return null;

    const uid = user.localId;
    const email = user.email.toLowerCase();
    const emailVerified = Boolean(user.emailVerified);
    let plan: UserPlan = "free";
    let role: UserRole = emailVerified && email === ADMIN_EMAIL ? "admin" : "user";

    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
    const docRes = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);

    if (docRes?.ok) {
      const docJson = (await docRes.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      const storedPlan = extractStringField(docJson.fields, "plan");
      const storedRole = extractStringField(docJson.fields, "role");
      const storedStatus = extractStringField(docJson.fields, "status");
      if (storedStatus !== "suspended") {
        if (storedPlan === "lifetime") plan = "lifetime";
        if (storedRole === "admin" && emailVerified && email === ADMIN_EMAIL) {
          role = "admin";
        }
      }
    }

    if (role !== "admin" && emailVerified) {
      const adminMarkerUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(uid)}`;
      const markerRes = await fetch(adminMarkerUrl, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(5_000),
      }).catch(() => null);
      if (markerRes?.ok) role = "admin";
    }

    return { uid, email, emailVerified, role, plan };
  } catch (error) {
    console.warn("[firebase-rest] token check failed", error);
    return null;
  }
}
