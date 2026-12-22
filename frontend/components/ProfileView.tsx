"use client";

import { useState } from "react";
import { apiJson, type Me } from "@/lib/api";
import { CARD, INPUT, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/ui";
import { Field } from "./AuthScreen";

interface ProfileViewProps {
  me: Me;
  isAuditing: boolean;
  onChangeMe: (me: Me | null) => void;
}

export function ProfileView({ me, isAuditing, onChangeMe }: ProfileViewProps) {
  const [about, setAbout] = useState(me.about);
  const [note, setNote] = useState("");

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      onChangeMe(await apiJson<Me>("/api/me", "PATCH", { about }));
      setNote("Saved. Your next scan will use this");
    } catch (err: unknown) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  const logOut = async () => {
    try {
      await apiJson("/api/auth/logout", "POST");
      onChangeMe(null);
    } catch (err: unknown) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="max-w-[480px] space-y-4">
      <h1 className="text-[22px] font-medium tracking-[-0.02em]">Profile</h1>
      <form onSubmit={save} className={`${CARD} p-4 space-y-3.5`}>
        <Field
          label="What do you do?"
          hint="Normal posts for your work are kept. A sex educator talking about sex is not flagged, but hate or harassment always is"
        >
          <input
            value={about}
            maxLength={200}
            placeholder="Nurse, student, sex educator"
            onChange={(e) => setAbout(e.target.value)}
            className={INPUT}
          />
        </Field>
        <button type="submit" disabled={about === me.about} className={PRIMARY_BUTTON}>
          Save
        </button>
      </form>
      <div className={`${CARD} p-4 flex flex-wrap items-center justify-between gap-3 text-[13px]`}>
        <div className="min-w-0">
          <p className="truncate">{me.email}</p>
          {me.tweets_left !== null && (
            <p className="text-[var(--text-muted)] tabular-nums">
              {me.tweets_left.toLocaleString()} tweets left to scan
            </p>
          )}
        </div>
        <button type="button" onClick={logOut} disabled={isAuditing} className={SECONDARY_BUTTON}>
          Log out
        </button>
      </div>
      {note && (
        <p role="status" className="text-[13px] text-[var(--text-secondary)]">
          {note}
        </p>
      )}
    </section>
  );
}
