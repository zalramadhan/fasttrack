"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Editor from "./Editor";
import {
  loadCloudProject,
  readLocalProject,
  saveCloudProject,
  saveLocalProject,
} from "@/lib/firebase/data";
import { useFirebase } from "@/lib/firebase/provider";
import type { SavedProject } from "@/lib/types";

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve(null);
      });
  });
}

export default function Home() {
  const { profile, settings, getIdToken } = useFirebase();
  const [initialProject, setInitialProject] = useState<SavedProject | null>(null);
  const [editorKey, setEditorKey] = useState("boot");
  const [mounted, setMounted] = useState(false);
  const localUpdatedAtRef = useRef<number>(0);
  const interactedRef = useRef(false);
  const syncedUidRef = useRef<string | null>(null);

  // Open the editor immediately from localStorage without waiting on Firebase or IndexedDB.
  useEffect(() => {
    const local = readLocalProject();
    if (local) {
      localUpdatedAtRef.current = local.updatedAt;
      setInitialProject(local.project);
      setEditorKey(`local-${local.updatedAt}`);
    }
    setMounted(true);
  }, []);

  // When a Google user signs in, silently pull their newer cloud project if they haven't edited yet.
  useEffect(() => {
    if (!mounted || !profile?.id) return;
    if (syncedUidRef.current === profile.id) return;
    syncedUidRef.current = profile.id;

    let cancelled = false;
    void (async () => {
      const cloud = await withTimeout(loadCloudProject(profile.id), 5000);
      if (cancelled || !cloud || interactedRef.current) return;
      if (cloud.updatedAt > localUpdatedAtRef.current) {
        localUpdatedAtRef.current = cloud.updatedAt;
        setInitialProject(cloud.project);
        setEditorKey(`cloud-${profile.id}-${cloud.updatedAt}`);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mounted, profile?.id]);

  const handleSaveProject = useCallback(
    async (project: SavedProject) => {
      interactedRef.current = true;
      const updatedAt = saveLocalProject(project);
      localUpdatedAtRef.current = updatedAt;
      if (profile) {
        await saveCloudProject(profile.id, project);
      }
    },
    [profile],
  );

  // Render the editor shell immediately without blocking on authReady.
  if (!mounted) {
    return <div className="min-h-screen bg-paper text-ink" />;
  }

  return (
    <div
      onPointerDownCapture={() => {
        interactedRef.current = true;
      }}
      onKeyDownCapture={() => {
        interactedRef.current = true;
      }}
    >
      <Editor
        key={editorKey}
        user={profile}
        initialProject={initialProject}
        shopeeUrl={settings.shopeeUrl}
        onSaveProject={handleSaveProject}
        getIdToken={getIdToken}
      />
    </div>
  );
}
