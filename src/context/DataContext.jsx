import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  where,
  writeBatch,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import { deleteVehiclePhotos } from "../lib/supabase";
import { CAPITAL_MODES } from "../lib/calculations";
import { useAuth } from "./AuthContext";

const DataContext = createContext(null);

export function DataProvider({ children }) {
  const { user } = useAuth();
  const [vehicles, setVehicles] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeVehicleId, setActiveVehicleId] = useState("all");
  // How totals are computed: "cumulative" (every purchase stacks up) or "recycling" (net capital)
  const [capitalMode, setCapitalModeState] = useState(() => {
    try {
      const saved = localStorage.getItem("capitalMode");
      return saved === CAPITAL_MODES.RECYCLING ? CAPITAL_MODES.RECYCLING : CAPITAL_MODES.CUMULATIVE;
    } catch {
      return CAPITAL_MODES.CUMULATIVE;
    }
  });
  const setCapitalMode = (mode) => {
    setCapitalModeState(mode);
    try { localStorage.setItem("capitalMode", mode); } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!user) {
      setVehicles([]);
      setEntries([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const vehiclesRef = collection(db, "users", user.uid, "vehicles");
    const entriesRef = query(collection(db, "users", user.uid, "entries"), orderBy("date", "desc"));

    let vehiclesLoaded = false;
    let entriesLoaded = false;
    const maybeDoneLoading = () => {
      if (vehiclesLoaded && entriesLoaded) setLoading(false);
    };

    const unsubVehicles = onSnapshot(vehiclesRef, (snap) => {
      setVehicles(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      vehiclesLoaded = true;
      maybeDoneLoading();
    });
    const unsubEntries = onSnapshot(entriesRef, (snap) => {
      setEntries(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      entriesLoaded = true;
      maybeDoneLoading();
    });

    return () => {
      unsubVehicles();
      unsubEntries();
    };
  }, [user]);

  const api = useMemo(
    () => ({
      vehicles,
      entries,
      activeVehicleId,
      setActiveVehicleId,
      capitalMode,
      setCapitalMode,
      loading,

      async addVehicle(vehicle) {
        if (!user) return;
        const payload = { odometer: 0, color: "#f2a93b", ...vehicle };
        const ref = await addDoc(collection(db, "users", user.uid, "vehicles"), payload);
        return ref.id;
      },
      async updateVehicle(id, patch) {
        if (!user) return;
        await updateDoc(doc(db, "users", user.uid, "vehicles", id), patch);
      },
      async deleteVehicle(id) {
        if (!user) return;
        // 1. Photos first: if this fails, the vehicle stays so you can retry
        await deleteVehiclePhotos(user.uid, id);
        // 2. Public (shared) copy, if there is one
        const publicRef = doc(db, "publicVehicles", id);
        if ((await getDoc(publicRef)).exists()) await deleteDoc(publicRef);
        // 3. Visit records of this vehicle's link, its expenses, then the vehicle itself
        const visits = await getDocs(
          query(collection(db, "linkVisits", user.uid, "visits"), where("targetId", "==", id))
        );
        const refs = [
          ...visits.docs.map((d) => d.ref),
          ...entries.filter((e) => e.vehicleId === id).map((e) => doc(db, "users", user.uid, "entries", e.id)),
          doc(db, "users", user.uid, "vehicles", id),
        ];
        // Firestore batches max out at 500 writes
        for (let n = 0; n < refs.length; n += 400) {
          const batch = writeBatch(db);
          refs.slice(n, n + 400).forEach((ref) => batch.delete(ref));
          await batch.commit();
        }
        setActiveVehicleId((curr) => (curr === id ? "all" : curr));
      },

      async addEntry(entry) {
        if (!user) return;
        const payload = { note: "", ...entry };
        const ref = await addDoc(collection(db, "users", user.uid, "entries"), payload);
        return ref.id;
      },
      async updateEntry(id, patch) {
        if (!user) return;
        await updateDoc(doc(db, "users", user.uid, "entries", id), patch);
      },
      async deleteEntry(id) {
        if (!user) return;
        await deleteDoc(doc(db, "users", user.uid, "entries", id));
      },
    }),
    [vehicles, entries, activeVehicleId, capitalMode, loading, user]
  );

  return <DataContext.Provider value={api}>{children}</DataContext.Provider>;
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used within a DataProvider");
  return ctx;
}
