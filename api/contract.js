/* global process, Buffer */
// ─── CONTRAT CLIENT : LECTURE (GET) + SIGNATURE (POST) ──────────────────────
// Fusionné depuis get-contract.js + sign-contract.js : le plan Vercel Hobby
// limite à 12 Serverless Functions par déploiement, et ces deux routes sont
// toujours utilisées ensemble (sign.html / sign-prestataire.html) — les
// regrouper libère un slot sans rien changer au comportement.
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

const db   = getFirestore();
const COLL = db.collection("briblue");

const CLIENTS_DOC  = COLL.doc("clients");
const CONTRATS_DOC = COLL.doc("contrats");
const LEGACY_DOC   = COLL.doc("app_data"); // fallback migration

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

// Lit un champ depuis le nouveau document OU depuis l'ancien app_data (fallback migration)
async function readField(docName, field, legacyKey) {
  const snap = await COLL.doc(docName).get();
  if (snap.exists) {
    const val = snap.data()[field];
    if (val !== undefined) return val;
  }
  const legacy = await LEGACY_DOC.get();
  if (legacy.exists) return legacy.data()[legacyKey] ?? null;
  return null;
}

async function handleGet(req, res) {
  const { clientId } = req.query;
  if (!clientId) return res.status(400).json({ error: "clientId manquant" });

  try {
    const [clients, contrats] = await Promise.all([
      readField("clients",  "data", "bb_clients_v2"),
      readField("contrats", "data", "bb_contrats_v1"),
    ]);

    const clientList = Array.isArray(clients) ? clients : [];
    const client = clientList.find(c => c.id === clientId);
    if (!client) return res.status(404).json({ error: `Client introuvable (id: ${clientId})` });

    const contractId = `CT-${clientId}`;
    const contrat = (contrats && contrats[contractId]) || null;

    return res.status(200).json({
      client: {
        id:               client.id,
        nom:              client.nom,
        adresse:          client.adresse          || "",
        formule:          client.formule          || "",
        bassin:           client.bassin           || "",
        volume:           client.volume           || 0,
        prixPassageE:     client.prixPassageE     || 0,
        prixPassageC:     client.prixPassageC     || 0,
        dateDebut:        client.dateDebut        || "",
        dateFin:          client.dateFin          || "",
        moisParMois:      client.moisParMois      || {},
        email:            client.email            || "",
        notesTarifaires:  client.notesTarifaires  || "",
      },
      contrat,
      dejaSigné: contrat?.statut === "signe_complet",
      signedAt:  contrat?.signedAt || null,
    });
  } catch (err) {
    console.error("contract GET error:", err);
    return res.status(500).json({ error: err.message });
  }
}

async function handlePost(req, res) {
  const { contractId, clientId, signatureClient, signaturePrestataire, signedAt, statut_override, isPrestataire } = req.body;
  if (!contractId || !clientId) return res.status(400).json({ error: "contractId et clientId requis" });

  let client = null;
  let actionDone = null;
  let contractSnapshot = null;
  const baseUrl = req.headers.origin || "https://briblue83.vercel.app";

  try {
    await db.runTransaction(async (tx) => {
      const [clientsSnap, contratsSnap, legacySnap] = await Promise.all([
        tx.get(CLIENTS_DOC),
        tx.get(CONTRATS_DOC),
        tx.get(LEGACY_DOC),
      ]);

      const clientsData = (clientsSnap.exists && clientsSnap.data().data)
        || (legacySnap.exists && legacySnap.data()["bb_clients_v2"])
        || [];
      client = (Array.isArray(clientsData) ? clientsData : []).find(c => c.id === clientId) || null;

      const contratsData = (contratsSnap.exists && contratsSnap.data().data)
        || (legacySnap.exists && legacySnap.data()["bb_contrats_v1"])
        || {};
      const contrats = { ...contratsData };
      const existing = contrats[contractId] || {};
      const nowTs = new Date().toISOString();

      if (statut_override === "demande_envoyee") {
        if (existing.statut && existing.statut !== "demande_envoyee") {
          actionDone = "skipped"; return;
        }
        contrats[contractId] = { ...existing, clientId, statut: "demande_envoyee" };
        tx.set(CONTRATS_DOC, { data: contrats, savedAt: nowTs }, { merge: true });
        actionDone = "demande_envoyee";
        return;
      }

      if (isPrestataire === true) {
        if (existing.statut === "signe_complet") { actionDone = "already"; return; }
        contrats[contractId] = {
          ...existing, clientId,
          signaturePrestataire: signaturePrestataire || "",
          signedByPrestaAt: signedAt || nowTs,
          statut: "signe_complet",
        };
        tx.set(CONTRATS_DOC, { data: contrats, savedAt: nowTs }, { merge: true });
        contractSnapshot = contrats[contractId];
        actionDone = "signe_complet";
        return;
      }

      if (!signatureClient) throw new Error("signatureClient manquant");
      if (existing.statut === "signe_client" || existing.statut === "signe_complet") {
        actionDone = "already"; return;
      }
      contrats[contractId] = {
        ...existing, clientId, signatureClient,
        signaturePrestataire: existing.signaturePrestataire || "",
        signedAt: signedAt || nowTs,
        statut: "signe_client",
      };
      tx.set(CONTRATS_DOC, { data: contrats, savedAt: nowTs }, { merge: true });
      contractSnapshot = contrats[contractId];
      actionDone = "signe_client";
    });
  } catch (err) {
    console.error("contract POST transaction error:", err);
    return res.status(500).json({ error: err.message });
  }

  try {
    if (actionDone === "skipped")        return res.status(200).json({ success: true, skipped: true });
    if (actionDone === "already")        return res.status(200).json({ success: true, already: true });
    if (actionDone === "demande_envoyee") return res.status(200).json({ success: true });

    if (actionDone === "signe_complet") {
      if (client?.email) {
        const dateStr = new Date(contractSnapshot?.signedAt || new Date())
          .toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
        await sendEmail({
          to: [client.email],
          subject: "Contrat BRIBLUE co-signé ✓",
          html: `<body style="font-family:Arial,sans-serif;padding:20px">
            <h2 style="color:#059669">Contrat signé par les deux parties</h2>
            <p>Bonjour <strong>${client.nom}</strong>,</p>
            <p>Votre contrat est maintenant signé par les deux parties (${dateStr}).</p>
            <p>Cordialement,<br/>Dorian Briaire - BRI BLUE</p>
          </body>`,
          text: `Bonjour ${client.nom},\n\nContrat signé par les deux parties (${dateStr}).\n\nCordialement,\nDorian Briaire - BRI BLUE`,
        });
      }
      return res.status(200).json({ success: true, contractId });
    }

    if (actionDone === "signe_client") {
      const dateStr = new Date(contractSnapshot?.signedAt || new Date())
        .toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });

      if (client?.email) {
        await sendEmail({
          to: [client.email],
          subject: "Signature enregistrée — Contrat BRIBLUE",
          html: `<body style="font-family:Arial,sans-serif;padding:20px">
            <p>Bonjour <strong>${client.nom}</strong>,</p>
            <p>Votre signature du ${dateStr} a bien été enregistrée. Dorian Briaire co-signera votre contrat sous peu.</p>
            <p>Cordialement,<br/>Dorian Briaire - BRI BLUE</p>
          </body>`,
          text: `Bonjour ${client.nom},\n\nVotre signature du ${dateStr} a bien été enregistrée.\n\nCordialement,\nDorian Briaire - BRI BLUE`,
        });
      }

      const sigLinkDorian = `${baseUrl}/sign-prestataire.html?clientId=${clientId}&contractId=${contractId}`;
      await sendEmail({
        to: ["briblue83@hotmail.com"],
        subject: `Contrat signé par ${client?.nom || clientId} — À co-signer`,
        html: `<body style="font-family:Arial,sans-serif;padding:20px">
          <p>Bonjour Dorian,</p>
          <p><strong>${client?.nom || clientId}</strong> a signé son contrat le ${dateStr}.</p>
          <table cellpadding="0" cellspacing="0" style="margin:20px 0">
            <tr><td style="background:#0369a1;border-radius:10px;padding:14px 24px">
              <a href="${sigLinkDorian}" style="color:#fff;font-size:16px;font-weight:bold;text-decoration:none">Co-signer le contrat</a>
            </td></tr>
          </table>
        </body>`,
        text: `${client?.nom || clientId} a signé.\n\nCo-signez ici :\n${sigLinkDorian}`,
      });

      return res.status(200).json({ success: true, contractId });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("contract POST email error:", err);
    return res.status(200).json({ success: true, emailError: err.message });
  }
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
