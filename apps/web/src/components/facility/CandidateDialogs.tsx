"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import s from "./facility.module.css";

/** Small accessible dialog shell for the hospital dashboard (Escape / backdrop closes, focus starts inside). */
export function Dialog({
  title,
  onClose,
  children,
  actions,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    box.current?.querySelector<HTMLElement>("textarea, input, button")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={s.dialogBackdrop} onClick={onClose}>
      <div ref={box} className={s.dialog} role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
        <h2 className={s.dialogTitle} id={id}>
          {title}
        </h2>
        {children}
        <div className={s.dialogActions}>{actions}</div>
      </div>
    </div>
  );
}

// Same patterns the API uses to refuse contact details in offer notes (server is authoritative).
const CONTACT_RE = [/[^\s@]+@[^\s@]+\.[^\s@]+/i, /\b(?:https?:\/\/|www\.)\S+/i];
const PHONE_RE = /(?:\+|00)?\d[\d\s().-]{7,}\d/;
const hasContact = (t: string) => CONTACT_RE.some((r) => r.test(t)) || (t.match(PHONE_RE)?.[0]?.replace(/\D/g, "").length ?? 0) >= 9;

export function NotInterestedDialog({
  code,
  busy,
  onConfirm,
  onClose,
}: {
  code: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog
      title={`Not interested in ${code}?`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={s.btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={s.btnDanger} disabled={busy} onClick={() => onConfirm(reason.trim())}>
            {busy ? "Saving…" : "Not interested"}
          </button>
        </>
      }
    >
      <p className={s.dialogText}>
        This is final for this job. The candidate moves to Completed. The doctor only sees a neutral status, never your reason.
      </p>
      <label className={s.field}>
        Reason for Health Arabia (optional)
        <textarea className={s.textarea} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Dialog>
  );
}

export function OfferDialog({
  code,
  busy,
  onConfirm,
  onClose,
}: {
  code: string;
  busy: boolean;
  onConfirm: (note: string) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const contact = hasContact(note);
  return (
    <Dialog
      title={`Make an offer to ${code}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={s.btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={s.btnPrimary} disabled={busy || contact} onClick={() => onConfirm(note.trim())}>
            {busy ? "Sending…" : "Send offer"}
          </button>
        </>
      }
    >
      <p className={s.dialogText}>
        The candidate accepts or declines from their account. You can withdraw the offer while it waits for an answer. Health Arabia records the
        hire after the candidate accepts.
      </p>
      <label className={s.field}>
        Offer details (start date, salary, contract)
        <textarea className={s.textarea} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {contact && <p className={s.fieldError}>Remove phone numbers, email addresses and links. Health Arabia coordinates contact.</p>}
    </Dialog>
  );
}

export function WithdrawOfferDialog({
  code,
  busy,
  onConfirm,
  onClose,
}: {
  code: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={`Withdraw the offer to ${code}?`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={s.btnGhost} onClick={onClose}>
            Keep offer
          </button>
          <button type="button" className={s.btnDanger} disabled={busy} onClick={onConfirm}>
            {busy ? "Withdrawing…" : "Withdraw offer"}
          </button>
        </>
      }
    >
      <p className={s.dialogText}>The candidate can no longer accept it. The case stays open, and you can make a new offer later.</p>
    </Dialog>
  );
}

export function RequestMoreDialog({
  jobTitle,
  withQuantity,
  busy,
  onConfirm,
  onClose,
}: {
  jobTitle: string;
  withQuantity: boolean;
  busy: boolean;
  onConfirm: (quantity: number | undefined, note: string) => void;
  onClose: () => void;
}) {
  const [qty, setQty] = useState("3");
  const [note, setNote] = useState("");
  const n = Number(qty);
  const valid = !withQuantity || (Number.isInteger(n) && n >= 1 && n <= 50);
  return (
    <Dialog
      title="Request more candidates"
      onClose={onClose}
      actions={
        <>
          <button type="button" className={s.btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={s.btnPrimary} disabled={busy || !valid} onClick={() => onConfirm(withQuantity ? n : undefined, note.trim())}>
            {busy ? "Sending…" : "Send request"}
          </button>
        </>
      }
    >
      <p className={s.dialogText}>Our team will look for more doctors for “{jobTitle}”. You can ask once every 24 hours.</p>
      {withQuantity && (
        <>
          <label className={s.field}>
            How many candidates?
            <input className={s.input} type="number" min={1} max={50} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          {!valid && <p className={s.fieldError}>Choose between 1 and 50.</p>}
          <label className={s.field}>
            Note for Health Arabia (optional)
            <textarea className={s.textarea} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </>
      )}
    </Dialog>
  );
}
