/* global process, Buffer */
// ─── RELANCE AUTOMATIQUE DES FACTURES IMPAYÉES ───────────────────────────────
// Déclenché quotidiennement par Vercel Cron (voir vercel.json). Pour toute
// facture au statut "envoyee" dont l'échéance est dépassée d'au moins 15
// jours et qui n'a pas déjà reçu de relance, envoie un email de rappel au
// client puis marque relanceEnvoyeeAt pour ne jamais relancer deux fois.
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
const FACTURES_DOC = COLL.doc("factures");

const FROM = "rapport-piscine@briblue83.com";
const COPY_TO = "briblue83@hotmail.com";

function fmtEuro(n) {
  return (Number(n) || 0).toLocaleString("fr", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
function montantAcompte(f) {
  if (!f?.acompteValeur) return 0;
  const v = Number(f.acompteValeur) || 0;
  return f.acompteType === "pourcentage" ? (f.total || 0) * v / 100 : v;
}
function resteAPayer(f) {
  return Math.max(0, (f.total || 0) - montantAcompte(f));
}

// Passe par /api/send-email (déjà déployé sur cette même instance) plutôt que
// d'appeler Resend directement ici : évite de dupliquer la clé API dans un
// nouveau fichier (et le blocage "secret detected" que ça déclencherait au push).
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

export default async function handler(req, res) {
  try {
    const [clientsSnap, facturesSnap] = await Promise.all([CLIENTS_DOC.get(), FACTURES_DOC.get()]);
    const clients = (clientsSnap.exists && clientsSnap.data().data) || [];
    const factures = (facturesSnap.exists && facturesSnap.data().data) || {};

    const now = Date.now();
    const DELAI_MS = 15 * 24 * 60 * 60 * 1000;

    const aRelancer = Object.entries(factures).filter(([, f]) => {
      if (f.statut !== "envoyee" || f.relanceEnvoyeeAt) return false;
      const echeance = f.dateEcheance ? new Date(f.dateEcheance).getTime() : null;
      return echeance && (now - echeance) >= DELAI_MS;
    });

    let envoyees = 0;
    const idsOk = [];
    for (const [id, f] of aRelancer) {
      const client = clients.find(c => c.id === f.clientId);
      if (!client?.email) continue;
      const reste = resteAPayer(f);
      const dateStr = new Date(f.date || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
      const ok = await sendEmail({
        to: [client.email],
        subject: `Rappel — Facture ${f.numero} en attente de paiement`,
        html: `<body style="font-family:Arial,sans-serif;padding:20px">
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>Sauf erreur de notre part, la facture <strong>${f.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste en attente de règlement.</p>
          <p>Merci de régulariser dans les meilleurs délais, ou de nous contacter si un paiement a déjà été effectué.</p>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </body>`,
        text: `Bonjour ${client.nom},\n\nLa facture ${f.numero}, émise le ${dateStr} (${fmtEuro(reste)}), reste en attente de règlement.\n\nCordialement,\nDorian Briaire - BRI BLUE`,
      }).catch(() => false);
      if (ok) { envoyees++; idsOk.push(id); }
    }

    if (idsOk.length) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(FACTURES_DOC);
        const data = { ...((snap.exists && snap.data().data) || {}) };
        const nowIso = new Date().toISOString();
        for (const id of idsOk) {
          if (data[id] && !data[id].relanceEnvoyeeAt) data[id] = { ...data[id], relanceEnvoyeeAt: nowIso };
        }
        tx.set(FACTURES_DOC, { data, savedAt: nowIso }, { merge: true });
      });
    }

    return res.status(200).json({ success: true, candidates: aRelancer.length, sent: envoyees });
  } catch (err) {
    console.error("relance-impayes error:", err);
    return res.status(500).json({ error: err.message });
  }
}
