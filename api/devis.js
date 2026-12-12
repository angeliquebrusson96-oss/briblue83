/* global process, Buffer */
// ─── DEVIS CLIENT : LECTURE (GET) + SIGNATURE (POST) ────────────────────────
// Fusionné dès la création (plutôt que get-devis.js + sign-devis.js séparés) :
// le plan Vercel Hobby limite à 12 Serverless Functions par déploiement.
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
const CLIENTS_DOC = COLL.doc("clients");
const DEVIS_DOC = COLL.doc("devis");

const FROM = "rapport-piscine@briblue83.com";
const COPY_TO = "briblue83@hotmail.com";

// Passe par /api/send-email (même instance) plutôt que Resend directement,
// pour ne jamais dupliquer la clé API dans ce fichier.
async function sendEmail({ to, bcc, subject, html, text }) {
  const payload = { from: `BRIBLUE <${FROM}>`, to: Array.isArray(to) ? to : [to], subject, html, text };
  const allTo = payload.to.map(e => e.toLowerCase());
  if (!allTo.includes(COPY_TO.toLowerCase())) payload.bcc = bcc ? [...(Array.isArray(bcc) ? bcc : [bcc]), COPY_TO] : [COPY_TO];
  const baseUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "https://briblue83.vercel.app";
  const res = await fetch(`${baseUrl}/api/send-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

async function handleGet(req, res) {
  const { clientId, devisId } = req.query;
  if (!clientId || !devisId) return res.status(400).json({ error: "clientId et devisId requis" });

  try {
    const [clientsSnap, devisSnap] = await Promise.all([CLIENTS_DOC.get(), DEVIS_DOC.get()]);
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
    console.error("devis GET error:", err);
    return res.status(500).json({ error: err.message });
  }
}

async function handlePost(req, res) {
  const { devisId, clientId, signatureClient, signedAt } = req.body || {};
  if (!devisId || !clientId) return res.status(400).json({ error: "devisId et clientId requis" });
  if (!signatureClient) return res.status(400).json({ error: "signatureClient manquant" });

  let client = null;
  let devisNumero = null;
  let already = false;

  try {
    await db.runTransaction(async (tx) => {
      const [clientsSnap, devisSnap] = await Promise.all([tx.get(CLIENTS_DOC), tx.get(DEVIS_DOC)]);
      const clients = (clientsSnap.exists && clientsSnap.data().data) || [];
      client = (Array.isArray(clients) ? clients : []).find(c => c.id === clientId) || null;

      const devisMap = { ...((devisSnap.exists && devisSnap.data().data) || {}) };
      const existing = devisMap[devisId];
      if (!existing || existing.clientId !== clientId) throw new Error("Devis introuvable");

      if (existing.statut === "accepte") { already = true; devisNumero = existing.numero; return; }

      devisNumero = existing.numero;
      devisMap[devisId] = { ...existing, signatureClient, accepteAt: signedAt || new Date().toISOString(), statut: "accepte" };
      tx.set(DEVIS_DOC, { data: devisMap, savedAt: new Date().toISOString() }, { merge: true });
    });
  } catch (err) {
    console.error("devis POST transaction error:", err);
    return res.status(500).json({ error: err.message });
  }

  if (already) return res.status(200).json({ success: true, already: true });

  try {
    const dateStr = new Date(signedAt || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
    await sendEmail({
      to: ["briblue83@hotmail.com"],
      subject: `Devis ${devisNumero} accepté par ${client?.nom || clientId}`,
      html: `<body style="font-family:Arial,sans-serif;padding:20px">
        <p>Bonjour Dorian,</p>
        <p><strong>${client?.nom || clientId}</strong> a accepté et signé le devis <strong>${devisNumero}</strong> le <strong>${dateStr}</strong>.</p>
      </body>`,
      text: `${client?.nom || clientId} a accepté le devis ${devisNumero} le ${dateStr}.`,
    });
  } catch (err) {
    console.error("devis POST email error:", err);
  }

  return res.status(200).json({ success: true });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method === "GET") return handleGet(req, res);
  if (req.method === "POST") return handlePost(req, res);
  return res.status(405).json({ error: "Method not allowed" });
}
