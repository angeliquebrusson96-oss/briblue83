// @ts-nocheck
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { save, flushPendingNow, IS_IOS, reconcileOnBoot, invalidateDocCache, subscribeToRealtime, markPassageDeleted, markDeleted, markContratDeleted } from "./lib/storage";
import { ocrPdfFile, parseOCRText, terminateOcrWorker } from "./lib/ocr";
import { extractPassagePhotos, migratePassagePhotosToStorage, migrateAllPassagesPhotos, migrateClientPhotoToStorage, retryPendingUploads, _getUploadQueue } from "./lib/photoStore";
import { signInAnonymously, onAuthStateChanged } from "firebase/auth";
import { auth } from "./lib/firebase";
import { envoyerFactureEmail, envoyerRelanceFacture, joursRetard, PALIERS_RELANCE } from "./lib/factures";
import { envoyerDevisEmail } from "./lib/devis";

import { DS, Ico, IconFiche, CLIENTS_INIT, PASSAGES_INIT, PRODUITS_DEFAUT, PRODUITS_META_DEFAUT, MOIS, AC } from "./utils/constants";
import { migrateMois, alerteClient, getEntretienMois, getControleMois, isEntretienType, isControleType, TODAY, MOIS_NOW, YEAR_NOW, totalAnnuel, getMoisVal, daysUntil, uid } from "./utils/helpers";
import { GlobalStyles, setupPWA, sendLocalNotification, playNotifSound, playChimeMorning, playAlertRdv, playSound, toastInfo, toastError, toastWarn, toastSuccess, showConfirm, ToastContainer, ConfirmModal } from "./styles";
import { useIsMobile, useOnlineStatus, Modal, BtnPrimary, Card, Section, Avatar, Tag } from "./components/ui";
import { FormClient } from "./components/FormClient";
import { FormPassage, ouvrirContrat, envoyerContratSignature, envoyerContratPDF } from "./components/FormPassage";
import { FormLivraison } from "./components/FormLivraison";
import { FormRdv } from "./components/FormRdv";
import { FicheClient } from "./components/FicheClient";
import { Dashboard } from "./pages/Dashboard";
import { PageClients } from "./pages/PageClients";
import { PagePassages } from "./pages/PagePassages";
import { PageRdv } from "./pages/PageRdv";
import { CarnetPublic } from "./pages/CarnetClient";
import { PageDocuments } from "./pages/PageDocuments";
import { PageGestion } from "./pages/PageGestion";
import { PageFactures } from "./pages/PageFactures";
import { PageParametres } from "./pages/PageParametres";
import { PageSecretaire, ModalPlanifierRapport } from "./pages/PageSecretaire";

// Protection module-level contre double-load iOS
let _BB_BOOT_DONE = false;

// Lecture localStorage synchrone (zéro réseau)
function readLS(key, fallback) {
  try { const s = localStorage.getItem("briblue_" + key); if (s !== null) return JSON.parse(s); } catch { /* noop */ }
  return fallback;
}

// ─── JOURNAL D'ÉVÉNEMENTS — pour le volet de notifications ─────────────────
// Historique local (par appareil) des actions métier : rapport saisi,
// livraison enregistrée, signature client. Alimente le volet cloche du header.
const EVENTS_LS_KEY = "briblue_events_log_v1";
const EVENTS_SEEN_KEY = "briblue_events_seen_at";
function pushEvent(type, label, ref) {
  try {
    const raw = localStorage.getItem(EVENTS_LS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    list.unshift({
      id: Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      type, label,
      at: new Date().toISOString(),
      ...(ref ? { refKind: ref.kind, refId: ref.id } : {}),
    });
    localStorage.setItem(EVENTS_LS_KEY, JSON.stringify(list.slice(0, 60)));
  } catch { /* noop */ }
}
function loadEvents() {
  try { const raw = localStorage.getItem(EVENTS_LS_KEY); return raw ? JSON.parse(raw) : []; } catch { return []; }
}
function removeEvent(id) {
  try {
    const raw = localStorage.getItem(EVENTS_LS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    localStorage.setItem(EVENTS_LS_KEY, JSON.stringify(list.filter(e => e.id !== id)));
  } catch { /* noop */ }
}

// ─── AUTH ────────────────────────────────────────────────────────────────────
// Deux rôles distincts :
//  - technicien : accès complet (Dorian)
//  - secretaire : accès restreint centré sur la planification d'interventions
const ACCOUNTS = [
  { email: "briblue83@hotmail.com",         code: "2004", role: "technicien", prenom: "Dorian"    },
  { email: "angelique.brusson96@gmail.com", code: "3007", role: "secretaire", prenom: "Angélique" },
];

function LoginScreen({ onLogin }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCode, setShowCode] = useState(false);

  const handleLogin = () => {
    setErr("");
    if (!email.trim() || !code.trim()) { setErr("Veuillez remplir tous les champs."); return; }
    setLoading(true);
    // Court délai pour laisser l'état "Connexion…" s'afficher, sans ralentir inutilement
    setTimeout(() => {
      const acc = ACCOUNTS.find(a => a.email === email.trim().toLowerCase() && a.code === code);
      if (acc) { onLogin(acc); }
      else { setErr("Email ou code incorrect."); setLoading(false); }
    }, 120);
  };

  return (
    <div style={{minHeight:"100dvh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"max(24px, env(safe-area-inset-top, 24px)) 20px 24px",fontFamily:"'Inter', -apple-system, system-ui, sans-serif",background:"#f1f5f9",position:"relative",overflow:"hidden"}}>
      {/* Bande couleur top */}
      <div style={{position:"fixed",top:0,left:0,right:0,height:4,background:"linear-gradient(90deg,#0891b2,#06b6d4,#8b5cf6)"}}/>
      <div className="scale-in" style={{marginBottom:28,display:"flex",flexDirection:"column",alignItems:"center",gap:12,position:"relative"}}>
        {/* Logo principal — image officielle Bri'Blue */}
        <img src="/logo-briblue.png" alt="Bri'Blue" style={{width:220,maxWidth:"80vw",height:"auto",filter:"drop-shadow(0 8px 24px rgba(8,145,178,0.25))"}}/>
        <div style={{color:"#64748b",fontSize:11,marginTop:3,fontWeight:500,letterSpacing:0.2,textAlign:"center"}}>Création · Traitement de l'eau · Installation · Dépannage</div>
      </div>
      <div className="fade-in" style={{width:"100%",maxWidth:400,borderRadius:18,padding:28,background:"#ffffff",boxShadow:"0 4px 24px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04)",border:"1px solid #e2e8f0",position:"relative"}}>
        <div style={{marginBottom:22}}>
          <div style={{fontWeight:700,fontSize:18,color:"#0f172a",letterSpacing:"-0.02em"}}>Connexion</div>
          <div style={{color:"#64748b",fontSize:13,marginTop:3,fontWeight:400}}>Accès réservé</div>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:16}}>
          <div>
            <label style={{fontSize:11,fontWeight:700,color:DS.mid,textTransform:"uppercase",letterSpacing:.8,display:"block",marginBottom:8}}>Adresse email</label>
            <div style={{position:"relative"}}>
              <div style={{position:"absolute",left:14,top:"50%",transform:"translateY(-50%)",zIndex:2}}>{Ico.mail(16,"#64748b")}</div>
              <input type="email" value={email} onChange={e=>{setEmail(e.target.value);setErr("");}} placeholder="Email" autoComplete="off" onKeyDown={e=>e.key==="Enter"&&handleLogin()} style={{width:"100%",padding:"14px 14px 14px 42px",borderRadius:14,fontSize:14,outline:"none",boxSizing:"border-box",color:DS.dark,fontFamily:"inherit"}}/>
            </div>
          </div>
          <div>
            <label style={{fontSize:11,fontWeight:700,color:DS.mid,textTransform:"uppercase",letterSpacing:.8,display:"block",marginBottom:8}}>Code d'accès</label>
            <div style={{position:"relative"}}>
              <div style={{position:"absolute",left:14,top:"50%",transform:"translateY(-50%)",zIndex:2}}>{Ico.user(16,"#64748b")}</div>
              <input type={showCode?"text":"password"} value={code} onChange={e=>{setCode(e.target.value);setErr("");}} placeholder="••••" onKeyDown={e=>e.key==="Enter"&&handleLogin()} style={{width:"100%",padding:"14px 48px 14px 42px",borderRadius:14,fontSize:14,outline:"none",boxSizing:"border-box",color:DS.dark,fontFamily:"inherit"}}/>
              <button onClick={()=>setShowCode(v=>!v)} style={{position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",padding:4,zIndex:2}}>
                {showCode ? <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="1.8" strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                : <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="1.8" strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}
              </button>
            </div>
          </div>
          {err && <div style={{background:DS.redSoft,color:DS.red,borderRadius:12,padding:"11px 14px",fontSize:13,display:"flex",alignItems:"center",gap:8,fontWeight:600,border:"1px solid rgba(225,29,72,0.25)"}}>{Ico.alert(14,DS.red)} {err}</div>}
          <button onClick={handleLogin} disabled={loading} className="btn-hover" style={{width:"100%",marginTop:6,padding:"15px",fontSize:15,fontWeight:700,color:"#fff",background:loading?"linear-gradient(135deg,#94a3b8,#64748b)":"linear-gradient(135deg,#06b6d4 0%,#0891b2 50%,#6366f1 100%)",border:"none",borderRadius:14,cursor:loading?"not-allowed":"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:8,boxShadow:"0 10px 30px rgba(6,182,212,0.35), inset 0 1px 0 rgba(255,255,255,0.3)",letterSpacing:"0.01em"}}>
            {loading ? <><svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" style={{animation:"pulse 1s infinite"}}><path d="M21 12a9 9 0 11-6.219-8.56"/></svg> Connexion…</> : <>{Ico.next(16,"#fff")} Se connecter</>}
          </button>
        </div>
      </div>
      <div style={{marginTop:22,color:"#64748b",fontSize:11,textAlign:"center",fontWeight:600,letterSpacing:0.3}}>BRIBLUE </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// STOCK PRODUITS — redesign complet
// ─────────────────────────────────────────────────────────────────────────────
const STOCK_UNITES    = ["unité","flacon","sac","carton","L","kg","boîte"];
const STOCK_CATS = [
  { key:"tous",       label:"Tous",       emoji:"📦", color:"#64748b", bg:"#f1f5f9" },
  { key:"bas",        label:"Bas",        emoji:"⚠️", color:"#dc2626", bg:"#fee2e2" },
  { key:"traitement", label:"Traitement", emoji:"💧", color:"#0891b2", bg:"#e0f2fe" },
  { key:"entretien",  label:"Entretien",  emoji:"🧹", color:"#059669", bg:"#dcfce7" },
  { key:"matériel",   label:"Matériel",   emoji:"🔧", color:"#7c3aed", bg:"#ede9fe" },
];
const CAT_COLORS = { traitement:"#0891b2", entretien:"#059669", matériel:"#7c3aed" };
const CAT_EMOJI  = { traitement:"💧", entretien:"🧹", matériel:"🔧" };

function ModalStock({ stock, stockMeta={}, onClose, onUpdateStock, onUpdateMeta, onAddProduit, onDeleteProduit, onRenameProduit }) {
  const isMobile = useIsMobile();
  const [search,      setSearch]      = useState("");
  const [catFilter,   setCatFilter]   = useState("tous");
  const [editingQty,  setEditingQty]  = useState(null);
  const [qtyDraft,    setQtyDraft]    = useState("");
  const [expandedProd,setExpandedProd]= useState(null);
  const [newNom,      setNewNom]      = useState("");
  const [newUnite,    setNewUnite]    = useState("flacon");
  const [newCat,      setNewCat]      = useState("traitement");
  const [newPrix,     setNewPrix]     = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [renamingProd,setRenamingProd]= useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const qtyInputRef = useRef(null);

  const getMeta = (nom) => ({
    unite: "unité", seuil: 2, categorie: "traitement", prix: 0, fournisseur: "",
    ...(PRODUITS_META_DEFAUT[nom] || {}),
    ...(stockMeta[nom] || {}),
  });
  const setMeta = (nom, patch) => onUpdateMeta(nom, { ...getMeta(nom), ...patch });

  const startRename = (nom) => { setRenamingProd(nom); setRenameDraft(nom); setExpandedProd(nom); };
  const saveRename = (oldNom) => {
    const next = renameDraft.trim();
    if (next && next !== oldNom && onRenameProduit) onRenameProduit(oldNom, next);
    setRenamingProd(null);
  };

  const produits = Object.keys(stock);
  const basCount = produits.filter(p => (stock[p]??0) <= getMeta(p).seuil).length;

  const filtered = [...produits]
    .filter(p => {
      if (search && !p.toLowerCase().includes(search.toLowerCase())) return false;
      if (catFilter === "bas")    return (stock[p]??0) <= getMeta(p).seuil;
      if (catFilter !== "tous")   return getMeta(p).categorie === catFilter;
      return true;
    })
    .sort((a, b) => {
      const aLow = (stock[a]??0) <= getMeta(a).seuil;
      const bLow = (stock[b]??0) <= getMeta(b).seuil;
      if (aLow !== bLow) return aLow ? -1 : 1;
      return a.localeCompare(b, "fr");
    });

  const startQtyEdit = (nom) => {
    setEditingQty(nom);
    setQtyDraft(String(stock[nom] ?? 0));
    setTimeout(() => qtyInputRef.current?.focus(), 30);
  };
  const saveQty = (nom) => {
    const n = parseInt(qtyDraft, 10);
    if (!isNaN(n) && n >= 0) onUpdateStock(nom, n);
    setEditingQty(null);
  };

  const handleAdd = () => {
    if (!newNom.trim()) return;
    onAddProduit(newNom.trim());
    onUpdateMeta(newNom.trim(), { unite: newUnite, seuil: 2, categorie: newCat, prix: parseFloat(newPrix) || 0 });
    setNewNom(""); setNewPrix(""); setShowAddForm(false);
  };

  // ── Contenu partagé desktop + mobile ──────────────────────────────────────
  const inner = (
    <>
      {/* ── Résumé (carte dégradée) + action ── */}
      <div style={{
        position:"relative",overflow:"hidden",borderRadius:18,marginBottom:16,
        padding:"16px 16px",display:"flex",alignItems:"center",gap:14,
        background:"linear-gradient(135deg,#075985 0%,#0891b2 55%,#0e7490 100%)",
        boxShadow:"0 8px 22px rgba(8,145,178,0.28)",
      }}>
        <div style={{position:"absolute",top:-40,right:-30,width:130,height:130,borderRadius:"50%",
          background:"radial-gradient(circle,rgba(34,211,238,0.25),transparent 70%)",pointerEvents:"none"}}/>
        <div style={{position:"relative",flex:1,display:"flex",gap:18}}>
          <div>
            <div style={{fontSize:24,fontWeight:900,color:"#fff",lineHeight:1}}>{produits.length}</div>
            <div style={{fontSize:10,color:"rgba(255,255,255,0.7)",fontWeight:700,textTransform:"uppercase",letterSpacing:.5,marginTop:3}}>Produits</div>
          </div>
          <div style={{width:1,background:"rgba(255,255,255,0.2)"}}/>
          <div>
            <div style={{fontSize:24,fontWeight:900,color:basCount>0?"#fef08a":"#fff",lineHeight:1,display:"flex",alignItems:"center",gap:5}}>
              {basCount>0 && <span style={{fontSize:16}}>⚠️</span>}{basCount}
            </div>
            <div style={{fontSize:10,color:"rgba(255,255,255,0.7)",fontWeight:700,textTransform:"uppercase",letterSpacing:.5,marginTop:3}}>En rupture</div>
          </div>
        </div>
        <button onClick={()=>setShowAddForm(s=>!s)}
          style={{position:"relative",display:"flex",alignItems:"center",gap:6,padding:"10px 16px",
            borderRadius:14,background:"rgba(255,255,255,0.16)",
            border:"1px solid rgba(255,255,255,0.3)",cursor:"pointer",color:"#fff",fontSize:12.5,fontWeight:800,
            fontFamily:"inherit",backdropFilter:"blur(6px)",WebkitBackdropFilter:"blur(6px)",
            WebkitTapHighlightColor:"transparent",flexShrink:0}}>
          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          Ajouter
        </button>
      </div>

      {/* ── Formulaire ajout ── */}
      {showAddForm && (
        <div style={{marginBottom:12,padding:"12px 14px",borderRadius:14,
          background:"#f0f9ff",border:"1.5px solid #bae6fd"}}>
          <div style={{fontSize:11,fontWeight:700,color:"#0891b2",textTransform:"uppercase",letterSpacing:.5,marginBottom:10}}>
            Nouveau produit
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            <input value={newNom} onChange={e=>setNewNom(e.target.value)}
              placeholder="Nom du produit…" autoFocus
              onKeyDown={e=>e.key==="Enter"&&handleAdd()}
              style={{padding:"9px 12px",borderRadius:9,border:"1.5px solid #e2e8f0",
                fontSize:13,outline:"none",fontFamily:"inherit",color:"#0f172a",background:"#fff"}}/>
            <div style={{display:"flex",gap:8}}>
              <select value={newUnite} onChange={e=>setNewUnite(e.target.value)}
                style={{flex:1,padding:"8px 10px",borderRadius:9,border:"1.5px solid #e2e8f0",
                  fontSize:12,fontFamily:"inherit",background:"#fff",color:"#374151",outline:"none"}}>
                {STOCK_UNITES.map(u=><option key={u}>{u}</option>)}
              </select>
              <select value={newCat} onChange={e=>setNewCat(e.target.value)}
                style={{flex:1,padding:"8px 10px",borderRadius:9,border:"1.5px solid #e2e8f0",
                  fontSize:12,fontFamily:"inherit",background:"#fff",color:"#374151",outline:"none"}}>
                {STOCK_CATS.filter(c=>c.key!=="tous"&&c.key!=="bas").map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div style={{position:"relative",width:120}}>
              <input type="number" min="0" step="0.01" value={newPrix}
                onChange={e=>setNewPrix(e.target.value)}
                onKeyDown={e=>e.key==="Enter"&&handleAdd()}
                placeholder="Prix"
                style={{width:"100%",padding:"8px 24px 8px 10px",borderRadius:9,border:"1.5px solid #e2e8f0",
                  fontSize:12,outline:"none",fontFamily:"inherit",color:"#0f172a",background:"#fff",boxSizing:"border-box"}}/>
              <span style={{position:"absolute",right:9,top:"50%",transform:"translateY(-50%)",fontSize:11,color:"#94a3b8",pointerEvents:"none"}}>€</span>
            </div>
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
              <button onClick={()=>setShowAddForm(false)}
                style={{padding:"7px 14px",borderRadius:20,border:"1.5px solid #e2e8f0",
                  background:"#fff",cursor:"pointer",fontSize:12,color:"#64748b",fontFamily:"inherit"}}>
                Annuler
              </button>
              <button onClick={handleAdd} disabled={!newNom.trim()}
                style={{padding:"7px 16px",borderRadius:20,border:"none",
                  background:newNom.trim()?"#0891b2":"#e2e8f0",color:newNom.trim()?"#fff":"#94a3b8",
                  cursor:newNom.trim()?"pointer":"default",fontSize:12,fontWeight:700,fontFamily:"inherit"}}>
                Créer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Recherche ── */}
      <div style={{position:"relative",marginBottom:10}}>
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round"
          style={{position:"absolute",left:11,top:"50%",transform:"translateY(-50%)"}}>
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <input value={search} onChange={e=>setSearch(e.target.value)}
          placeholder="Rechercher un produit…"
          style={{width:"100%",padding:"9px 12px 9px 33px",borderRadius:10,
            border:"1.5px solid #e2e8f0",fontSize:13,outline:"none",
            fontFamily:"inherit",background:"#fafafa",boxSizing:"border-box",color:"#0f172a"}}/>
        {search && (
          <button onClick={()=>setSearch("")}
            style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",
              background:"none",border:"none",cursor:"pointer",color:"#94a3b8",fontSize:14,lineHeight:1}}>✕</button>
        )}
      </div>

      {/* ── Filtres catégorie ── */}
      <div style={{display:"flex",gap:7,flexWrap:"nowrap",overflowX:"auto",scrollbarWidth:"none",marginBottom:16,paddingBottom:2}}>
        {STOCK_CATS.map(c => {
          const active = catFilter === c.key;
          const count  = c.key==="tous" ? produits.length
            : c.key==="bas" ? basCount
            : produits.filter(p=>getMeta(p).categorie===c.key).length;
          return (
            <button key={c.key} onClick={()=>setCatFilter(c.key)}
              style={{
                flexShrink:0,display:"flex",alignItems:"center",gap:6,
                padding:"7px 13px",borderRadius:20,
                border:"none",
                background:active?c.color:"#fff",
                boxShadow:active?`0 3px 10px ${c.color}55`:"inset 0 0 0 1.5px #e2e8f0",
                color:active?"#fff":"#475569",
                fontSize:11.5,fontWeight:active?800:600,
                cursor:"pointer",fontFamily:"inherit",
                WebkitTapHighlightColor:"transparent",
                transition:"all .15s",
              }}>
              <span style={{fontSize:12}}>{c.emoji}</span>{c.label}
              {count > 0 && <span style={{marginLeft:1,opacity:active?.9:.55,fontWeight:700}}>{count}</span>}
            </button>
          );
        })}
      </div>

      {/* ── Liste produits ── */}
      <div style={{display:"flex",flexDirection:"column",gap:7}}>
        {filtered.length === 0 && (
          <div style={{textAlign:"center",padding:"32px 20px",color:"#94a3b8",fontSize:13}}>
            {search ? `Aucun résultat pour "${search}"` : "Aucun produit dans cette catégorie"}
          </div>
        )}
        {filtered.map(nom => {
          const qty    = stock[nom] ?? 0;
          const meta   = getMeta(nom);
          const isLow  = qty <= meta.seuil;
          const pct    = meta.seuil > 0 ? Math.min(100, (qty / (meta.seuil * 3)) * 100) : 100;
          const catC   = CAT_COLORS[meta.categorie] || "#64748b";
          const isExp  = expandedProd === nom;

          return (
            <div key={nom} style={{
              borderRadius:16,
              border:isExp?"1.5px solid #7dd3fc":"1px solid #eef2f6",
              background:isExp?"#f0f9ff":"#fff",
              overflow:"hidden",
              boxShadow:isLow?"0 1px 3px rgba(239,68,68,0.08)":"0 1px 2px rgba(15,23,42,0.03)",
              transition:"border-color .15s",
            }}>
              {/* ── Ligne principale ── */}
              <div style={{display:"flex",alignItems:"center",gap:11,padding:"12px 14px"}}>

                {/* Icône catégorie */}
                <div style={{width:38,height:38,borderRadius:12,flexShrink:0,
                  background:isLow?"#fef2f2":`${catC}18`,
                  display:"flex",alignItems:"center",justifyContent:"center",fontSize:17,
                  boxShadow:isLow?"inset 0 0 0 1.5px #fecaca":"none"}}>
                  {isLow ? "⚠️" : (CAT_EMOJI[meta.categorie] || "📦")}
                </div>

                {/* Nom */}
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:13.5,fontWeight:700,color:"#0f172a",
                    overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                    {nom}
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:7,marginTop:4}}>
                    {/* Mini barre stock */}
                    <div style={{width:40,height:4,background:"#eef2f6",borderRadius:2,overflow:"hidden",flexShrink:0}}>
                      <div style={{
                        height:"100%",width:`${pct}%`,borderRadius:2,
                        background:isLow?"linear-gradient(90deg,#ef4444,#f87171)":qty<meta.seuil*2?"linear-gradient(90deg,#f59e0b,#fbbf24)":"linear-gradient(90deg,#22c55e,#4ade80)",
                        transition:"width .3s",
                      }}/>
                    </div>
                    <span style={{fontSize:10.5,color:isLow?"#dc2626":"#94a3b8",fontWeight:isLow?800:500}}>
                      {isLow?"stock bas":meta.unite}
                    </span>
                    {meta.prix>0 && (
                      <span style={{fontSize:9.5,fontWeight:800,color:"#059669",background:"#f0fdf4",padding:"1px 6px",borderRadius:6}}>
                        {meta.prix}€
                      </span>
                    )}
                  </div>
                </div>

                {/* Stepper quantité — pilule colorée */}
                <div style={{display:"flex",alignItems:"center",borderRadius:12,
                  background:isLow?"#fef2f2":"#f8fafc",flexShrink:0,
                  boxShadow:isLow?"inset 0 0 0 1px #fecaca":"none"}}>
                  <button onClick={()=>onUpdateStock(nom, Math.max(0, qty-1))}
                    style={{width:30,height:32,border:"none",background:"none",cursor:"pointer",
                      fontSize:17,fontWeight:700,color:"#64748b",display:"flex",alignItems:"center",
                      justifyContent:"center",WebkitTapHighlightColor:"transparent"}}>−</button>

                  {editingQty === nom ? (
                    <input ref={qtyInputRef} value={qtyDraft}
                      onChange={e=>setQtyDraft(e.target.value.replace(/[^0-9]/g,""))}
                      onBlur={()=>saveQty(nom)}
                      onKeyDown={e=>{if(e.key==="Enter")saveQty(nom);if(e.key==="Escape")setEditingQty(null);}}
                      style={{width:34,textAlign:"center",border:"none",
                        borderRadius:6,padding:"4px 0",fontSize:15,fontWeight:900,
                        color:"#0891b2",outline:"none",fontFamily:"inherit",background:"#fff"}}/>
                  ) : (
                    <span onClick={()=>startQtyEdit(nom)}
                      style={{minWidth:28,textAlign:"center",fontSize:15,fontWeight:900,
                        color:isLow?"#dc2626":"#0f172a",cursor:"text"}}>
                      {qty}
                    </span>
                  )}

                  <button onClick={()=>onUpdateStock(nom, qty+1)}
                    style={{width:30,height:32,border:"none",background:"none",cursor:"pointer",
                      fontSize:17,fontWeight:700,color:"#0891b2",display:"flex",alignItems:"center",
                      justifyContent:"center",WebkitTapHighlightColor:"transparent"}}>+</button>
                </div>

                {/* Bouton expand */}
                <button onClick={()=>setExpandedProd(isExp?null:nom)}
                  style={{width:26,height:26,border:"none",background:isExp?"#e0f2fe":"transparent",
                    borderRadius:8,cursor:"pointer",
                    display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,
                    WebkitTapHighlightColor:"transparent",transition:"background .15s"}}>
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none"
                    stroke={isExp?"#0891b2":"#94a3b8"} strokeWidth="2.3" strokeLinecap="round"
                    style={{transform:isExp?"rotate(180deg)":"none",transition:"transform .2s"}}>
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
              </div>

              {/* ── Panneau étendu ── */}
              {isExp && (
                <div style={{borderTop:"1px solid #e2e8f0",padding:"12px 14px",
                  background:"#f8fafc",display:"flex",flexDirection:"column",gap:10}}>

                  {/* Unité */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Unité</span>
                    <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                      {STOCK_UNITES.map(u=>(
                        <button key={u} onClick={()=>setMeta(nom,{unite:u})}
                          style={{padding:"3px 9px",borderRadius:20,fontSize:10,fontWeight:meta.unite===u?700:400,
                            border:`1.5px solid ${meta.unite===u?"#0891b2":"#e2e8f0"}`,
                            background:meta.unite===u?"#e0f2fe":"#fff",
                            color:meta.unite===u?"#0891b2":"#64748b",
                            cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Catégorie */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Catégorie</span>
                    <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                      {STOCK_CATS.filter(c=>c.key!=="tous"&&c.key!=="bas").map(c=>(
                        <button key={c.key} onClick={()=>setMeta(nom,{categorie:c.key})}
                          style={{padding:"3px 9px",borderRadius:20,fontSize:10,fontWeight:meta.categorie===c.key?700:400,
                            border:`1.5px solid ${meta.categorie===c.key?c.color:"#e2e8f0"}`,
                            background:meta.categorie===c.key?c.bg:"#fff",
                            color:meta.categorie===c.key?c.color:"#64748b",
                            cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Seuil d'alerte */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Alerte ≤</span>
                    <div style={{display:"flex",gap:5}}>
                      {[0,1,2,3,5,10].map(v=>(
                        <button key={v} onClick={()=>setMeta(nom,{seuil:v})}
                          style={{width:32,height:28,borderRadius:8,fontSize:11,fontWeight:meta.seuil===v?800:400,
                            border:`1.5px solid ${meta.seuil===v?"#dc2626":"#e2e8f0"}`,
                            background:meta.seuil===v?"#fee2e2":"#fff",
                            color:meta.seuil===v?"#dc2626":"#64748b",
                            cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Prix unitaire — utilisé pour suggérer automatiquement le
                      montant d'une livraison (FormLivraison/FormPassage) et
                      s'affiche avec le produit dans le carnet client. */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Prix</span>
                    <div style={{position:"relative",width:100}}>
                      <input type="number" min="0" step="0.01" value={meta.prix||""}
                        onChange={e=>setMeta(nom,{prix:parseFloat(e.target.value)||0})}
                        placeholder="0.00"
                        style={{width:"100%",padding:"6px 24px 6px 8px",borderRadius:8,
                          border:"1.5px solid #e2e8f0",fontSize:12,outline:"none",
                          fontFamily:"inherit",color:"#0f172a",background:"#fff",boxSizing:"border-box"}}/>
                      <span style={{position:"absolute",right:8,top:"50%",transform:"translateY(-50%)",fontSize:11,color:"#94a3b8",pointerEvents:"none"}}>€</span>
                    </div>
                  </div>

                  {/* Fournisseur — sert au catalogue utilisé par la facturation
                      (lignes "Vente") pour retrouver d'où vient le produit. */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Fournisseur</span>
                    <input type="text" value={meta.fournisseur||""}
                      onChange={e=>setMeta(nom,{fournisseur:e.target.value})}
                      placeholder="ex: Irripool"
                      style={{flex:1,minWidth:0,padding:"6px 8px",borderRadius:8,
                        border:"1.5px solid #e2e8f0",fontSize:12,outline:"none",
                        fontFamily:"inherit",color:"#0f172a",background:"#fff",boxSizing:"border-box"}}/>
                  </div>

                  {/* Nom — renommer si besoin (typo, produit remplacé…). Un produit
                      "par défaut" renommé/supprimé est marqué stockMeta.hidden=true
                      (voir deleteProduitStock/renameProduitStock) pour ne plus jamais
                      être réinjecté fantôme au chargement suivant. */}
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:11,color:"#64748b",fontWeight:600,width:64,flexShrink:0}}>Nom</span>
                    {renamingProd===nom ? (
                      <div style={{display:"flex",gap:6,flex:1,minWidth:0}}>
                        <input value={renameDraft} autoFocus
                          onChange={e=>setRenameDraft(e.target.value)}
                          onKeyDown={e=>{if(e.key==="Enter")saveRename(nom);if(e.key==="Escape")setRenamingProd(null);}}
                          style={{flex:1,minWidth:0,padding:"6px 8px",borderRadius:8,border:"1.5px solid #0891b2",
                            fontSize:12,outline:"none",fontFamily:"inherit",color:"#0f172a",background:"#f0f9ff"}}/>
                        <button onClick={()=>saveRename(nom)} disabled={!renameDraft.trim()}
                          style={{padding:"6px 10px",borderRadius:8,border:"none",cursor:"pointer",
                            background:renameDraft.trim()?"#0891b2":"#e2e8f0",color:renameDraft.trim()?"#fff":"#94a3b8",
                            fontSize:11,fontWeight:700,fontFamily:"inherit"}}>OK</button>
                        <button onClick={()=>setRenamingProd(null)}
                          style={{padding:"6px 10px",borderRadius:8,border:"1.5px solid #e2e8f0",cursor:"pointer",
                            background:"#fff",color:"#64748b",fontSize:11,fontFamily:"inherit"}}>✕</button>
                      </div>
                    ) : (
                      <button onClick={()=>startRename(nom)}
                        style={{display:"flex",alignItems:"center",gap:5,padding:"5px 10px",borderRadius:8,
                          border:"1.5px solid #e2e8f0",background:"#fff",cursor:"pointer",fontSize:11,
                          color:"#374151",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>
                        <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        Renommer
                      </button>
                    )}
                  </div>

                  {/* Supprimer */}
                  <div style={{display:"flex",justifyContent:"flex-end",paddingTop:4}}>
                    <button onClick={()=>showConfirm(`Supprimer "${nom}" du stock ?`,()=>onDeleteProduit(nom))}
                      style={{display:"flex",alignItems:"center",gap:6,padding:"6px 14px",
                        borderRadius:20,border:"1.5px solid #fca5a5",background:"#fff5f5",
                        color:"#dc2626",cursor:"pointer",fontSize:11,fontWeight:600,fontFamily:"inherit",
                        WebkitTapHighlightColor:"transparent"}}>
                      <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                        <path d="M10 11v6M14 11v6"/>
                      </svg>
                      Supprimer
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );

  // ── Mobile : plein écran overlay ───────────────────────────────────────────
  if (isMobile) {
    return (
      <div style={{
        position:"fixed", inset:0, zIndex:300,
        background:"#f8fafc",
        display:"flex", flexDirection:"column",
        overflowY:"auto",
        WebkitOverflowScrolling:"touch",
        paddingTop:"max(env(safe-area-inset-top,0px),0px)",
        paddingBottom:"max(env(safe-area-inset-bottom,0px),16px)",
      }}>
        {/* Barre nav mobile */}
        <div style={{
          position:"sticky", top:0, zIndex:10,
          background:"#fff",
          borderBottom:"1px solid #e2e8f0",
          display:"flex", alignItems:"center", gap:10,
          padding:"12px 16px",
          boxShadow:"0 2px 8px rgba(0,0,0,0.06)",
        }}>
          <button onClick={onClose}
            style={{width:36,height:36,borderRadius:10,border:"1.5px solid #e2e8f0",
              background:"#fff",cursor:"pointer",display:"flex",alignItems:"center",
              justifyContent:"center",flexShrink:0,WebkitTapHighlightColor:"transparent"}}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#374151" strokeWidth="2.5" strokeLinecap="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
          </button>
          <div style={{flex:1}}>
            <div style={{fontSize:15,fontWeight:800,color:"#0f172a"}}>Stock produits</div>
            <div style={{fontSize:10,color:"#64748b"}}>
              {Object.keys(stock).length} produits
              {(() => { const b = Object.keys(stock).filter(p=>(stock[p]??0)<=getMeta(p).seuil).length; return b>0?<span style={{color:"#dc2626",fontWeight:700}}> · ⚠️ {b}</span>:null; })()}
            </div>
          </div>
        </div>
        {/* Corps scrollable */}
        <div style={{padding:"14px 16px"}}>
          {inner}
        </div>
      </div>
    );
  }

  // ── Desktop : modal classique ────────────────────────────────────────────────
  return (
    <Modal title="Stock produits" onClose={onClose} wide>
      {inner}
    </Modal>
  );
}

// ─── MODAL IMPORT HTML INTELLIGENT ───────────────────────────────────────────
// Parse un ou plusieurs rapports HTML BRIBLUE et détecte automatiquement :
//   • rapports manquants → à créer
//   • rapports existants avec données vides → à enrichir
//   • photos / signatures manquantes → à ajouter
// Affiche un récap détaillé avant import, avec sélection par item.
function ModalImportHTML({ clients, passages, onImport, onClose }) {
  const [status, setStatus]     = useState("idle"); // idle|analyzing|preview|importing|done
  const [items, setItems]       = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [result, setResult]     = useState(null);
  const [dragging, setDragging] = useState(false);
  const [ocrProgress, setOcrProgress] = useState("");
  const fileRef = useRef(null);

  useEffect(() => () => { terminateOcrWorker(); }, []);

  // ── Parser un rapport HTML BRIBLUE ──────────────────────────────────────
  const parseHTML = (html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");

    // Header : client, date, technicien
    let nomClient = "", dateStr = "", tech = "";
    doc.querySelectorAll(".meta-item").forEach(el => {
      const txt = el.textContent.trim();
      const val = el.querySelector("strong")?.textContent?.trim() || "";
      if (/client/i.test(txt) && !/date/i.test(txt)) nomClient = val;
      else if (/date/i.test(txt))     dateStr = val;
      else if (/technicien/i.test(txt)) tech  = val;
    });
    // Fallback texte brut
    if (!nomClient) {
      const raw = doc.body?.textContent || "";
      const m = raw.match(/Client\s+([A-ZÁÀÂÄÉÈÊËÏÎÔÙÛÜÇ][^\n\r\t]{1,40})/);
      if (m) nomClient = m[1].trim();
    }

    // Date FR "16 juin 2025" → "2025-06-16"
    const MOIS = {janvier:"01",février:"02",mars:"03",avril:"04",mai:"05",juin:"06",
      juillet:"07",août:"08",septembre:"09",octobre:"10",novembre:"11",décembre:"12"};
    const parseDateFR = (s) => {
      if (!s) return "";
      const m1 = s.match(/(\d{1,2})\s+(\w+)\s+(\d{4})/);
      if (m1) { const mo = MOIS[m1[2].toLowerCase()]; if (mo) return `${m1[3]}-${mo}-${m1[1].padStart(2,"0")}`; }
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const m3 = s.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/); if (m3) return `${m3[3]}-${m3[2]}-${m3[1]}`;
      return "";
    };

    // Sections → champs par catégorie
    const secs = {};
    doc.querySelectorAll(".section").forEach(sec => {
      const t = (sec.querySelector(".section-title")?.textContent || "").toLowerCase();
      let key = "unknown";
      if (/analys|eau/.test(t))           key = "eau";
      else if (/bassin|intervention/.test(t)) key = "bassin";
      else if (/[eé]tat/.test(t))         key = "etat";
      else if (/correctif/.test(t))       key = "corr";
      else if (/cl[oô]ture/.test(t))      key = "cloture";
      else if (/produit|livr/.test(t))    key = "produits";
      else if (/signature/.test(t))       key = "signatures";
      if (!secs[key]) secs[key] = {};
      sec.querySelectorAll(".field").forEach(f => {
        const lbl = (f.querySelector(".field-label")?.textContent || "").trim().toLowerCase();
        const ve  = f.querySelector(".field-value");
        if (!lbl || !ve || ve.querySelector(".empty")) return;
        const badge = ve.querySelector(".badge");
        if (badge) { secs[key][lbl] = badge.classList.contains("ok") ? "OUI" : "NON"; return; }
        const stars = ve.querySelector(".stars");
        if (stars) { secs[key][lbl] = String((stars.textContent.match(/★/g)||[]).length); return; }
        const val = ve.textContent.trim();
        if (val && val !== "—") secs[key][lbl] = val;
      });
    });

    const eau  = secs.eau     || {};
    const bas  = secs.bassin  || {};
    const eta  = secs.etat    || {};
    const cor  = secs.corr    || {};
    const cl   = secs.cloture || {};
    const prod = secs.produits|| {};
    const clean = v => v ? v.replace(/\s*(ppm|m³|%)/gi,"").trim() : "";
    const list  = v => v ? v.split(/[,;]/).map(s=>s.trim()).filter(Boolean) : [];
    const bool  = v => v==="OUI" ? true : v==="NON" ? false : null;

    // Photos : distinguer arrivée / départ via label si possible
    let photoArrivee = "", photoDepart = "", photosRest = [];
    doc.querySelectorAll(".photo").forEach(img => {
      const src = img.getAttribute("src");
      if (!src || !/^(data:|https?)/.test(src)) return;
      // Chercher le label du parent immédiat ou frère précédent
      const lbl = (img.previousElementSibling?.textContent || "").toLowerCase() +
                  (img.closest("div")?.querySelector(".photo-label")?.textContent || "").toLowerCase();
      if (/d[eé]part/.test(lbl))       { if (!photoDepart) photoDepart = src; }
      else if (/arriv/.test(lbl))      { if (!photoArrivee) photoArrivee = src; }
      else                             { photosRest.push(src); }
    });
    // Fallback : ordre d'apparition
    const allPhotoSrcs = Array.from(doc.querySelectorAll(".photo"))
      .map(i=>i.getAttribute("src")).filter(s=>s&&/^(data:|https?)/.test(s));
    if (!photoArrivee && allPhotoSrcs.length > 0) {
      photoArrivee = allPhotoSrcs[0];
      photosRest = allPhotoSrcs.slice(1);
      if (!photoDepart && photosRest.length > 0) {
        photoDepart = photosRest[photosRest.length-1];
        photosRest = photosRest.slice(0,-1);
      }
    }
    const sigSrcs = Array.from(doc.querySelectorAll(".sig-img"))
      .map(i=>i.getAttribute("src")).filter(s=>s&&/^(data:|https?)/.test(s));

    // Produits livrés
    const produitsStr = prod["produits livrés"] || prod["produits"] || "";
    const produitsLivres = list(produitsStr);

    return {
      clientNom: nomClient,  date: parseDateFR(dateStr),  tech,
      type:         bas["type"] || "",
      ph:           clean(eau["ph"]),         chloreLibre:  clean(eau["chlore libre"]),
      alcalinite:   clean(eau["alcalinité"]), stabilisant:  clean(eau["stabilisant"]),
      tChlore:      clean(eau["taux chlore"]),tPH:          clean(eau["taux ph"]),
      tSel:         clean(eau["taux sel"]),   tPhosphate:   clean(eau["taux phosphate"]),
      qualiteEau:   eta["qualité eau"] || "",
      etatFond:     list(eta["fond"]),        etatParois:   list(eta["parois"]),
      etatLocal:    list(eta["local technique"]),
      etatBacTampon:list(eta["bac tampon"]),  etatVoletBac: list(eta["volet / bac"]),
      corrChlore:   cor["chlore"] || "",      corrPH:       cor["ph"] || "",
      corrSel:      cor["sel"] || "",         corrAlgicide: cor["algicide"] || "",
      corrPeroxyde: cor["peroxyde"] || "",    corrChloreChoc:cor["chlore choc"] || "",
      corrPhosphate:cor["phosphate"] || "",   corrAlcafix:  cor["tac +"] || "",
      corrAutre:    cor["autre"] || "",
      devis:            bool(cl["devis à faire"]),
      priseEchantillon: bool(cl["prise d'échantillon"]),
      presenceClient:   bool(cl["présence client"]),
      ressenti: cl["ressenti"] ? (parseInt(cl["ressenti"])||0) : 0,
      commentaires: cl["commentaires"] || "",
      livraisonProduits: produitsLivres.length > 0 ? true : null,
      produitsLivres,
      photoArrivee,  photos: photosRest,  photoDepart,  photosDepart: [],
      signatureTech:   sigSrcs[0] || "",
      signatureClient: sigSrcs[1] || "",
    };
  };

  // ── Analyse un lot de fichiers ───────────────────────────────────────────
  const DATA_LABELS = [
    ["ph","pH"],["chloreLibre","Chlore libre"],["alcalinite","Alcalinité"],
    ["stabilisant","Stabilisant"],["tChlore","Taux chlore"],["tPH","Taux pH"],
    ["tSel","Taux sel"],["tPhosphate","Taux phosphate"],
    ["qualiteEau","Qualité eau"],["corrChlore","Corr. chlore"],
    ["corrPH","Corr. pH"],["corrSel","Corr. sel"],["corrAlgicide","Algicide"],
    ["corrPeroxyde","Peroxyde"],["corrChloreChoc","Chlore choc"],
    ["corrPhosphate","Corr. phosphate"],["corrAlcafix","TAC+"],
    ["corrAutre","Autre correctif"],["commentaires","Commentaires"],["type","Type"],
  ];

  const matchClient = (nom) => {
    if (!nom) return null;
    const needle = nom.toLowerCase().trim();
    const slug = s => s.replace(/[^a-z]/g,"");
    return clients.find(c => {
      const n = (c.nom||"").toLowerCase().trim();
      return n === needle || n.includes(needle) || needle.includes(n) ||
        (slug(n).length >= 4 && slug(n).slice(0,6) === slug(needle).slice(0,6));
    });
  };

  // Classe un objet "parsed" (issu du HTML ou de l'OCR PDF) en new/enrich/uptodate/no_client
  const classifyParsed = (parsed, fileName, ocr = false) => {
    if (!parsed.date || !parsed.clientNom) {
      return { status:"error", fileName, reason:"Nom client ou date non détecté", ocr, parsed };
    }
    const client = matchClient(parsed.clientNom);
    if (!client) {
      return { status:"no_client", fileName, clientNom:parsed.clientNom, date:parsed.date, ocr, parsed };
    }
    const existing = passages.find(p => p.clientId===client.id && p.date===parsed.date);
    const photoCount = [parsed.photoArrivee,...(parsed.photos||[]),parsed.photoDepart].filter(Boolean).length;

    if (!existing) {
      return { status:"new", fileName, client, parsed, photoCount, ocr };
    }
    const missingData = DATA_LABELS.filter(([f]) => {
      const nv = parsed[f]; const ev = existing[f];
      if (!nv || nv==="" || (Array.isArray(nv)&&!nv.length)) return false;
      return !ev || ev==="" || (Array.isArray(ev)&&!ev.length);
    }).map(([,l]) => l);

    const hasPhotoHTML = !!(parsed.photoArrivee||(parsed.photos||[]).length||parsed.photoDepart);
    const hasPhotoApp  = !!(existing.photoArrivee||(existing.photos||[]).length||existing.photoDepart);
    const missingPhotos = hasPhotoHTML && !hasPhotoApp;
    const hasSigHTML = !!parsed.signatureTech;
    const hasSigApp  = !!existing.signatureTech;
    const missingSig = hasSigHTML && !hasSigApp;

    if (!missingData.length && !missingPhotos && !missingSig) {
      return { status:"uptodate", fileName, client, date:parsed.date, ocr };
    }
    return { status:"enrich", fileName, client, date:parsed.date,
      existing, parsed, missingData, missingPhotos, missingSig, photoCount, ocr };
  };

  const analyseFiles = async (files) => {
    setStatus("analyzing");
    setOcrProgress("");
    const analyzed = [];
    for (const file of Array.from(files)) {
      const isPDF = /\.pdf$/i.test(file.name);
      try {
        if (isPDF) {
          setOcrProgress(`${file.name} — préparation…`);
          const text = await ocrPdfFile(file, (msg) => setOcrProgress(`${file.name} — ${msg}`));
          const parsed = parseOCRText(text, file.name);
          analyzed.push(classifyParsed(parsed, file.name, true));
        } else {
          const html = await file.text();
          const parsed = parseHTML(html);
          analyzed.push(classifyParsed(parsed, file.name, false));
        }
      } catch(e) {
        analyzed.push({ status:"error", fileName:file.name, reason:String(e) });
      }
    }
    setOcrProgress("");
    setItems(analyzed);
    setSelected(new Set(
      analyzed.map((it,i) => ["new","enrich"].includes(it.status) ? i : null).filter(n=>n!==null)
    ));
    setStatus("preview");
  };

  // ── Import des items sélectionnés ────────────────────────────────────────
  const doImport = () => {
    setStatus("importing");
    const uid = () => Math.random().toString(36).slice(2)+Date.now().toString(36);
    const ALL_FIELDS = ["ph","chloreLibre","alcalinite","stabilisant","tChlore","tPH","tSel","tPhosphate",
      "qualiteEau","etatFond","etatParois","etatLocal","etatBacTampon","etatVoletBac",
      "corrChlore","corrPH","corrSel","corrAlgicide","corrPeroxyde","corrChloreChoc",
      "corrPhosphate","corrAlcafix","corrAutre","devis","priseEchantillon","presenceClient",
      "ressenti","commentaires","type","livraisonProduits","produitsLivres"];
    const updated = [...passages];
    let added=0, enriched=0, photosAdded=0;
    for (const i of [...selected]) {
      const it = items[i];
      if (it.status === "new") {
        updated.push({ id:uid(), ok:true, rapportStatut:"cree",
          photos:[], photosDepart:[], ...it.parsed, clientId:it.client.id, importedFromHTML:true });
        added++;
        if (it.photoCount>0) photosAdded += it.photoCount;
      } else if (it.status === "enrich") {
        const idx = updated.findIndex(p => p.id === it.existing.id);
        if (idx<0) continue;
        const ex = updated[idx];
        const patch = {};
        for (const f of ALL_FIELDS) {
          const nv=it.parsed[f]; const ev=ex[f];
          if (!nv||nv===""|| (Array.isArray(nv)&&!nv.length)) continue;
          if (!ev||ev===""|| (Array.isArray(ev)&&!ev.length)) patch[f]=nv;
        }
        if (it.missingPhotos) {
          if (it.parsed.photoArrivee) patch.photoArrivee=it.parsed.photoArrivee;
          if ((it.parsed.photos||[]).length) patch.photos=it.parsed.photos;
          if (it.parsed.photoDepart) patch.photoDepart=it.parsed.photoDepart;
          photosAdded+=it.photoCount;
        }
        if (it.missingSig) {
          if (it.parsed.signatureTech)   patch.signatureTech=it.parsed.signatureTech;
          if (it.parsed.signatureClient) patch.signatureClient=it.parsed.signatureClient;
        }
        updated[idx]={...ex,...patch};
        enriched++;
      }
    }
    onImport(updated);
    setResult({ added, enriched, photosAdded });
    setStatus("done");
  };

  const handleFiles = (files) => {
    const f = Array.from(files||[]).filter(x => /\.(html?|pdf)$/i.test(x.name));
    if (f.length) analyseFiles(f);
  };
  const toggleSel = (i) => setSelected(prev => {
    const s=new Set(prev); s.has(i)?s.delete(i):s.add(i); return s;
  });
  // Corrige un champ OCR (basse confiance) avant import — appelé depuis les inputs de la preview
  const updateOcrField = (i, field, value) => setItems(prev =>
    prev.map((it, idx) => idx === i ? { ...it, parsed: { ...it.parsed, [field]: value } } : it)
  );
  // Assigne manuellement un client à un item OCR non reconnu ("no_client")
  const assignClientToOcrItem = (i, clientId) => {
    const client = clients.find(c => c.id === clientId);
    if (!client) return;
    setItems(prev => {
      const it = prev[i];
      const reclassified = classifyParsed({ ...it.parsed, clientNom: client.nom }, it.fileName, true);
      const next = [...prev];
      next[i] = reclassified;
      return next;
    });
    setSelected(prev => new Set(prev).add(i));
  };
  const actionable = items.map((_,i)=>i).filter(i=>["new","enrich"].includes(items[i]?.status));
  const allSel = actionable.length>0 && actionable.every(i=>selected.has(i));
  const selCount = [...selected].filter(i=>["new","enrich"].includes(items[i]?.status)).length;
  const chip = (bg,col,txt) => (
    <span style={{fontSize:10,fontWeight:800,color:col,background:bg,borderRadius:20,padding:"2px 8px"}}>{txt}</span>
  );
  const tag = (label,bg="#dbeafe",col="#1e40af") => (
    <span style={{fontSize:10,fontWeight:700,color:col,background:bg,borderRadius:4,
      padding:"1px 6px",display:"inline-block",marginRight:3,marginBottom:2}}>{label}</span>
  );

  return (
    <Modal title="📥 Import intelligent — Rapports HTML & PDF" onClose={onClose} wide>

      {/* IDLE : zone de drop */}
      {status==="idle" && (
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          <div
            onDragOver={e=>{e.preventDefault();setDragging(true);}}
            onDragLeave={()=>setDragging(false)}
            onDrop={e=>{e.preventDefault();setDragging(false);handleFiles(e.dataTransfer.files);}}
            onClick={()=>fileRef.current?.click()}
            style={{padding:36,borderRadius:14,border:`2px dashed ${dragging?"#0369a1":"#cbd5e1"}`,
              background:dragging?"#f0f9ff":"#f8fafc",textAlign:"center",cursor:"pointer",transition:"all .2s"}}
          >
            <div style={{fontSize:44,marginBottom:12}}>📄</div>
            <div style={{fontWeight:800,fontSize:16,color:"#0f172a",marginBottom:4}}>Glisse tes rapports ici</div>
            <div style={{fontSize:13,color:"#64748b",marginBottom:18}}>
              ou clique pour sélectionner — <strong>.html ou .pdf</strong>, plusieurs à la fois
            </div>
            <div style={{display:"inline-flex",alignItems:"center",gap:7,padding:"10px 22px",
              borderRadius:10,background:"linear-gradient(135deg,#0369a1,#0891b2)",color:"#fff",fontWeight:700,fontSize:14}}>
              📂 Choisir les fichiers
            </div>
          </div>
          <input ref={fileRef} type="file" accept=".html,.htm,.pdf" multiple style={{display:"none"}}
            onChange={e=>handleFiles(e.target.files)}/>
          <div style={{textAlign:"center",fontSize:12,color:"#94a3b8",lineHeight:1.7}}>
            Détection automatique : rapports manquants • données vides • photos non importées<br/>
            Les <strong>PDF scannés</strong> sont lus par OCR — vérifiez toujours les valeurs avant de valider.
          </div>
        </div>
      )}

      {/* ANALYZING */}
      {status==="analyzing" && (
        <div style={{textAlign:"center",padding:52,display:"flex",flexDirection:"column",alignItems:"center",gap:16}}>
          <div style={{fontSize:44}}>{ocrProgress ? "👁️" : "🔍"}</div>
          <div style={{fontWeight:800,fontSize:16,color:"#0f172a"}}>
            {ocrProgress ? "Lecture OCR en cours…" : "Analyse en cours…"}
          </div>
          <div style={{fontSize:13,color:"#64748b"}}>
            {ocrProgress || "Lecture des sections, mesures, photos…"}
          </div>
          {ocrProgress && (
            <div style={{fontSize:11,color:"#94a3b8",maxWidth:280}}>
              Premier import : téléchargement du moteur OCR (peut prendre 20–30 s)
            </div>
          )}
        </div>
      )}

      {/* PREVIEW */}
      {status==="preview" && (
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          {/* Barre résumé */}
          <div style={{display:"flex",gap:7,flexWrap:"wrap",padding:"10px 14px",borderRadius:10,
            background:"#f8fafc",border:"1px solid #e2e8f0",alignItems:"center"}}>
            {items.filter(it=>it.status==="new").length>0 &&
              chip("#d1fae5","#065f46",`🆕 ${items.filter(it=>it.status==="new").length} nouveau${items.filter(it=>it.status==="new").length>1?"x":""}`)}
            {items.filter(it=>it.status==="enrich").length>0 &&
              chip("#dbeafe","#1e40af",`✏️ ${items.filter(it=>it.status==="enrich").length} à compléter`)}
            {items.filter(it=>it.status==="uptodate").length>0 &&
              chip("#f0fdf4","#166534",`✅ ${items.filter(it=>it.status==="uptodate").length} à jour`)}
            {items.filter(it=>["error","no_client"].includes(it.status)).length>0 &&
              chip("#fee2e2","#991b1b",`⚠️ ${items.filter(it=>["error","no_client"].includes(it.status)).length} erreur${items.filter(it=>["error","no_client"].includes(it.status)).length>1?"s":""}`)}
            <div style={{flex:1}}/>
            {actionable.length>0 && (
              <button onClick={()=>setSelected(allSel ? new Set() : new Set(actionable))}
                style={{fontSize:11,fontWeight:700,color:"#0369a1",background:"none",border:"none",cursor:"pointer"}}>
                {allSel?"Tout désél.":"Tout sélect."}
              </button>
            )}
          </div>

          <div style={{maxHeight:430,overflowY:"auto",WebkitOverflowScrolling:"touch",
            display:"flex",flexDirection:"column",gap:6}}>

            {/* Rapports manquants */}
            {items.some(it=>it.status==="new") && (
              <div style={{border:"1px solid #a7f3d0",borderRadius:10,overflow:"hidden"}}>
                <div style={{background:"#d1fae5",padding:"8px 14px",display:"flex",alignItems:"center",gap:8}}>
                  <span>🆕</span>
                  <span style={{fontWeight:800,fontSize:12,color:"#065f46"}}>Rapports manquants — à créer</span>
                </div>
                {items.map((it,i) => it.status!=="new" ? null : (
                  <div key={i}
                    style={{display:"flex",flexDirection:"column",gap:8,padding:"9px 14px",
                      background:selected.has(i)?"#f0fdf4":"#fff",borderBottom:"1px solid #f1f5f9",transition:"background .1s"}}>
                    <label style={{display:"flex",gap:10,alignItems:"flex-start",cursor:"pointer"}} onClick={()=>toggleSel(i)}>
                      <input type="checkbox" checked={selected.has(i)} readOnly
                        style={{accentColor:"#059669",width:15,height:15,flexShrink:0,marginTop:2}}/>
                      <div style={{flex:1}}>
                        <div style={{fontWeight:800,fontSize:13,color:"#0f172a",display:"flex",alignItems:"center",gap:6}}>
                          {it.client.nom}
                          {it.ocr && tag("👁️ OCR — à vérifier","#fef3c7","#92400e")}
                        </div>
                        <div style={{fontSize:11,color:"#64748b",marginTop:2}}>
                          {it.date?new Date(it.date).toLocaleDateString("fr",{day:"2-digit",month:"long",year:"numeric"}):"date ?"}
                          {it.parsed.type&&<> · <span style={{color:"#0369a1"}}>{it.parsed.type}</span></>}
                          {it.parsed.tech&&<> · {it.parsed.tech}</>}
                        </div>
                        {!it.ocr && (it.photoCount>0||it.parsed.signatureTech) && (
                          <div style={{marginTop:5}}>
                            {it.photoCount>0 && tag(`📸 ${it.photoCount} photo${it.photoCount>1?"s":""}`, "#fef3c7","#92400e")}
                            {it.parsed.signatureTech && tag("✍️ Signatures","#ede9fe","#6d28d9")}
                            {Object.entries({ph:it.parsed.ph,chloreLibre:it.parsed.chloreLibre}).filter(([,v])=>v).map(([k,v])=>(
                              <span key={k} style={{fontSize:10,color:"#64748b",marginRight:6}}>{k==="ph"?"pH":k==="chloreLibre"?"Cl":""}:{v}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </label>
                    {it.ocr && (
                      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,paddingLeft:25}} onClick={e=>e.stopPropagation()}>
                        {[["date","Date (AAAA-MM-JJ)"],["ph","pH"],["chloreLibre","Chlore libre"],["commentaires","Commentaires"]].map(([f,lbl])=>(
                          <div key={f} style={{gridColumn: f==="commentaires" ? "span 3" : "span 1"}}>
                            <div style={{fontSize:9,fontWeight:700,color:"#92400e",textTransform:"uppercase",marginBottom:2}}>{lbl}</div>
                            <input value={it.parsed[f]||""} onChange={e=>updateOcrField(i,f,e.target.value)}
                              style={{width:"100%",padding:"5px 8px",borderRadius:6,border:"1px solid #fde68a",
                                fontSize:12,fontFamily:"inherit",boxSizing:"border-box"}}/>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Rapports à enrichir */}
            {items.some(it=>it.status==="enrich") && (
              <div style={{border:"1px solid #bfdbfe",borderRadius:10,overflow:"hidden"}}>
                <div style={{background:"#dbeafe",padding:"8px 14px",display:"flex",alignItems:"center",gap:8}}>
                  <span>✏️</span>
                  <span style={{fontWeight:800,fontSize:12,color:"#1e40af"}}>Données ou photos manquantes — à compléter</span>
                </div>
                {items.map((it,i) => it.status!=="enrich" ? null : (
                  <label key={i} onClick={()=>toggleSel(i)}
                    style={{display:"flex",gap:10,alignItems:"flex-start",padding:"9px 14px",cursor:"pointer",
                      background:selected.has(i)?"#eff6ff":"#fff",borderBottom:"1px solid #f1f5f9",transition:"background .1s"}}>
                    <input type="checkbox" checked={selected.has(i)} readOnly
                      style={{accentColor:"#1d4ed8",width:15,height:15,flexShrink:0,marginTop:2}}/>
                    <div style={{flex:1}}>
                      <div style={{fontWeight:800,fontSize:13,color:"#0f172a",display:"flex",alignItems:"center",gap:6}}>
                        {it.client.nom}
                        {it.ocr && tag("👁️ OCR — à vérifier","#fef3c7","#92400e")}
                      </div>
                      <div style={{fontSize:11,color:"#64748b",marginTop:2}}>
                        {it.date?new Date(it.date).toLocaleDateString("fr",{day:"2-digit",month:"long",year:"numeric"}):""}
                      </div>
                      <div style={{marginTop:5,lineHeight:1.8}}>
                        {it.missingPhotos && tag(`📸 ${it.photoCount} photo${it.photoCount>1?"s":""}`, "#fef3c7","#92400e")}
                        {it.missingSig   && tag("✍️ Signatures","#ede9fe","#6d28d9")}
                        {it.missingData.slice(0,7).map(l => tag(l))}
                        {it.missingData.length>7 && tag(`+${it.missingData.length-7}…`,"#f1f5f9","#64748b")}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {/* Déjà à jour */}
            {items.some(it=>it.status==="uptodate") && (
              <div style={{padding:"10px 14px",borderRadius:10,background:"#f0fdf4",
                border:"1px solid #bbf7d0",fontSize:12,color:"#166534"}}>
                ✅ <strong>{items.filter(it=>it.status==="uptodate").length}</strong> rapport{items.filter(it=>it.status==="uptodate").length>1?"s":""} déjà complets — rien à faire
              </div>
            )}

            {/* Erreurs */}
            {items.map((it,i) => !["error","no_client"].includes(it.status) ? null : (
              <div key={i} style={{padding:"10px 14px",borderRadius:10,background:"#fef2f2",
                border:"1px solid #fecaca",fontSize:12,color:"#991b1b",display:"flex",flexDirection:"column",gap:6}}>
                <div>
                  ⚠️ <strong>{it.fileName}</strong> —{" "}
                  {it.status==="no_client"
                    ? <>Client "<strong>{it.clientNom || "?"}</strong>" introuvable dans l'app</>
                    : it.reason}
                  {it.ocr && <span style={{marginLeft:6}}>{tag("👁️ OCR","#fef3c7","#92400e")}</span>}
                </div>
                {it.ocr && (
                  <select onChange={e=>e.target.value && assignClientToOcrItem(i, e.target.value)} defaultValue=""
                    style={{padding:"6px 8px",borderRadius:6,border:"1px solid #fecaca",fontSize:12,fontFamily:"inherit",background:"#fff"}}>
                    <option value="">Assigner manuellement un client…</option>
                    {clients.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                  </select>
                )}
              </div>
            ))}
          </div>

          {/* Boutons */}
          <div style={{display:"flex",gap:10,paddingTop:10,borderTop:"1px solid #e2e8f0"}}>
            <button onClick={()=>setStatus("idle")}
              style={{flex:1,padding:"11px",borderRadius:8,background:"#f8fafc",
                border:"1px solid #e2e8f0",cursor:"pointer",fontWeight:700,fontSize:13,color:"#64748b",fontFamily:"inherit"}}>
              ← Retour
            </button>
            {actionable.length > 0 ? (
              <button onClick={doImport} disabled={selCount===0}
                style={{flex:2,padding:"11px",borderRadius:8,border:"none",fontFamily:"inherit",fontWeight:800,fontSize:14,color:"#fff",
                  background:selCount>0?"linear-gradient(135deg,#0369a1,#0891b2)":"#9ca3af",
                  cursor:selCount>0?"pointer":"default"}}>
                Importer {selCount} rapport{selCount>1?"s":""}
              </button>
            ) : (
              <button onClick={onClose}
                style={{flex:2,padding:"11px",borderRadius:8,background:"#f0fdf4",
                  border:"1px solid #bbf7d0",cursor:"pointer",fontWeight:700,fontSize:13,color:"#166534",fontFamily:"inherit"}}>
                Tout est à jour ✅
              </button>
            )}
          </div>
        </div>
      )}

      {/* IMPORTING */}
      {status==="importing" && (
        <div style={{textAlign:"center",padding:52,display:"flex",flexDirection:"column",alignItems:"center",gap:16}}>
          <div style={{fontSize:44}}>💾</div>
          <div style={{fontWeight:800,fontSize:16,color:"#0f172a"}}>Import en cours…</div>
        </div>
      )}

      {/* DONE */}
      {status==="done" && result && (
        <div style={{textAlign:"center",padding:44,display:"flex",flexDirection:"column",alignItems:"center",gap:14}}>
          <div style={{fontSize:56}}>✅</div>
          <div style={{fontWeight:900,fontSize:18,color:"#0f172a"}}>Import réussi !</div>
          <div style={{display:"flex",flexDirection:"column",gap:8,fontSize:14,color:"#475569",textAlign:"center"}}>
            {result.added>0     && <div>🆕 <strong>{result.added}</strong> rapport{result.added>1?"s":""} créé{result.added>1?"s":""}</div>}
            {result.enriched>0  && <div>✏️ <strong>{result.enriched}</strong> rapport{result.enriched>1?"s":""} complété{result.enriched>1?"s":""}</div>}
            {result.photosAdded>0 && <div>📸 <strong>{result.photosAdded}</strong> photo{result.photosAdded>1?"s":""} ajoutée{result.photosAdded>1?"s":""}</div>}
          </div>
          <button onClick={onClose}
            style={{marginTop:10,padding:"13px 30px",borderRadius:10,
              background:"linear-gradient(135deg,#0369a1,#0891b2)",border:"none",
              cursor:"pointer",fontWeight:800,fontSize:15,color:"#fff",fontFamily:"inherit"}}>
            Fermer
          </button>
        </div>
      )}
    </Modal>
  );
}

function ModalImportConnecteam({ clients, onImport, onClose }) {
  const [status, setStatus] = useState("idle");
  const [rows, setRows] = useState([]);
  const [errors, setErrors] = useState([]);
  const [selected, setSelected] = useState([]);

  const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

  const mapRow = (row, clientId) => {
    const date = row[4] ? new Date(row[4]).toISOString().split("T")[0] : new Date(row[2]).toISOString().split("T")[0];
    const photos = [row[8],row[9],row[10],row[11],row[12],row[13],row[14],row[15]].filter(v=>v&&v!=="Image"&&v!=="None");
    const photosDepart = [row[39],row[40],row[41],row[42],row[43],row[44],row[45],row[46]].filter(v=>v&&v!=="Image"&&v!=="None");
    const mapType = (t) => {
      if (!t) return "Entretien complet";
      const tl = String(t).toLowerCase();
      if (tl.includes("complet") || tl.includes("nettoyage")) return "Entretien complet";
      if (tl.includes("contrôle") || tl.includes("controle") || tl.includes("visite")) return "Contrôle de l'eau";
      if (tl.includes("sav") || tl.includes("dépann")) return "SAV";
      if (tl.includes("hivern")) return "Hivernage";
      if (tl.includes("remise")) return "Remise en service";
      return "Entretien complet";
    };
    const mapOuiNon = (v) => { if (!v) return null; const s=String(v).toLowerCase(); if(s==="oui"||s==="yes"||s==="true") return true; if(s==="non"||s==="no"||s==="false") return false; return null; };
    const fixNum = (v) => { if(v===null||v===undefined||v==="") return ""; const s=String(v).trim().replace(",","."); if(s.toLowerCase()==="haut") return "Haut"; const n=parseFloat(s); return isNaN(n)?s:String(n); };
    return {
      id: uid(), clientId, date, tech: row[7] || "Dorian", type: mapType(row[16]),
      tSel: fixNum(row[17]), tPhosphate: fixNum(row[18]), tStabilisant: fixNum(row[19]), tChlore: fixNum(row[20]), tPH: fixNum(row[21]),
      qualiteEau: row[22]||"", etatFond: row[23] ? [row[23]] : [], etatParois: row[24] ? [row[24]] : [],
      etatLocal: row[25] ? [row[25]] : [], etatBacTampon: row[26] ? [row[26]] : [], etatVoletBac: row[27] ? [row[27]] : [],
      corrChlore: row[28]||"", corrPhosphate: row[29]||"", corrPH: row[30]||"", corrSel: row[31]||"",
      corrAlgicide: row[32]||"", corrPeroxyde: row[33]||"", corrChloreChoc: row[34]||"", corrAutre: row[35]||"",
      devis: mapOuiNon(row[36]), priseEchantillon: mapOuiNon(row[37]), commentaires: row[38]||"",
      photoArrivee: photos[0]||"", photos: photos.slice(1), photoDepart: photosDepart[0]||"", photosDepart: photosDepart.slice(1),
      livraisonProduits: mapOuiNon(row[54]),
      produitsLivres: row[55] ? String(row[55]).split(",").map(s=>s.trim()).filter(Boolean) : [],
      livraisonAutre: row[56]||"", ressenti: Number(row[57])||0,
      signatureTech: row[58]&&row[58]!=="Image"?row[58]:"",
      chloreLibre:"", ph:"", alcalinite:"", stabilisant:"",
      stabilisantHaut: String(row[19]||"").toLowerCase()==="haut", presenceClient: null,
      ok: true, rapportStatut: "cree",
    };
  };

  const parseFile = (file) => {
    setStatus("parsing");
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const XLSX = window.XLSX;
        if (!XLSX) { setErrors(["SheetJS non chargé — rechargez la page"]); setStatus("idle"); return; }
        const wb = XLSX.read(e.target.result, {type:"array", cellDates:true});
        const ws = wb.Sheets[wb.SheetNames[0]];
        const data = XLSX.utils.sheet_to_json(ws, {header:1, defval:null});
        if (data.length < 2) { setErrors(["Fichier vide"]); setStatus("idle"); return; }
        const dataRows = data.slice(1).filter(r => r.some(v=>v));
        const parsed = dataRows.map((row, i) => {
          const nomConnecteam = String(row[6] || row[5] || "").trim().toLowerCase();
          const matched = clients.find(c => {
            const nc = c.nom.toLowerCase();
            return nc === nomConnecteam || nc.includes(nomConnecteam) || nomConnecteam.includes(nc) ||
              nc.replace(/[^a-z]/g,"").includes(nomConnecteam.replace(/[^a-z]/g,"").slice(0,6));
          });
          return { row, nomConnecteam: String(row[6]||row[5]||"").trim(), matched, idx: i };
        });
        setRows(parsed);
        setSelected(parsed.map((_,i)=>i));
        setStatus("preview");
      } catch(err) { setErrors([String(err)]); setStatus("idle"); }
    };
    reader.readAsArrayBuffer(file);
  };

  const doImport = () => {
    setStatus("importing");
    const newClients = []; const newPassages = []; const clientMap = {};
    selected.forEach(i => {
      const {row, nomConnecteam, matched} = rows[i];
      let clientId;
      if (matched) { clientId = matched.id; }
      else {
        if (clientMap[nomConnecteam]) { clientId = clientMap[nomConnecteam]; }
        else {
          const newC = { id: uid(), nom: String(row[6]||row[5]||"Inconnu").trim(), tel:"", email:"", adresse:"", bassin:"Liner", volume:0, formule:"VAC", prix:0, prixPassageE:0, prixPassageC:0, dateDebut: new Date().toISOString().split("T")[0], dateFin: `${new Date().getFullYear()+1}-03-31`, photoPiscine:"", notesTarifaires:"", moisParMois: Object.fromEntries([1,2,3,4,5,6,7,8,9,10,11,12].map(m=>[m,{entretien:0,controle:0}])) };
          newClients.push(newC); clientMap[nomConnecteam] = newC.id; clientId = newC.id;
        }
      }
      newPassages.push(mapRow(row, clientId));
    });
    onImport(newClients, newPassages);
    setStatus("done");
  };

  const unmatchedCount = rows.filter((_,i)=>selected.includes(i)&&!rows[i].matched).length;
  return (
    <Modal title="📥 Import Connecteam" onClose={onClose} wide>
      {status==="idle"&&(
        <div style={{display:"flex",flexDirection:"column",gap:16}}>
          <div style={{padding:"20px",borderRadius:12,border:"2px dashed "+DS.border,background:DS.light,textAlign:"center"}}>
            <div style={{fontSize:32,marginBottom:8}}>📊</div>
            <div style={{fontWeight:700,fontSize:15,color:DS.dark,marginBottom:4}}>Fichier Excel Connecteam</div>
            <div style={{fontSize:13,color:DS.mid,marginBottom:16}}>Glisse le fichier ou clique pour sélectionner</div>
            <label style={{display:"inline-flex",alignItems:"center",gap:8,padding:"10px 20px",borderRadius:10,background:DS.blue,color:"#fff",cursor:"pointer",fontSize:14,fontWeight:700}}>
              📂 Choisir le fichier .xlsx
              <input type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>e.target.files[0]&&parseFile(e.target.files[0])}/>
            </label>
          </div>
          {errors.map((e,i)=><div key={i} style={{padding:"10px 14px",background:DS.redSoft,borderRadius:8,color:DS.red,fontSize:13}}>{e}</div>)}
        </div>
      )}
      {status==="parsing"&&(<div style={{textAlign:"center",padding:40}}><div style={{fontSize:32,marginBottom:12}}>⏳</div><div style={{fontWeight:700,color:DS.dark}}>Lecture en cours…</div></div>)}
      {status==="preview"&&(
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 14px",borderRadius:10,background:DS.blueSoft,border:"1px solid "+DS.border}}>
            <span style={{fontWeight:700,fontSize:14,color:DS.blue}}>{rows.length} passages trouvés</span>
            <div style={{display:"flex",gap:8}}>
              <button onClick={()=>setSelected(rows.map((_,i)=>i))} style={{fontSize:12,fontWeight:700,color:DS.blue,background:"none",border:"none",cursor:"pointer"}}>Tout sélect.</button>
              <button onClick={()=>setSelected([])} style={{fontSize:12,fontWeight:700,color:DS.mid,background:"none",border:"none",cursor:"pointer"}}>Tout désél.</button>
            </div>
          </div>
          {unmatchedCount>0&&(<div style={{padding:"10px 14px",background:"#fef3c7",borderRadius:8,border:"1px solid #fcd34d",fontSize:13,color:"#92400e"}}>⚠️ <strong>{unmatchedCount} client(s) non trouvé(s)</strong> — seront créés automatiquement</div>)}
          <div style={{maxHeight:360,overflowY:"auto",WebkitOverflowScrolling:"touch",display:"flex",flexDirection:"column",gap:4}}>
            {rows.map((r,i)=>{
              const sel = selected.includes(i);
              return (
                <label key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",borderRadius:8,cursor:"pointer",background:sel?DS.white:DS.light,border:"1.5px solid "+(sel?DS.border:"transparent")}}>
                  <input type="checkbox" checked={sel} onChange={()=>setSelected(p=>p.includes(i)?p.filter(x=>x!==i):[...p,i])} style={{accentColor:DS.blue,width:14,height:14,flexShrink:0}}/>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{display:"flex",gap:8,alignItems:"center"}}>
                      <span style={{fontWeight:700,fontSize:13,color:DS.dark}}>{r.nomConnecteam||"—"}</span>
                      {r.matched ? <span style={{fontSize:10,fontWeight:700,color:DS.green,background:DS.greenSoft,padding:"1px 6px",borderRadius:4}}>✓ {r.matched.nom}</span>
                        : <span style={{fontSize:10,fontWeight:700,color:"#b45309",background:"#fef3c7",padding:"1px 6px",borderRadius:4}}>+ Nouveau client</span>}
                    </div>
                    <div style={{fontSize:11,color:DS.mid}}>{r.row[4]?new Date(r.row[4]).toLocaleDateString("fr"):"—"} · {r.row[16]||"Type ?"}</div>
                  </div>
                </label>
              );
            })}
          </div>
          <div style={{display:"flex",gap:10,paddingTop:8,borderTop:"1px solid "+DS.border}}>
            <button onClick={()=>setStatus("idle")} style={{flex:1,padding:"11px",borderRadius:DS.radiusSm,background:DS.light,border:"1px solid "+DS.border,cursor:"pointer",fontWeight:700,fontSize:13,color:DS.mid,fontFamily:"inherit"}}>← Retour</button>
            <button onClick={doImport} disabled={selected.length===0} style={{flex:2,padding:"11px",borderRadius:DS.radiusSm,background:selected.length>0?DS.blue:"#9ca3af",border:"none",cursor:selected.length>0?"pointer":"default",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit"}}>Importer {selected.length} passage{selected.length!==1?"s":""}</button>
          </div>
        </div>
      )}
      {status==="importing"&&(<div style={{textAlign:"center",padding:40}}><div style={{fontSize:32,marginBottom:12}}>💾</div><div style={{fontWeight:700,color:DS.dark}}>Import en cours…</div></div>)}
      {status==="done"&&(
        <div style={{textAlign:"center",padding:32,display:"flex",flexDirection:"column",alignItems:"center",gap:12}}>
          <div style={{fontSize:48}}>✅</div>
          <div style={{fontWeight:800,fontSize:16,color:DS.green}}>Import terminé !</div>
          <div style={{fontSize:13,color:DS.mid}}>{selected.length} passages importés</div>
          <button onClick={onClose} style={{marginTop:8,padding:"11px 24px",borderRadius:DS.radiusSm,background:DS.blue,border:"none",cursor:"pointer",fontWeight:700,fontSize:14,color:"#fff",fontFamily:"inherit"}}>Fermer</button>
        </div>
      )}
    </Modal>
  );
}

export default function App() {
  const [carnetCode] = useState(()=>{ try { const p = new URLSearchParams(window.location.search); return p.get("carnet")||""; } catch { return ""; } });
  const [loggedIn, setLoggedIn] = useState(false);
  const [session, setSession] = useState(() => {
    try {
      const raw = sessionStorage.getItem("bb_session");
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  const isSecretaire = session?.role === "secretaire";
  const { online } = useOnlineStatus();
  const [page, setPage] = useState("dashboard");
  const [modeExpert, setModeExpert] = useState(() => readLS("expert_mode", false));

  const toggleExpert = (val) => {
    setModeExpert(val);
    try { localStorage.setItem("briblue_expert_mode", JSON.stringify(val)); } catch { /* noop */ }
  };
  const [clients, setClients] = useState([]);
  const [passages, setPassages] = useState([]);
  const [livraisons, setLivraisons] = useState([]);
  const [rdvs, setRdvs] = useState([]);
  const [stock, setStock] = useState({});
  const [stockMeta, setStockMeta] = useState({});
  const [showStock, setShowStock] = useState(false);
  const [showImport, setShowImport]     = useState(false);
  const [showImportHTML, setShowImportHTML] = useState(false);
  const [showPlanRapport, setShowPlanRapport] = useState(false);
  const [bootStuck, setBootStuck] = useState(false);
  const [secTab, setSecTab] = useState("planning"); // onglet actif de la vue secrétaire
  const [events, setEvents] = useState(() => loadEvents());
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [eventsSeenAt, setEventsSeenAt] = useState(() => readLS("events_seen_at", ""));
  const recordEvent = useCallback((type, label, ref) => { pushEvent(type, label, ref); setEvents(loadEvents()); }, []);
  const deleteEvent = useCallback((id) => { removeEvent(id); setEvents(loadEvents()); }, []);
  const [contrats, setContrats] = useState({});
  const [versements, setVersements] = useState({});
  const [retardsCarnet, setRetardsCarnet] = useState({});
  const [notes, setNotes] = useState([]);
  const [facturation, setFacturation] = useState({ titulaire: "", iban: "", bic: "" });
  const [factures, setFactures] = useState({});
  const [factureCounter, setFactureCounter] = useState({});
  const [devis, setDevis] = useState({});
  const [devisCounter, setDevisCounter] = useState({});
  const [ready, setReady] = useState(false);
  const [ficheClient, setFicheClient] = useState(null);
  const [ficheClientTab, setFicheClientTab] = useState(null);
  const openFicheClient = useCallback((c, tab=null) => { setFicheClient(c); setFicheClientTab(tab); }, []);
  const [showFormClient, setShowFormClient] = useState(false);
  const [editClient, setEditClient] = useState(null);
  const [showFormPassage, setShowFormPassage] = useState(false);
  const [defaultClientId, setDefaultClientId] = useState("");
  const [editPassage, setEditPassage] = useState(null);
  const [showFormLivraison, setShowFormLivraison] = useState(false);
  const [defaultLivraisonClientId, setDefaultLivraisonClientId] = useState("");
  const [editLivraison, setEditLivraison] = useState(null);
  const openEditLivraison = useCallback((l) => { setEditLivraison(l); setShowFormLivraison(true); }, []);
  const [showFormRdv, setShowFormRdv] = useState(false);
  const [editRdv, setEditRdv] = useState(null);
  const [showModalAlertes, setShowModalAlertes] = useState(false);
  const [dismissedAlertes, setDismissedAlertes] = useState(()=>{ try{ return JSON.parse(localStorage.getItem("briblue_dismissed_alertes")||"[]"); }catch{return [];} });
  const dismissAlerte = (clientId) => { setDismissedAlertes(prev=>{ const next=[...new Set([...prev,clientId])]; try{ localStorage.setItem("briblue_dismissed_alertes", JSON.stringify(next)); }catch{ /* noop */ } return next; }); };
  const prevTaskCount = useRef(0);
  const clientsRef = useRef(clients); // ref toujours à jour pour les callbacks onSnapshot
  useEffect(() => { clientsRef.current = clients; }, [clients]);
  const sessionRef  = useRef(null);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const passagesRef = useRef([]);
  useEffect(() => { passagesRef.current = passages; }, [passages]);
  const rdvsRef     = useRef([]);
  useEffect(() => { rdvsRef.current = rdvs; }, [rdvs]);
  const livraisonsRef = useRef([]);
  useEffect(() => { livraisonsRef.current = livraisons; }, [livraisons]);
  const stockMetaRef = useRef({}); // ref toujours à jour, utilisée pour filtrer les défauts masqués dans le callback stock
  useEffect(() => { stockMetaRef.current = stockMeta; }, [stockMeta]);
  const stockRef = useRef({}); // ref toujours à jour, utilisée pour la vérification de collision dans renameProduitStock
  useEffect(() => { stockRef.current = stock; }, [stock]);
  const isMobile = useIsMobile();

  // ── Auto-nettoyage des produits "par défaut" masqués ─────────────────────────
  // applyLocalData() et le callback realtime "stock" filtrent déjà la réinjection
  // en se basant sur stockMeta, mais stock/stockMeta arrivent par deux documents
  // Firestore indépendants (courses possibles selon l'ordre des snapshots). Cet
  // effet est le filet de sécurité définitif : dès que les deux états sont en
  // mémoire, il retire tout produit par défaut marqué hidden qui aurait quand
  // même été réinjecté fantôme, quelle que soit la source de la course.
  useEffect(() => {
    const ghosts = PRODUITS_DEFAUT.filter(nom => stockMeta[nom]?.hidden && stock[nom] !== undefined);
    if (ghosts.length === 0) return;
    setStock(prev => {
      const next = { ...prev };
      let changed = false;
      for (const nom of ghosts) { if (nom in next) { delete next[nom]; changed = true; } }
      return changed ? next : prev;
    });
  }, [stock, stockMeta]);

  useEffect(()=>{
    setupPWA();
    try {
      if(sessionStorage.getItem("bb_auth")==="1") setLoggedIn(true);
      // Fallback : ancienne session sans role → considérer technicien
      if (sessionStorage.getItem("bb_auth")==="1" && !sessionStorage.getItem("bb_session")) {
        const legacy = { email:"briblue83@hotmail.com", role:"technicien", prenom:"Dorian" };
        sessionStorage.setItem("bb_session", JSON.stringify(legacy));
        setSession(legacy);
      }
    } catch { /* noop */ }
    // S'assurer d'avoir un utilisateur Firebase pour les uploads Storage
    if (!auth.currentUser) signInAnonymously(auth).catch(()=>{});
  },[]);

  useEffect(()=>{
    const onVis = () => { if (document.visibilityState === 'hidden') { try { flushPendingNow(); } catch { /* noop */ } } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', ()=>{ try { flushPendingNow(); } catch { /* noop */ }});
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const applyLocalData = useCallback(() => {
    const clientsData   = readLS("bb_clients_v2",   CLIENTS_INIT);
    const passagesData  = readLS("bb_passages_v2",  PASSAGES_INIT);
    const livraisonsData = readLS("bb_livraisons_v1", []);
    const rdvsData      = readLS("bb_rdvs_v1",      []);
    const stockData     = readLS("bb_stock_v1",     {});
    const stockMetaData = readLS("bb_stock_meta_v1", {});
    const contratsData  = readLS("bb_contrats_v1",  {});
    const versementsData = readLS("bb_versements_v1", {});
    const retardsCarnetData = readLS("bb_retards_carnet_v1", {});
    const notesData     = readLS("bb_notes_v1",     []);
    const facturationData = readLS("bb_facturation_v1", { titulaire: "", iban: "", bic: "" });
    const facturesData  = readLS("bb_factures_v1",  {});
    const factureCounterData = readLS("bb_facture_counter_v1", {});
    const devisData = readLS("bb_devis_v1", {});
    const devisCounterData = readLS("bb_devis_counter_v1", {});
    // Un produit "par défaut" supprimé ou renommé par l'admin est marqué
    // stockMeta[nom].hidden=true — on ne le réinjecte plus jamais ensuite,
    // sinon il réapparaîtrait fantôme à chaque chargement.
    const sWithDefaults = {...Object.fromEntries(PRODUITS_DEFAUT.filter(nom=>!stockMetaData[nom]?.hidden).map(nom=>[nom,0])), ...stockData};
    const cMigrated = clientsData.map(cl => ({...cl, moisParMois: migrateMois(cl.moisParMois||cl.saisons), photoPiscine: cl.photoPiscine||"", prixPassageE: cl.prixPassageE||0, prixPassageC: cl.prixPassageC||0}));
    setClients(cMigrated); setPassages(passagesData); setLivraisons(livraisonsData);
    setRdvs(rdvsData); setStock(sWithDefaults); setStockMeta(stockMetaData); setContrats(contratsData); setVersements(versementsData); setRetardsCarnet(retardsCarnetData);
    setNotes(notesData);
    setFacturation(facturationData);
    setFactures(facturesData); setFactureCounter(factureCounterData);
    setDevis(devisData); setDevisCounter(devisCounterData);
  }, []);

  // ─── SAVE CALLBACKS (déclarés avant runPhotoMigration qui en dépend) ────────────
  const saveClients   = useCallback((data) => save("bb_clients_v2",    data), []);
  const savePassages  = useCallback((data) => save("bb_passages_v2",   data), []);
  const saveLivraisonsList = useCallback((data) => save("bb_livraisons_v1", data), []);
  const saveRdvsList  = useCallback((data) => save("bb_rdvs_v1",       data), []);
  const saveStock     = useCallback((data) => save("bb_stock_v1",      data), []);
  const saveStockMeta = useCallback((data) => save("bb_stock_meta_v1", data), []);
  const saveContrats  = useCallback((data) => save("bb_contrats_v1",   data), []);
  const saveVersements = useCallback((data) => save("bb_versements_v1", data), []);
  const saveRetardsCarnet = useCallback((data) => save("bb_retards_carnet_v1", data), []);
  const saveFactures = useCallback((data) => save("bb_factures_v1", data), []);
  const saveFactureCounter = useCallback((data) => save("bb_facture_counter_v1", data), []);
  const saveDevis = useCallback((data) => save("bb_devis_v1", data), []);
  const saveDevisCounter = useCallback((data) => save("bb_devis_counter_v1", data), []);
  const saveNotes     = useCallback((data) => save("bb_notes_v1",      data), []);
  const saveFacturation = useCallback((data) => save("bb_facturation_v1", data), []);
  const updateFacturation = useCallback((patch) => {
    setFacturation(prev => {
      const next = { ...prev, ...patch };
      saveFacturation(next);
      return next;
    });
  }, [saveFacturation]);

  // ─── MIGRATION PHOTOS passages + clients ─────────────────────────────────────
  // Pousse les clés idb: locales vers Firebase Storage → URL https:// multi-appareils
  const runPhotoMigration = useCallback(async () => {
    if (!navigator.onLine) return;

    // 0. Retry des uploads en attente (clés IDB qui avaient échoué lors de sessions précédentes)
    const retried = await retryPendingUploads().catch(() => ({}));
    if (Object.keys(retried).length > 0) {
      // Remplacer les idb:key par les https:// dans les passages
      setPassages(prev => {
        let changed = false;
        const updated = prev.map(p => {
          let np = p;
          const SINGLE = ["photoArrivee","photoDepart"];
          const ARRAYS = ["photos","photosDepart"];
          for (const f of SINGLE) {
            if (np[f]?.startsWith("idb:") && retried[np[f].slice(4)]) {
              np = { ...np, [f]: retried[np[f].slice(4)] }; changed = true;
            }
          }
          for (const f of ARRAYS) {
            if (!Array.isArray(np[f])) continue;
            const arr = np[f].map(v => (v?.startsWith("idb:") && retried[v.slice(4)]) ? retried[v.slice(4)] : v);
            if (arr.some((v, i) => v !== np[f][i])) { np = { ...np, [f]: arr }; changed = true; }
          }
          return np;
        });
        if (changed) savePassages(updated);
        return changed ? updated : prev;
      });
    }

    // 1. Passages — migrer les clés idb: restantes vers Firebase Storage
    const current = readLS("bb_passages_v2", PASSAGES_INIT);
    if (current.some(p =>
      ["photoArrivee","photoDepart"].some(f => p[f]?.startsWith("idb:")) ||
      ["photos","photosDepart"].some(f => Array.isArray(p[f]) && p[f].some(v => v?.startsWith("idb:")))
    )) {
      const updated = await migrateAllPassagesPhotos(current);
      if (updated !== current) {
        setPassages(updated);
        await savePassages(updated);
      }
    }

    // 2. Photos piscine clients (idb: → Firebase Storage ou Firestore)
    // ⚠️  NE JAMAIS écraser la liste entière depuis readLS() : elle peut être
    //     périmée si un client vient d'être ajouté avec le debounce Firestore en cours.
    //     On utilise clientsRef.current (toujours à jour) et setClients(prev=>) pour
    //     ne modifier QUE les clients migrés sans toucher aux autres.
    const toMigrate = clientsRef.current.filter(cl =>
      cl.photoPiscine &&
      !cl.photoPiscine.startsWith("https://") &&
      !cl.photoPiscine.startsWith("fsp:")
    );
    for (const cl of toMigrate) {
      if (!navigator.onLine) break;
      const migrated = await migrateClientPhotoToStorage(cl).catch(() => null);
      if (migrated) {
        // Mise à jour atomique : ne modifie que CE client, préserve tous les autres
        setClients(prev => {
          const next = prev.map(x => x.id === migrated.id ? migrated : x);
          saveClients(next);
          return next;
        });
      }
    }
  }, [savePassages, saveClients]);

  useEffect(()=>{
    if(!loggedIn || _BB_BOOT_DONE) return;
    _BB_BOOT_DONE = true;

    // Affichage immédiat depuis localStorage (0 ms réseau)
    applyLocalData();
    setReady(true);

    // Réconciliation Firebase en arrière-plan, puis migration photos
    reconcileOnBoot().then(() => {
      applyLocalData();
      runPhotoMigration().catch(() => {});
    }).catch(() => {});
  },[loggedIn, applyLocalData, runPhotoMigration]);

  // Filet de sécurité : si l'écran "Chargement…" reste affiché anormalement
  // longtemps (bug non prévu, connexion très lente…), proposer de recharger
  // plutôt que de laisser l'app bloquée indéfiniment.
  useEffect(() => {
    if (!loggedIn || ready) { setBootStuck(false); return; }
    const t = setTimeout(() => setBootStuck(true), 6000);
    return () => clearTimeout(t);
  }, [loggedIn, ready]);

  // ─── FIX #5 : re-synchronisation complète au retour en ligne ────────────────
  // reconcileOnBoot est relancé pour récupérer les données Firebase manquantes
  // (ex: FOULON créé offline, contrat KATIA signé via l'API)
  useEffect(() => {
    if (!ready) return;
    const onOnline = async () => {
      // Invalider le cache Firestore pour forcer un nouveau fetch
      invalidateDocCache();
      // Re-reconcilier : met à jour localStorage + état React avec les données Firebase
      reconcileOnBoot().then(() => {
        applyLocalData();
      }).catch(() => {});
      // Migration photos en arrière-plan
      runPhotoMigration().catch(() => {});
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ready, runPhotoMigration, applyLocalData]);

  // ─── MIGRATION PHOTOS au démarrage (sans condition auth) ────────────────────
  // Les uploads passent par /api/upload-photo (Admin SDK) — pas besoin d'auth Firebase.
  useEffect(() => {
    if (!ready) return;
    if (navigator.onLine) runPhotoMigration().catch(() => {});
  }, [ready, runPhotoMigration]);

  // ─── TEMPS RÉEL : onSnapshot sur tous les documents Firestore ─────────────
  // Toute modification (ajout, modif, suppression) sur cet appareil OU un autre
  // met à jour le state React instantanément, sans rechargement.
  useEffect(() => {
    if (!ready) return;
    const unsub = subscribeToRealtime({
      clients: (data) => {
        if (!Array.isArray(data)) return;
        setClients(data.map(cl => ({
          ...cl,
          moisParMois: migrateMois(cl.moisParMois || cl.saisons),
          photoPiscine: cl.photoPiscine || "",
          prixPassageE: cl.prixPassageE || 0,
          prixPassageC: cl.prixPassageC || 0,
        })));
      },
      passages:   (data) => {
        if (!Array.isArray(data)) return;
        // Détecter les rapports fraîchement planifiés par la secrétaire pour Dorian
        // (nouvel ID, marqué createdByRole="secretaire", non déjà connu localement)
        if (sessionRef.current?.role === "technicien") {
          const existingIds = new Set((passagesRef.current || []).map(p => p.id));
          const nouveaux = data.filter(p => p.createdByRole === "secretaire" && p.id && !existingIds.has(p.id));
          for (const p of nouveaux) {
            const nomCli = clientsRef.current.find(c => c.id === p.clientId)?.nom || "client ?";
            const dateStr = p.date ? new Date(p.date).toLocaleDateString("fr", { day:"2-digit", month:"long" }) : "";
            const label = `${nomCli} — ${dateStr}${p.type ? ` (${p.type})` : ""}`;
            recordEvent("rapport_planifie_recu", `Angélique a ajouté un rapport · ${label}`, { kind:"passage", id:p.id });
            toastInfo(`🗓️ Angélique a planifié un rapport — ${label}`);
            sendLocalNotification(
              "🗓️ Nouveau rapport planifié",
              `Angélique a ajouté un rapport pour ${nomCli} le ${dateStr}.`,
              { tag:"briblue-plan-rapport-"+p.id, requireInteraction:false }
            );
          }
        }
        setPassages(data);
      },
      rdvs: (data) => {
        if (!Array.isArray(data)) return;
        if (sessionRef.current?.role === "technicien") {
          const existingIds = new Set((rdvsRef.current || []).map(r => r.id));
          const nouveaux = data.filter(r => r.createdByRole === "secretaire" && r.id && !existingIds.has(r.id));
          for (const r of nouveaux) {
            const nomCli = clientsRef.current.find(c => c.id === r.clientId)?.nom || "client ?";
            const dateStr = r.date ? new Date(r.date).toLocaleDateString("fr", { day:"2-digit", month:"long" }) : "";
            const label = `${nomCli} — ${dateStr}${r.heure ? " "+r.heure : ""}${r.type ? ` (${r.type})` : ""}`;
            recordEvent("rdv_planifie_recu", `Angélique a ajouté un RDV · ${label}`, { kind:"rdv", id:r.id });
            toastInfo(`📅 Angélique a planifié un RDV — ${label}`);
            sendLocalNotification(
              "📅 Nouveau RDV planifié",
              `Angélique a ajouté un RDV pour ${nomCli} le ${dateStr}${r.heure ? " à "+r.heure : ""}.`,
              { tag:"briblue-plan-rdv-"+r.id, requireInteraction:false }
            );
          }
        }
        setRdvs(data);
      },
      livraisons: (data) => { if (Array.isArray(data)) setLivraisons(data); },
      contrats: (data) => {
        if (!data || typeof data !== "object") return;
        setContrats(prev => {
          // Détecter les nouvelles signatures et notifier
          const keys = Object.keys(data);
          const newSig = keys
            .map(k => data[k])
            .find(ct =>
              (ct.statut === "signe_client" || ct.statut === "signe_complet") &&
              (!prev[keys.find(k => data[k] === ct)] ||
               prev[keys.find(k => data[k] === ct)]?.statut !== ct.statut)
            );
          if (newSig) {
            const cli = clientsRef.current.find(cl => cl.id === newSig.clientId);
            const nomCli = cli?.nom || newSig.clientId;
            const isComplet = newSig.statut === "signe_complet";
            recordEvent("signature", nomCli, { kind:"contrat", id:newSig.clientId });
            if (readLS("notif_enabled", true) && readLS("notif_evt_signature", true)) {
              playNotifSound();
              toastInfo(isComplet
                ? `✅ Contrat co-signé par ${nomCli} !`
                : `📝 ${nomCli} a signé son contrat — votre signature est requise.`
              );
              sendLocalNotification(
                isComplet ? "✅ Contrat co-signé !" : "📝 Signature requise",
                isComplet ? `${nomCli} a co-signé le contrat.` : `${nomCli} a signé — votre tour !`,
                { tag: "briblue-contrat-" + newSig.clientId, requireInteraction: !isComplet }
              );
            }
            // ── Envoi automatique du contrat PDF quand les deux parties ont signé ──
            if (isComplet && !newSig.pdfSentAt && cli?.email) {
              const ctKey = keys.find(k => data[k] === newSig);
              // Délai court pour laisser le state React se stabiliser
              setTimeout(async () => {
                const ok = await envoyerContratPDF(cli, newSig).catch(() => false);
                if (ok && ctKey) {
                  setContrats(prev => {
                    const next = { ...prev, [ctKey]: { ...prev[ctKey], pdfSentAt: new Date().toISOString() } };
                    saveContrats(next);
                    return next;
                  });
                }
              }, 2000);
            }
          }
          return data;
        });
      },
      stock:      (data) => {
        if (data && typeof data === "object") {
          const meta = stockMetaRef.current || {};
          setStock({ ...Object.fromEntries(PRODUITS_DEFAUT.filter(n=>!meta[n]?.hidden).map(n => [n, 0])), ...data });
        }
      },
      stockMeta: (data) => { if (data && typeof data === "object") setStockMeta(data); },
      meta: (data) => {
        if (Array.isArray(data.notes))                       setNotes(data.notes);
        if (data.versements && typeof data.versements === "object") setVersements(data.versements);
        if (data.retards    && typeof data.retards    === "object") setRetardsCarnet(data.retards);
        if (data.facturation && typeof data.facturation === "object") setFacturation(data.facturation);
      },
      factures: (data) => {
        if (data.data    && typeof data.data    === "object") setFactures(data.data);
        if (data.counter && typeof data.counter === "object") setFactureCounter(data.counter);
      },
      devis: (data) => {
        if (data.data    && typeof data.data    === "object") setDevis(data.data);
        if (data.counter && typeof data.counter === "object") setDevisCounter(data.counter);
      },
    });
    return unsub; // désabonnement au démontage
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Polling contrats supprimé — remplacé par onSnapshot dans subscribeToRealtime

  useEffect(()=>{
    if(!ready) return;
    const currentTasks = clients.reduce((a,c)=>{
      const prevE=getEntretienMois(c.moisParMois||c.saisons,MOIS_NOW);const prevC=getControleMois(c.moisParMois||c.saisons,MOIS_NOW);
      const effE=passages.filter(p=>p.clientId===c.id&&new Date(p.date).getMonth()+1===MOIS_NOW&&new Date(p.date).getFullYear()===YEAR_NOW&&isEntretienType(p.type)).length;
      const effC=passages.filter(p=>p.clientId===c.id&&new Date(p.date).getMonth()+1===MOIS_NOW&&new Date(p.date).getFullYear()===YEAR_NOW&&isControleType(p.type)).length;
      return a+Math.max(0,prevE-effE)+Math.max(0,prevC-effC);
    },0);
    if(prevTaskCount.current>0 && currentTasks>prevTaskCount.current) {
      playNotifSound();
      const diff = currentTasks - prevTaskCount.current;
      sendLocalNotification("🔧 Nouvelles tâches BRIBLUE", `${diff} nouveau${diff>1?"x":""} passage${diff>1?"s":""} à effectuer ce mois.`, { tag: "briblue-taches", silent: false });
    }
    prevTaskCount.current=currentTasks;
  },[clients,passages,ready]);

  // ── SCHEDULER NOTIFICATIONS ──────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return;

    // Lecture des préférences enrichies
    const lsj = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; } };
    const notifOn    = lsj("briblue_notif_enabled",     true);
    const morningOn  = lsj("briblue_notif_morning",     true);
    const rdvOn      = lsj("briblue_notif_rdv",         true);
    const vol        = lsj("briblue_notif_volume",      0.7);
    const morningH   = lsj("briblue_notif_morning_h",   "08:00");
    const morningSon = lsj("briblue_notif_son_morning", "chime");
    const morningRep = lsj("briblue_notif_rep_morning", 1);
    const rdvDelays  = lsj("briblue_notif_rdv_delays",  [15, 5]);
    const rdvSon     = lsj("briblue_notif_son_rdv",     "alert");
    const rdvRep     = lsj("briblue_notif_rep_rdv",     2);

    if (!notifOn) return;

    const timers = [];
    const now = new Date();
    const todayStr = [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");

    // ── Briefing matinal à l’heure configurée ──
    if (morningOn) {
      const lastBriefing = localStorage.getItem("briblue_last_briefing");
      const sendBriefing = () => {
        const rdvsAujourd = rdvs.filter(r => r.date === todayStr);
        const passagesAujourd = passages.filter(p => p.date === todayStr && !p.ok);
        const msgs = [];
        if (rdvsAujourd.length)     msgs.push(`${rdvsAujourd.length} RDV`);
        if (passagesAujourd.length) msgs.push(`${passagesAujourd.length} passage${passagesAujourd.length>1?"s":""} à effectuer`);
        const body = msgs.length ? msgs.join(" · ") : "Aucun événement prévu — bonne journée !";
        playSound(morningSon, morningRep, vol);
        sendLocalNotification("☀️ Bonjour Dorian ! — BRIBLUE", body, { tag:"briblue-morning", requireInteraction:false });
        localStorage.setItem("briblue_last_briefing", todayStr);
      };

      if (lastBriefing !== todayStr) {
        const [bh, bm] = morningH.split(":").map(Number);
        const brief = new Date(); brief.setHours(bh, bm || 0, 0, 0);
        const delay = brief - now;
        if (delay > 0) {
          timers.push(setTimeout(sendBriefing, delay));
        } else {
          sendBriefing(); // heure déjà passée, envoyer une seule fois
        }
      }
    }

    // ── Rappels RDV pour chaque délai configuré ──
    if (rdvOn && Array.isArray(rdvDelays) && rdvDelays.length > 0) {
      rdvs.filter(r => r.date === todayStr && r.heure).forEach(rdv => {
        const [h, m] = rdv.heure.split(":").map(Number);
        const rdvTime = new Date(); rdvTime.setHours(h, m, 0, 0);

        rdvDelays.forEach(minutesBefore => {
          const delay = new Date(rdvTime.getTime() - minutesBefore * 60 * 1000) - now;
          if (delay > 0 && delay < 12 * 3600 * 1000) {
            const client = clients.find(c => c.id === rdv.clientId);
            const label = minutesBefore >= 60 ? `${Math.round(minutesBefore/60)} h` : `${minutesBefore} min`;
            timers.push(setTimeout(() => {
              playSound(rdvSon, rdvRep, vol);
              sendLocalNotification(
                minutesBefore <= 5 ? `⚠️ RDV dans ${label} !` : `📅 RDV dans ${label}`,
                `${rdv.heure} · ${rdv.type}${client ? " — " + client.nom : ""}`,
                {
                  tag:`briblue-rdv-${rdv.id}-${minutesBefore}`,
                  requireInteraction: minutesBefore <= 5,
                  vibrate: minutesBefore <= 5 ? [200,100,200] : undefined,
                }
              );
            }, delay));
          }
        });
      });
    }

    return () => timers.forEach(clearTimeout);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, rdvs.map(r=>r.id+r.heure+r.date).join(",")]);

  const handleLogin = useCallback((account)=>{
    const acc = account || { email:"briblue83@hotmail.com", role:"technicien", prenom:"Dorian" };
    try{
      sessionStorage.setItem("bb_auth","1");
      sessionStorage.setItem("bb_session", JSON.stringify(acc));
    }catch{ /* noop */ }
    setSession(acc);
    // Connexion anonyme Firebase pour autoriser les uploads Firebase Storage
    if (!auth.currentUser) signInAnonymously(auth).catch(()=>{});
    setLoggedIn(true);
  },[]);
  const handleLogout = useCallback(()=>{
    try{sessionStorage.removeItem("bb_auth");sessionStorage.removeItem("bb_session");}catch{ /* noop */ }
    // Réarmer le flag de boot module-level : sinon une reconnexion (même
    // session navigateur, ex: Dorian → Angélique sur le même appareil) saute
    // silencieusement l'effet d'initialisation et l'app reste bloquée sur
    // "Chargement…" indéfiniment (ready ne redevient jamais true).
    _BB_BOOT_DONE = false;
    setSession(null);setLoggedIn(false);setReady(false);setClients([]);setPassages([]);setLivraisons([]);setRdvs([]);
  },[]);

  const saveClient = useCallback(async c=>{
    const { envoyerContrat, ...clientDataRaw } = c;

    // ── Upload photo piscine AVANT la sauvegarde (synchrone) ──────────────────
    // Priorité : Firebase Storage → URL https:// accessible sur tous les appareils.
    // Si pas de réseau ou upload échoué → on garde idb: (fonctionnel en local).
    let clientData = clientDataRaw;
    const photoNeedsMigration = clientData.photoPiscine &&
      !clientData.photoPiscine.startsWith("https://") &&
      !clientData.photoPiscine.startsWith("blob:");
    if (photoNeedsMigration && navigator.onLine) {
      const migrated = await migrateClientPhotoToStorage(clientData).catch(() => null);
      if (migrated) clientData = migrated; // ← photoPiscine = "https://..."
    }

    const isNew = !clients.find(x=>x.id===clientData.id);
    setClients(prev=>{ const next=prev.find(x=>x.id===clientData.id)?prev.map(x=>x.id===clientData.id?clientData:x):[...prev,clientData]; saveClients(next); return next; });
    if (!isNew) {
      const contractId = `CT-${clientData.id}`;
      setContrats(prev=>{
        if (!prev[contractId]) return prev;
        const old = prev[contractId];
        if (old.statut === "signe_client" || old.statut === "signe_complet") return prev;
        const next = {...prev, [contractId]: { clientId: clientData.id, statut: "reset", signatureClient: "", signaturePrestataire: "", signedAt: null }, "__archives__": (prev["__archives__"]||[])};
        saveContrats(next);
        return next;
      });
    }
    setShowFormClient(false);setEditClient(null);setFicheClient(clientData);setFicheClientTab(null);
    if (envoyerContrat && isNew) {
      setTimeout(() => envoyerContratSignature(clientData), 500);
    }
  },[saveClients, clients, saveContrats]);

  const deleteClient = useCallback(id=>{ showConfirm("Supprimer ce client et tous ses passages ?", ()=>{
    markDeleted("bb_clients_v2", id);
    setClients(prev=>{ const next=prev.filter(x=>x.id!==id); saveClients(next); return next; });
    setPassages(prev=>{
      prev.filter(x=>x.clientId===id).forEach(p=>markPassageDeleted(p.id));
      const next=prev.filter(x=>x.clientId!==id);
      savePassages(next);
      return next;
    });
    setFicheClient(null);
  }); },[saveClients,savePassages]);

  // Supprimer un contrat entièrement (retire toutes les entrées du registre
  // des contrats pour ce client — y compris d'éventuelles entrées orphelines
  // non indexées sous la clé canonique "CT-{clientId}", cf. getContrat() dans
  // PageClients.jsx qui fait le même fallback en lecture).
  // Appel Admin SDK (bypass l'auth Firebase client, peu fiable) — garantit que
  // l'action atteint réellement Firestore, pas seulement le localStorage local.
  // Un échec silencieux ici est ce qui causait "je supprime, ça revient au
  // rechargement" : on retente une fois puis on prévient explicitement si ça
  // échoue encore, plutôt que de laisser croire que l'action a réussi.
  const syncContratServer = useCallback(async (clientId, action) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/update-contract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, action }),
        });
        if (res.ok) return true;
      } catch { /* retry */ }
    }
    toastError("Échec de synchronisation avec le serveur — l'action pourrait ne pas persister. Vérifie ta connexion et réessaie.");
    return false;
  }, []);

  const deleteContrat = useCallback((clientId) => {
    showConfirm("Supprimer ce contrat ? Il faudra le recréer et l'envoyer à nouveau pour signature.", () => {
      syncContratServer(clientId, "delete");
      setContrats(prev => {
        const next = {...prev};
        Object.keys(next).forEach(k => {
          if (k === `CT-${clientId}` || next[k]?.clientId === clientId) {
            markContratDeleted(k);
            delete next[k];
          }
        });
        saveContrats(next);
        return next;
      });
    });
  }, [saveContrats, syncContratServer]);

  // Réinitialiser uniquement les signatures d'un contrat (conserve le contrat,
  // repasse au statut "cree" pour permettre une nouvelle signature).
  const resetContratSignatures = useCallback((clientId) => {
    showConfirm("Réinitialiser les signatures ? Le contrat sera conservé mais devra être re-signé par les deux parties.", () => {
      syncContratServer(clientId, "reset");
      setContrats(prev => {
        const next = {...prev};
        Object.keys(next).forEach(k => {
          if (k === `CT-${clientId}` || next[k]?.clientId === clientId) {
            markContratDeleted(k);
            next[k] = { ...next[k], clientId, statut: "cree", signatureClient: "", signaturePrestataire: "", signedAt: null, signedByPrestaAt: null };
          }
        });
        saveContrats(next);
        return next;
      });
    });
  }, [saveContrats, syncContratServer]);

  // ─── FACTURES ────────────────────────────────────────────────────────────
  // Numérotation séquentielle par année civile (2026-001, 2026-002...) :
  // obligation légale française de numérotation continue, sans trou — une
  // facture n'est donc jamais supprimée après création, seulement annulée
  // (le numéro reste "consommé" même si la facture est annulée).
  // Envoi auto par email dès la création (demandé) → le statut part direct-
  // ement à "envoyee" (pas de brouillon intermédiaire à valider à part).
  const creerFacture = useCallback((clientId, lignes, options = {}) => {
    const annee = new Date().getFullYear();
    const prochain = (factureCounter[annee] || 0) + 1;
    const numero = `${annee}-${String(prochain).padStart(3, "0")}`;
    const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);
    const id = uid();
    const nowIso = new Date().toISOString();
    // Échéance à +15j même si la mention affichée reste "paiement à réception" :
    // sert uniquement de base interne pour déclencher la relance automatique.
    const dateEcheance = new Date(Date.now() + 15 * 86400000).toISOString().split("T")[0];
    const facture = {
      id, numero, clientId, lignes, total,
      acompteValeur: options.acompteValeur || 0,
      acompteType: options.acompteType || "montant",
      typeFacture: options.typeFacture || "standard", // "standard" | "acompte" | "solde"
      devisId: options.devisId || null,
      date: TODAY, dateEcheance, statut: "envoyee",
      creeAt: nowIso, envoyeeAt: nowIso,
    };
    setFactureCounter(prev => {
      const next = { ...prev, [annee]: prochain };
      saveFactureCounter(next);
      return next;
    });
    setFactures(prev => {
      const next = { ...prev, [id]: facture };
      saveFactures(next);
      return next;
    });
    const client = clients.find(c => c.id === clientId);
    if (client) {
      envoyerFactureEmail(client, facture, facturation).then(ok => {
        if (!ok) toastWarn("Facture créée, mais l'email n'a pas pu être envoyé — vérifie l'email du client.");
      });
    } else {
      toastWarn("Facture créée sans email automatique (client introuvable).");
    }
    return facture;
  }, [factureCounter, saveFactureCounter, saveFactures, clients, facturation]);

  const updateFactureStatut = useCallback((factureId, statut, extra = {}) => {
    setFactures(prev => {
      if (!prev[factureId]) return prev;
      const champDate = statut === "envoyee" ? "envoyeeAt" : statut === "payee" ? "payeeAt" : statut === "annulee" ? "annuleeAt" : null;
      const next = { ...prev, [factureId]: { ...prev[factureId], statut, ...extra, ...(champDate ? { [champDate]: new Date().toISOString() } : {}) } };
      saveFactures(next);
      return next;
    });
  }, [saveFactures]);

  // Relance manuelle (bouton), en plus de la relance quotidienne automatique.
  // Envoie le palier (7/15/30 j de retard) correspondant au retard actuel, pour
  // garder le même ton progressif que les relances automatiques — et ne
  // redéclenche pas un palier déjà envoyé.
  const relancerFacture = useCallback((factureId) => {
    const f = factures[factureId];
    if (!f) return;
    const client = clients.find(c => c.id === f.clientId);
    if (!client?.email) { toastError("Ce client n'a pas d'email renseigné."); return; }
    const retard = joursRetard(f);
    const deja = f.relances || {};
    const palier = [...PALIERS_RELANCE].reverse().find(p => retard >= p && !deja[p]) || 0;
    envoyerRelanceFacture(client, f, palier).then(ok => {
      if (ok) {
        setFactures(prev => {
          const nowIso = new Date().toISOString();
          const next = { ...prev, [factureId]: { ...prev[factureId], relances: { ...(prev[factureId].relances || {}), [palier || "manuelle"]: nowIso } } };
          saveFactures(next);
          return next;
        });
        toastSuccess("Relance envoyée.");
      } else {
        toastError("Échec de l'envoi de la relance.");
      }
    });
  }, [factures, clients, saveFactures]);

  // ─── DEVIS ───────────────────────────────────────────────────────────────
  // Numérotation séquentielle propre (DEV-2026-001...), indépendante de celle
  // des factures. Email + lien de signature envoyés automatiquement à la création.
  const creerDevis = useCallback((clientId, lignes, options = {}) => {
    const annee = new Date().getFullYear();
    const prochain = (devisCounter[annee] || 0) + 1;
    const numero = `DEV-${annee}-${String(prochain).padStart(3, "0")}`;
    const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);
    const id = uid();
    const nowIso = new Date().toISOString();
    const devisObj = {
      id, numero, clientId, lignes, total,
      validiteJours: options.validiteJours || 30,
      acompteValeur: options.acompteValeur || 0,
      acompteType: options.acompteType || "montant",
      date: TODAY, statut: "envoye",
      creeAt: nowIso, envoyeAt: nowIso,
    };
    setDevisCounter(prev => {
      const next = { ...prev, [annee]: prochain };
      saveDevisCounter(next);
      return next;
    });
    setDevis(prev => {
      const next = { ...prev, [id]: devisObj };
      saveDevis(next);
      return next;
    });
    const client = clients.find(c => c.id === clientId);
    if (client) {
      envoyerDevisEmail(client, devisObj, facturation).then(ok => {
        if (!ok) toastWarn("Devis créé, mais l'email n'a pas pu être envoyé — vérifie l'email du client.");
      });
    } else {
      toastWarn("Devis créé sans email automatique (client introuvable).");
    }
    return devisObj;
  }, [devisCounter, saveDevisCounter, saveDevis, clients, facturation]);

  // Modifier un devis pas encore accepté (lignes/acompte) — renvoie un nouvel
  // email avec le même lien de signature, numéro et id inchangés.
  const modifierDevis = useCallback((devisId, lignes, options = {}) => {
    const existing = devis[devisId];
    if (!existing) return;
    if (existing.statut === "accepte") { toastWarn("Ce devis est déjà accepté, il ne peut plus être modifié."); return; }
    const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);
    const nowIso = new Date().toISOString();
    const updated = {
      ...existing, lignes, total,
      acompteValeur: options.acompteValeur || 0,
      acompteType: options.acompteType || "montant",
      statut: "envoye", envoyeAt: nowIso, refuseAt: null,
    };
    setDevis(prev => {
      const next = { ...prev, [devisId]: updated };
      saveDevis(next);
      return next;
    });
    const client = clients.find(c => c.id === existing.clientId);
    if (client) {
      envoyerDevisEmail(client, updated, facturation).then(ok => {
        if (!ok) toastWarn("Devis modifié, mais l'email n'a pas pu être renvoyé — vérifie l'email du client.");
      });
    }
    return updated;
  }, [devis, saveDevis, clients, facturation]);

  const updateDevisStatut = useCallback((devisId, statut) => {
    setDevis(prev => {
      if (!prev[devisId]) return prev;
      const champDate = statut === "refuse" ? "refuseAt" : statut === "accepte" ? "accepteAt" : null;
      const next = { ...prev, [devisId]: { ...prev[devisId], statut, ...(champDate ? { [champDate]: new Date().toISOString() } : {}) } };
      saveDevis(next);
      return next;
    });
  }, [saveDevis]);

  // Si le devis demande un acompte : émet une facture d'acompte distincte (son
  // propre numéro) pour ce seul montant — la facture de solde se demande
  // ensuite séparément via facturerSoldeDevis, une fois la prestation réalisée.
  // Sinon : facture classique pour la totalité du devis. Comportement Tiime.
  const convertirDevisEnFacture = useCallback((devisId) => {
    const d = devis[devisId];
    if (!d) return;
    if (d.convertiFactureId) { toastWarn("Ce devis a déjà été converti en facture."); return; }
    const montantAcpt = d.acompteValeur ? (d.acompteType === "pourcentage" ? d.total * d.acompteValeur / 100 : Number(d.acompteValeur)) : 0;
    if (montantAcpt > 0) {
      const facture = creerFacture(d.clientId, [
        { type: "prestation", description: `Acompte sur devis ${d.numero}${d.acompteType === "pourcentage" ? ` (${d.acompteValeur}%)` : ""}`, qte: 1, prixUnitaire: montantAcpt },
      ], { typeFacture: "acompte", devisId });
      setDevis(prev => {
        const next = { ...prev, [devisId]: { ...prev[devisId], convertiFactureId: facture.id, factureAcompteId: facture.id } };
        saveDevis(next);
        return next;
      });
    } else {
      const facture = creerFacture(d.clientId, d.lignes, { typeFacture: "standard", devisId });
      setDevis(prev => {
        const next = { ...prev, [devisId]: { ...prev[devisId], convertiFactureId: facture.id } };
        saveDevis(next);
        return next;
      });
    }
  }, [devis, creerFacture, saveDevis]);

  const facturerSoldeDevis = useCallback((devisId) => {
    const d = devis[devisId];
    if (!d || !d.factureAcompteId) return;
    if (d.factureSoldeId) { toastWarn("Le solde de ce devis a déjà été facturé."); return; }
    const factureAcompte = factures[d.factureAcompteId];
    const montantAcpt = d.acompteType === "pourcentage" ? d.total * d.acompteValeur / 100 : Number(d.acompteValeur);
    const facture = creerFacture(d.clientId, [
      ...d.lignes,
      { type: "prestation", description: `Acompte déjà facturé (facture n° ${factureAcompte?.numero || "?"})`, qte: 1, prixUnitaire: -montantAcpt },
    ], { typeFacture: "solde", devisId });
    setDevis(prev => {
      const next = { ...prev, [devisId]: { ...prev[devisId], factureSoldeId: facture.id } };
      saveDevis(next);
      return next;
    });
  }, [devis, factures, creerFacture, saveDevis]);

  const savePassage = useCallback(async p=>{
    const existing = passages.find(x=>x.id===p.id);
    if(existing?.statut==="validee" && p.statut!=="validee"){ toastError("Cette intervention est validée et ne peut plus être modifiée."); return; }
    const isNewPassage = !existing;
    const isNewSignature = !!p.signatureClient && !existing?.signatureClient;
    const raw = passages.find(x=>x.id===p.id) ? passages.map(x=>x.id===p.id?p:x) : [...passages, p];
    // Migrer TOUTES les photos base64 restantes vers IDB avant la sauvegarde.
    // Cela protège aussi les anciens passages qui n'avaient pas encore été migrés.
    const next = await Promise.all(raw.map(extractPassagePhotos));
    setPassages(next);
    await savePassages(next);
    setShowFormPassage(false);setEditPassage(null);
    // ── Événements + notifications ──
    {
      const nomCli = clientsRef.current.find(c => c.id === p.clientId)?.nom || "";
      if (isNewPassage) {
        recordEvent("rapport", nomCli, { kind:"passage", id:p.id });
        if (readLS("notif_enabled", true) && readLS("notif_evt_rapport", true)) {
          toastInfo(`📋 Rapport saisi${nomCli ? " — " + nomCli : ""}`);
          sendLocalNotification("📋 Rapport saisi", nomCli ? `Nouveau rapport pour ${nomCli}.` : "Nouveau rapport enregistré.", { tag: "briblue-rapport-" + p.id });
        }
      }
      if (isNewSignature) {
        recordEvent("signature", nomCli, { kind:"passage", id:p.id });
        if (readLS("notif_enabled", true) && readLS("notif_evt_signature", true)) {
          toastInfo(`✍️ Signature reçue${nomCli ? " — " + nomCli : ""}`);
          sendLocalNotification("✍️ Signature client", nomCli ? `${nomCli} a signé le rapport.` : "Signature client reçue.", { tag: "briblue-sig-rapport-" + p.id });
        }
      }
    }
    // Arrière-plan : migrer les photos idb: vers Firebase Storage (non-bloquant)
    const saved = next.find(x => x.id === p.id);
    if (saved) {
      migratePassagePhotosToStorage(saved).then(migrated => {
        if (!migrated) return;
        setPassages(prev => {
          const updated = prev.map(x => x.id === migrated.id ? migrated : x);
          savePassages(updated);
          return updated;
        });
      }).catch(() => {});
    }
  },[savePassages, passages, recordEvent]);

  const updatePassageRapportStatus = useCallback(async (passageMaj) => {
    const next = passages.map(x => x.id === passageMaj.id ? { ...x, ...passageMaj } : x);
    setPassages(next);
    await savePassages(next);
  }, [savePassages, passages]);

  const deletePassage = useCallback(async id=>{
    const p = passages.find(x=>x.id===id);
    if(p?.statut==="validee"){ toastError("Impossible de supprimer une intervention validée."); return; }
    // Marquer l'ID comme supprimé AVANT de sauvegarder : empêche le retour
    // via merge, reconcileOnBoot ou snapshot Firebase au rechargement.
    markPassageDeleted(id);
    const next = passages.filter(x=>x.id!==id);
    setPassages(next);
    await savePassages(next);
  },[savePassages, passages]);

  const validerPassage = useCallback(async id=>{
    const next = passages.map(x=>x.id===id?{...x,statut:"validee",ok:true,valideAt:new Date().toISOString()}:x);
    setPassages(next); await savePassages(next);
  },[savePassages, passages]);

  const updateStatutPassage = useCallback(async (id, statut)=>{
    const next = passages.map(x=>x.id===id?{...x,statut}:x);
    setPassages(next); await savePassages(next);
  },[savePassages, passages]);

  const openAddPassageFromClient = useCallback(cid=>{ setEditPassage(null);setDefaultClientId(cid);setShowFormPassage(true); },[]);
  const openEditPassage = useCallback(p=>{ setEditPassage(p);setDefaultClientId(p.clientId);setShowFormPassage(true); },[]);

  const saveLivraison = useCallback(l=>{
    let isNew = false;
    setLivraisons(prev=>{
      const exists = prev.find(x=>x.id===l.id);
      isNew = !exists;
      const next = exists ? prev.map(x=>x.id===l.id?l:x) : [...prev,l];
      saveLivraisonsList(next);
      return next;
    });
    // Décrémenter le stock uniquement à la création — sinon resauvegarder la
    // même livraison (ex: passage réédité) déciderait le stock à chaque fois.
    if (isNew && l.produits?.length > 0) {
      setStock(prev => { const next = {...prev}; l.produits.forEach(p => { if(next[p] !== undefined) next[p] = Math.max(0, (next[p]||0) - 1); }); saveStock(next); return next; });
    }
    if (isNew) {
      const nomCli = clientsRef.current.find(c => c.id === l.clientId)?.nom || "";
      recordEvent("livraison", nomCli, { kind:"livraison", id:l.id });
      if (readLS("notif_enabled", true) && readLS("notif_evt_livraison", true)) {
        toastInfo(`📦 Livraison enregistrée${nomCli ? " — " + nomCli : ""}`);
        sendLocalNotification("📦 Livraison enregistrée", nomCli ? `Nouvelle livraison pour ${nomCli}.` : "Nouvelle livraison saisie.", { tag: "briblue-livraison-" + l.id });
      }
    }
  },[saveLivraisonsList, saveStock, recordEvent]);

  // Appel Admin SDK en parallèle de la sauvegarde client habituelle — garantit
  // que la suppression atteint réellement Firestore même si l'auth Firebase
  // anonyme échoue silencieusement (même root cause que syncContratServer /
  // syncVersementServer : "je supprime, ça persiste en local après F5" mais
  // le carnet client, qui lit Firestore, continue d'afficher le doublon).
  const syncLivraisonDeleteServer = useCallback(async (id) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/update-livraison", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
        if (res.ok) return true;
      } catch { /* retry */ }
    }
    toastError("Échec de synchronisation avec le serveur — la suppression pourrait ne pas s'afficher chez le client. Vérifie ta connexion et réessaie.");
    return false;
  }, []);

  const deleteLivraison = useCallback(id=>{
    syncLivraisonDeleteServer(id);
    markDeleted("bb_livraisons_v1", id);
    setLivraisons(prev=>{ const next=prev.filter(x=>x.id!==id); saveLivraisonsList(next); return next; });
  },[saveLivraisonsList, syncLivraisonDeleteServer]);
  const updateStatutLivraison = useCallback((id,statut)=>{
    setLivraisons(prev=>{
      const next=prev.map(x=>x.id===id?{...x,statut}:x);
      saveLivraisonsList(next);
      return next;
    });
    if (statut === "payee") {
      const l = livraisonsRef.current.find(x => x.id === id);
      const nomCli = l ? (clientsRef.current.find(c => c.id === l.clientId)?.nom || "") : "";
      const montant = l ? (Number(l.montant) || Number(l.prixTotal) || Number(l.total) || 0) : 0;
      const label = `${nomCli}${montant>0?` — ${montant}€`:""}`;
      recordEvent("livraison_payee", label, l ? { kind:"livraison", id:l.id } : undefined);
      toastInfo(`💳 Livraison marquée payée${nomCli?` — ${nomCli}`:""}`);
      sendLocalNotification("💳 Livraison payée", nomCli ? `${nomCli}${montant>0?` — ${montant}€`:""}` : "Une livraison a été marquée payée.", { tag:"briblue-liv-payee-"+id, requireInteraction:false });
    }
  },[saveLivraisonsList, recordEvent]);
  const updateStock = useCallback((produit, qty) => { setStock(prev=>{ const next={...prev,[produit]:qty}; saveStock(next); return next; }); },[saveStock]);
  const addProduitStock = useCallback((nom) => { setStock(prev=>{ const next={...prev,[nom]:prev[nom]??0}; saveStock(next); return next; }); },[saveStock]);
  const deleteProduitStock = useCallback((nom) => {
    setStock(prev=>{ const n={...prev}; delete n[nom]; saveStock(n); return n; });
    // Un produit "par défaut" doit rester masqué, sinon il est réinjecté à 0
    // au prochain chargement (voir applyLocalData / callback stock realtime).
    if (PRODUITS_DEFAUT.includes(nom)) {
      setStockMeta(prev => { const next={...prev,[nom]:{...(prev[nom]||{}),hidden:true}}; saveStockMeta(next); return next; });
    }
  },[saveStock, saveStockMeta]);
  const updateStockMeta = useCallback((nom, meta) => { setStockMeta(prev=>{ const next={...prev,[nom]:meta}; saveStockMeta(next); return next; }); },[saveStockMeta]);
  // Renomme un produit : déplace sa quantité et ses métadonnées (prix, unité…)
  // sous la nouvelle clé. N'affecte pas les livraisons déjà enregistrées sous
  // l'ancien nom (elles restent un instantané de ce qui a été livré à l'époque).
  const renameProduitStock = useCallback((oldNom, newNom) => {
    if (!newNom || newNom === oldNom) return;
    if (stockRef.current[newNom] !== undefined) { toastError(`"${newNom}" existe déjà.`); return; }
    const oldWasDefault = PRODUITS_DEFAUT.includes(oldNom);
    setStock(prev => {
      const { [oldNom]: qty, ...rest } = prev;
      const next = { ...rest, [newNom]: qty ?? 0 };
      saveStock(next);
      return next;
    });
    setStockMeta(prev => {
      const { [oldNom]: meta, ...rest } = prev;
      const next = meta ? { ...rest, [newNom]: meta } : rest;
      // Un produit "par défaut" renommé doit rester masqué sous son ancien nom,
      // sinon il est réinjecté à 0 au prochain chargement.
      if (oldWasDefault) next[oldNom] = { hidden: true };
      saveStockMeta(next);
      return next;
    });
  }, [saveStock, saveStockMeta]);
  const nbStockBas = useMemo(()=>Object.values(stock).filter(q=>q<=2).length,[stock]);

  const handleImportHTML = useCallback((updatedPassages) => {
    setPassages(updatedPassages);
    savePassages(updatedPassages);
  }, [savePassages]);

  const handleImport = useCallback((newClients, newPassages) => {
    setClients(prev => { const next = [...prev, ...newClients]; saveClients(next); return next; });
    setPassages(prev => { const next = [...prev, ...newPassages]; savePassages(next); return next; });
    setShowImport(false);
  }, [saveClients, savePassages]);

  // Planification d'un rapport par la secrétaire — crée un passage à effectuer
  // (ok:false + statut:"aFaire") que Dorian retrouve dans sa liste de rapports.
  const planifierRapport = useCallback(async (p) => {
    const enriched = { ...p, createdByRole: session?.role || "secretaire", createdBy: session?.prenom || "Angélique" };
    const next = [...passages, enriched];
    setPassages(next);
    await savePassages(next);
    setShowPlanRapport(false);
    const nomCli = clientsRef.current.find(c => c.id === p.clientId)?.nom || "";
    recordEvent("rapport_planifie", `${nomCli} — ${p.date}`, { kind:"passage", id:p.id });
    toastInfo(`✅ Rapport planifié pour ${nomCli}`);
  }, [passages, savePassages, session, recordEvent]);

  const saveRdv = useCallback(r=>{
    // Marquer la source pour que le technicien voie d'où vient le RDV
    const enriched = r.createdByRole ? r : { ...r, createdByRole: session?.role || "technicien", createdBy: session?.prenom || "Dorian" };
    setRdvs(prev=>{ const next=prev.find(x=>x.id===enriched.id)?prev.map(x=>x.id===enriched.id?enriched:x):[...prev,enriched]; saveRdvsList(next); return next; });
    // Notification et journal pour le technicien quand la secrétaire planifie
    if (session?.role === "secretaire") {
      const nomCli = clientsRef.current.find(c => c.id === r.clientId)?.nom || "";
      recordEvent("rdv", `${nomCli} — ${r.date}${r.heure?" "+r.heure:""}`, { kind:"rdv", id:r.id });
    }
    setShowFormRdv(false);setEditRdv(null);
  },[saveRdvsList, session, recordEvent]);
  const deleteRdv = useCallback(id=>{ markDeleted("bb_rdvs_v1", id); setRdvs(prev=>{ const next=prev.filter(x=>x.id!==id); saveRdvsList(next); return next; }); },[saveRdvsList]);
  const openAddClient = useCallback(()=>{ setEditClient(null); setShowFormClient(true); },[]);

  const handleToggleRetardCarnet = useCallback((key, visible) => {
    setRetardsCarnet(prev => {
      const next = { ...prev };
      if (visible) next[key] = true; else delete next[key];
      saveRetardsCarnet(next);
      return next;
    });
  }, [saveRetardsCarnet]);

  // Appel Admin SDK en parallèle de la sauvegarde client habituelle — garantit
  // que le paiement coché atteint réellement Firestore même si l'auth Firebase
  // anonyme échoue silencieusement (cf. syncContratServer, même root cause :
  // "je coche payé, ça persiste en local après F5" mais le client ne voit
  // jamais la mise à jour car l'écriture n'avait jamais atteint le serveur).
  const syncVersementServer = useCallback(async (key, paid) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/update-versement", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, paid }),
        });
        if (res.ok) return true;
      } catch { /* retry */ }
    }
    toastError("Échec de synchronisation avec le serveur — le paiement pourrait ne pas s'afficher chez le client. Vérifie ta connexion et réessaie.");
    return false;
  }, []);

  const handleToggleVersement = useCallback((key, paid) => {
    syncVersementServer(key, paid);
    setVersements(prev => {
      const next = { ...prev };
      if (paid) next[key] = true; else delete next[key];
      saveVersements(next);
      return next;
    });
    if (paid) {
      // key = "{clientId}_{annee}_{mois}"
      const parts = key.split("_");
      const mois = parts.pop();
      const annee = parts.pop();
      const clientId = parts.join("_");
      const nomCli = clientsRef.current.find(c => c.id === clientId)?.nom || "";
      const label = `${nomCli} — ${MOIS[parseInt(mois,10)] || mois} ${annee}`;
      recordEvent("versement_paye", label);
      toastInfo(`💳 Mensualité marquée payée — ${label}`);
      sendLocalNotification("💳 Mensualité payée", nomCli ? `${nomCli} — ${MOIS[parseInt(mois,10)] || mois} ${annee}` : "Une mensualité a été marquée payée.", { tag:"briblue-versement-"+key, requireInteraction:false });
    }
  }, [saveVersements, syncVersementServer, recordEvent]);

  const nbAlertes = useMemo(()=>clients.filter(c=>alerteClient(c,passages)!=="ok"&&!dismissedAlertes.includes(c.id)).length,[clients,passages,dismissedAlertes]);

  const iosIndicator = IS_IOS ? (
    <div style={{position:"fixed",bottom:4,right:4,zIndex:99999,fontSize:9,color:"rgba(8,145,178,0.5)",fontWeight:700,pointerEvents:"none"}}>iOS ✓</div>
  ) : null;

  if(carnetCode) return <><GlobalStyles/><CarnetPublic code={carnetCode} allClients={clients.length?clients:CLIENTS_INIT} allPassages={passages.length?passages:PASSAGES_INIT}/></>;

  if(!loggedIn) return <><GlobalStyles/>{iosIndicator}<ToastContainer/><ConfirmModal/><LoginScreen onLogin={handleLogin}/></>;

  if(!ready) return (
    <><GlobalStyles/>
    <style>{`
      @keyframes bbFloat { 0%,100%{transform:translateY(0) scale(1)} 50%{transform:translateY(-7px) scale(1.015)} }
      @keyframes bbSlide { 0%{transform:translateX(-100%)} 100%{transform:translateX(100%)} }
      .bb-load-logo{animation:bbFloat 2.4s ease-in-out infinite}
      .bb-load-bar{width:160px;height:4px;border-radius:2px;background:#e2e8f0;overflow:hidden;position:relative}
      .bb-load-bar::after{content:"";position:absolute;inset:0;border-radius:2px;
        background:linear-gradient(90deg,#0891b2,#22d3ee,#7c3aed);
        transform:translateX(-100%);animation:bbSlide 1.1s cubic-bezier(.65,0,.35,1) infinite}
      @media (prefers-reduced-motion: reduce){
        .bb-load-logo,.bb-load-bar::after{animation:none}
        .bb-load-bar::after{transform:none}
      }
    `}</style>
    <div style={{height:"100dvh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"#f1f5f9",gap:22,fontFamily:"'Inter', -apple-system, system-ui, sans-serif"}}>
      <img src="/logo-briblue.png" alt="Bri'Blue" className="bb-load-logo" style={{width:190,maxWidth:"70vw",height:"auto",filter:"drop-shadow(0 8px 24px rgba(8,145,178,0.25))"}}/>
      <div className="bb-load-bar"/>
      <div style={{color:"#94a3b8",fontSize:12,fontWeight:600,letterSpacing:.3}}>Chargement…</div>
      {bootStuck && (
        <button onClick={()=>window.location.reload()}
          style={{marginTop:6,padding:"10px 20px",borderRadius:12,border:"none",
            background:"linear-gradient(135deg,#0891b2,#0369a1)",color:"#fff",
            fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",
            boxShadow:"0 4px 14px rgba(8,145,178,0.35)"}}>
          Ça prend trop de temps — Recharger
        </button>
      )}
    </div></>
  );

  // ─── VUE SECRÉTAIRE ────────────────────────────────────────────────────────
  // Interface simplifiée focalisée sur la planification des interventions.
  if (isSecretaire) return (
    <>
    <GlobalStyles/>
    <ToastContainer/>
    <ConfirmModal/>
    <div style={{minHeight:"100dvh",width:"100%",background:"#f1f5f9",fontFamily:"'Inter', -apple-system, system-ui, sans-serif",maxWidth:isMobile?640:900,margin:"0 auto",display:"flex",flexDirection:"column",overflowX:"hidden",boxSizing:"border-box"}}>
      <div style={{height:4,background:"linear-gradient(90deg,#7c3aed 0%,#a78bfa 50%,#06b6d4 100%)",flexShrink:0,position:"sticky",top:0,zIndex:51}}/>
      <div style={{background:"#fff",borderBottom:"1px solid #e2e8f0",position:"sticky",top:4,zIndex:50}}>
        <div style={{padding:"10px 14px",display:"flex",alignItems:"center",gap:10,minWidth:0}}>
          <div style={{width:36,height:36,borderRadius:11,overflow:"hidden",flexShrink:0,boxShadow:"0 2px 8px rgba(8,20,45,0.25)"}}>
            <img src="/icon-192.png" alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:800,color:"#0f172a",lineHeight:1.1}}>BRIBLUE</div>
            <div style={{fontSize:10,color:"#7c3aed",fontWeight:700,letterSpacing:.5,textTransform:"uppercase",marginTop:1}}>Espace secrétariat</div>
          </div>
          {/* Stock */}
          <button onClick={()=>setShowStock(true)} title="Stock produits"
            style={{position:"relative",width:36,height:36,borderRadius:11,background:"#f0fdf4",border:"none",
              boxShadow:"inset 0 0 0 1px rgba(5,150,105,0.14)",cursor:"pointer",display:"flex",alignItems:"center",
              justifyContent:"center",flexShrink:0,WebkitTapHighlightColor:"transparent"}}>
            <svg width={16} height={16} viewBox="0 0 24 24">
              <rect x="3" y="8" width="18" height="13" rx="1.5" fill="#059669" fillOpacity="0.14"/>
              <path d="M21 8V21H3V8" fill="none" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M23 3H1v5h22V3z" fill="none" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <line x1="9.5" y1="12.2" x2="14.5" y2="12.2" stroke="#059669" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
            {nbStockBas>0&&<span style={{position:"absolute",top:-4,right:-4,minWidth:14,height:14,borderRadius:7,background:"#ef4444",color:"#fff",fontSize:8,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 3px",boxShadow:"0 0 0 2px #fff"}}>{nbStockBas}</span>}
          </button>
          <div style={{width:8,height:8,borderRadius:"50%",background:online?"#22c55e":"#f87171",flexShrink:0}}/>
        </div>
        {/* Onglets */}
        <div style={{display:"flex",gap:6,padding:"0 14px 10px",minWidth:0}}>
          {[
            {id:"planning", label:"Planning", emoji:"📅"},
            {id:"gestion",  label:"Gestion",  emoji:"💳"},
          ].map(t=>{
            const active = secTab===t.id;
            return (
              <button key={t.id} onClick={()=>setSecTab(t.id)}
                style={{flex:"1 1 0",minWidth:0,display:"flex",alignItems:"center",justifyContent:"center",gap:6,
                  padding:"9px 8px",borderRadius:12,fontFamily:"inherit",cursor:"pointer",
                  fontSize:12.5,fontWeight:active?800:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
                  background:active?"linear-gradient(135deg,#7c3aed,#4c1d95)":"#f8fafc",
                  color:active?"#fff":"#475569",border:"none",
                  boxShadow:active?"0 3px 12px rgba(124,58,237,0.3)":"inset 0 0 0 1px #eef2f6",
                  WebkitTapHighlightColor:"transparent",transition:"all .15s"}}>
                <span>{t.emoji}</span>{t.label}
              </button>
            );
          })}
        </div>
      </div>
      <div style={{padding:"18px 16px 40px",minWidth:0,boxSizing:"border-box"}}>
        {secTab==="planning" && (
          <PageSecretaire
            clients={clients}
            rdvs={rdvs}
            passages={passages}
            livraisons={livraisons}
            events={events}
            session={session}
            onAddRdv={()=>{setEditRdv(null);setShowFormRdv(true);}}
            onEditRdv={r=>{setEditRdv(r);setShowFormRdv(true);}}
            onEditPassage={p=>{setEditPassage(p);setDefaultClientId(p.clientId);setShowFormPassage(true);}}
            onAddRapport={()=>setShowPlanRapport(true)}
            onAddClient={openAddClient}
            onClientClick={openFicheClient}
            onAddLivraison={()=>{setDefaultLivraisonClientId("");setEditLivraison(null);setShowFormLivraison(true);}}
            onEditLivraison={openEditLivraison}
            onDeleteEvent={deleteEvent}
            onLogout={handleLogout}
          />
        )}
        {secTab==="gestion" && (
          <PageGestion clients={clients} versements={versements} onToggleVersement={handleToggleVersement}
            livraisons={livraisons} onUpdateStatutLivraison={updateStatutLivraison}
            retardsCarnet={retardsCarnet} onToggleRetardCarnet={handleToggleRetardCarnet}
            contrats={contrats}
            onOpenContrat={(client,contrat)=>ouvrirContrat(client,contrat?.signaturePrestataire||"",contrat?.signatureClient||"",contrat)}
            onClientClick={openFicheClient} onEditLivraison={openEditLivraison}/>
        )}
      </div>
    </div>
    {ficheClient&&(()=>{
      const latest=clients.find(c=>c.id===ficheClient.id)||ficheClient;
      return <FicheClient client={latest} passages={passages} livraisons={livraisons.filter(l=>l.clientId===latest.id)} rdvs={rdvs} produitsStock={Object.keys(stock)} stockMeta={stockMeta} contrats={contrats} versements={versements} onToggleVersement={handleToggleVersement} onUpdateContrat={(contractId,data)=>setContrats(prev=>{ const next={...prev,[contractId]:{...prev[contractId],...data}}; saveContrats(next); return next; })} onDeleteContrat={()=>deleteContrat(latest.id)} onResetContratSignatures={()=>resetContratSignatures(latest.id)} onUpdateClient={c=>{ setClients(prev=>{ const next=prev.map(x=>x.id===c.id?c:x); saveClients(next); return next; }); setFicheClient(c); }} onSaveLivraison={saveLivraison} onDeleteLivraison={deleteLivraison} onUpdateStatutLivraison={updateStatutLivraison} onClose={()=>setFicheClient(null)} onEdit={()=>{setEditClient(latest);setShowFormClient(true);setFicheClient(null);}} onDelete={()=>deleteClient(latest.id)} onDeletePassage={deletePassage} onAddPassage={()=>openAddPassageFromClient(latest.id)} onEditPassage={openEditPassage} onUpdatePassageStatus={updatePassageRapportStatus} onAddRdv={()=>{setEditRdv({clientId:latest.id});setShowFormRdv(true);}} onEditRdv={r=>{setEditRdv(r);setShowFormRdv(true);}} onDeleteRdv={deleteRdv} retardsCarnet={retardsCarnet} onToggleRetardCarnet={handleToggleRetardCarnet} onEditLivraison={openEditLivraison} initialTab={ficheClientTab}/>;
    })()}
    {showFormRdv&&<FormRdv initial={editRdv} clients={clients} onSave={saveRdv} onClose={()=>{setShowFormRdv(false);setEditRdv(null);}}/>}
    {showPlanRapport&&<ModalPlanifierRapport clients={clients} onSave={planifierRapport} onClose={()=>setShowPlanRapport(false)}/>}
    {showFormPassage&&<FormPassage clients={clients} defaultClientId={defaultClientId} initial={editPassage} onSave={p=>savePassage(p)} onSaveLivraison={saveLivraison} livraisons={livraisons} produitsStock={Object.keys(stock)} stockMeta={stockMeta} onClose={()=>{setShowFormPassage(false);setEditPassage(null);}}/>}
    {showFormClient&&<FormClient initial={editClient} clients={clients} onSave={saveClient} onClose={()=>{setShowFormClient(false);setEditClient(null);}}/>}
    {showFormLivraison&&<FormLivraison initial={editLivraison} clientId={editLivraison?.clientId||defaultLivraisonClientId} clients={clients} produitsStock={Object.keys(stock)} stockMeta={stockMeta} onSave={l=>{saveLivraison(l);setShowFormLivraison(false);setEditLivraison(null);}} onClose={()=>{setShowFormLivraison(false);setEditLivraison(null);}}/>}
    {showStock&&<ModalStock stock={stock} stockMeta={stockMeta} onClose={()=>setShowStock(false)} onUpdateStock={updateStock} onUpdateMeta={updateStockMeta} onAddProduit={addProduitStock} onDeleteProduit={deleteProduitStock} onRenameProduit={renameProduitStock}/>}
    </>
  );

  const NAV = [
    { id:"dashboard",     l:"Accueil",      icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?DS.blue:"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z"/><path d="M9 21V14h6v7"/></svg> },
    { id:"clients",       l:"Clients",      icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?DS.blue:"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a4 4 0 014-4h8a4 4 0 014 4v2"/></svg> },
    { id:"interventions", l:"Rapports",     icon:(a)=><IconFiche size={22} color={a?DS.blue:"#94a3b8"}/> },
    { id:"rdv",           l:"Rendez-vous",  icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?"#818cf8":"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="12" cy="15" r="2.5" fill={a?"#818cf8":"none"}/></svg> },
    { id:"gestion",       l:"Gestion",      icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?"#7c3aed":"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/><line x1="6" y1="15" x2="10" y2="15"/><line x1="14" y1="15" x2="18" y2="15"/></svg> },
    { id:"factures",      l:"Factures",     icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?"#059669":"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2h9l5 5v13a1 1 0 01-1 1H6a1 1 0 01-1-1V3a1 1 0 011-1z"/><path d="M15 2v5h5"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg> },
    { id:"parametres",    l:"Paramètres",   icon:(a)=><svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={a?"#0f172a":"#94a3b8"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg> },
  ];

  const PAGE_LABELS = { dashboard:`Bonjour Dorian 👋`, clients:"Clients", passages:"Rapports", interventions:"Rapports", rdv:"Rendez-vous", gestion:"Gestion", factures:"Factures", parametres:"Paramètres" };

  const EVENT_META = {
    rapport:               { icon:"📋", verbe:"Rapport saisi",           color:"#0891b2" },
    livraison:             { icon:"📦", verbe:"Livraison enregistrée",   color:"#f97316" },
    signature:             { icon:"✍️", verbe:"Signature client",         color:"#7c3aed" },
    rdv:                   { icon:"📅", verbe:"RDV planifié",             color:"#6d28d9" },
    rapport_planifie:      { icon:"🗓️", verbe:"Rapport planifié",         color:"#0891b2" },
    rdv_planifie_recu:     { icon:"📅", verbe:"RDV ajouté par Angélique", color:"#6d28d9" },
    rapport_planifie_recu: { icon:"🗓️", verbe:"Rapport ajouté par Angélique", color:"#0891b2" },
    versement_paye:        { icon:"💳", verbe:"Mensualité payée",         color:"#059669" },
    livraison_payee:       { icon:"💳", verbe:"Livraison payée",          color:"#059669" },
  };
  // Résout l'objet (RDV / rapport / livraison) visé par un événement du journal.
  // Utilise la référence explicite si présente, sinon retrouve le client par son
  // nom dans le label (formats historiques variés) et prend l'objet le plus pertinent.
  const resolveEventTarget = (e) => {
    if (e.refKind && e.refId) {
      if (e.refKind === "rdv")       { const o = rdvs.find(r=>r.id===e.refId);       return o ? {kind:"rdv",obj:o} : null; }
      if (e.refKind === "passage")   { const o = passages.find(p=>p.id===e.refId);   return o ? {kind:"passage",obj:o} : null; }
      if (e.refKind === "livraison") { const o = livraisons.find(l=>l.id===e.refId); return o ? {kind:"livraison",obj:o} : null; }
      if (e.refKind === "contrat")   { const o = clients.find(c=>c.id===e.refId);     return o ? {kind:"contrat",obj:o} : null; }
      return null;
    }
    if (!e.label) return null;
    const lower = e.label.toLowerCase();
    let client = null;
    for (const c of clients) {
      const nom = (c.nom||"").trim();
      if (nom.length > 2 && lower.includes(nom.toLowerCase())) {
        if (!client || nom.length > (client.nom||"").length) client = c;
      }
    }
    if (!client) return null;
    const iso = (e.label.match(/(\d{4}-\d{2}-\d{2})/) || [])[1];
    const pick = (arr) => {
      const cands = arr.filter(x => x.clientId === client.id);
      return (iso && cands.find(x => x.date === iso))
          || [...cands].sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")))[0]
          || null;
    };
    if (/rdv/.test(e.type))       { const o = pick(rdvs);       return o ? {kind:"rdv",obj:o} : null; }
    if (/livraison/.test(e.type)) { const o = pick(livraisons); return o ? {kind:"livraison",obj:o} : null; }
    const o = pick(passages);
    return o ? {kind:"passage",obj:o} : null;
  };
  const openEventTarget = (e) => {
    const t = resolveEventTarget(e);
    if (!t) return;
    setShowNotifPanel(false);
    if (t.kind === "rdv")            { setEditRdv(t.obj); setShowFormRdv(true); }
    else if (t.kind === "passage")   { setEditPassage(t.obj); setDefaultClientId(t.obj.clientId); setShowFormPassage(true); }
    else if (t.kind === "livraison") { openEditLivraison(t.obj); }
    else if (t.kind === "contrat")   { openFicheClient(t.obj, "contrat"); }
  };

  const unreadCount = events.filter(e => !eventsSeenAt || e.at > eventsSeenAt).length;
  const openNotifPanel = () => {
    setShowNotifPanel(v => !v);
    const now = new Date().toISOString();
    setEventsSeenAt(now);
    try { localStorage.setItem("briblue_events_seen_at", JSON.stringify(now)); } catch {}
  };

  return (
    <>
    <GlobalStyles/>
    <ToastContainer/>
    <ConfirmModal/>
    <div style={{minHeight:"100dvh",background:"#f1f5f9",fontFamily:"'Inter', -apple-system, system-ui, sans-serif",maxWidth:isMobile?640:1280,margin:"0 auto",position:"relative",display:"flex",flexDirection:"column",overflowX:"hidden",width:"100%"}}>
      {/* ── BANDE COULEUR TOP (signature BRIBLUE) ── */}
      <div style={{height:4,background:"linear-gradient(90deg,#0891b2 0%,#06b6d4 45%,#8b5cf6 100%)",flexShrink:0,position:"sticky",top:0,zIndex:51}}/>
      {/* HEADER */}
      <div style={{background:"#ffffff",paddingTop:isMobile?"max(10px, env(safe-area-inset-top, 0px))":"10px",paddingBottom:"10px",paddingLeft:isMobile?"14px":"28px",paddingRight:isMobile?"14px":"28px",display:"flex",alignItems:"center",gap:isMobile?8:12,position:"sticky",top:4,zIndex:50,borderBottom:"1px solid #e2e8f0",width:"100%",boxSizing:"border-box"}}>
        {/* Logo */}
        <button onClick={()=>setPage("dashboard")} style={{background:"none",border:"none",padding:0,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",width:isMobile?40:38,height:isMobile?40:38,borderRadius:12,flexShrink:0,overflow:"hidden",boxShadow:"0 2px 8px rgba(8,20,45,0.3)"}}>
          <img src="/icon-192.png" alt="Bri'Blue" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
        </button>
        {/* Indicateur online */}
        <div style={{width:8,height:8,borderRadius:"50%",background:online?"#22c55e":"#f87171",boxShadow:online?"0 0 0 2px rgba(34,197,94,0.2)":"0 0 0 2px rgba(248,113,113,0.2)",flexShrink:0}}/>
        <div style={{flex:1}}/>
        {/* ── BOUTONS D'ACTION RAPIDE ── */}
        <div style={{display:"flex",gap:isMobile?4:6,alignItems:"center",flexShrink:0}}>

          {/* Cloche notifications */}
          <div style={{position:"relative",flexShrink:0}}>
            <button onClick={openNotifPanel} title="Notifications"
              style={{position:"relative",width:36,height:36,borderRadius:11,
                background:showNotifPanel?"#e0f2fe":"#f0f9ff",border:"none",
                boxShadow:"inset 0 0 0 1px rgba(8,145,178,0.14)",
                cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",
                flexShrink:0,WebkitTapHighlightColor:"transparent",transition:"transform .12s, background .15s"}}>
              <svg width={17} height={17} viewBox="0 0 24 24">
                <path d="M12 2.5a6.5 6.5 0 00-6.5 6.5c0 4.2-1.1 6.06-1.94 7.1-.5.62-.06 1.55.74 1.55h15.4c.8 0 1.24-.93.74-1.55-.84-1.04-1.94-2.9-1.94-7.1A6.5 6.5 0 0012 2.5z" fill="#0891b2" fillOpacity="0.16"/>
                <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" fill="none" stroke="#0891b2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M9.5 21a2.5 2.5 0 005 0" fill="none" stroke="#0891b2" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
              {unreadCount>0&&<span style={{position:"absolute",top:-4,right:-4,minWidth:14,height:14,borderRadius:7,background:"#ef4444",color:"#fff",fontSize:8,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 3px",boxShadow:"0 0 0 2px #fff"}}>{unreadCount>9?"9+":unreadCount}</span>}
            </button>

            {showNotifPanel && (
              <>
                <div onClick={()=>setShowNotifPanel(false)} style={{position:"fixed",inset:0,zIndex:98,background:"transparent"}}/>
                <div style={{position:"fixed",top:"calc(env(safe-area-inset-top,0px) + 60px)",right:12,
                  width:"min(340px, calc(100vw - 24px))",
                  background:"#fff",borderRadius:14,border:"1px solid #e2e8f0",
                  boxShadow:"0 12px 32px rgba(15,23,42,0.18)",zIndex:99,overflow:"hidden"}}>
                  <div style={{padding:"12px 14px",borderBottom:"1px solid #f1f5f9",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                    <span style={{fontSize:13,fontWeight:800,color:"#0f172a"}}>Notifications</span>
                    <span style={{fontSize:11,color:"#94a3b8"}}>{events.length} événement{events.length>1?"s":""}</span>
                  </div>
                  <div style={{maxHeight:360,overflowY:"auto",WebkitOverflowScrolling:"touch"}}>
                    {events.length===0 ? (
                      <div style={{padding:"28px 14px",textAlign:"center",fontSize:12,color:"#94a3b8"}}>
                        Aucun événement pour l'instant
                      </div>
                    ) : events.map(e => {
                      const meta = EVENT_META[e.type] || { icon:"🔔", verbe:e.type, color:"#64748b" };
                      const d = new Date(e.at);
                      const dateStr = d.toLocaleDateString("fr",{day:"2-digit",month:"short"});
                      const heureStr = d.toLocaleTimeString("fr",{hour:"2-digit",minute:"2-digit"});
                      const clickable = !!resolveEventTarget(e);
                      return (
                        <div key={e.id}
                          onClick={clickable ? ()=>openEventTarget(e) : undefined}
                          style={{display:"flex",gap:10,padding:"10px 14px",borderBottom:"1px solid #f8fafc",alignItems:"center",cursor:clickable?"pointer":"default",WebkitTapHighlightColor:"transparent"}}>
                          <div style={{width:30,height:30,borderRadius:9,flexShrink:0,background:"#f8fafc",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14}}>{meta.icon}</div>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:12.5,fontWeight:700,color:"#0f172a"}}>{meta.verbe}{e.label?` — ${e.label}`:""}</div>
                            <div style={{fontSize:10.5,color:"#94a3b8",marginTop:2,display:"flex",alignItems:"center",gap:6}}>
                              <span>{dateStr} · {heureStr}</span>
                              {clickable && <span style={{fontSize:9.5,fontWeight:700,color:"#0891b2",background:"#f0f9ff",padding:"1px 6px",borderRadius:6}}>Modifier</span>}
                            </div>
                          </div>
                          <button onClick={ev=>{ev.stopPropagation();deleteEvent(e.id);}} title="Retirer de la liste"
                            style={{width:24,height:24,borderRadius:7,border:"none",background:"transparent",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,WebkitTapHighlightColor:"transparent"}}>
                            <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="#cbd5e1" strokeWidth="2.6" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                          {clickable && <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#cbd5e1" strokeWidth="2.4" strokeLinecap="round" style={{flexShrink:0}}><polyline points="9 18 15 12 9 6"/></svg>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Stock */}
          <button onClick={()=>setShowStock(true)} title="Stock produits"
            style={{position:"relative",display:"flex",alignItems:"center",gap:5,
              justifyContent:"center",
              padding:isMobile?"0":"0 12px",
              width:isMobile?36:undefined,
              height:36,borderRadius:11,
              background:"#f0fdf4",border:"none",
              boxShadow:"inset 0 0 0 1px rgba(5,150,105,0.12)",
              cursor:"pointer",flexShrink:0,fontFamily:"inherit",
              WebkitTapHighlightColor:"transparent",transition:"transform .12s"}}>
            <svg width={16} height={16} viewBox="0 0 24 24">
              <rect x="3" y="8" width="18" height="13" rx="1.5" fill="#059669" fillOpacity="0.14"/>
              <path d="M21 8V21H3V8" fill="none" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M23 3H1v5h22V3z" fill="none" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <line x1="9.5" y1="12.2" x2="14.5" y2="12.2" stroke="#059669" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
            {!isMobile&&<span style={{fontSize:11,fontWeight:700,color:"#059669"}}>Stock</span>}
            {nbStockBas>0&&<span style={{position:"absolute",top:-4,right:-4,minWidth:14,height:14,borderRadius:7,background:"#ef4444",color:"#fff",fontSize:8,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 3px",boxShadow:"0 0 0 2px #fff"}}>{nbStockBas}</span>}
          </button>

          {/* Livraison */}
          <button onClick={()=>{setDefaultLivraisonClientId("");setEditLivraison(null);setShowFormLivraison(true);}} title="Nouvelle livraison"
            style={{display:"flex",alignItems:"center",gap:5,
              justifyContent:"center",
              padding:isMobile?"0":"0 12px",
              width:isMobile?36:undefined,
              height:36,borderRadius:11,
              background:"#fff7ed",border:"none",
              boxShadow:"inset 0 0 0 1px rgba(249,115,22,0.14)",
              cursor:"pointer",flexShrink:0,fontFamily:"inherit",
              WebkitTapHighlightColor:"transparent",transition:"transform .12s"}}>
            <svg width={16} height={16} viewBox="0 0 24 24">
              <rect x="1" y="3" width="15" height="13" rx="1.5" fill="#f97316" fillOpacity="0.14"/>
              <path d="M16 8h4l3 4v4h-7V8z" fill="#f97316" fillOpacity="0.14"/>
              <rect x="1" y="3" width="15" height="13" rx="1" fill="none" stroke="#f97316" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M16 8h4l3 4v4h-7V8z" fill="none" stroke="#f97316" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <circle cx="5.5" cy="18.5" r="2.3" fill="#fff" stroke="#f97316" strokeWidth="1.6"/>
              <circle cx="18.5" cy="18.5" r="2.3" fill="#fff" stroke="#f97316" strokeWidth="1.6"/>
            </svg>
            {!isMobile&&<span style={{fontSize:11,fontWeight:700,color:"#f97316"}}>Livraison</span>}
          </button>

          {/* Nouveau client — desktop uniquement dans le header */}
          {!isMobile&&(
            <button onClick={openAddClient} title="Nouveau client"
              style={{display:"flex",alignItems:"center",gap:5,padding:"0 12px",height:36,borderRadius:11,
                background:"#f5f3ff",border:"none",boxShadow:"inset 0 0 0 1px rgba(124,58,237,0.14)",
                cursor:"pointer",flexShrink:0,WebkitTapHighlightColor:"transparent",transition:"transform .12s"}}>
              <svg width={16} height={16} viewBox="0 0 24 24">
                <circle cx="11" cy="7" r="4" fill="#7c3aed" fillOpacity="0.16"/>
                <path d="M19 20v-1.2a4 4 0 00-4-4H7.5a4 4 0 00-4 4V20" fill="#7c3aed" fillOpacity="0.16"/>
                <path d="M19 20v-1.2a4 4 0 00-4-4H7.5a4 4 0 00-4 4V20" fill="none" stroke="#7c3aed" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="11" cy="7" r="4" fill="none" stroke="#7c3aed" strokeWidth="1.8"/>
                <line x1="19.5" y1="3.5" x2="19.5" y2="9.5" stroke="#7c3aed" strokeWidth="1.8" strokeLinecap="round"/>
                <line x1="16.5" y1="6.5" x2="22.5" y2="6.5" stroke="#7c3aed" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
              <span style={{fontSize:11,fontWeight:700,color:"#7c3aed"}}>Client</span>
            </button>
          )}

          {/* Nouveau rapport — action principale */}
          <button onClick={()=>{setEditPassage(null);setDefaultClientId("");setShowFormPassage(true);}} title="Nouveau rapport"
            style={{display:"flex",alignItems:"center",gap:isMobile?0:6,
              justifyContent:"center",
              padding:isMobile?"0":"0 15px",
              width:isMobile?40:undefined,
              height:36,borderRadius:11,
              background:"linear-gradient(135deg,#0891b2,#0369a1)",border:"none",
              cursor:"pointer",flexShrink:0,fontFamily:"inherit",
              WebkitTapHighlightColor:"transparent",
              boxShadow:"0 3px 10px rgba(8,145,178,0.4)",transition:"transform .12s"}}>
            <svg width={17} height={17} viewBox="0 0 24 24">
              <rect x="4.5" y="4" width="15" height="18" rx="2.5" fill="rgba(255,255,255,0.18)"/>
              <rect x="4.5" y="4" width="15" height="18" rx="2.5" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round"/>
              <rect x="8.5" y="2.5" width="7" height="3.5" rx="1.2" fill="#0369a1" stroke="#fff" strokeWidth="1.4"/>
              <path d="M8.2 12.5l2.2 2.2 4.6-4.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <line x1="8.2" y1="17.3" x2="15.8" y2="17.3" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.85"/>
            </svg>
            {!isMobile&&<span style={{fontSize:11,fontWeight:800,color:"#fff"}}>Rapport</span>}
          </button>

          {/* Déconnexion */}
          <button onClick={handleLogout} title="Déconnexion"
            style={{width:36,height:36,borderRadius:11,
              background:"#fff1f2",border:"none",boxShadow:"inset 0 0 0 1px rgba(190,18,60,0.14)",
              cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",
              flexShrink:0,WebkitTapHighlightColor:"transparent",transition:"transform .12s"}}>
            <svg width={16} height={16} viewBox="0 0 24 24">
              <rect x="3" y="3" width="6" height="18" rx="1.5" fill="#be123c" fillOpacity="0.14"/>
              <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" fill="none" stroke="#be123c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M14.5 7l5 5-5 5" fill="none" stroke="#be123c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <line x1="19" y1="12" x2="9.5" y2="12" stroke="#be123c" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
          </button>
        </div>
      </div>

      {/* LAYOUT PRINCIPAL */}
      {isMobile ? (
        <>
          {page!=="dashboard"&&(<div style={{padding:"16px 16px 4px"}}><h2 style={{margin:0,fontSize:21,fontWeight:800,color:"#0f172a",letterSpacing:-0.5}}>{PAGE_LABELS[page]}</h2></div>)}
          <div style={{padding:"6px 14px calc(80px + env(safe-area-inset-bottom,0px))",overflowX:"hidden"}}>
            {page==="dashboard"&&<Dashboard clients={clients} passages={passages} rdvs={rdvs} onClientClick={openFicheClient} onAddPassage={(opts)=>{setEditPassage(opts?.date||opts?.type?{date:opts?.date,type:opts?.type}:null);setDefaultClientId(opts?.clientId||"");setShowFormPassage(true);}} onAddLivraison={()=>{setDefaultLivraisonClientId("");setEditLivraison(null);setShowFormLivraison(true);}} onAddClient={openAddClient} onAddRdv={(opts)=>{setEditRdv(opts?.date?{date:opts.date}:null);setShowFormRdv(true);}} onEditPassage={openEditPassage} onEditRdv={r=>{setEditRdv(r);setShowFormRdv(true);}} notes={notes} onNotesChange={n=>{setNotes(n);saveNotes(n);}}/>}
            {page==="clients"&&<PageClients clients={clients} passages={passages} contrats={contrats} versements={versements} onUpdateContrat={(contractId,data)=>setContrats(prev=>{ const next={...prev,[contractId]:{...prev[contractId],...data}}; saveContrats(next); return next; })} onToggleVersement={handleToggleVersement} onClientClick={openFicheClient} onAdd={openAddClient}/>}
            {(page==="passages"||page==="interventions")&&<PagePassages clients={clients} passages={passages} onAdd={()=>{setEditPassage(null);setDefaultClientId("");setShowFormPassage(true);}} onDelete={deletePassage} onEdit={openEditPassage} onUpdatePassageStatus={updatePassageRapportStatus} onAddClient={openAddClient} onValider={validerPassage} onChangeStatut={updateStatutPassage} onClientClick={openFicheClient}/>}
            {page==="rdv"&&<PageRdv clients={clients} rdvs={rdvs} onAdd={()=>{setEditRdv(null);setShowFormRdv(true);}} onEdit={r=>{setEditRdv(r);setShowFormRdv(true);}} onDelete={deleteRdv}/>}
            {page==="gestion"&&<PageGestion clients={clients} versements={versements} onToggleVersement={handleToggleVersement} livraisons={livraisons} onUpdateStatutLivraison={updateStatutLivraison} retardsCarnet={retardsCarnet} onToggleRetardCarnet={handleToggleRetardCarnet} contrats={contrats} onOpenContrat={(client,contrat)=>ouvrirContrat(client,contrat?.signaturePrestataire||"",contrat?.signatureClient||"",contrat)} onClientClick={openFicheClient} onEditLivraison={openEditLivraison}/>}
            {page==="factures"&&<PageFactures clients={clients} factures={factures} devis={devis} stock={stock} stockMeta={stockMeta} livraisons={livraisons} facturation={facturation} onCreateFacture={creerFacture} onUpdateStatut={updateFactureStatut} onRelancerFacture={relancerFacture} onCreateDevis={creerDevis} onModifyDevis={modifierDevis} onUpdateDevisStatut={updateDevisStatut} onConvertDevis={convertirDevisEnFacture} onFacturerSolde={facturerSoldeDevis}/>}
            {page==="parametres"&&<PageParametres modeExpert={modeExpert} onToggleExpert={toggleExpert} clients={clients} passages={passages} rdvs={rdvs} onLogout={handleLogout} onOpenImportHTML={()=>setShowImportHTML(true)} facturation={facturation} onUpdateFacturation={updateFacturation}/>}
          </div>
        </>
      ) : (
        <div style={{display:"flex",flex:1,minHeight:0}}>
          <div style={{width:220,flexShrink:0,background:"#ffffff",borderRight:"1px solid #e2e8f0",display:"flex",flexDirection:"column",padding:"20px 10px",gap:2,position:"sticky",top:48,height:"calc(100vh - 48px)",overflowY:"auto",WebkitOverflowScrolling:"touch"}}>
            <div style={{padding:"10px 12px",borderRadius:12,background:"#f8fafc",border:"1px solid #e2e8f0",marginBottom:14}}>
              <div style={{fontSize:9,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:1,marginBottom:6}}>Aperçu</div>
              <div style={{display:"flex",flexDirection:"column",gap:5}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><span style={{fontSize:11,color:DS.mid}}>Clients</span><span style={{fontSize:13,fontWeight:800,color:DS.dark}}>{clients.length}</span></div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><span style={{fontSize:11,color:DS.mid}}>Ce mois</span><span style={{fontSize:13,fontWeight:800,color:DS.blue}}>{passages.filter(p=>new Date(p.date).getMonth()+1===MOIS_NOW&&new Date(p.date).getFullYear()===YEAR_NOW).length} pass.</span></div>
                {nbAlertes>0&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><span style={{fontSize:11,color:DS.mid}}>Alertes</span><span style={{fontSize:13,fontWeight:800,color:"#ef4444"}}>{nbAlertes}</span></div>}
              </div>
            </div>
            {NAV.map(n=>(
              <button key={n.id} onClick={()=>setPage(n.id)} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 12px",borderRadius:10,border:"none",cursor:"pointer",background:page===n.id?"#e0f2fe":"transparent",textAlign:"left",fontFamily:"inherit",transition:"background .15s",width:"100%"}}>
                {n.icon(page===n.id)}
                <span style={{fontSize:13,fontWeight:page===n.id?700:500,color:page===n.id?DS.blue:"#475569"}}>{n.l}</span>
                {page===n.id&&<div style={{marginLeft:"auto",width:3,height:14,borderRadius:2,background:DS.blue}}/>}
              </button>
            ))}
            <div style={{marginTop:"auto",display:"flex",flexDirection:"column",gap:6,paddingTop:14,borderTop:"1px solid #e2e8f0"}}>
              <button onClick={()=>{setEditPassage(null);setDefaultClientId("");setShowFormPassage(true);}} style={{display:"flex",alignItems:"center",gap:8,padding:"9px 12px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",cursor:"pointer",fontFamily:"inherit",width:"100%"}}>
                {Ico.clipboard(13,DS.blue)}<span style={{fontSize:12,fontWeight:600,color:"#475569"}}>Nouveau passage</span>
              </button>
              <button onClick={openAddClient} style={{display:"flex",alignItems:"center",gap:8,padding:"9px 12px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",cursor:"pointer",fontFamily:"inherit",width:"100%"}}>
                {Ico.userPlus(13,DS.purple)}<span style={{fontSize:12,fontWeight:600,color:DS.purple}}>Nouveau client</span>
              </button>
            </div>
          </div>
          <div style={{flex:1,overflowY:"auto",WebkitOverflowScrolling:"touch",minWidth:0}}>
            <div style={{padding:"20px 28px 80px",maxWidth:860,margin:"0 auto"}}>
              {page!=="dashboard"&&(<div style={{marginBottom:16}}><h2 style={{margin:0,fontSize:24,fontWeight:800,color:"#0f172a",letterSpacing:-0.5}}>{PAGE_LABELS[page]}</h2></div>)}
              {page==="dashboard"&&<Dashboard clients={clients} passages={passages} rdvs={rdvs} onClientClick={openFicheClient} onAddPassage={()=>{setDefaultClientId("");setShowFormPassage(true);}} onAddLivraison={()=>{setDefaultLivraisonClientId("");setEditLivraison(null);setShowFormLivraison(true);}} onAddClient={openAddClient} onAddRdv={(opts)=>{setEditRdv(opts?.date?{date:opts.date}:null);setShowFormRdv(true);}} onEditPassage={openEditPassage} onEditRdv={r=>{setEditRdv(r);setShowFormRdv(true);}} notes={notes} onNotesChange={n=>{setNotes(n);saveNotes(n);}}/>}
              {page==="clients"&&<PageClients clients={clients} passages={passages} contrats={contrats} versements={versements} onUpdateContrat={(contractId,data)=>setContrats(prev=>{ const next={...prev,[contractId]:{...prev[contractId],...data}}; saveContrats(next); return next; })} onToggleVersement={handleToggleVersement} onClientClick={openFicheClient} onAdd={openAddClient}/>}
              {(page==="passages"||page==="interventions")&&<PagePassages clients={clients} passages={passages} onAdd={()=>{setEditPassage(null);setDefaultClientId("");setShowFormPassage(true);}} onDelete={deletePassage} onEdit={openEditPassage} onUpdatePassageStatus={updatePassageRapportStatus} onAddClient={openAddClient} onValider={validerPassage} onChangeStatut={updateStatutPassage} onClientClick={openFicheClient}/>}
              {page==="rdv"&&<PageRdv clients={clients} rdvs={rdvs} onAdd={()=>{setEditRdv(null);setShowFormRdv(true);}} onEdit={r=>{setEditRdv(r);setShowFormRdv(true);}} onDelete={deleteRdv}/>}
              {page==="gestion"&&<PageGestion clients={clients} versements={versements} onToggleVersement={handleToggleVersement} livraisons={livraisons} onUpdateStatutLivraison={updateStatutLivraison} retardsCarnet={retardsCarnet} onToggleRetardCarnet={handleToggleRetardCarnet} contrats={contrats} onOpenContrat={(client,contrat)=>ouvrirContrat(client,contrat?.signaturePrestataire||"",contrat?.signatureClient||"",contrat)} onClientClick={openFicheClient} onEditLivraison={openEditLivraison}/>}
            {page==="factures"&&<PageFactures clients={clients} factures={factures} devis={devis} stock={stock} stockMeta={stockMeta} livraisons={livraisons} facturation={facturation} onCreateFacture={creerFacture} onUpdateStatut={updateFactureStatut} onRelancerFacture={relancerFacture} onCreateDevis={creerDevis} onModifyDevis={modifierDevis} onUpdateDevisStatut={updateDevisStatut} onConvertDevis={convertirDevisEnFacture} onFacturerSolde={facturerSoldeDevis}/>}
              {page==="parametres"&&<PageParametres modeExpert={modeExpert} onToggleExpert={toggleExpert} clients={clients} passages={passages} rdvs={rdvs} onLogout={handleLogout} onOpenImportHTML={()=>setShowImportHTML(true)} facturation={facturation} onUpdateFacturation={updateFacturation}/>}
            </div>
          </div>
        </div>
      )}

      {/* NAV BAS mobile */}
      {isMobile && (
        <>
          <style>{`
            @keyframes navPop { 0%{transform:scale(.7) translateY(8px);opacity:0} 55%{transform:scale(1.15) translateY(-3px);opacity:1} 80%{transform:scale(0.97) translateY(0);opacity:1} 100%{transform:scale(1) translateY(0);opacity:1} }
            @keyframes navSlideIn { from{opacity:0;transform:translateX(-50%) scaleX(0.4)} to{opacity:1;transform:translateX(-50%) scaleX(1)} }
            .nav-icon-active{animation:navPop .35s cubic-bezier(.34,1.56,.64,1) forwards}
            .nav-pill-active{animation:navSlideIn .28s cubic-bezier(.22,1,.36,1) forwards}
          `}</style>
          <div style={{position:"fixed",bottom:0,left:"50%",transform:"translateX(-50%)",width:"100%",maxWidth:640,background:"#ffffff",display:"flex",alignItems:"flex-end",zIndex:50,paddingBottom:"env(safe-area-inset-bottom,0px)",borderTop:"1px solid #e2e8f0"}}>
            {NAV.map(n=>{
              const active = page===n.id;
              const accentColor = n.id==="rdv" ? "#818cf8" : DS.blue;
              const gradFrom = n.id==="rdv" ? "#818cf8" : "#06b6d4";
              const gradTo = n.id==="rdv" ? "#4f46e5" : "#0891b2";
              return (
                <button key={n.id} onClick={()=>setPage(n.id)} style={{flex:1,paddingTop:8,paddingBottom:12,border:"none",cursor:"pointer",background:"none",display:"flex",flexDirection:"column",alignItems:"center",gap:2,WebkitTapHighlightColor:"transparent",outline:"none",position:"relative",minWidth:0}}>
                  {active && <div className="nav-pill-active" style={{position:"absolute",top:0,left:"50%",width:32,height:3,background:`linear-gradient(90deg,${gradFrom},${gradTo})`,borderRadius:"0 0 6px 6px"}}/>}
                  <div style={{width:40,height:28,display:"flex",alignItems:"center",justifyContent:"center",borderRadius:8,background:active?"#e0f2fe":"transparent",transition:"background .15s"}}>{n.icon(active)}</div>
                  <span style={{fontSize:10,fontWeight:active?700:400,color:active?accentColor:"#94a3b8",transition:"all .15s",lineHeight:1}}>{n.l}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* MODALS */}
      {ficheClient&&(()=>{
        const latest=clients.find(c=>c.id===ficheClient.id)||ficheClient;
        return <FicheClient client={latest} passages={passages} livraisons={livraisons.filter(l=>l.clientId===latest.id)} rdvs={rdvs} produitsStock={Object.keys(stock)} stockMeta={stockMeta} contrats={contrats} versements={versements} onToggleVersement={handleToggleVersement} onUpdateContrat={(contractId,data)=>setContrats(prev=>{ const next={...prev,[contractId]:{...prev[contractId],...data}}; saveContrats(next); return next; })} onDeleteContrat={()=>deleteContrat(latest.id)} onResetContratSignatures={()=>resetContratSignatures(latest.id)} onUpdateClient={c=>{ setClients(prev=>{ const next=prev.map(x=>x.id===c.id?c:x); saveClients(next); return next; }); setFicheClient(c); }} onSaveLivraison={saveLivraison} onDeleteLivraison={deleteLivraison} onUpdateStatutLivraison={updateStatutLivraison} onClose={()=>setFicheClient(null)} onEdit={()=>{setEditClient(latest);setShowFormClient(true);setFicheClient(null);}} onDelete={()=>deleteClient(latest.id)} onDeletePassage={deletePassage} onAddPassage={()=>openAddPassageFromClient(latest.id)} onEditPassage={openEditPassage} onUpdatePassageStatus={updatePassageRapportStatus} onAddRdv={()=>{setEditRdv({clientId:latest.id});setShowFormRdv(true);}} onEditRdv={r=>{setEditRdv(r);setShowFormRdv(true);}} onDeleteRdv={deleteRdv} retardsCarnet={retardsCarnet} onToggleRetardCarnet={handleToggleRetardCarnet} onEditLivraison={openEditLivraison} initialTab={ficheClientTab}/>;
      })()}

      {showFormClient&&<FormClient initial={editClient} clients={clients} onSave={saveClient} onClose={()=>{setShowFormClient(false);setEditClient(null);}}/>}
      {showFormPassage&&<FormPassage clients={clients} defaultClientId={defaultClientId} initial={editPassage} onSave={p=>savePassage(p)} onSaveLivraison={saveLivraison} livraisons={livraisons} produitsStock={Object.keys(stock)} stockMeta={stockMeta} onClose={()=>{setShowFormPassage(false);setEditPassage(null);}}/>}
      {showFormLivraison&&<FormLivraison initial={editLivraison} clientId={editLivraison?.clientId||defaultLivraisonClientId} clients={clients} produitsStock={Object.keys(stock)} stockMeta={stockMeta} onSave={l=>{saveLivraison(l);setShowFormLivraison(false);setEditLivraison(null);}} onClose={()=>{setShowFormLivraison(false);setEditLivraison(null);}}/>}
      {showFormRdv&&<FormRdv initial={editRdv} clients={clients} onSave={saveRdv} onClose={()=>{setShowFormRdv(false);setEditRdv(null);}}/>}
      {showImport&&<ModalImportConnecteam clients={clients} onImport={handleImport} onClose={()=>setShowImport(false)}/>}
      {showImportHTML&&<ModalImportHTML clients={clients} passages={passages} onImport={handleImportHTML} onClose={()=>setShowImportHTML(false)}/>}
      {showStock&&<ModalStock stock={stock} stockMeta={stockMeta} onClose={()=>setShowStock(false)} onUpdateStock={updateStock} onUpdateMeta={updateStockMeta} onAddProduit={addProduitStock} onDeleteProduit={deleteProduitStock} onRenameProduit={renameProduitStock}/>}

      {showModalAlertes&&(()=>{
        const alertes = clients.filter(c=>alerteClient(c,passages)!=="ok"&&!dismissedAlertes.includes(c.id));
        return (
          <Modal title={`Alertes (${alertes.length})`} onClose={()=>setShowModalAlertes(false)}>
            {dismissedAlertes.length>0&&(
              <button onClick={()=>{ setDismissedAlertes([]); try{localStorage.removeItem("briblue_dismissed_alertes");}catch{ /* noop */ } }} style={{display:"flex",alignItems:"center",gap:6,marginBottom:12,padding:"7px 14px",borderRadius:8,background:"rgba(255,255,255,0.4)",border:"1.5px solid #e2e8f0",cursor:"pointer",fontSize:12,fontWeight:700,color:"#64748b",fontFamily:"inherit"}}>
                <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
                Restaurer {dismissedAlertes.length} alerte{dismissedAlertes.length>1?"s":""} masquée{dismissedAlertes.length>1?"s":""}
              </button>
            )}
            {alertes.length===0
              ? <div style={{textAlign:"center",color:DS.mid,padding:32,fontSize:13}}>{dismissedAlertes.length>0?"Toutes les alertes sont masquées":"Aucune alerte en cours"}</div>
              : <div style={{display:"flex",flexDirection:"column",gap:10}}>
                {alertes.map(c=>{
                  const al=alerteClient(c,passages); const col=AC[al]||AC.ok; const j=daysUntil(c.dateFin);
                  const mpm=c.moisParMois||c.saisons||{};
                  const tE=totalAnnuel(mpm,"entretien"), tC=totalAnnuel(mpm,"controle"), tot=tE+tC;
                  const cs=c.dateDebut?c.dateDebut.slice(0,10):null; const ce=c.dateFin?c.dateFin.slice(0,10):null;
                  const inC=(p)=>{const ds=String(p.date).slice(0,10);return cs&&ce?ds>=cs&&ds<=ce:new Date(p.date).getFullYear()===YEAR_NOW;};
                  const eE=passages.filter(p=>p.clientId===c.id&&inC(p)&&isEntretienType(p.type)).length;
                  const eC=passages.filter(p=>p.clientId===c.id&&inC(p)&&isControleType(p.type)).length;
                  const eff=eE+eC;
                  const pct=tot>0?Math.round(eff/tot*100):0;
                  const moisEnRetard = [];
                  for(let m=1; m<=MOIS_NOW; m++) {
                    const mv = getMoisVal(mpm, m);
                    const passM = passages.filter(p=>p.clientId===c.id && new Date(p.date).getMonth()+1===m && new Date(p.date).getFullYear()===YEAR_NOW);
                    const doneE = passM.filter(p=>isEntretienType(p.type)).length;
                    const doneC = passM.filter(p=>isControleType(p.type)).length;
                    const restE = Math.max(0, mv.entretien - doneE);
                    const restC = Math.max(0, mv.controle - doneC);
                    if(restE > 0 || restC > 0) moisEnRetard.push({m, restE, restC});
                  }
                  return (
                    <div key={c.id} style={{background:col.bg,borderRadius:DS.radius,border:"1.5px solid "+col.bd,overflow:"hidden",position:"relative"}}>
                      <button onClick={(e)=>{e.stopPropagation();dismissAlerte(c.id);}} title="Masquer" style={{position:"absolute",top:8,right:8,zIndex:2,width:26,height:26,borderRadius:8,background:"rgba(0,0,0,0.08)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}} className="btn-hover">
                        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      </button>
                      <div onClick={()=>{setShowModalAlertes(false);setFicheClient(c);setFicheClientTab(null);}} className="card-hover" style={{cursor:"pointer"}}>
                        <div style={{display:"flex",alignItems:"center",gap:12,padding:"14px 16px",paddingRight:40}}>
                          <Avatar nom={c.nom} size={42} photo={c.photoPiscine}/>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontWeight:800,fontSize:14,color:DS.dark,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{c.nom}</div>
                            <div style={{fontSize:12,color:col.tx,fontWeight:600,marginTop:3}}>
                              {al==="rouge"?`⚠️ Contrat expire dans ${j} jour${j>1?"s":""}`
                               :al==="jaune"?`🕐 Contrat expire dans ${j} jours`
                               :`📋 Passages en retard — ${eff}/${tot} (${pct}%)`}
                            </div>
                            <div style={{display:"flex",gap:8,marginTop:5,flexWrap:"wrap"}}>
                              {tE>0&&<span style={{fontSize:11,fontWeight:700,color:eE>=tE?DS.green:DS.blue,background:eE>=tE?DS.greenSoft:DS.blueSoft,padding:"2px 7px",borderRadius:6}}>🔧 Entretiens {eE}/{tE}</span>}
                              {tC>0&&<span style={{fontSize:11,fontWeight:700,color:eC>=tC?DS.green:DS.teal,background:eC>=tC?DS.greenSoft:DS.tealSoft,padding:"2px 7px",borderRadius:6}}>💧 Contrôles {eC}/{tC}</span>}
                            </div>
                          </div>
                          <Tag color={col.tx} bg={col.bg}>{col.lbl}</Tag>
                        </div>
                        {moisEnRetard.length>0 && (
                          <div style={{borderTop:"1px solid "+col.bd,padding:"10px 16px",background:"rgba(0,0,0,0.03)"}}>
                            <div style={{fontSize:10,fontWeight:800,color:col.tx,textTransform:"uppercase",letterSpacing:.8,marginBottom:7}}>Mois en retard</div>
                            <div style={{display:"flex",flexWrap:"wrap",gap:5}}>
                              {moisEnRetard.map(({m,restE,restC})=>(
                                <div key={m} style={{background:"rgba(255,255,255,0.45)",border:"1.5px solid "+col.bd,borderRadius:8,padding:"5px 9px",display:"flex",flexDirection:"column",alignItems:"center",gap:2}}>
                                  <span style={{fontSize:11,fontWeight:800,color:DS.dark}}>{MOIS[m]}</span>
                                  <div style={{display:"flex",gap:5}}>
                                    {restE>0&&<span style={{fontSize:10,fontWeight:700,color:DS.blue}}>🔧 {restE}</span>}
                                    {restC>0&&<span style={{fontSize:10,fontWeight:700,color:DS.teal}}>💧 {restC}</span>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            }
          </Modal>
        );
      })()}
    </div>
    </>
  );
}