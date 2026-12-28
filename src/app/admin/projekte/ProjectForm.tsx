"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import imageCompression from "browser-image-compression";
import {
  createProjectAction,
  moveProjectImageAction,
  removeProjectImageAction,
  type ProjectFormActionState,
  updateProjectAction,
  uploadProjectImagesAction,
} from "@/lib/admin-projects";
import type { UploadActionState } from "@/lib/admin-projects-types";import type { ProjectAdminRow } from "@/lib/project-service";

type ProjectFormProps =
  | { mode: "create"; initial?: undefined }
  | { mode: "edit"; initial: ProjectAdminRow };

const inputCls =
  "w-full rounded border border-gray-300 px-3 py-2 text-sm outline-none transition focus:border-gray-500 focus:ring-1 focus:ring-gray-300";

// Must not exceed MAX_UPLOAD_BYTES in lib/storage.ts (server-only module).
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

// Tried in order until the result fits below MAX_UPLOAD_BYTES.
const COMPRESSION_STEPS = [
  { maxWidthOrHeight: 2000, initialQuality: 0.8 },
  { maxWidthOrHeight: 1600, initialQuality: 0.75 },
  { maxWidthOrHeight: 1280, initialQuality: 0.7 },
  { maxWidthOrHeight: 1024, initialQuality: 0.6 },
];

const ALLOWED_INPUT_ACCEPT = "image/jpeg,image/png,image/webp";

const HEIC_ERROR =
  "HEIC-Dateien werden derzeit nicht unterstützt. Bitte lade ein JPG, PNG oder WebP hoch.";

function isHeic(file: File): boolean {
  const t = file.type.toLowerCase();
  if (t === "image/heic" || t === "image/heif") return true;
  const n = file.name.toLowerCase();
  return n.endsWith(".heic") || n.endsWith(".heif");
}

// Safari cannot encode WebP from a canvas and silently returns a (large) PNG.
function outputImageType(): "image/webp" | "image/jpeg" {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  return canvas.toDataURL("image/webp").startsWith("data:image/webp")
    ? "image/webp"
    : "image/jpeg";
}

async function compressForUpload(file: File): Promise<File> {
  const fileType = outputImageType();
  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";

  for (const step of COMPRESSION_STEPS) {
    const result = await imageCompression(file, {
      ...step,
      maxSizeMB: 1,
      fileType,
      useWebWorker: true,
    });
    if (result.size > 0 && result.size <= MAX_UPLOAD_BYTES) {
      const extension = result.type.split("/")[1] || "jpg";
      return new File([result], `${baseName}.${extension}`, {
        type: result.type,
      });
    }
  }

  throw new Error("Bild ist auch nach dem Verkleinern größer als 2 MB.");
}

type SessionProbe = "ok" | "expired" | "unreachable";

// The middleware redirects /admin requests without a valid session.
async function probeSession(): Promise<SessionProbe> {
  try {
    const res = await fetch(window.location.pathname, {
      method: "HEAD",
      cache: "no-store",
      redirect: "manual",
    });
    if (res.type === "opaqueredirect") return "expired";
    return res.ok ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

const SESSION_EXPIRED_ERROR =
  "Sitzung abgelaufen. Bitte in einem neuen Tab anmelden und dann hier erneut versuchen.";
const UNREACHABLE_ERROR =
  "Verbindung unterbrochen. Bitte Internet prüfen und erneut versuchen.";

export default function ProjectForm({ mode, initial }: ProjectFormProps) {
  const action = mode === "create" ? createProjectAction : updateProjectAction;
  const [state, formAction, pending] = useActionState<
    ProjectFormActionState,
    FormData
  >(action, undefined);

  const fieldErr = state?.fieldErrors ?? {};

  const defaults =
    state?.values ?? {
      title: initial?.title ?? "",
      location: initial?.location ?? "",
      year: initial?.year ?? "",
      shortText: initial?.shortText ?? "",
      fullText: initial?.fullText ?? "",
      published: initial?.published ?? true,
    };

  const formKey = state?.values
    ? `submitted-${defaults.title}-${defaults.location}-${defaults.year}-${defaults.shortText}-${defaults.fullText}-${defaults.published}`
    : `${mode}-${initial?.id ?? "new"}`;

  return (
    <div className="space-y-8">
      <form key={formKey} action={formAction} className="space-y-5">
        {mode === "edit" ? (
          <input type="hidden" name="id" value={initial.id} />
        ) : null}

        <p className="text-xs text-gray-500">* Pflichtfelder</p>

        <Field label="Titel *" error={fieldErr.title}>
          <input
            name="title"
            defaultValue={defaults.title}
            className={inputCls}
          />
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Ort *" error={fieldErr.location}>
            <input
              name="location"
              defaultValue={defaults.location}
              className={inputCls}
              placeholder="z. B. Augsburg"
            />
          </Field>
          <Field label="Jahr *" error={fieldErr.year}>
            <input
              name="year"
              defaultValue={defaults.year}
              className={inputCls}
              placeholder="z. B. 2024"
            />
          </Field>
        </div>

        <Field label="Kurztext (für Karte) *" error={fieldErr.shortText}>
          <textarea
            name="shortText"
            defaultValue={defaults.shortText}
            rows={2}
            className={inputCls}
          />
        </Field>

        <Field label="Volltext (für Projektseite) *" error={fieldErr.fullText}>
          <textarea
            name="fullText"
            defaultValue={defaults.fullText}
            rows={6}
            className={inputCls}
          />
        </Field>

        <Field label="Sichtbarkeit">
          <label className="mt-2 inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="published"
              defaultChecked={defaults.published}
            />
            Veröffentlicht
          </label>
        </Field>

        {state?.error ? (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ) : null}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {pending ? "Speichern…" : "Speichern"}
          </button>
          <Link
            href="/admin/projekte"
            className="text-sm text-gray-600 hover:underline"
          >
            Abbrechen
          </Link>
        </div>
      </form>

      {mode === "edit" ? (
        <ProjectImagesEditor
          projectId={initial.id}
          coverImage={initial.coverImage}
          images={initial.images}
        />
      ) : (
        <p className="rounded border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600">
          Bilder können nach dem ersten Speichern hochgeladen werden.
        </p>
      )}
    </div>
  );
}

const MAX_IMAGES_TOTAL = 15;

type SelectedFile = {
  id: string;
  file: File;
  url: string;
  status: "waiting" | "uploading" | "done" | "failed";
  error?: string;
  /**
   * Set when the outcome of an upload is unknown: number of project images
   * before the attempt. A higher number later means it was saved after all.
   */
  countBefore?: number;
};

const STATUS_LABELS: Record<SelectedFile["status"], string> = {
  waiting: "Wartet",
  uploading: "Lädt…",
  done: "Fertig ✓",
  failed: "Fehler",
};

function ProjectImagesEditor({
  projectId,
  coverImage,
  images,
}: {
  projectId: string;
  coverImage: string;
  images: string[];
}) {
  const allImages = coverImage ? [coverImage, ...images] : images;

  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();

  const [localError, setLocalError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadSuccessFlash, setUploadSuccessFlash] = useState(false);
  const [selected, setSelected] = useState<SelectedFile[]>([]);
  const [pendingEdits, setPendingEdits] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef(selected);
  const imageCountRef = useRef(allImages.length);
  const refreshDoneRef = useRef<(() => void) | null>(null);
  const uploadingRef = useRef(false);
  // Number of saved images as known to the running queue.
  const queueCountRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    imageCountRef.current = allImages.length;
  }, [allImages.length]);

  // Must stay below the effect that updates imageCountRef.
  useEffect(() => {
    if (!refreshing) {
      refreshDoneRef.current?.();
      refreshDoneRef.current = null;
    }
  }, [refreshing]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const s of selectedRef.current) URL.revokeObjectURL(s.url);
    };
  }, []);

  useEffect(() => {
    if (!uploadSuccessFlash) return;
    const timer = window.setTimeout(() => setUploadSuccessFlash(false), 3000);
    return () => window.clearTimeout(timer);
  }, [uploadSuccessFlash]);

  const openCount = selected.filter((s) => s.status !== "done").length;
  const doneCount = selected.length - openCount;
  const failedCount = selected.filter((s) => s.status === "failed").length;
  const hasUnknownOutcome = selected.some((s) => s.countBefore !== undefined);
  const freeSlots = Math.max(
    0,
    MAX_IMAGES_TOTAL - allImages.length - openCount,
  );
  const editsLocked = uploading || hasUnknownOutcome;

  function updateSelected(id: string, patch: Partial<SelectedFile>) {
    setSelected((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );
  }

  function removeSelectedFile(id: string) {
    const item = selected.find((s) => s.id === id);
    if (item) URL.revokeObjectURL(item.url);
    setSelected((prev) => prev.filter((s) => s.id !== id));
    setLocalError(null);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    // Copy before resetting the input, which empties the live FileList.
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;

    const supported = picked.filter((f) => !isHeic(f));
    const added = supported.slice(0, freeSlots);

    const messages: string[] = [];
    if (supported.length < picked.length) messages.push(HEIC_ERROR);
    if (added.length < supported.length) {
      messages.push(
        `Maximal ${MAX_IMAGES_TOTAL} Bilder pro Projekt: ${supported.length - added.length} Bild(er) nicht übernommen.`,
      );
    }
    setLocalError(messages.join(" ") || null);
    if (added.length === 0) return;

    setUploadSuccessFlash(false);
    for (const s of selected) {
      if (s.status === "done") URL.revokeObjectURL(s.url);
    }
    const newItems: SelectedFile[] = added.map((file) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
      file,
      url: URL.createObjectURL(file),
      status: "waiting",
    }));
    setSelected((prev) => [
      ...prev.filter((s) => s.status !== "done"),
      ...newItems,
    ]);
  }

  /** Reloads the server data and resolves once the new image list is shown. */
  function refreshImages(): Promise<void> {
    return new Promise((resolve) => {
      refreshDoneRef.current = resolve;
      startRefresh(() => router.refresh());
    });
  }

  /** Returns false if the queue has to stop. */
  async function uploadOne(item: SelectedFile): Promise<boolean> {
    const fail = (error: string, countBefore?: number) =>
      updateSelected(item.id, { status: "failed", error, countBefore });
    const succeed = () =>
      updateSelected(item.id, {
        status: "done",
        error: undefined,
        countBefore: undefined,
      });

    updateSelected(item.id, { status: "uploading", error: undefined });

    const session = await probeSession();
    if (session !== "ok") {
      const message =
        session === "expired" ? SESSION_EXPIRED_ERROR : UNREACHABLE_ERROR;
      fail(message, item.countBefore);
      setLocalError(message);
      return false;
    }

    // Earlier attempt with unknown outcome: check before sending it again.
    if (item.countBefore !== undefined) {
      await refreshImages();
      queueCountRef.current = imageCountRef.current;
      if (queueCountRef.current > item.countBefore) {
        succeed();
        return true;
      }
    }

    if (queueCountRef.current >= MAX_IMAGES_TOTAL) {
      fail(`Maximal ${MAX_IMAGES_TOTAL} Bilder pro Projekt erreicht`);
      return true;
    }

    let compressed: File;
    try {
      compressed = await compressForUpload(item.file);
    } catch (err) {
      fail(err instanceof Error ? err.message : "Komprimierung fehlgeschlagen");
      return true;
    }
    if (!mountedRef.current) return false;

    const countBefore = queueCountRef.current;
    const fd = new FormData();
    fd.append("id", projectId);
    fd.append("files", compressed, compressed.name);

    try {
      const result = await uploadProjectImagesAction(undefined, fd);
      if (!result) throw new Error("Keine Antwort vom Server");
      if (!result.ok) {
        fail(result.error ?? "Upload fehlgeschlagen");
        return true;
      }
      queueCountRef.current += 1;
      succeed();
      return true;
    } catch {
      // The server may or may not have saved the image.
      const after = await probeSession();
      if (after === "ok") {
        await refreshImages();
        if (imageCountRef.current > countBefore) {
          queueCountRef.current = imageCountRef.current;
          succeed();
          return true;
        }
      }
      const message =
        after === "expired"
          ? SESSION_EXPIRED_ERROR
          : after === "unreachable"
            ? UNREACHABLE_ERROR
            : "Upload fehlgeschlagen. Bitte erneut versuchen.";
      fail(message, countBefore);
      setLocalError(message);
      return false;
    }
  }

  async function handleUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (uploadingRef.current) return;
    setLocalError(null);
    setUploadSuccessFlash(false);

    // Files with unknown outcome go first, before the image count changes.
    const queue = selected
      .filter((s) => s.status !== "done")
      .sort(
        (a, b) =>
          Number(b.countBefore !== undefined) -
          Number(a.countBefore !== undefined),
      );
    if (queue.length === 0) {
      setLocalError("Bitte ein Bild auswählen.");
      return;
    }

    uploadingRef.current = true;
    queueCountRef.current = allImages.length;
    setUploading(true);
    try {
      for (const item of queue) {
        if (!mountedRef.current) return;
        if (!(await uploadOne(item))) break;
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  // Clear the selection once every file has been uploaded.
  useEffect(() => {
    if (uploading || selected.length === 0 || openCount > 0) return;
    for (const s of selected) URL.revokeObjectURL(s.url);
    setSelected([]);
    setUploadSuccessFlash(true);
  }, [uploading, selected, openCount]);

  const pickerDisabled = uploading || freeSlots === 0;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-5">
      <h2 className="mb-1 text-base font-semibold text-gray-800">
        Projektbilder ({allImages.length})
      </h2>
      <p className="mb-4 text-sm text-gray-600">
        Das erste Bild ist das Hauptbild.
      </p>

      {allImages.length === 0 ? (
        <p className="mb-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Dieses Projekt hat noch kein Bild. Bitte mindestens ein Bild hochladen,
          sonst bleibt die Projektkarte leer.
        </p>
      ) : (
        <ul className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2 md:gap-3">
          {allImages.map((url, idx) => (
            <li
              key={url}
              className="relative overflow-hidden rounded border border-gray-200"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt=""
                className="h-[130px] w-full object-cover"
              />
              {idx === 0 ? (
                <span className="absolute left-1 top-1 rounded bg-black/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  Hauptbild
                </span>
              ) : null}
              <ImageActions
                projectId={projectId}
                url={url}
                isFirst={idx === 0}
                isLast={idx === allImages.length - 1}
                locked={editsLocked}
                onPendingChange={setPendingEdits}
              />
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleUpload} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            id={`project-files-${projectId}`}
            type="file"
            accept={ALLOWED_INPUT_ACCEPT}
            multiple
            onChange={handleFileChange}
            disabled={pickerDisabled}
            className="sr-only"
            aria-label="Projektbilder auswählen"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={pickerDisabled}
            className="rounded border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-900 transition hover:bg-gray-100 disabled:opacity-50"
          >
            Bilder auswählen
          </button>
          <p className="text-xs text-gray-500">
            Max. 15 Bilder pro Projekt. Bilder werden automatisch verkleinert.
          </p>
        </div>

        {selected.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-700" aria-live="polite">
              {uploading || doneCount > 0 || failedCount > 0
                ? `${doneCount} von ${selected.length} hochgeladen` +
                  (failedCount > 0 ? ` · ${failedCount} fehlgeschlagen` : "")
                : selected.length === 1
                  ? "1 Bild ausgewählt"
                  : `${selected.length} Bilder ausgewählt`}
            </p>
            {uploading ? (
              <progress
                className="h-2 w-full"
                value={doneCount}
                max={selected.length}
              />
            ) : null}
            <ul className="flex flex-wrap gap-2">
              {selected.map((s) => (
                <li
                  key={s.id}
                  className={`w-[88px] shrink-0 overflow-hidden rounded border bg-gray-50 ${
                    s.status === "failed"
                      ? "border-red-400"
                      : "border-dashed border-gray-300"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={s.url}
                    alt={s.file.name}
                    className="h-[88px] w-[88px] object-cover"
                  />
                  <p
                    className={`px-1 py-0.5 text-center text-[10px] ${
                      s.status === "failed" ? "text-red-700" : "text-gray-600"
                    }`}
                  >
                    {STATUS_LABELS[s.status]}
                  </p>
                  {s.status !== "done" ? (
                    <button
                      type="button"
                      onClick={() => removeSelectedFile(s.id)}
                      disabled={uploading}
                      className="w-full bg-black/75 py-1 text-[10px] font-medium text-white hover:bg-black disabled:opacity-50"
                      title={s.file.name}
                    >
                      Entfernen
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {selected.map((s) =>
              s.error ? (
                <p key={s.id} className="text-xs text-red-700">
                  {s.file.name}: {s.error}
                </p>
              ) : null,
            )}
          </div>
        ) : null}

        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <button
            type="submit"
            disabled={uploading || pendingEdits > 0 || openCount === 0}
            className="rounded bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {uploading
              ? "Wird hochgeladen…"
              : failedCount > 0
                ? "Fehlgeschlagene erneut versuchen"
                : openCount > 1
                  ? `${openCount} Bilder hochladen`
                  : "Ausgewähltes Bild hochladen"}
          </button>
          <p className="text-xs text-gray-500">
            {uploading
              ? "Bitte diese Seite geöffnet lassen."
              : "JPG, PNG oder WebP · werden automatisch verkleinert"}
          </p>
        </div>

        {localError ? (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
            {localError}
          </p>
        ) : null}
        {uploadSuccessFlash ? (
          <p className="rounded bg-green-50 px-3 py-2 text-sm text-green-700">
            Bilder hinzugefügt.
          </p>
        ) : null}
      </form>
    </section>
  );
}

function ImageActions({
  projectId,
  url,
  isFirst,
  isLast,
  locked,
  onPendingChange,
}: {
  projectId: string;
  url: string;
  isFirst: boolean;
  isLast: boolean;
  locked: boolean;
  onPendingChange: (update: (count: number) => number) => void;
}) {
  const [removeState, removeAction, removePending] = useActionState<
    UploadActionState,
    FormData
  >(removeProjectImageAction, undefined);
  const [moveState, moveAction, movePending] = useActionState<
    UploadActionState,
    FormData
  >(moveProjectImageAction, undefined);

  function dispatchMove(direction: "up" | "down") {
    const fd = new FormData();
    fd.append("id", projectId);
    fd.append("url", url);
    fd.append("direction", direction);
    startTransition(() => {
      moveAction(fd);
    });
  }

  function dispatchRemove() {
    const fd = new FormData();
    fd.append("id", projectId);
    fd.append("url", url);
    startTransition(() => {
      removeAction(fd);
    });
  }

  const pending = removePending || movePending;

  useEffect(() => {
    if (!pending) return;
    onPendingChange((n) => n + 1);
    return () => onPendingChange((n) => n - 1);
  }, [pending, onPendingChange]);

  const busy = pending || locked;
  const error = removeState?.error || moveState?.error;

  return (
    <>
      <div className="absolute right-1 top-1 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => dispatchMove("up")}
          disabled={busy || isFirst}
          title="Nach oben"
          className="rounded bg-black/70 px-2 py-1 text-xs text-white transition hover:bg-black disabled:opacity-30"
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => dispatchMove("down")}
          disabled={busy || isLast}
          title="Nach unten"
          className="rounded bg-black/70 px-2 py-1 text-xs text-white transition hover:bg-black disabled:opacity-30"
        >
          ↓
        </button>
      </div>
      <div className="absolute bottom-1 right-1">
        <button
          type="button"
          onClick={dispatchRemove}
          disabled={busy}
          title="Entfernen"
          className="rounded bg-black/70 px-2 py-1 text-xs text-white transition hover:bg-red-700 disabled:opacity-50"
        >
          {removePending ? "…" : "Entfernen"}
        </button>
      </div>
      {error ? (
        <span className="absolute bottom-1 left-1 rounded bg-red-600/90 px-1.5 py-0.5 text-[10px] text-white">
          {error}
        </span>
      ) : null}
    </>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">
        {label}
      </label>
      {children}
      {hint && !error ? (
        <p className="mt-1 text-xs text-gray-500">{hint}</p>
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
