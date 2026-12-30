import React, { useEffect, useState } from 'react';
import { PGN_EXPORTED, countsInWords } from '../lib/pgnExport';

// What went into the PGN file just saved, whichever screen it was saved from.
export default function ExportedToast() {
  const [saved, setSaved] = useState(null);
  useEffect(() => {
    const on = (e) => setSaved(e.detail);
    window.addEventListener(PGN_EXPORTED, on);
    return () => window.removeEventListener(PGN_EXPORTED, on);
  }, []);
  useEffect(() => {
    if (!saved) return undefined;
    const t = setTimeout(() => setSaved(null), 12000);
    return () => clearTimeout(t);
  }, [saved]);
  if (!saved) return null;
  return (
    <div className="coach-toast export-toast" role="status">
      <span><strong>{saved.file}</strong> has {countsInWords(saved.counts)}.</span>
      <button type="button" className="small ghost" onClick={() => setSaved(null)}>OK</button>
    </div>
  );
}
