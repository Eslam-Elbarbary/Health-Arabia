import { useEffect, useState } from "react";
import { addToHcList, createHcList, getHcLists } from "../api";
import type { HcAddResult, HcList } from "../types";
import { HcDialog } from "./HcDialog";

const NEW = "__new__";

// Adds the chosen professionals to an existing list, or to a new list created in the same step.
export function HcAddToListDialog({
  profileIds,
  onClose,
  onDone,
}: {
  profileIds: string[];
  onClose: () => void;
  onDone: (result: HcAddResult, listName: string) => void;
}) {
  const [lists, setLists] = useState<HcList[] | null>(null);
  const [choice, setChoice] = useState("");
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getHcLists()
      .then((l) => {
        setLists(l);
        setChoice(l.length ? l[0].id : NEW);
      })
      .catch((e) => setError(e.message || "Could not load the lists."));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let list = lists?.find((l) => l.id === choice);
      if (choice === NEW) {
        if (!newName.trim()) {
          setError("Give the new list a name.");
          setBusy(false);
          return;
        }
        list = await createHcList({ name: newName.trim() });
      }
      if (!list) {
        setBusy(false);
        return;
      }
      const result = await addToHcList(list.id, profileIds);
      onDone(result, list.name);
    } catch (err: any) {
      setError(err.code === "NAME_EXISTS" ? "A list with this name already exists. Choose it from the list instead." : err.message || "Could not add to the list.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title={`Add ${profileIds.length} ${profileIds.length === 1 ? "professional" : "professionals"} to a list`} onClose={onClose} labelledBy="hc-add-title">
      <form onSubmit={submit}>
        <p className="modalSubtitle" style={{ marginTop: 8 }}>
          Only professionals whose registration is approved can be added. A professional can be in several lists, but only once in each list.
        </p>
        {error && (
          <div className="modalErrorMessage" role="alert">
            {error}
          </div>
        )}
        {lists === null && !error ? (
          <p className="hcMuted">Loading lists…</p>
        ) : (
          <>
            <div className="formGroup">
              <label className="formLabel" htmlFor="hc-add-list">
                List
              </label>
              <select id="hc-add-list" className="filterSelect hcFull" value={choice} onChange={(e) => setChoice(e.target.value)} data-autofocus>
                {(lists ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.memberCount})
                  </option>
                ))}
                <option value={NEW}>Create a new list…</option>
              </select>
            </div>
            {choice === NEW && (
              <div className="formGroup">
                <label className="formLabel" htmlFor="hc-add-new">
                  New list name
                </label>
                <input id="hc-add-new" className="formInput" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />
              </div>
            )}
          </>
        )}
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="confirmApproveBtn" disabled={busy || lists === null}>
            {busy ? "Adding…" : "Add to list"}
          </button>
        </div>
      </form>
    </HcDialog>
  );
}
