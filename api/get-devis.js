/* global process, Buffer */
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

if (!getApps().length) {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT manquant");
  let serviceAccount;
  try { serviceAccount = JSON.parse(sa); }
  catch { serviceAccount = JSON.parse(Buffer.from(sa, "base64").toString("utf8")); }
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();
const COLL = db.collection("briblue");

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  const { clientId, devisId } = req.query;
  if (!clientId || !devisId) return res.status(400).json({ error: "clientId et devisId requis" });

  try {
    const [clientsSnap, devisSnap] = await Promise.all([
      COLL.doc("clients").get(),
      COLL.doc("devis").get(),
    ]);
    const clients = (clientsSnap.exists && clientsSnap.data().data) || [];
    const client = (Array.isArray(clients) ? clients : []).find(c => c.id === clientId);
    if (!client) return res.status(404).json({ error: `Client introuvable (id: ${clientId})` });

    const devisData = (devisSnap.exists && devisSnap.data().data) || {};
    const devis = devisData[devisId];
    if (!devis || devis.clientId !== clientId) return res.status(404).json({ error: "Devis introuvable" });

    return res.status(200).json({
      client: { id: client.id, nom: client.nom },
      devis: {
        numero: devis.numero,
        lignes: devis.lignes || [],
        total: devis.total || 0,
        statut: devis.statut,
        accepteAt: devis.accepteAt || null,
      },
    });
  } catch (err) {
    console.error("get-devis error:", err);
    return res.status(500).json({ error: err.message });
  }
}
