'use client';

import { useRef, useState } from 'react';
import { useProfiles } from '../hooks/useProfiles';

/** Switch between people sharing a device; back up or move a person's signs as a file. */
export function ProfilesPanel() {
  const { profiles, active, select, create, remove, update, exportProfile, importProfile } = useProfiles();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  if (!active) return null;

  const download = () => {
    const blob = new Blob([exportProfile()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gesturetalk-${active.name.replace(/\W+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section aria-label="People" className="set-g">
      <div className="set-gh">
        <h2 className="set-gt">People on this device</h2>
      </div>
      <div className="card set-card">
      <div className="set-people">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === active.id}
            className={`key flex items-center justify-between px-4 py-3 text-left ${p.id === active.id ? 'key--yes' : ''}`}
            onClick={() => select(p.id)}
          >
            <span>{p.name}</span>
            <span className="font-mono text-[13px]">{p.signs.length} signs</span>
          </button>
        ))}
      </div>

      <label className="set-row">
        <span className="set-l">Name of {active.name === 'Patient' ? 'this person' : active.name}</span>
        <input
          className="set-in"
          value={active.name}
          maxLength={40}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>

      <form
        className="flex gap-2 border-t border-[var(--line)] py-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          create(name);
          setName('');
        }}
      >
        <input
          className="set-in flex-1"
          aria-label="Add another person"
          placeholder="Add another person"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="key px-4">Add</button>
      </form>

      <div className="set-btns border-t border-[var(--line)] py-4">
        <button type="button" className="key py-3" onClick={download}>Back up</button>
        <button type="button" className="key py-3" onClick={() => file.current?.click()}>Restore</button>
        <button
          type="button"
          className="key key--ghost py-3"
          onClick={() => confirm(`Delete ${active.name} and all their signs from this device?`) && remove(active.id)}
        >
          Delete
        </button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Restore a profile file"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const p = importProfile(await f.text());
            setMsg(`Restored ${p.name} (${p.signs.length} signs).`);
          } catch (err) {
            setMsg(err instanceof Error ? err.message : 'Could not read that file.');
          }
        }}
      />
      {msg && <p role="status" className="pb-3 text-[14px]">{msg}</p>}
      <p className="set-h pb-4">A backup file holds this person’s calibration and signs — keep it safe, and use it to move to a new phone or tablet.</p>
      </div>
    </section>
  );
}
