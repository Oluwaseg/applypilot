import { useEffect, useState } from "react";
import type { SavedAnswersDto } from "@applypilot/shared-types";
import { getSavedAnswers, saveSavedAnswers } from "../../lib/api";

const EMPTY: SavedAnswersDto = {
  salaryExpectation: "",
  gender: "",
  hispanicLatino: "",
  raceEthnicity: "",
  veteranStatus: "",
  sexualOrientation: "",
  transgender: "",
  disability: "",
  website: "",
};

const GENDER_OPTIONS = ["Male", "Female", "Non-binary", "Decline to self-identify"];
const YES_NO_OPTIONS = ["No", "Yes", "Decline to self-identify"];
const RACE_OPTIONS = [
  "Black or African American",
  "White",
  "Asian",
  "Hispanic or Latino",
  "Native Hawaiian or Pacific Islander",
  "American Indian or Alaska Native",
  "Two or More Races",
  "Decline to self-identify",
];
const VETERAN_OPTIONS = [
  "I am not a protected veteran",
  "I am a protected veteran",
  "I don't wish to answer",
];
const ORIENTATION_OPTIONS = [
  "Heterosexual",
  "Gay",
  "Lesbian",
  "Bisexual",
  "Queer",
  "Decline to self-identify",
];

function Select({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="answer-field" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Not set</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function AnswersPanel() {
  const [answers, setAnswers] = useState<SavedAnswersDto>(EMPTY);
  const [busy, setBusy] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void getSavedAnswers().then((result) => {
      setBusy(null);
      if (!result.ok || !result.data) {
        setError(result.error ?? "Could not load your answers.");
        return;
      }
      setAnswers({ ...EMPTY, ...result.data });
    });
  }, []);

  function update(patch: Partial<SavedAnswersDto>) {
    setSaved(false);
    setAnswers((current) => ({ ...current, ...patch }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    setSaved(false);
    const result = await saveSavedAnswers(answers);
    setBusy(null);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not save your answers.");
      return;
    }
    setAnswers({ ...EMPTY, ...result.data });
    setSaved(true);
  }

  const keepKnown = (options: string[], value: string) => (options.includes(value) ? value : "");

  return (
    <section className="card">
      <div className="row between">
        <h2>Autofill answers</h2>
        <span className="muted small">Used on application forms</span>
      </div>
      <p className="muted">
        Your own answers for salary, website and voluntary self-identification questions. The
        assistant fills these only when a form asks for them. Leave a field at “Not set” to
        fill it yourself on each form.
      </p>

      {busy === "load" ? (
        <p className="muted small">Loading…</p>
      ) : (
        <form className="answers-form" onSubmit={handleSave}>
          <label className="answer-field" htmlFor="answer-salary">
            <span>Salary expectation</span>
            <input
              id="answer-salary"
              value={answers.salaryExpectation}
              onChange={(event) => update({ salaryExpectation: event.target.value })}
              placeholder="e.g. $75,000"
              maxLength={120}
            />
          </label>
          <label className="answer-field" htmlFor="answer-website">
            <span>Website / portfolio</span>
            <input
              id="answer-website"
              value={answers.website}
              onChange={(event) => update({ website: event.target.value })}
              placeholder="https://…"
              maxLength={200}
            />
          </label>
          <Select
            id="answer-gender"
            label="Gender"
            value={keepKnown(GENDER_OPTIONS, answers.gender)}
            options={GENDER_OPTIONS}
            onChange={(gender) => update({ gender })}
          />
          <Select
            id="answer-hispanic"
            label="Are you Hispanic/Latino?"
            value={keepKnown(YES_NO_OPTIONS, answers.hispanicLatino)}
            options={YES_NO_OPTIONS}
            onChange={(hispanicLatino) => update({ hispanicLatino })}
          />
          <Select
            id="answer-race"
            label="Race and ethnicity"
            value={keepKnown(RACE_OPTIONS, answers.raceEthnicity)}
            options={RACE_OPTIONS}
            onChange={(raceEthnicity) => update({ raceEthnicity })}
          />
          <Select
            id="answer-veteran"
            label="Veteran status"
            value={keepKnown(VETERAN_OPTIONS, answers.veteranStatus)}
            options={VETERAN_OPTIONS}
            onChange={(veteranStatus) => update({ veteranStatus })}
          />
          <Select
            id="answer-orientation"
            label="Sexual orientation"
            value={keepKnown(ORIENTATION_OPTIONS, answers.sexualOrientation)}
            options={ORIENTATION_OPTIONS}
            onChange={(sexualOrientation) => update({ sexualOrientation })}
          />
          <Select
            id="answer-transgender"
            label="Do you identify as transgender?"
            value={keepKnown(YES_NO_OPTIONS, answers.transgender)}
            options={YES_NO_OPTIONS}
            onChange={(transgender) => update({ transgender })}
          />
          <Select
            id="answer-disability"
            label="Disability or chronic condition"
            value={keepKnown(YES_NO_OPTIONS, answers.disability)}
            options={YES_NO_OPTIONS}
            onChange={(disability) => update({ disability })}
          />

          {error && <p className="error">{error}</p>}
          <div className="row">
            <button type="submit" disabled={busy !== null}>
              {busy === "save" ? "Saving…" : "Save answers"}
            </button>
            {saved && <span className="ok small">Saved</span>}
          </div>
        </form>
      )}
    </section>
  );
}
