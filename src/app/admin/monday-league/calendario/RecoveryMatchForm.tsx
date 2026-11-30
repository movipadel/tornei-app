"use client";

import { useState } from "react";
import { toast } from "sonner";

type RecoveryMatch = {
  id: string;
  schedule_version: number;
  home_team_id: string;
  away_team_id: string;
};

type RecoveryVenue = { id: string; name: string };

export default function RecoveryMatchForm({ match, teams, venues, onSaved }: {
  match: RecoveryMatch;
  teams: Record<string, string>;
  venues: RecoveryVenue[];
  onSaved: () => Promise<void>;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("20:00");
  const [venueId, setVenueId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!date || !time || !venueId || !reason.trim() || busy) {
      toast.error("Completa data, ora, sede e motivazione");
      return;
    }
    if (!window.confirm(`Programmare il recupero ${teams[match.home_team_id]} — ${teams[match.away_team_id]} per il ${date} alle ${time}?`)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/monday-league/schedule/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ match_id: match.id, expected_schedule_version: match.schedule_version,
          local_date: date, local_time: time, venue_id: venueId, reason: reason.trim() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(result.error || "Recupero non programmato");
        return;
      }
      toast.success("Recupero programmato");
      await onSaved();
    } catch {
      toast.error("Recupero non programmato");
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label={`Recupero ${teams[match.home_team_id]} — ${teams[match.away_team_id]}`} style={{ padding: 14, border: "1px solid #cbd5e1", borderRadius: 12, marginTop: 12 }}>
    <strong>Programma recupero · {teams[match.home_team_id]} — {teams[match.away_team_id]}</strong>
    <p>La partita resta nella giornata originale. Data e ora del recupero sono nel fuso Europe/Rome.</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      <label>Data recupero<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label>Ora recupero<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
      <label>Sede<select value={venueId} onChange={(event) => setVenueId(event.target.value)}>
        <option value="">Seleziona una sede</option>
        {venues.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
      </select></label>
    </div>
    <label>Motivazione<textarea value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} /></label>
    <button type="button" disabled={busy || !date || !time || !venueId || !reason.trim()} onClick={() => void save()}>Salva recupero</button>
  </section>;
}
