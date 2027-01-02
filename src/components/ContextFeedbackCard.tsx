import { useState } from 'react';
import { CheckCircle2, MessageSquare, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import type { ContextFeedbackPrompt } from '../lib/transferContext';
import type { NewCommentInput } from '../lib/commentStore';
import type { NodeComment } from '../types/graph';

interface ContextFeedbackCardProps {
  prompt: ContextFeedbackPrompt;
  onSubmitFeedback: (input: NewCommentInput) => void;
}

const SESSION_KEY = 'modum_feedback_dismissed_v1';

function readSessionMap(): Record<string, 'dismissed' | 'answered'> {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Record<string, 'dismissed' | 'answered'>) : {};
  } catch {
    return {};
  }
}

function writeSessionState(key: string, value: 'dismissed' | 'answered') {
  try {
    const current = readSessionMap();
    current[key] = value;
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export default function ContextFeedbackCard({
  prompt,
  onSubmitFeedback,
}: ContextFeedbackCardProps) {
  const promptKey = `${prompt.hubId}:${prompt.phase}`;
  const [statusMap, setStatusMap] = useState<Record<string, 'dismissed' | 'answered'>>(readSessionMap);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [lastVote, setLastVote] = useState<'up' | 'down' | null>(null);

  // Stay strictly silent during active transfers / boarding / cycling / pre-trip planning
  if (prompt.silent || (prompt.phase !== 'in_transit' && prompt.phase !== 'post_trip')) return null;

  const status = statusMap[promptKey];
  if (status === 'dismissed') return null;

  const targetType: NodeComment['targetType'] = prompt.hubNode
    ? prompt.hubNode.type === 'hub'
      ? 'hub'
      : prompt.hubNode.type === 'region'
        ? 'region'
        : prompt.hubNode.type === 'poi'
          ? 'poi'
          : 'custom_destination'
    : 'hub';

  const handleVote = (isPositive: boolean) => {
    onSubmitFeedback({
      targetId: prompt.hubId,
      targetType,
      targetName: prompt.hubNode?.name || prompt.hubName,
      targetCoordinates: prompt.coordinates,
      targetCountry: prompt.country,
      category: 'transfer',
      rating: isPositive ? 5 : 2,
      tags: [isPositive ? 'Umstieg entspannt' : 'Umstieg eng / Hinweis'],
      text: `${prompt.question} → ${isPositive ? 'Gut' : 'Eingeschränkt'} (1-Klick-Feedback).`,
      authorLabel: '1-Klick-Feedback',
    });
    writeSessionState(promptKey, 'answered');
    setStatusMap((prev) => ({ ...prev, [promptKey]: 'answered' }));
    setLastVote(isPositive ? 'up' : 'down');
  };

  const handleSaveNote = (evt: React.FormEvent) => {
    evt.preventDefault();
    const cleaned = noteText.trim();
    if (!cleaned) return;
    onSubmitFeedback({
      targetId: prompt.hubId,
      targetType,
      targetName: prompt.hubNode?.name || prompt.hubName,
      targetCoordinates: prompt.coordinates,
      targetCountry: prompt.country,
      category: 'transfer',
      rating: lastVote === 'up' ? 5 : lastVote === 'down' ? 2 : undefined,
      tags: [lastVote === 'down' ? 'Umstieg eng / Hinweis' : 'Umstieg entspannt'],
      text: cleaned,
      authorLabel: 'Kurznotiz',
    });
    setNoteText('');
    setNoteOpen(false);
    setNoteSaved(true);
  };

  const handleDismiss = () => {
    writeSessionState(promptKey, 'dismissed');
    setStatusMap((prev) => ({ ...prev, [promptKey]: 'dismissed' }));
  };

  return (
    <section
      className="context-feedback-card"
      aria-label="Kontextsensitives Umstiegs-Feedback"
    >
      {status === 'answered' ? (
        <div className="context-feedback-done-wrap">
          <div className="context-feedback-done">
            <CheckCircle2 size={16} color="var(--trail-700)" aria-hidden="true" />
            <span>
              {noteSaved
                ? 'Kurznotiz am Hub gespeichert – danke!'
                : 'Danke! Deine 1-Klick-Rückmeldung ist gespeichert.'}
            </span>
          </div>
          {!noteSaved && !noteOpen && (
            <div className="context-feedback-followup">
              <button
                type="button"
                className="btn context-feedback-note-btn"
                onClick={() => setNoteOpen(true)}
              >
                <MessageSquare size={14} /> Kurznotiz ergänzen (optional)
              </button>
              <button
                type="button"
                className="close-btn"
                onClick={handleDismiss}
                aria-label="Hinweis ausblenden"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {noteOpen && (
            <form className="context-feedback-note-form" onSubmit={handleSaveNote}>
              <input
                type="text"
                className="comment-author-input"
                placeholder={`Kurzer Hinweis zu ${prompt.hubName} (z. B. Aufzug, Gleis, Radabteil)…`}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                maxLength={180}
              />
              <button
                type="submit"
                className="btn btn--primary"
                disabled={!noteText.trim()}
              >
                Speichern
              </button>
            </form>
          )}
        </div>
      ) : (
        <>
          <div className="context-feedback-head">
            <span className="context-feedback-kicker">{prompt.kicker}</span>
            <button
              type="button"
              className="close-btn"
              onClick={handleDismiss}
              aria-label="Feedback-Karte schließen"
            >
              <X size={14} />
            </button>
          </div>
          <p className="context-feedback-question">{prompt.question}</p>
          <div className="context-feedback-actions">
            <button
              type="button"
              className="btn context-feedback-thumb"
              onClick={() => handleVote(true)}
            >
              <ThumbsUp size={15} /> Entspannt
            </button>
            <button
              type="button"
              className="btn context-feedback-thumb"
              onClick={() => handleVote(false)}
            >
              <ThumbsDown size={15} /> Eng / Problem
            </button>
          </div>
        </>
      )}
    </section>
  );
}
