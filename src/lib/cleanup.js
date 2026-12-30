// Finds and removes leftovers from vehicles that were deleted before photo cleanup existed.
import { collection, deleteDoc, getDocs, getDocsFromServer, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { listCarPhotos, listPhotoFolders, deleteVehiclePhotos } from "./supabase";

export async function findOrphans(uid) {
  // Read from the server: a stale or empty local list must never mark live cars as orphans
  const snap = await getDocsFromServer(collection(db, "users", uid, "vehicles"));
  const alive = new Set(snap.docs.map((d) => d.id));

  const folders = (await listPhotoFolders(uid)).filter((id) => !alive.has(id));
  let photoCount = 0;
  for (const id of folders) photoCount += (await listCarPhotos(uid, id)).length;

  const published = await getDocs(query(collection(db, "publicVehicles"), where("ownerId", "==", uid)));
  const publicRefs = published.docs.filter((d) => !alive.has(d.id)).map((d) => d.ref);

  return { folders, photoCount, publicRefs };
}

export async function deleteOrphans(uid, { folders, publicRefs }) {
  for (const id of folders) await deleteVehiclePhotos(uid, id);
  await Promise.all(publicRefs.map((ref) => deleteDoc(ref)));
}
