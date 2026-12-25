import { defaults } from '../shared/defaults';
import type { Settings } from '../shared/types';
import { Toggle } from './components';

export function BlinkPreferences({
  draft,
  onChange,
}: {
  draft: Settings;
  onChange: (settings: Settings) => void;
}) {
  return (
    <div>
      <Toggle
        label="Low blink reminders"
        description="With blink tracking on, check the last 60 seconds of clear camera readings."
        checked={draft.lowBlinkEnabled}
        onChange={(lowBlinkEnabled) => onChange({ ...draft, lowBlinkEnabled })}
      />
      <label>
        Remind me below (blinks per minute)
        <select
          value={draft.lowBlinkRate}
          disabled={!draft.lowBlinkEnabled}
          onChange={(e) => onChange({ ...draft, lowBlinkRate: Number(e.target.value) })}
        >
          {Array.from({ length: 30 }, (_, i) => i + 1).map((rate) => (
            <option key={rate} value={rate}>
              {rate}
              {rate === defaults.lowBlinkRate ? ' (default)' : ''}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small-print">
        {draft.lowBlinkEnabled && !draft.enabled.eyes
          ? 'Turn on eye reminders to receive blink alerts.'
          : draft.lowBlinkEnabled
            ? `At most once every ${draft.cooldownMinutes} min. The camera can miss quick blinks. Choose a reminder level that suits you.`
            : 'Blink counting can continue without low blink reminders.'}
      </p>
    </div>
  );
}
