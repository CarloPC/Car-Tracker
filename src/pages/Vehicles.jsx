import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useData } from "../context/DataContext";
import TopBar from "../components/TopBar";
import VehicleFormModal from "../components/VehicleFormModal";
import VehiclePhotosModal from "../components/VehiclePhotosModal";
import { vehicleStats, portfolioTotals, isSold, isDisplayOnly, registrationStatus, registrationCountdown, REGISTRATION_STATUS } from "../lib/calculations";
import RegistrationBadge from "../components/RegistrationBadge";
import { SellingPriceEditor } from "../components/SellingPrice";
import VehicleAvatar from "../components/VehicleAvatar";
import { formatMoney, formatDate } from "../lib/constants";
import VehicleDetailsModal from "../components/VehicleDetailsModal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import { useConfirm } from "../components/ConfirmDialog";
import ShareChooser from "../components/ShareChooser";
import { findOrphans, deleteOrphans } from "../lib/cleanup";
import { listCarPhotos } from "../lib/supabase";
import {
  copyText, disableBulkShare, enableBulkShare, garageUrl, orderPhotos, publicFieldsOf,
  publishVehicle, shareUrl, unpublishVehicle, useBulkShare, useSharedVehicleSync,
} from "../lib/sharing";
import { Pencil, Images, Share2, Link2, LayoutGrid, Copy, Loader2, AlertTriangle } from "lucide-react";

// Loads photos for the owner's own vehicle and shows the details modal with owner extras
function OwnerDetails({ vehicle, stats, uid, photoVersion, onClose, onShare, onEdit, onPhotos }) {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listCarPhotos(uid, vehicle.id)
      .then((list) => !cancelled && setPhotos(orderPhotos(list, vehicle.coverPath)))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [uid, vehicle.id, vehicle.coverPath, photoVersion]);

  return (
    <VehicleDetailsModal
      vehicle={{ ...publicFieldsOf(vehicle), sellingPrice: stats.sellingPrice }}
      photos={photos}
      photosLoading={loading}
      onClose={onClose}
      owner={{
        purchasePrice: stats.purchasePrice,
        expenses: stats.expenses,
        invested: stats.invested,
        sold: stats.sold,
        profit: stats.profit,
        displayOnly: stats.displayOnly,
        onShare,
        onEdit,
        onPhotos,
      }}
    />
  );
}

export default function Vehicles({ onMenu }) {
  const { vehicles, entries, loading, updateVehicle, activeVehicleId } = useData();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [cleaning, setCleaning] = useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewingPhotos, setViewingPhotos] = useState(null); // vehicle object
  const [photoVersion, setPhotoVersion] = useState(0); // bump to refresh profile pictures
  const [photoTouch, setPhotoTouch] = useState({ vehicleId: null, version: 0 }); // which car's photos changed
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sharing, setSharing] = useState(null); // { vehicle } or { stock: true } while choosing who the link is for
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "in-stock" | "sold"

  // Respect the vehicle dropdown in the TopBar ("all" shows everything)
  const scopedVehicles = useMemo(
    () => (activeVehicleId === "all" ? vehicles : vehicles.filter((v) => v.id === activeVehicleId)),
    [vehicles, activeVehicleId]
  );

  // ...then the In-Stock / Sold filter (sold cars are fully hidden under "In-Stock")
  const statusCounts = useMemo(() => {
    const sold = scopedVehicles.filter(isSold).length;
    return { all: scopedVehicles.length, "in-stock": scopedVehicles.length - sold, sold };
  }, [scopedVehicles]);
  const visibleVehicles = useMemo(
    () =>
      statusFilter === "all"
        ? scopedVehicles
        : scopedVehicles.filter((v) => (statusFilter === "sold" ? isSold(v) : !isSold(v))),
    [scopedVehicles, statusFilter]
  );

  const totals = portfolioTotals(visibleVehicles, entries);

  // Registration alerts: every unsold car that is expired or expiring within 30 days
  // (checks the whole garage, not just the current filter, so nothing slips by)
  const regAlerts = vehicles
    .filter((v) => !isSold(v))
    .map((v) => ({ v, reg: registrationStatus(v.registration_expiry) }))
    .filter(({ reg }) => reg.status === REGISTRATION_STATUS.EXPIRING || reg.status === REGISTRATION_STATUS.EXPIRED)
    .sort((a, b) => a.reg.daysLeft - b.reg.daysLeft);
  const expiredCount = regAlerts.filter(({ reg }) => reg.status === REGISTRATION_STATUS.EXPIRED).length;

  // Keep public snapshots of shared vehicles up to date
  const bulk = useBulkShare(user?.uid);
  useSharedVehicleSync(user?.uid, vehicles, photoTouch, bulk.enabled, !loading && bulk.ready);

  // Details modal is driven by the URL (?vehicleId=...) so it can be linked and the back button closes it
  const detailsId = searchParams.get("vehicleId") || searchParams.get("sharedId");
  const detailsVehicle = vehicles.find((v) => v.id === detailsId);
  const openDetails = (v) => setSearchParams({ vehicleId: v.id });
  const closeDetails = () => setSearchParams({}, { replace: true });

  // A vehicleId that isn't in my garage (someone else's link) -> show the public view
  useEffect(() => {
    if (detailsId && !loading && !detailsVehicle) navigate(`/v/${encodeURIComponent(detailsId)}`, { replace: true });
  }, [detailsId, loading, detailsVehicle, navigate]);

  // Photos / public copies left behind by vehicles deleted earlier
  async function handleCleanup() {
    setCleaning(true);
    try {
      const found = await findOrphans(user.uid);
      if (!found.folders.length && !found.publicRefs.length) return toast("Nothing to clean up");
      confirm({
        title: "Delete leftover files?",
        message: `Found ${found.photoCount} photo(s) and ${found.publicRefs.length} public copy(ies) belonging to vehicles that no longer exist.`,
        onConfirm: async () => {
          await deleteOrphans(user.uid, found);
          toast("Leftovers deleted");
        },
      });
    } catch (e) {
      console.error(e);
      toast("Couldn't check storage. Please try again.", "error");
    } finally {
      setCleaning(false);
    }
  }

  function handlePickAudience(audience) {
    const target = sharing;
    setSharing(null);
    if (target.stock) handleShareAll(audience);
    else handleShare(target.vehicle, audience);
  }

  async function handleShare(v, audience) {
    const url = shareUrl(v.id, audience);
    try {
      if (v.shared || bulk.enabled) {
        // Already published: copy right away (keeps the click's clipboard permission)
        const ok = await copyText(url);
        if (!v.shared) updateVehicle(v.id, { shared: true });
        else publishVehicle(user.uid, v, bulk.enabled).catch(() => {});
        toast(ok ? "Link copied to clipboard!" : url);
        return;
      }
      await publishVehicle(user.uid, v, false);
      await updateVehicle(v.id, { shared: true });
      const ok = await copyText(url);
      toast(ok ? "Link copied to clipboard!" : "Sharing is on — tap Share again to copy the link");
    } catch (e) {
      console.error(e);
      toast("Couldn't create the share link. Check your Firestore rules.", "error");
    }
  }

  async function handleStopSharing(v) {
    if (!window.confirm("Stop sharing this vehicle's link? Anyone with the link will no longer be able to open it.")) return;
    try {
      // If the all-stock link is on, the car stays listed there
      if (bulk.enabled) await publishVehicle(user.uid, v, true);
      else await unpublishVehicle(v.id);
      await updateVehicle(v.id, { shared: false });
      toast("Sharing stopped");
    } catch (e) {
      console.error(e);
      toast("Couldn't stop sharing. Please try again.", "error");
    }
  }

  // ---- Bulk share: one link for all cars
  async function handleShareAll(audience) {
    const url = garageUrl(user.uid, audience);
    if (bulk.enabled) {
      const ok = await copyText(url);
      toast(ok ? "Stock link copied to clipboard!" : url);
      return;
    }
    setBulkBusy(true);
    try {
      await enableBulkShare(user.uid, vehicles);
      const ok = await copyText(url);
      toast(ok ? "Stock link copied to clipboard!" : "Stock sharing is on — tap Copy link");
    } catch (e) {
      console.error(e);
      toast("Couldn't create the stock link. Check your Firestore rules.", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleStopBulk() {
    if (!window.confirm("Stop sharing your stock? The all-cars link will stop working.")) return;
    setBulkBusy(true);
    try {
      await disableBulkShare(user.uid, vehicles);
      toast("Stock sharing stopped");
    } catch (e) {
      console.error(e);
      toast("Couldn't stop sharing. Please try again.", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="flex-1">
      <TopBar title="Vehicles" subtitle={activeVehicleId === "all" && statusFilter === "all" ? `${vehicles.length} in your garage` : `Showing ${visibleVehicles.length} of ${vehicles.length}`} onMenu={onMenu} onAdd={() => setShowAdd(true)} addLabel="Add vehicle" />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        {vehicles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border py-16 text-center text-sm text-ink-muted">
            No vehicles yet. Add one to start tracking what you bought it for.
          </div>
        ) : (
          <>
          {/* Registration expiry alert */}
          {regAlerts.length > 0 && (
            <div
              role="alert"
              className="mb-4 rounded-2xl border p-4"
              style={{
                borderColor: expiredCount > 0 ? "var(--color-coral)" : "var(--color-amber)",
                backgroundColor: expiredCount > 0 ? "rgba(242,84,91,0.08)" : "rgba(242,169,59,0.08)",
              }}
            >
              <div className="flex items-start gap-3">
                <span
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: expiredCount > 0 ? "rgba(242,84,91,0.15)" : "rgba(242,169,59,0.15)" }}
                >
                  <AlertTriangle className="h-4 w-4" style={{ color: expiredCount > 0 ? "var(--color-coral)" : "var(--color-amber)" }} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    {regAlerts.length} vehicle{regAlerts.length !== 1 ? "s need" : " needs"} registration renewal
                  </div>
                  <div className="text-xs text-ink-muted">
                    {expiredCount > 0 ? `${expiredCount} already expired · ` : ""}
                    {regAlerts.length - expiredCount > 0 ? `${regAlerts.length - expiredCount} expiring within 30 days` : "Renew as soon as possible"}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {regAlerts.map(({ v, reg }) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => openDetails(v)}
                        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
                        style={{ backgroundColor: reg.bg, color: reg.color }}
                      >
                        {v.name}
                        <span className="font-normal opacity-90">· {registrationCountdown(reg.daysLeft)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bulk share: one link, every car */}
          <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: "rgba(91,157,242,0.15)" }}
              >
                <LayoutGrid className="h-4 w-4" style={{ color: "var(--color-blue)" }} />
              </span>
              <div>
                <div className="text-sm font-semibold">Share all my stock</div>
                <div className="text-xs text-ink-muted">
                  {bulk.enabled
                    ? "Live — anyone with the link can browse all your cars."
                    : "One link where buyers can browse every car you have."}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                onClick={() => setSharing({ stock: true })}
                disabled={bulkBusy}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60 sm:flex-none"
                style={{ backgroundColor: "var(--color-amber)", color: "#14171c" }}
              >
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : bulk.enabled ? <Copy className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                {bulkBusy ? "Publishing…" : bulk.enabled ? "Copy stock link" : "Share all stock"}
              </button>
              {bulk.enabled && !bulkBusy && (
                <button
                  onClick={handleStopBulk}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-ink-muted hover:border-ink-faint hover:text-ink"
                >
                  Stop
                </button>
              )}
            </div>
          </div>

          {/* Status filter */}
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            {[
              { id: "all", label: "All" },
              { id: "in-stock", label: "In-Stock" },
              { id: "sold", label: "Sold" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={statusFilter === opt.id}
                onClick={() => setStatusFilter(opt.id)}
                className="rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors"
                style={
                  statusFilter === opt.id
                    ? { backgroundColor: "var(--color-amber)", color: "#14171c" }
                    : { backgroundColor: "var(--color-surface-2)", color: "var(--color-ink-muted)" }
                }
              >
                {opt.label} <span className="opacity-70">{statusCounts[opt.id]}</span>
              </button>
            ))}
          </div>

          {totals.projectedCount > 0 && (
            <div className="mb-4 grid grid-cols-2 gap-3 rounded-2xl border border-border bg-surface p-4 text-sm sm:max-w-md">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">Expected revenue</div>
                <div className="font-mono">{formatMoney(totals.projectedRevenue)}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">Expected net profit</div>
                <div className="font-mono font-semibold" style={{ color: totals.projectedProfit >= 0 ? "var(--color-teal)" : "var(--color-coral)" }}>
                  {totals.projectedProfit >= 0 ? "+" : "−"}{formatMoney(Math.abs(totals.projectedProfit))}
                </div>
              </div>
              <div className="col-span-2 text-[11px] text-ink-faint">
                Across {totals.projectedCount} unsold car{totals.projectedCount !== 1 ? "s" : ""} with a selling price
              </div>
            </div>
          )}
          {visibleVehicles.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border py-12 text-center text-sm text-ink-muted">
              No {statusFilter === "sold" ? "sold" : "in-stock"} vehicles{activeVehicleId !== "all" ? " for this selection" : ""}.
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleVehicles.map((v) => {
              const s = vehicleStats(v, entries);
              const reg = registrationStatus(v.registration_expiry);
              const regAlert = !s.sold && (reg.status === REGISTRATION_STATUS.EXPIRING || reg.status === REGISTRATION_STATUS.EXPIRED);
              return (
                <div
                  key={v.id}
                  className="rounded-2xl border border-border bg-surface p-5"
                  style={regAlert ? { borderColor: reg.color } : undefined}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      <VehicleAvatar vehicle={v} refreshKey={photoVersion} size={72} onClick={() => openDetails(v)} />
                      <button onClick={() => openDetails(v)} className="text-left">
                        <div className="font-display text-sm font-semibold">{v.name}</div>
                        <div className="text-xs text-ink-muted">{[v.year, v.make, v.model].filter(Boolean).join(" ") || "No details yet"}</div>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      {/* Share / copy link */}
                      <button
                        onClick={() => setSharing({ vehicle: v })}
                        title="Share / copy link"
                        className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                      {/* Photos button */}
                      <button
                        onClick={() => setViewingPhotos(v)}
                        title="View photos"
                        className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink"
                      >
                        <Images className="h-3.5 w-3.5" />
                      </button>
                      {/* Edit button */}
                      <button onClick={() => setEditing(v)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                      style={
                        s.sold
                          ? { backgroundColor: "var(--color-teal-dim)", color: "var(--color-teal)" }
                          : { backgroundColor: "var(--color-surface-2)", color: "var(--color-ink-muted)" }
                      }
                    >
                      {s.sold ? "Sold" : "In stock"}
                    </span>
                    <span className="text-xs text-ink-muted">{v.plate || "No plate"}</span>
                    {!s.sold && <RegistrationBadge expiry={v.registration_expiry} />}
                    {v.shared && (
                      <button
                        onClick={() => handleStopSharing(v)}
                        title="Shared — tap to stop sharing"
                        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{ backgroundColor: "rgba(91,157,242,0.15)", color: "var(--color-blue)" }}
                      >
                        <Link2 className="h-3 w-3" /> Shared
                      </button>
                    )}
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-ink-muted">Bought for</dt>
                      <dd className="font-mono">{formatMoney(s.purchasePrice)}</dd>
                      <dd className="mt-0.5 text-ink-faint">{formatDate(v.purchaseDate)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">{s.sold ? "Sold for" : "Odometer"}</dt>
                      <dd className="font-mono">
                        {s.sold ? formatMoney(s.salePrice) : v.odometer ? `${Number(v.odometer).toLocaleString()} km` : "—"}
                      </dd>
                      {s.sold && <dd className="mt-0.5 text-ink-faint">{formatDate(v.saleDate)}</dd>}
                    </div>
                  </dl>

                  <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-sm">
                    <span className="text-ink-muted">−{formatMoney(s.expenses)} expenses</span>
                    {s.displayOnly ? (
                      <span className="text-ink-muted">Display only · not in totals</span>
                    ) : s.sold ? (
                      <span style={{ color: s.profit >= 0 ? "var(--color-teal)" : "var(--color-coral)" }}>
                        {s.profit >= 0 ? "+" : "−"}{formatMoney(Math.abs(s.profit))} profit
                      </span>
                    ) : (
                      <span className="text-ink-muted">{isDisplayOnly(v) ? "Display only · not in totals" : `${formatMoney(s.invested)} invested`}</span>
                    )}
                  </div>

                  {!s.sold && <SellingPriceEditor vehicle={v} invested={s.invested} displayOnly={s.displayOnly} />}

                  {/* Photos quick-link row */}
                  <button
                    onClick={() => setViewingPhotos(v)}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border py-2 text-xs font-medium text-ink-muted transition-colors hover:border-ink-faint hover:text-ink"
                  >
                    <Images className="h-3.5 w-3.5" />
                    View / add photos
                  </button>
                </div>
              );
            })}
          </div>
          </>
        )}

        <button
          type="button"
          onClick={handleCleanup}
          disabled={cleaning || loading}
          className="mx-auto mt-8 flex items-center gap-1.5 text-xs text-ink-faint hover:text-ink disabled:opacity-50"
        >
          {cleaning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {cleaning ? "Checking storage…" : "Clean up unused photos"}
        </button>
      </div>

      {detailsVehicle && (
        <OwnerDetails
          vehicle={detailsVehicle}
          stats={vehicleStats(detailsVehicle, entries)}
          uid={user.uid}
          photoVersion={photoVersion}
          onClose={closeDetails}
          onShare={() => setSharing({ vehicle: detailsVehicle })}
          onEdit={() => setEditing(detailsVehicle)}
          onPhotos={() => setViewingPhotos(detailsVehicle)}
        />
      )}
      {sharing && (
        <ShareChooser
          title={sharing.stock ? "All my stock" : sharing.vehicle.name}
          onPick={handlePickAudience}
          onClose={() => setSharing(null)}
        />
      )}
      {showAdd && <VehicleFormModal onClose={() => setShowAdd(false)} />}
      {editing && (
        <VehicleFormModal
          vehicle={editing}
          onClose={() => setEditing(null)}
          // Leave the details view, otherwise it redirects to the deleted car's public page
          onDeleting={(id) => detailsId === id && closeDetails()}
        />
      )}
      {viewingPhotos && <VehiclePhotosModal vehicle={viewingPhotos} onClose={() => {
          setPhotoTouch((t) => ({ vehicleId: viewingPhotos.id, version: t.version + 1 }));
          setViewingPhotos(null);
          setPhotoVersion((n) => n + 1);
        }} />}
    </div>
  );
}