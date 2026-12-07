/* global process, Buffer */
// Endpoint de diagnostic TEMPORAIRE — ne renvoie jamais le contenu des signatures,
// seulement des métadonnées, pour vérifier l'étendue d'une éventuelle perte de
// signatures côté Firestore. À supprimer avant la mise en prod.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

if (!getApps().length) {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT manquant");
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(sa);
  } catch {
    serviceAccount = JSON.parse(Buffer.from(sa, 'base64').toString('utf8'));
  }
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();
const COLL = db.collection("briblue");

export default async function handler(req, res) {
  try {
    const [clientsSnap, contratsSnap] = await Promise.all([
      COLL.doc("clients").get(),
      COLL.doc("contrats").get(),
    ]);
    const clients = (clientsSnap.exists && clientsSnap.data().data) || [];
    const contrats = (contratsSnap.exists && contratsSnap.data().data) || {};
    const savedAt = contratsSnap.exists ? contratsSnap.data().savedAt : null;

    const out = Object.entries(contrats)
      .filter(([k]) => k !== "__archives__")
      .map(([contractId, ct]) => {
        const cli = clients.find(c => c.id === ct?.clientId);
        return {
          contractId,
          clientId: ct?.clientId || null,
          nom: cli?.nom || null,
          statut: ct?.statut || null,
          signedAt: ct?.signedAt || null,
          signedByPrestaAt: ct?.signedByPrestaAt || null,
          hasSigClient: !!ct?.signatureClient,
          hasSigPresta: !!ct?.signaturePrestataire,
          sigClientLen: ct?.signatureClient?.length || 0,
          sigPrestaLen: ct?.signaturePrestataire?.length || 0,
        };
      });

    return res.status(200).json({ savedAt, count: out.length, contrats: out });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
