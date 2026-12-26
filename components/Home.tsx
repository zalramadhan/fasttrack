"use client";

import { useCallback, useEffect, useState } from "react";
import Editor from "./Editor";
import { readLocalProject, saveLocalProject } from "@/lib/local-store";
import type { SavedProject } from "@/lib/types";

export default function Home() {
  const [initialProject, setInitialProject] = useState<SavedProject | null>(null);
  const [editorKey, setEditorKey] = useState("boot");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const local = readLocalProject();
    if (local) {
      setInitialProject(local.project);
      setEditorKey(`local-${local.updatedAt}`);
    }
    setMounted(true);
  }, []);

  const handleSaveProject = useCallback(async (project: SavedProject) => {
    saveLocalProject(project);
  }, []);

  if (!mounted) {
    return (
      <div className="grid min-h-dvh place-items-center bg-bg text-[12px] text-muted">
        Loading editor...
      </div>
    );
  }

  return (
    <Editor
      key={editorKey}
      initialProject={initialProject}
      onSaveProject={handleSaveProject}
    />
  );
}
