// @ts-nocheck
import React, { useState } from "react";
import { DS, Ico } from "../utils/constants";
import { Card, BtnPrimary } from "../components/ui";
import { showConfirm, toastSuccess, toastError } from "../styles";
import { STATUT_FACTURE, telechargerFacturePDF, fmtEuro, montantAcompte, resteAPayer, estEnRetard, MODES_PAIEMENT } from "../lib/factures";
import { STATUT_DEVIS, telechargerDevisPDF, montantAcompteDevis } from "../lib/devis";

const TITRE_FACTURE = { standard: null, acompte: "Acompte", solde: "Solde" };

function LignesEditor({ lignes, setLignes, stock, stockMeta }) {
  const [showProduits, setShowProduits] = useState(false);
  const addLigneProduit = (nom) => {
    const prix = stockMeta?.[nom]?.prix || 0;
    setLignes(prev => [...prev, { type: "vente", description: nom, qte: 1, prixUnitaire: prix }]);
    setShowProduits(false);
  };
  const addLignePrestation = () => setLignes(prev => [...prev, { type: "prestation", description: "", qte: 1, prixUnitaire: 0 }]);
  const updateLigne = (idx, patch) => setLignes(prev => prev.map((l, i) => i === idx ? { ...l, ...patch } : l));
  const removeLigne = (idx) => setLignes(prev => prev.filter((_, i) => i !== idx));

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
        {lignes.map((l, idx) => (
          <div key={idx} style={{ display: "flex", gap: 6, alignItems: "center", background: "#f8fafc", borderRadius: 10, padding: 8 }}>
            <span style={{ fontSize: 9, fontWeight: 700, color: l.type === "vente" ? "#0369a1" : "#7c3aed", background: l.type === "vente" ? "#e0f2fe" : "#ede9fe", padding: "3px 6px", borderRadius: 6, flexShrink: 0 }}>
              {l.type === "vente" ? "Vente" : "Prestation"}
            </span>
            <input value={l.description} onChange={e => updateLigne(idx, { description: e.target.value })} placeholder="Description"
              style={{ flex: 1, minWidth: 0, padding: "6px 8px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit" }} />
            <input type="number" min="0" step="1" value={l.qte} onChange={e => updateLigne(idx, { qte: e.target.value })}
              style={{ width: 44, padding: "6px 4px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit", textAlign: "center" }} />
            <input type="number" step="0.01" value={l.prixUnitaire} onChange={e => updateLigne(idx, { prixUnitaire: e.target.value })}
              style={{ width: 70, padding: "6px 4px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit", textAlign: "center" }} />
            <button onClick={() => removeLigne(idx)} style={{ width: 28, height: 28, borderRadius: 8, background: DS.redSoft, border: "none", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{Ico.trash(12, DS.red)}</button>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, position: "relative" }}>
        <button onClick={() => setShowProduits(v => !v)} className="btn-hover"
          style={{ flex: 1, padding: "9px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: DS.blue }}>
          + Produit (vente)
        </button>
        <button onClick={addLignePrestation} className="btn-hover"
          style={{ flex: 1, padding: "9px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: "#7c3aed" }}>
          + Prestation
        </button>
        {showProduits && (
          <div style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4, background: "#fff", border: "1px solid " + DS.border, borderRadius: 10, maxHeight: 220, overflowY: "auto", zIndex: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.12)" }}>
            {Object.keys(stock || {}).map(nom => (
              <button key={nom} onClick={() => addLigneProduit(nom)} className="btn-hover"
                style={{ width: "100%", textAlign: "left", padding: "9px 12px", border: "none", borderBottom: "1px solid #f1f5f9", background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                <span>{nom}</span><span style={{ color: DS.mid }}>{fmtEuro(stockMeta?.[nom]?.prix || 0)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function ClientPicker({ clients, clientId, setClientId, disabled }) {
  return (
    <select value={clientId} disabled={disabled} onChange={e => setClientId(e.target.value)}
      style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid " + DS.border, fontSize: 13, fontFamily: "inherit", marginBottom: 12, background: disabled ? "#f1f5f9" : "#fff" }}>
      <option value="">— Choisir un client —</option>
      {clients.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
    </select>
  );
}

function AcompteField({ actif, setActif, valeur, setValeur, type, setType, label }) {
  return (
    <>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, cursor: "pointer" }}>
        <input type="checkbox" checked={actif} onChange={e => setActif(e.target.checked)} />
        <span style={{ fontSize: 12, fontWeight: 700, color: DS.mid }}>{label}</span>
      </label>
      {actif && (
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input type="number" min="0" step="0.01" value={valeur} onChange={e => setValeur(e.target.value)} placeholder="0"
            style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: "1.5px solid " + DS.border, fontSize: 13, fontFamily: "inherit" }} />
          <select value={type} onChange={e => setType(e.target.value)}
            style={{ padding: "8px 10px", borderRadius: 10, border: "1.5px solid " + DS.border, fontSize: 13, fontFamily: "inherit", background: "#fff" }}>
            <option value="montant">€</option>
            <option value="pourcentage">%</option>
          </select>
        </div>
      )}
    </>
  );
}

function FactureForm({ clients, stock, stockMeta, livraisons, onCreateFacture, onDone }) {
  const [clientId, setClientId] = useState("");
  const [lignes, setLignes] = useState([]);
  const [acompteActif, setAcompteActif] = useState(false);
  const [acompteValeur, setAcompteValeur] = useState("");
  const [acompteType, setAcompteType] = useState("montant");

  const livraisonsAFacturer = (livraisons || []).filter(l => l.clientId === clientId && l.statut === "aFacturer");
  const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);
  const acompte = acompteActif ? (acompteType === "pourcentage" ? total * (Number(acompteValeur) || 0) / 100 : Number(acompteValeur) || 0) : 0;

  const addLigneLivraison = (l) => {
    setLignes(prev => [...prev, { type: "vente", description: l.description || "Livraison du " + l.date, qte: 1, prixUnitaire: Number(l.montant) || 0, livraisonId: l.id }]);
  };

  const handleCreer = () => {
    if (!clientId) { toastError("Choisis un client."); return; }
    if (lignes.length === 0) { toastError("Ajoute au moins une ligne."); return; }
    if (acompteActif && acompte > total) { toastError("L'acompte ne peut pas dépasser le total de la facture."); return; }
    showConfirm("Envoyer cette facture par email au client maintenant ?", () => {
      onCreateFacture(clientId, lignes, acompteActif ? { acompteValeur: Number(acompteValeur) || 0, acompteType } : undefined);
      toastSuccess("Facture créée et envoyée par email.");
      onDone();
    });
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark, marginBottom: 10 }}>Nouvelle facture</div>
      <ClientPicker clients={clients} clientId={clientId} setClientId={setClientId} />
      {clientId && (
        <>
          {livraisonsAFacturer.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: DS.mid, marginBottom: 6, textTransform: "uppercase", letterSpacing: .4 }}>Livraisons à facturer</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {livraisonsAFacturer.map(l => (
                  <button key={l.id} onClick={() => addLigneLivraison(l)} className="btn-hover"
                    style={{ textAlign: "left", padding: "8px 12px", borderRadius: 10, border: "1.5px dashed " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                    <span>{l.description || "Livraison du " + l.date}</span>
                    <strong>{fmtEuro(l.montant)}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}

          <LignesEditor lignes={lignes} setLignes={setLignes} stock={stock} stockMeta={stockMeta} />

          <AcompteField actif={acompteActif} setActif={setAcompteActif} valeur={acompteValeur} setValeur={setAcompteValeur} type={acompteType} setType={setAcompteType} label="Acompte déjà versé" />

          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "10px 0", borderTop: "1px solid " + DS.border, marginBottom: 12 }}>
            {acompte > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: DS.mid }}><span>Total</span><span>{fmtEuro(total)}</span></div>}
            {acompte > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: DS.mid }}><span>Acompte</span><span>- {fmtEuro(acompte)}</span></div>}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: DS.mid }}>{acompte > 0 ? "Reste à payer" : "Total"}</span>
              <span style={{ fontSize: 20, fontWeight: 900, color: DS.dark }}>{fmtEuro(Math.max(0, total - acompte))}</span>
            </div>
          </div>
        </>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onDone} style={{ flex: 1, padding: "11px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: DS.mid }}>Annuler</button>
        <button onClick={handleCreer} style={{ flex: 2, padding: "11px", borderRadius: 10, border: "none", background: DS.blue, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: "#fff" }}>Créer et envoyer</button>
      </div>
    </Card>
  );
}

function DevisForm({ clients, stock, stockMeta, onCreateDevis, onModifyDevis, editing, onDone }) {
  const [clientId, setClientId] = useState(editing?.clientId || "");
  const [lignes, setLignes] = useState(editing?.lignes || []);
  const [acompteActif, setAcompteActif] = useState(!!editing?.acompteValeur);
  const [acompteValeur, setAcompteValeur] = useState(editing?.acompteValeur ? String(editing.acompteValeur) : "");
  const [acompteType, setAcompteType] = useState(editing?.acompteType || "montant");
  const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);
  const acompte = acompteActif ? (acompteType === "pourcentage" ? total * (Number(acompteValeur) || 0) / 100 : Number(acompteValeur) || 0) : 0;

  const handleCreer = () => {
    if (!clientId) { toastError("Choisis un client."); return; }
    if (lignes.length === 0) { toastError("Ajoute au moins une ligne."); return; }
    if (acompteActif && acompte > total) { toastError("L'acompte ne peut pas dépasser le total du devis."); return; }
    const options = acompteActif ? { acompteValeur: Number(acompteValeur) || 0, acompteType } : undefined;
    showConfirm(
      editing ? "Renvoyer ce devis modifié par email pour signature ?" : "Envoyer ce devis par email pour signature ?",
      () => {
        if (editing) {
          onModifyDevis(editing.id, lignes, options);
          toastSuccess("Devis modifié et renvoyé par email.");
        } else {
          onCreateDevis(clientId, lignes, options);
          toastSuccess("Devis créé et envoyé par email.");
        }
        onDone();
      }
    );
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark, marginBottom: 10 }}>{editing ? `Modifier le devis ${editing.numero}` : "Nouveau devis"}</div>
      <ClientPicker clients={clients} clientId={clientId} setClientId={setClientId} disabled={!!editing} />
      {clientId && (
        <>
          <LignesEditor lignes={lignes} setLignes={setLignes} stock={stock} stockMeta={stockMeta} />
          <AcompteField actif={acompteActif} setActif={setAcompteActif} valeur={acompteValeur} setValeur={setAcompteValeur} type={acompteType} setType={setAcompteType} label="Demander un acompte à la signature" />
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "10px 0", borderTop: "1px solid " + DS.border, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: DS.mid }}>Total</span>
              <span style={{ fontSize: 20, fontWeight: 900, color: DS.dark }}>{fmtEuro(total)}</span>
            </div>
            {acompte > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: DS.mid }}><span>dont acompte demandé</span><span>{fmtEuro(acompte)}</span></div>}
          </div>
        </>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onDone} style={{ flex: 1, padding: "11px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: DS.mid }}>Annuler</button>
        <button onClick={handleCreer} style={{ flex: 2, padding: "11px", borderRadius: 10, border: "none", background: "#7c3aed", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: "#fff" }}>{editing ? "Enregistrer et renvoyer" : "Créer et envoyer"}</button>
      </div>
    </Card>
  );
}

export function PageFactures({ clients, factures, devis, stock, stockMeta, livraisons, facturation, onCreateFacture, onUpdateStatut, onRelancerFacture, onCreateDevis, onModifyDevis, onUpdateDevisStatut, onConvertDevis, onFacturerSolde }) {
  const [tab, setTab] = useState("factures");
  const [showForm, setShowForm] = useState(false);
  const [editingDevis, setEditingDevis] = useState(null);
  const [payantId, setPayantId] = useState(null);

  const listFactures = Object.values(factures || {}).sort((a, b) => (b.creeAt || "").localeCompare(a.creeAt || ""));
  const listDevis = Object.values(devis || {}).sort((a, b) => (b.creeAt || "").localeCompare(a.creeAt || ""));
  const totalPaye = listFactures.filter(f => f.statut === "payee").reduce((s, f) => s + resteAPayer(f), 0);
  const totalEnAttente = listFactures.filter(f => f.statut === "brouillon" || f.statut === "envoyee").reduce((s, f) => s + resteAPayer(f), 0);

  const now = new Date();
  const facturesActives = listFactures.filter(f => f.statut !== "annulee");
  const caMois = facturesActives.filter(f => {
    const d = f.date ? new Date(f.date) : null;
    return d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).reduce((s, f) => s + (f.total || 0), 0);
  const caAnnee = facturesActives.filter(f => {
    const d = f.date ? new Date(f.date) : null;
    return d && d.getFullYear() === now.getFullYear();
  }).reduce((s, f) => s + (f.total || 0), 0);

  const openEditDevis = (d) => { setEditingDevis(d); setShowForm(true); setTab("devis"); };
  const closeForm = () => { setShowForm(false); setEditingDevis(null); };

  return (
    <div className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 8, marginBottom: 10 }}>
        <div style={{ background: "#eef2ff", borderRadius: 14, padding: "12px 8px", textAlign: "center", border: "1px solid #4f46e522" }}>
          <div style={{ fontSize: 16, fontWeight: 900, color: "#4f46e5", lineHeight: 1 }}>{fmtEuro(caMois)}</div>
          <div style={{ fontSize: 10, color: "#4f46e5", fontWeight: 700, marginTop: 3, textTransform: "uppercase", letterSpacing: .4 }}>CA du mois</div>
        </div>
        <div style={{ background: "#eef2ff", borderRadius: 14, padding: "12px 8px", textAlign: "center", border: "1px solid #4f46e522" }}>
          <div style={{ fontSize: 16, fontWeight: 900, color: "#4f46e5", lineHeight: 1 }}>{fmtEuro(caAnnee)}</div>
          <div style={{ fontSize: 10, color: "#4f46e5", fontWeight: 700, marginTop: 3, textTransform: "uppercase", letterSpacing: .4 }}>CA de l'année</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {[["factures", "Factures"], ["devis", "Devis"]].map(([v, l]) => (
          <button key={v} onClick={() => { setTab(v); closeForm(); }} className="btn-hover"
            style={{ padding: "7px 16px", borderRadius: 20, cursor: "pointer", fontWeight: 700, fontSize: 12, fontFamily: "inherit", background: tab === v ? DS.blue : DS.white, color: tab === v ? "#fff" : DS.mid, border: tab === v ? "none" : "1px solid " + DS.border }}>
            {l}
          </button>
        ))}
      </div>

      {tab === "factures" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 16 }}>
            {[
              { label: "Total factures", val: listFactures.length, color: "#0891b2", bg: "#e0f2fe" },
              { label: "Payé", val: fmtEuro(totalPaye), color: "#059669", bg: "#f0fdf4" },
              { label: "En attente", val: fmtEuro(totalEnAttente), color: "#d97706", bg: "#fffbeb" },
            ].map(s => (
              <div key={s.label} style={{ background: s.bg, borderRadius: 14, padding: "12px 8px", textAlign: "center", border: "1px solid " + s.color + "22" }}>
                <div style={{ fontSize: 18, fontWeight: 900, color: s.color, lineHeight: 1 }}>{s.val}</div>
                <div style={{ fontSize: 10, color: s.color, fontWeight: 700, marginTop: 3, textTransform: "uppercase", letterSpacing: .4 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {!showForm ? (
            <BtnPrimary onClick={() => setShowForm(true)} bg={DS.blue} icon={Ico.plus(13, "#fff")} style={{ width: "100%", marginBottom: 16, borderRadius: DS.radiusSm }}>
              Nouvelle facture
            </BtnPrimary>
          ) : (
            <FactureForm clients={clients} stock={stock} stockMeta={stockMeta} livraisons={livraisons} onCreateFacture={onCreateFacture} onDone={closeForm} />
          )}

          {listFactures.length === 0
            ? <div style={{ textAlign: "center", padding: 48, color: "#94a3b8", fontSize: 14 }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>🧾</div>
                Aucune facture pour le moment
              </div>
            : <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {listFactures.map(f => {
                  const cli = clients.find(c => c.id === f.clientId);
                  const s = STATUT_FACTURE[f.statut] || STATUT_FACTURE.brouillon;
                  const acompte = montantAcompte(f);
                  const reste = resteAPayer(f);
                  const typeLabel = TITRE_FACTURE[f.typeFacture];
                  const enRetard = estEnRetard(f);
                  return (
                    <Card key={f.id} style={enRetard ? { border: "1.5px solid #fca5a5" } : undefined}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark, display: "flex", alignItems: "center", gap: 6 }}>
                            {f.numero}
                            {typeLabel && <span style={{ fontSize: 9, fontWeight: 700, color: "#7c3aed", background: "#ede9fe", padding: "2px 6px", borderRadius: 6 }}>{typeLabel}</span>}
                            {enRetard && <span style={{ fontSize: 9, fontWeight: 700, color: DS.red, background: DS.redSoft, padding: "2px 6px", borderRadius: 6 }}>⚠️ En retard</span>}
                          </div>
                          <div style={{ fontSize: 12, color: DS.mid, marginTop: 2 }}>{cli?.nom || "Client inconnu"} · {f.date ? new Date(f.date).toLocaleDateString("fr") : ""}</div>
                        </div>
                        <span style={{ fontSize: 10, fontWeight: 700, color: s.color, background: s.bg, padding: "4px 10px", borderRadius: 20 }}>{s.label}</span>
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 900, color: DS.dark, marginBottom: acompte > 0 ? 2 : 10 }}>{fmtEuro(reste)}</div>
                      {acompte > 0 && <div style={{ fontSize: 11, color: DS.mid, marginBottom: 10 }}>Total {fmtEuro(f.total)} · acompte {fmtEuro(acompte)} déjà versé</div>}
                      {f.modePaiement && <div style={{ fontSize: 11, color: "#059669", marginBottom: 10 }}>✓ Réglée par {MODES_PAIEMENT[f.modePaiement] || f.modePaiement}</div>}
                      {f.relances && Object.keys(f.relances).length > 0 && (
                        <div style={{ fontSize: 11, color: "#d97706", marginBottom: 10 }}>
                          {Object.entries(f.relances).map(([palier, at]) => (
                            <div key={palier}>⏰ Relance {palier !== "manuelle" ? `J+${palier} ` : ""}envoyée le {new Date(at).toLocaleDateString("fr")}</div>
                          ))}
                        </div>
                      )}
                      {payantId === f.id ? (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
                          {Object.entries(MODES_PAIEMENT).map(([key, label]) => (
                            <button key={key} onClick={() => { onUpdateStatut(f.id, "payee", { modePaiement: key }); setPayantId(null); }} className="btn-hover"
                              style={{ padding: "7px 12px", borderRadius: 10, background: "#f0fdf4", border: "none", cursor: "pointer", fontSize: 12, color: "#059669", fontFamily: "inherit", fontWeight: 700 }}>
                              {label}
                            </button>
                          ))}
                          <button onClick={() => setPayantId(null)} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: DS.light, border: "none", cursor: "pointer", fontSize: 12, color: DS.mid, fontFamily: "inherit", fontWeight: 700 }}>
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button onClick={() => cli && telechargerFacturePDF(cli, f, facturation)} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: DS.light, border: "none", cursor: "pointer", fontSize: 12, color: DS.mid, fontFamily: "inherit", fontWeight: 700 }}>
                            📄 PDF
                          </button>
                          {f.statut === "envoyee" && (
                            <button onClick={() => showConfirm(`Envoyer une relance à ${cli?.nom || "ce client"} maintenant ?`, () => onRelancerFacture(f.id))} className="btn-hover"
                              style={{ padding: "7px 12px", borderRadius: 10, background: "#fffbeb", border: "none", cursor: "pointer", fontSize: 12, color: "#d97706", fontFamily: "inherit", fontWeight: 700 }}>
                              🔔 Relancer
                            </button>
                          )}
                          {(f.statut === "brouillon" || f.statut === "envoyee") && (
                            <button onClick={() => setPayantId(f.id)} className="btn-hover"
                              style={{ padding: "7px 12px", borderRadius: 10, background: "#f0fdf4", border: "none", cursor: "pointer", fontSize: 12, color: "#059669", fontFamily: "inherit", fontWeight: 700 }}>
                              Marquer payée
                            </button>
                          )}
                          {f.statut !== "annulee" && f.statut !== "payee" && (
                            <button onClick={() => showConfirm("Annuler cette facture ? Son numéro restera réservé (obligation légale), elle sera juste marquée annulée.", () => onUpdateStatut(f.id, "annulee"))} className="btn-hover"
                              style={{ padding: "7px 12px", borderRadius: 10, background: DS.redSoft, border: "none", cursor: "pointer", fontSize: 12, color: DS.red, fontFamily: "inherit", fontWeight: 700 }}>
                              Annuler
                            </button>
                          )}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
          }
        </>
      )}

      {tab === "devis" && (
        <>
          {!showForm ? (
            <BtnPrimary onClick={() => setShowForm(true)} bg="#7c3aed" icon={Ico.plus(13, "#fff")} style={{ width: "100%", marginBottom: 16, borderRadius: DS.radiusSm }}>
              Nouveau devis
            </BtnPrimary>
          ) : (
            <DevisForm clients={clients} stock={stock} stockMeta={stockMeta} onCreateDevis={onCreateDevis} onModifyDevis={onModifyDevis} editing={editingDevis} onDone={closeForm} />
          )}

          {listDevis.length === 0
            ? <div style={{ textAlign: "center", padding: 48, color: "#94a3b8", fontSize: 14 }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>📝</div>
                Aucun devis pour le moment
              </div>
            : <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {listDevis.map(d => {
                  const cli = clients.find(c => c.id === d.clientId);
                  const s = STATUT_DEVIS[d.statut] || STATUT_DEVIS.brouillon;
                  const acompte = montantAcompteDevis(d);
                  return (
                    <Card key={d.id}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark }}>{d.numero}</div>
                          <div style={{ fontSize: 12, color: DS.mid, marginTop: 2 }}>{cli?.nom || "Client inconnu"} · {d.date ? new Date(d.date).toLocaleDateString("fr") : ""}</div>
                        </div>
                        <span style={{ fontSize: 10, fontWeight: 700, color: s.color, background: s.bg, padding: "4px 10px", borderRadius: 20 }}>{s.label}</span>
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 900, color: DS.dark, marginBottom: acompte > 0 ? 2 : 10 }}>{fmtEuro(d.total)}</div>
                      {acompte > 0 && <div style={{ fontSize: 11, color: DS.mid, marginBottom: 10 }}>dont acompte demandé : {fmtEuro(acompte)}</div>}
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button onClick={() => cli && telechargerDevisPDF(cli, d, facturation)} className="btn-hover"
                          style={{ padding: "7px 12px", borderRadius: 10, background: DS.light, border: "none", cursor: "pointer", fontSize: 12, color: DS.mid, fontFamily: "inherit", fontWeight: 700 }}>
                          📄 PDF
                        </button>
                        {d.statut !== "accepte" && (
                          <button onClick={() => openEditDevis(d)} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: "#ede9fe", border: "none", cursor: "pointer", fontSize: 12, color: "#7c3aed", fontFamily: "inherit", fontWeight: 700 }}>
                            ✏️ Modifier
                          </button>
                        )}
                        {d.statut === "accepte" && !d.convertiFactureId && (
                          <button onClick={() => showConfirm("Convertir ce devis accepté en facture ?", () => onConvertDevis(d.id))} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: "#f0fdf4", border: "none", cursor: "pointer", fontSize: 12, color: "#059669", fontFamily: "inherit", fontWeight: 700 }}>
                            Convertir en facture
                          </button>
                        )}
                        {d.factureAcompteId && !d.factureSoldeId && (
                          <button onClick={() => showConfirm("Facturer le solde restant de ce devis ?", () => onFacturerSolde(d.id))} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: "#f0fdf4", border: "none", cursor: "pointer", fontSize: 12, color: "#059669", fontFamily: "inherit", fontWeight: 700 }}>
                            Facturer le solde
                          </button>
                        )}
                        {d.factureSoldeId && <span style={{ fontSize: 11, color: DS.mid, alignSelf: "center" }}>✓ Acompte et solde facturés</span>}
                        {d.convertiFactureId && !d.factureAcompteId && <span style={{ fontSize: 11, color: DS.mid, alignSelf: "center" }}>✓ Converti en facture</span>}
                        {d.statut === "envoye" && (
                          <button onClick={() => showConfirm("Marquer ce devis comme refusé par le client ?", () => onUpdateDevisStatut(d.id, "refuse"))} className="btn-hover"
                            style={{ padding: "7px 12px", borderRadius: 10, background: DS.redSoft, border: "none", cursor: "pointer", fontSize: 12, color: DS.red, fontFamily: "inherit", fontWeight: 700 }}>
                            Marquer refusé
                          </button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
          }
        </>
      )}
    </div>
  );
}
