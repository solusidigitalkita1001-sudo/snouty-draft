'use client';

/** Formulir unggah katalog (P42-50). Hasilnya selalu draft; promosinya tombol di daftar versi. */
import { useRef, useState, type FormEvent } from 'react';
import { useLocale } from '../locale';
import { uploadCatalog, type CatalogUploadResult } from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import styles from './catalog-upload.module.css';
import dashboard from './dashboard.module.css';
import panel from './panel.module.css';

/** Cukup untuk membetulkan berkas satu putaran tanpa memenuhi layar. */
const ISSUES_SHOWN = 20;

export function CatalogUpload({ onLoaded }: { onLoaded: () => Promise<void> }) {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale).catalog.upload;
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CatalogUploadResult | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const ready = file !== null && label.trim() !== '' && source.trim() !== '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (file === null || !ready || busy) return;
    setBusy(true);
    setResult(null);
    const outcome = await uploadCatalog({
      file,
      label: label.trim(),
      sourceDocument: source.trim(),
    });
    setBusy(false);
    setResult(outcome);
    // Berkas yang dibetulkan bernama sama: tanpa dikosongkan, browser tidak menganggapnya baru.
    if (picker.current !== null) picker.current.value = '';
    setFile(null);
    if (outcome.kind !== 'loaded') return;
    setLabel('');
    setSource('');
    await onLoaded();
  };

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      <p className={panel.quiet}>{COPY.hint}</p>
      <div className={styles.fields}>
        <label className={styles.field}>
          <span>{COPY.label}</span>
          <input
            type="text"
            maxLength={32}
            placeholder={COPY.labelExample}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{COPY.source}</span>
          <input
            type="text"
            maxLength={255}
            placeholder={COPY.sourceExample}
            value={source}
            onChange={(event) => setSource(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{COPY.file}</span>
          <input
            ref={picker}
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setResult(null);
            }}
          />
        </label>
      </div>
      <button type="submit" className={dashboard.primary} disabled={!ready || busy}>
        {busy ? COPY.busy : COPY.submit}
      </button>
      {result?.kind === 'loaded' && (
        <p className={styles.done} role="status">
          {COPY.loaded(result.rows)}
        </p>
      )}
      {result?.kind === 'refused' && (
        <p className={dashboard.rowError} role="alert">
          {result.line !== null && `${COPY.row(result.line)}: `}
          {COPY.refused[result.reason] ?? COPY.refused['generic']}
        </p>
      )}
      {result?.kind === 'issues' && (
        <div role="alert">
          <p className={dashboard.rowError}>{COPY.issuesTitle(result.rowsRejected)}</p>
          <ul className={styles.issues}>
            {result.issues.slice(0, ISSUES_SHOWN).map((issue, at) => (
              <li key={at}>
                {issue.rowNumber > 0 && <strong>{COPY.row(issue.rowNumber)}</strong>}{' '}
                {issue.message}
              </li>
            ))}
          </ul>
          {result.issues.length > ISSUES_SHOWN && (
            <p className={panel.quiet}>{COPY.moreIssues(result.issues.length - ISSUES_SHOWN)}</p>
          )}
        </div>
      )}
    </form>
  );
}
