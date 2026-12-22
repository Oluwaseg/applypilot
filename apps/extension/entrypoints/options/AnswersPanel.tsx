import { useEffect, useState } from "react";
import type { SavedAnswersDto } from "@applypilot/shared-types";
import {
  createAnswerSet,
  deleteAnswerSet,
  getSavedAnswers,
  listAnswerSets,
  saveSavedAnswers,
  setActiveAnswerSet,
} from "../../lib/api";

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
  coverLetter: "",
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
    <label className="field" htmlFor={id}>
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
  const [initial, setInitial] = useState<SavedAnswersDto>(EMPTY);
  const [busy, setBusy] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sets, setSets] = useState<string[]>(["default"]);
  const [activeSet, setActiveSet] = useState<string>("default");
  const [newSetName, setNewSetName] = useState("");

  async function loadAnswers() {
    setBusy("load");
    const [setsResult, answersResult] = await Promise.all([listAnswerSets(), getSavedAnswers()]);
    setBusy(null);
    if (setsResult.ok && setsResult.data) {
      setSets(setsResult.data.sets);
      setActiveSet(setsResult.data.activeSet);
    }
    if (!answersResult.ok || !answersResult.data) {
      setError(answersResult.error ?? "Could not load your answers.");
      return;
    }
    const next = { ...EMPTY, ...answersResult.data };
    setAnswers(next);
    setInitial(next);
  }

  useEffect(() => {
    void loadAnswers();
  }, []);

  function update(patch: Partial<SavedAnswersDto>) {
    setSaved(false);
    setError(null);
    setAnswers((current) => ({ ...current, ...patch }));
  }

  async function handleSwitchSet(name: string) {
    setError(null);
    const result = await setActiveAnswerSet(name);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not switch answer set.");
      return;
    }
    setActiveSet(result.data.activeSet);
    setSets(result.data.sets);
    await loadAnswers();
  }

  async function handleCreateSet() {
    const name = newSetName.trim();
    if (!name) return;
    setError(null);
    const result = await createAnswerSet(name, answers);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not create answer set.");
      return;
    }
    setNewSetName("");
    setSets(result.data.sets);
    setActiveSet(result.data.activeSet);
    await loadAnswers();
  }

  async function handleDeleteSet(name: string) {
    if (name === "default") return;
    setError(null);
    const result = await deleteAnswerSet(name);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not delete answer set.");
      return;
    }
    setSets(result.data.sets);
    setActiveSet(result.data.activeSet);
    await loadAnswers();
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
    const next = { ...EMPTY, ...result.data };
    setAnswers(next);
    setInitial(next);
    setSaved(true);
  }

  const keepKnown = (options: string[], value: string) => (options.includes(value) ? value : "");
  const dirty = JSON.stringify(answers) !== JSON.stringify(initial);

  return (
    <section className="card" id="answers">
      <header className="card-head">
        <div>
          <h2>Autofill answers</h2>
          <p className="card-sub">
            Your own answers for pay, website and voluntary self-identification questions. The
            assistant fills them only when a form asks. Leave a field at “Not set” to fill it
            yourself on each form.
          </p>
        </div>
      </header>

      <div className="set-manager">
        <label className="field" htmlFor="answer-set">
          <span>Answer set</span>
          <select
            id="answer-set"
            value={activeSet}
            onChange={(event) => void handleSwitchSet(event.target.value)}
            disabled={busy !== null}
          >
            {sets.map((name) => (
              <option key={name} value={name}>
                {name}{name === "default" ? " (default)" : ""}
              </option>
            ))}
          </select>
        </label>
        {activeSet !== "default" && (
          <button
            type="button"
            className="ghost small"
            onClick={() => void handleDeleteSet(activeSet)}
            disabled={busy !== null}
          >
            Delete set
          </button>
        )}
        <div className="new-set">
          <input
            value={newSetName}
            onChange={(event) => setNewSetName(event.target.value)}
            placeholder="New set name"
            maxLength={40}
          />
          <button
            type="button"
            className="ghost small"
            onClick={() => void handleCreateSet()}
            disabled={busy !== null || !newSetName.trim()}
          >
            Create set
          </button>
        </div>
      </div>

      {busy === "load" ? (
        <div className="loading-lines" aria-label="Loading answers">
          <span />
          <span />
          <span />
        </div>
      ) : (
        <form className="answers-form" onSubmit={handleSave}>
          <div className="form-group">
            <h3 className="group-title">Pay and links</h3>
            <div className="form-grid">
              <label className="field" htmlFor="answer-salary">
                <span>Salary expectation</span>
                <input
                  id="answer-salary"
                  value={answers.salaryExpectation}
                  onChange={(event) => update({ salaryExpectation: event.target.value })}
                  placeholder="e.g. $75,000"
                  maxLength={120}
                />
              </label>
              <label className="field" htmlFor="answer-website">
                <span>Website or portfolio</span>
                <input
                  id="answer-website"
                  value={answers.website}
                  onChange={(event) => update({ website: event.target.value })}
                  placeholder="https://…"
                  maxLength={200}
                />
              </label>
              <label className="field span-2" htmlFor="answer-cover-letter">
                <span>Cover letter (text)</span>
                <textarea
                  id="answer-cover-letter"
                  value={answers.coverLetter}
                  onChange={(event) => update({ coverLetter: event.target.value })}
                  placeholder="Paste a short cover letter draft. Used when a form asks for a cover letter in text."
                  rows={4}
                  maxLength={8000}
                />
              </label>
              <div className="field span-2">
                <button
                  type="button"
                  className="ghost small"
                  onClick={() =>
                    update({
                      coverLetter:
                        "Dear Hiring Manager,\n\nI am excited to apply for this role. My background aligns with the requirements, and I would welcome the chance to contribute.\n\nThank you for your time and consideration.\n\nSincerely,\n[Your name]",
                    })
                  }
                >
                  Draft starter cover letter
                </button>
              </div>
            </div>
          </div>

          <div className="form-group">
            <div className="group-head">
              <h3 className="group-title">Voluntary self-identification</h3>
              <span className="group-hint">Never guessed by AI</span>
            </div>
            <div className="form-grid">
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
            </div>
          </div>

          <div className="form-foot">
            <span
              className={`form-note${error ? " error" : saved && !dirty ? " ok" : dirty ? " dirty" : ""}`}
              role={error ? "alert" : "status"}
            >
              {error
                ? error
                : saved && !dirty
                  ? "Answers saved."
                  : dirty
                    ? "You have unsaved changes."
                    : ""}
            </span>
            <button type="submit" className="btn btn-primary" disabled={busy !== null || !dirty}>
              {busy === "save" ? "Saving…" : "Save answers"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
