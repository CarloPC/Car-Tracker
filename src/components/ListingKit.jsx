import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Copy, Download, Loader2 } from "lucide-react";
import { copyText } from "../lib/sharing";

const ua = () => navigator.userAgent || "";
// Messenger / Facebook / Instagram built-in browsers block downloads
const isInApp = () => /FBAN|FBAV|FB_IAB|Instagram/i.test(ua());
const isIOS = () => /iPad|iPhone|iPod/.test(ua()) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Link that asks the phone to open this page in a real browser
function externalBrowserUrl(target) {
  const u = new URL(target);
  if (/Android/i.test(ua())) {
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.slice(0, -1)};package=com.android.chrome;end`;
  }
  const encoded = encodeURIComponent(target);
  if (/Instagram/i.test(ua())) return `instagram://extbrowser/?url=${encoded}`;
  if (/Messenger|Orca/i.test(ua())) return `fb-messenger://extbrowser/?url=${encoded}`;
  return `x-safari-${target}`; // other iPhone in-app browsers
}

// The same page, with auto=1 so the download starts on arrival
function autoDownloadUrl() {
  const u = new URL(window.location.href);
  u.searchParams.set("auto", "1");
  return u.toString();
}

async function fetchPhotos(photos, baseName, onProgress) {
  const files = new Array(photos.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < photos.length) {
      const i = next++;
      try {
        const res = await fetch(photos[i].url);
        if (!res.ok) throw new Error(res.status);
        const blob = await res.blob();
        const type = blob.type || "image/jpeg";
        const ext = type.split("/")[1].replace("jpeg", "jpg");
        files[i] = new File([blob], `${baseName}-${String(i + 1).padStart(2, "0")}.${ext}`, { type });
      } catch (e) {
        console.error("Photo download failed", e);
      }
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, photos.length) }, worker));
  return files.filter(Boolean);
}

async function saveToDownloads(files) {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await new Promise((r) => setTimeout(r, 350)); // browsers drop downloads fired all at once
  }
}

// One button for agents: saves every photo and copies the description
export default function ListingKit({ name, description = "", photos = [] }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [ready, setReady] = useState(null); // iPhone: files waiting for the Save tap
  const [status, setStatus] = useState("");

  const [stuck, setStuck] = useState(false); // the browser didn't open by itself
  const [searchParams, setSearchParams] = useSearchParams();
  const autoStarted = useRef(false);

  const text = description.trim();
  const count = photos.length;
  const inApp = isInApp();

  // Arrived from Messenger: start downloading without another tap
  useEffect(() => {
    if (autoStarted.current || inApp || !count || searchParams.get("auto") !== "1") return;
    autoStarted.current = true;
    // Remove auto=1 so a refresh or another car doesn't download again
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("auto");
      return next;
    }, { replace: true });
    handleAll({ auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!count && !text) return null;

  async function openInBrowser() {
    // Copy now: the phone's clipboard carries over to Chrome
    if (text) copyText(text).then((ok) => ok && setStatus("Description copied. Opening your browser…"));
    window.location.href = externalBrowserUrl(autoDownloadUrl());
    setTimeout(() => {
      if (document.visibilityState === "visible") setStuck(true);
    }, 2500);
  }

  async function copyDescription() {
    const ok = await copyText(text);
    setStatus(ok ? "Description copied. Paste it into your listing." : "Couldn't copy. Press and hold the description below to copy it.");
    return ok;
  }

  async function shareFiles(files) {
    try {
      await navigator.share({ files });
      setStatus("Done. In Marketplace, add the photos, then paste the description.");
    } catch (e) {
      // Share sheet closed, or iOS needs a fresh tap after a slow download
      setReady(files);
      if (e.name !== "AbortError") setStatus(`Photos are ready. Tap “Save ${files.length} photos”, then choose Save Images.`);
    }
  }

  async function handleAll({ auto = false } = {}) {
    // Copy first: browsers only allow it right after the tap
    // (An automatic start has no tap, and Messenger already copied it)
    const copying = text && !auto ? copyText(text) : Promise.resolve(false);
    setBusy(true);
    setDone(0);
    setReady(null);
    setStatus("");
    const baseName = (name || "car").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "car";
    const files = await fetchPhotos(photos, baseName, setDone);
    const copied = await copying;
    setBusy(false);

    const missed = count - files.length;
    if (!files.length) return setStatus("Couldn't download the photos. Check your internet and try again.");

    if (isIOS() && navigator.canShare?.({ files })) return shareFiles(files);

    await saveToDownloads(files);
    setStatus(
      [
        `${files.length} photo${files.length === 1 ? "" : "s"} saved to Downloads.`,
        missed ? `${missed} failed, tap again to retry.` : "",
        copied ? "Description copied." : !text ? "" : auto ? "If pasting the description shows nothing, tap Copy description." : "Tap Copy description below.",
        "If your browser asks to allow multiple downloads, tap Allow.",
      ].filter(Boolean).join(" ")
    );
  }

  const primary = "flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-70";
  const amber = { backgroundColor: "var(--color-amber)", color: "#14171c" };

  return (
    <section className="px-4 pt-4 sm:px-6">
      {inApp ? (
        <>
          <button onClick={openInBrowser} className={primary} style={amber}>
            <Download className="h-4 w-4" />
            {count ? `Download ${count} photo${count === 1 ? "" : "s"}${text ? " + copy description" : ""}` : "Copy description"}
          </button>
          {stuck && (
            <div className="mt-2 rounded-xl border border-border bg-surface-2 p-3.5 text-sm">
              <p>Browser didn't open? Tap the ⋯ menu, then “Open in external browser” or “Open in Safari”.</p>
              <button
                onClick={async () => setStatus((await copyText(autoDownloadUrl())) ? "Link copied. Paste it in Chrome." : autoDownloadUrl())}
                className="mt-2 text-xs font-semibold underline"
              >
                Copy link instead
              </button>
            </div>
          )}
        </>
      ) : count > 0 && (
        ready ? (
          <button onClick={() => shareFiles(ready)} className={primary} style={amber}>
            <Download className="h-4 w-4" /> Save {ready.length} photos
          </button>
        ) : (
          <button onClick={() => handleAll()} disabled={busy} className={primary} style={amber}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {busy ? `Getting photos ${done}/${count}` : `Download ${count} photo${count === 1 ? "" : "s"}${text ? " + copy description" : ""}`}
          </button>
        )
      )}

      {text && (
        <button onClick={copyDescription} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-xs font-semibold text-ink-muted hover:text-ink">
          <Copy className="h-3.5 w-3.5" /> Copy description
        </button>
      )}

      <p role="status" className="mt-2 flex items-start gap-1.5 text-xs text-ink-muted empty:hidden">
        {status && <><Check className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--color-teal)" }} />{status}</>}
      </p>
    </section>
  );
}
