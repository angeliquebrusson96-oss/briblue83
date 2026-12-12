// @ts-nocheck
// ─── GÉNÉRATION DU DOCUMENT FACTURE (HTML → PDF via pdfGen.js) ──────────────
// BRIBLUE est en franchise en base de TVA (auto-entrepreneur) : la facture
// ne doit JAMAIS afficher de taux ni de montant de TVA, et doit porter la
// mention légale obligatoire "TVA non applicable, art. 293 B du CGI".
import { downloadPDF, generatePDFBase64 } from "./pdfGen";

export const STATUT_FACTURE = {
  brouillon: { label: "Brouillon", color: "#64748b", bg: "#f1f5f9" },
  envoyee:   { label: "Envoyée",   color: "#0369a1", bg: "#e0f2fe" },
  payee:     { label: "Payée",     color: "#059669", bg: "#f0fdf4" },
  annulee:   { label: "Annulée",   color: "#dc2626", bg: "#fef2f2" },
};

export function fmtEuro(n) {
  return (Number(n) || 0).toLocaleString("fr", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

// Montant de l'acompte, que la facture le saisisse en € ou en % du total.
export function montantAcompte(facture) {
  if (!facture?.acompteValeur) return 0;
  const v = Number(facture.acompteValeur) || 0;
  return facture.acompteType === "pourcentage" ? (facture.total || 0) * v / 100 : v;
}
export function resteAPayer(facture) {
  return Math.max(0, (facture.total || 0) - montantAcompte(facture));
}

// Facture en retard : encore "envoyee" (ni payée ni annulée) et échéance dépassée.
export function estEnRetard(facture) {
  if (facture.statut !== "envoyee" || !facture.dateEcheance) return false;
  return new Date(facture.dateEcheance).getTime() < Date.now();
}

// Nombre de jours écoulés depuis l'échéance (0 si pas encore échue).
export function joursRetard(facture) {
  if (!facture.dateEcheance) return 0;
  const j = Math.floor((Date.now() - new Date(facture.dateEcheance).getTime()) / 86400000);
  return Math.max(0, j);
}

export const MODES_PAIEMENT = {
  especes:   "Espèces",
  cb:        "Carte bancaire",
  virement:  "Virement",
  cheque:    "Chèque",
};

// Paliers de relance (jours après échéance) avec un ton qui durcit progressivement.
export const PALIERS_RELANCE = [7, 15, 30];

const TITRE_FACTURE = {
  standard: "FACTURE",
  acompte:  "FACTURE D'ACOMPTE",
  solde:    "FACTURE DE SOLDE",
};

export function genererFactureHTML(client, facture, facturation = {}) {
  const dateFacture = facture.date ? new Date(facture.date).toLocaleDateString("fr") : "—";
  const titre = TITRE_FACTURE[facture.typeFacture] || TITRE_FACTURE.standard;
  // Paiement comptant par défaut (pas de délai usuel pour des clients particuliers) :
  // à adapter au cas par cas si besoin de mentionner une échéance différée.
  const lignesVente = (facture.lignes || []).filter(l => l.type === "vente");
  const lignesPresta = (facture.lignes || []).filter(l => l.type === "prestation");
  const acompte = montantAcompte(facture);
  const reste = resteAPayer(facture);

  const ligneRow = (l) => {
    const qte = Number(l.qte) || 1;
    const pu = Number(l.prixUnitaire) || 0;
    return `<tr><td>${l.description || ""}</td><td class="center">${qte}</td><td class="center">${fmtEuro(pu)}</td><td class="center"><strong>${fmtEuro(qte * pu)}</strong></td></tr>`;
  };

  const sectionVente = lignesVente.length ? `
  <div class="section">
    <div class="section-title">Vente de produits</div>
    <table><thead><tr><th>Désignation</th><th class="center">Qté</th><th class="center">Prix unitaire</th><th class="center">Total</th></tr></thead>
    <tbody>${lignesVente.map(ligneRow).join("")}</tbody></table>
  </div>` : "";

  const sectionPresta = lignesPresta.length ? `
  <div class="section">
    <div class="section-title">Prestations</div>
    <table><thead><tr><th>Désignation</th><th class="center">Qté</th><th class="center">Prix unitaire</th><th class="center">Total</th></tr></thead>
    <tbody>${lignesPresta.map(ligneRow).join("")}</tbody></table>
  </div>` : "";

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${titre} ${facture.numero} — ${client.nom}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#1f2937;background:#fff}
.page{max-width:780px;margin:0 auto;padding:40px}
.topbar{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:36px;padding-bottom:20px;border-bottom:2px solid #1f2937}
.brand{font-size:22px;font-weight:700;color:#1f2937}
.brand-sub{font-size:10px;color:#6b7280;margin-top:3px}
.facture-meta{text-align:right}
.facture-meta h1{font-size:16px;font-weight:700;color:#1f2937;letter-spacing:.5px;margin-bottom:6px}
.facture-meta .num{font-size:12px;color:#1f2937;font-weight:700}
.facture-meta .date{font-size:10.5px;color:#6b7280;margin-top:2px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:28px}
.partie h4{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:#9ca3af;margin-bottom:5px;font-weight:700}
.partie .nom{font-weight:700;font-size:12.5px;color:#1f2937}
.partie .ligne{font-size:10.5px;color:#4b5563;margin-top:2px}
.section{margin-bottom:18px}
.section-title{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#6b7280;margin-bottom:6px}
table{width:100%;border-collapse:collapse}
table th{border-bottom:1.5px solid #1f2937;color:#1f2937;font-size:9.5px;text-transform:uppercase;letter-spacing:.3px;padding:6px 8px;text-align:left}
table td{padding:7px 8px;border-bottom:1px solid #e5e7eb;font-size:11px}
.center{text-align:right}
th.center{text-align:right}
.recap-wrap{display:flex;justify-content:flex-end;margin:18px 0}
.recap{min-width:260px}
.recap-row{display:flex;justify-content:space-between;padding:5px 0;font-size:11px;color:#4b5563}
.recap-row.total{border-top:2px solid #1f2937;margin-top:4px;padding-top:8px;font-size:14px;font-weight:700;color:#1f2937}
.rib{font-size:10.5px;color:#374151;line-height:1.7;margin-top:18px;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px}
.rib-title{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:#9ca3af;font-weight:700;margin-bottom:4px}
.mentions{font-size:9.5px;color:#6b7280;line-height:1.6;margin-top:16px;padding-top:14px;border-top:1px solid #e5e7eb}
.mentions strong{color:#1f2937}
.footer{margin-top:20px;text-align:center;font-size:9.5px;color:#9ca3af}
.no-print{margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap}
.btn-print{background:#1f2937;color:#fff;border:none;padding:12px 24px;border-radius:8px;font-weight:700;cursor:pointer;font-size:14px;font-family:inherit}
@media print{.page{padding:16px}.no-print{display:none!important}@page{margin:10mm}}
</style></head><body>
<div class="page">
<div class="no-print"><button onclick="window.print()" class="btn-print">🖨️ Imprimer / PDF</button></div>
<div class="topbar">
  <div>
    <div class="brand">BRI'BLUE</div>
    <div class="brand-sub">Entretien & Traitement de piscines</div>
  </div>
  <div class="facture-meta">
    <h1>${titre}</h1>
    <div class="num">N° ${facture.numero}</div>
    <div class="date">Date d'émission : ${dateFacture}</div>
  </div>
</div>
<div class="parties">
  <div class="partie">
    <h4>Émetteur</h4>
    <div class="nom">Dorian Briaire — BRIBLUE</div>
    <div class="ligne">La Seyne-sur-Mer</div>
    <div class="ligne">SIRET 84345436400053</div>
    <div class="ligne">06 67 18 61 15</div>
  </div>
  <div class="partie">
    <h4>Client</h4>
    <div class="nom">${client.nom}</div>
    ${client.adresse ? `<div class="ligne">${client.adresse}</div>` : ""}
    ${client.email ? `<div class="ligne">${client.email}</div>` : ""}
    ${client.tel ? `<div class="ligne">${client.tel}</div>` : ""}
  </div>
</div>
${sectionVente}
${sectionPresta}
<div class="recap-wrap">
  <div class="recap">
    ${acompte > 0 ? `
    <div class="recap-row"><span>Total</span><span>${fmtEuro(facture.total)}</span></div>
    <div class="recap-row"><span>Acompte versé${facture.acompteType === "pourcentage" ? ` (${facture.acompteValeur}%)` : ""}</span><span>- ${fmtEuro(acompte)}</span></div>` : ""}
    <div class="recap-row total"><span>${acompte > 0 ? "Reste à payer" : "Total à payer"}</span><span>${fmtEuro(reste)}</span></div>
  </div>
</div>
${facturation?.iban ? `
<div class="rib">
  <div class="rib-title">Coordonnées bancaires</div>
  ${facturation.titulaire ? `<div>Titulaire : ${facturation.titulaire}</div>` : ""}
  <div>IBAN : ${facturation.iban}</div>
  ${facturation.bic ? `<div>BIC : ${facturation.bic}</div>` : ""}
</div>` : ""}
<div class="mentions">
  <strong>TVA non applicable, art. 293 B du CGI.</strong><br/>
  Paiement à réception, sauf accord contraire.<br/>
  En cas de retard de paiement, une indemnité forfaitaire pour frais de recouvrement ainsi que des pénalités de retard pourront être appliquées, conformément à la réglementation en vigueur.
</div>
<div class="footer">BRIBLUE · SIRET 84345436400053 · La Seyne-sur-Mer · 06 67 18 61 15</div>
</div>
</body></html>`;
}

export async function telechargerFacturePDF(client, facture, facturation) {
  const html = genererFactureHTML(client, facture, facturation);
  const nomFichier = `facture-${facture.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
  await downloadPDF(html, nomFichier);
}

// Envoi automatique de la facture par email dès sa création (PDF en pièce jointe).
// Ne bloque jamais la création de la facture elle-même si l'envoi échoue.
export async function envoyerFactureEmail(client, facture, facturation) {
  if (!client?.email) return false;
  try {
    const html = genererFactureHTML(client, facture, facturation);
    const nomFichier = `facture-${facture.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
    const pdfBase64 = await generatePDFBase64(html);
    const reste = resteAPayer(facture);
    const dateStr = new Date(facture.date || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
    const titre = (TITRE_FACTURE[facture.typeFacture] || TITRE_FACTURE.standard).toLowerCase();
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "BRIBLUE <rapport-piscine@briblue83.com>",
        to: [client.email],
        bcc: ["briblue83@hotmail.com"],
        subject: `${facture.typeFacture === "standard" ? "Facture" : (facture.typeFacture === "acompte" ? "Facture d'acompte" : "Facture de solde")} ${facture.numero} — BRIBLUE`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
          <h2 style="color:#0369a1">Votre ${titre} BRIBLUE</h2>
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>Veuillez trouver ci-joint votre ${titre} <strong>${facture.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>.</p>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </div>`,
        text: `Bonjour ${client.nom},\n\nVotre ${titre} ${facture.numero}, émise le ${dateStr} (${fmtEuro(reste)}), est en pièce jointe.\n\nCordialement,\nDorian Briaire - BRI BLUE`,
        attachments: [{ filename: nomFichier, content: pdfBase64 }],
      }),
    });
    return res.ok;
  } catch (e) {
    console.warn("[briblue] envoyerFactureEmail échoué:", e?.message);
    return false;
  }
}

// Relance manuelle immédiate (bouton "Relancer maintenant"), sans attendre
// le passage quotidien de la tâche planifiée /api/relance-impayes.
// Contenu de la relance, ton qui durcit avec le palier (7/15/30 jours de retard).
// `palier` absent/0 → relance manuelle "neutre" (bouton, avant toute échéance dépassée).
function contenuRelance(client, facture, reste, dateStr, palier) {
  if (palier >= 30) {
    return {
      subject: `Dernier rappel — Facture ${facture.numero} toujours impayée`,
      intro: `Malgré nos précédents rappels, la facture <strong>${facture.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste impayée à ce jour (plus de 30 jours de retard).`,
      suite: `Nous vous demandons de bien vouloir régulariser cette situation sans délai. À défaut, des pénalités de retard et une indemnité forfaitaire de recouvrement pourront être appliquées, conformément à la facture, et nous nous réservons le droit d'engager une procédure de recouvrement.`,
    };
  }
  if (palier >= 15) {
    return {
      subject: `Rappel — Facture ${facture.numero} toujours en attente`,
      intro: `Suite à notre précédent message, la facture <strong>${facture.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste en attente de règlement.`,
      suite: `Merci de bien vouloir régulariser rapidement, ou de nous contacter si un paiement a déjà été effectué de votre côté.`,
    };
  }
  return {
    subject: `Rappel — Facture ${facture.numero} en attente de paiement`,
    intro: `Sauf erreur de notre part, la facture <strong>${facture.numero}</strong>, émise le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(reste)}</strong>, reste en attente de règlement.`,
    suite: `Merci de régulariser dans les meilleurs délais, ou de nous contacter si un paiement a déjà été effectué.`,
  };
}

export async function envoyerRelanceFacture(client, facture, palier = 0) {
  if (!client?.email) return false;
  try {
    const reste = resteAPayer(facture);
    const dateStr = new Date(facture.date || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
    const { subject, intro, suite } = contenuRelance(client, facture, reste, dateStr, palier);
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "BRIBLUE <rapport-piscine@briblue83.com>",
        to: [client.email],
        bcc: ["briblue83@hotmail.com"],
        subject,
        html: `<body style="font-family:Arial,sans-serif;padding:20px">
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>${intro}</p>
          <p>${suite}</p>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </body>`,
        text: `Bonjour ${client.nom},\n\n${intro.replace(/<[^>]+>/g, "")}\n\n${suite}\n\nCordialement,\nDorian Briaire - BRI BLUE`,
      }),
    });
    return res.ok;
  } catch (e) {
    console.warn("[briblue] envoyerRelanceFacture échoué:", e?.message);
    return false;
  }
}
