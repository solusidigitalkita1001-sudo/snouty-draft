'use client';

/** Jempol di bawah satu balasan (P42-48); jempol bawah menawarkan empat alasan, boleh dilewati. */
import { useState } from 'react';
import { useLocale } from '../locale';
import { rateAnswer, type AnswerRating, type FeedbackReason } from './chat-api';
import { chatCopy } from './chat-copy';
import css from './answer-rating.module.css';

const REASONS: readonly FeedbackReason[] = ['wrong', 'off_topic', 'incomplete', 'unclear'];
const THUMB =
  'M6 9v8H3.5V9H6Zm0 0 3.6-6c1.2 0 2 .9 1.8 2.1L10.9 8H15a1.6 1.6 0 0 1 1.6 2l-1.4 5.6A1.8 1.8 0 0 1 13.5 17H6';

export function AnswerRatingBar({
  messageId,
  value,
  onChange,
}: {
  messageId: string;
  value: AnswerRating | null;
  onChange: (value: AnswerRating | null) => void;
}) {
  const { locale } = useLocale();
  const TEXT = chatCopy(locale).rating;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const rate = async (next: AnswerRating | null) => {
    if (busy) return;
    const before = value;
    setBusy(true);
    setFailed(false);
    onChange(next);
    if (!(await rateAnswer(messageId, next))) {
      onChange(before);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <div className={css.bar}>
      <div className={css.thumbs}>
        {(['up', 'down'] as const).map((rating) => {
          const on = value?.rating === rating;
          return (
            <button
              key={rating}
              type="button"
              className={css.thumb}
              aria-pressed={on}
              aria-label={TEXT[rating]}
              title={TEXT[rating]}
              onClick={() => void rate(on ? null : { rating, reason: null })}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className={css[rating]}>
                <path d={THUMB} />
              </svg>
            </button>
          );
        })}
      </div>
      {value?.rating === 'down' && (
        <div className={css.reasons} role="group" aria-label={TEXT.why}>
          <span className={css.why}>{TEXT.why}</span>
          {REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              className={css.reason}
              aria-pressed={value.reason === reason}
              onClick={() =>
                void rate({ rating: 'down', reason: value.reason === reason ? null : reason })
              }
            >
              {TEXT.reasons[reason]}
            </button>
          ))}
        </div>
      )}
      {failed && (
        <p className={css.failed} role="alert">
          {TEXT.failed}
        </p>
      )}
    </div>
  );
}
