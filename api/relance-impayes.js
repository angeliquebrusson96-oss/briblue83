/* global process, Buffer */
// ─── RELANCE AUTOMATIQUE DES FACTURES IMPAYÉES (3 PALIERS) ──────────────────
// Déclenché quotidiennement par Vercel Cron (voir vercel.json). Pour toute
// facture au statut "envoyee" dont l'échéance est dépassée, envoie un rappel
// à J+7 (amical), J+15 (plus ferme) puis J+30 (dernier rappel, ton formel) —
// chaque palier n'est envoyé qu'une seule fois (facture.relances[palier]).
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
const PALIERS_RELANCE = [7, 15, 30];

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
function joursRetard(f) {
  if (!f.dateEcheance) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(f.dateEcheance).getTime()) / 86400000));
}

function contenuRelance(f, reste, dateStr, palier) {
  if (palier >= 30) {
    return {
      subject: `Dernier rappel — Facture ${f.numero} toujours impayée`,
      intro: `Malgré nos précédents rappels, la facture <strong>${f.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste impayée à ce jour (plus de 30 jours de retard).`,
      suite: `Nous vous demandons de bien vouloir régulariser cette situation sans délai. À défaut, des pénalités de retard et une indemnité forfaitaire de recouvrement pourront être appliquées, conformément à la facture, et nous nous réservons le droit d'engager une procédure de recouvrement.`,
    };
  }
  if (palier >= 15) {
    return {
      subject: `Rappel — Facture ${f.numero} toujours en attente`,
      intro: `Suite à notre précédent message, la facture <strong>${f.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste en attente de règlement.`,
      suite: `Merci de bien vouloir régulariser rapidement, ou de nous contacter si un paiement a déjà été effectué de votre côté.`,
    };
  }
  return {
    subject: `Rappel — Facture ${f.numero} en attente de paiement`,
    intro: `Sauf erreur de notre part, la facture <strong>${f.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste en attente de règlement.`,
    suite: `Merci de régulariser dans les meilleurs délais, ou de nous contacter si un paiement a déjà été effectué.`,
  };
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

    // Pour chaque facture encore impayée, déterminer le palier dû (le plus
    // grand palier atteint par le retard et pas déjà envoyé) — au plus un
    // palier par facture et par exécution (le cron tourne 1x/jour).
    const aRelancer = [];
    for (const [id, f] of Object.entries(factures)) {
      if (f.statut !== "envoyee") continue;
      const retard = joursRetard(f);
      const deja = f.relances || {};
      const palier = [...PALIERS_RELANCE].reverse().find(p => retard >= p && !deja[p]);
      if (palier) aRelancer.push([id, f, palier]);
    }

    let envoyees = 0;
    const paliersOk = {}; // { factureId: palier }
    for (const [id, f, palier] of aRelancer) {
      const client = clients.find(c => c.id === f.clientId);
      if (!client?.email) continue;
      const reste = resteAPayer(f);
      const dateStr = new Date(f.date || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
      const { subject, intro, suite } = contenuRelance(f, reste, dateStr, palier);
      const ok = await sendEmail({
        to: [client.email],
        subject,
        html: `<body style="font-family:Arial,sans-serif;padding:20px">
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>${intro}</p>
          <p>${suite}</p>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </body>`,
        text: `Bonjour ${client.nom},\n\n${intro.replace(/<[^>]+>/g, "")}\n\n${suite}\n\nCordialement,\nDorian Briaire - BRI BLUE`,
      }).catch(() => false);
      if (ok) { envoyees++; paliersOk[id] = palier; }
    }

    if (Object.keys(paliersOk).length) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(FACTURES_DOC);
        const data = { ...((snap.exists && snap.data().data) || {}) };
        const nowIso = new Date().toISOString();
        for (const [id, palier] of Object.entries(paliersOk)) {
          if (data[id] && !data[id].relances?.[palier]) {
            data[id] = { ...data[id], relances: { ...(data[id].relances || {}), [palier]: nowIso } };
          }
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
