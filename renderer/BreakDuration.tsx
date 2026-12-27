import { useState } from 'react';
export function BreakDuration({
  seconds,
  onChange,
  label = 'Break duration',
}: {
  seconds: number;
  onChange: (value: number) => void;
  label?: string;
}) {
  const [unit, setUnit] = useState(() =>
    seconds >= 3600 && seconds % 3600 === 0 ? 3600 : seconds >= 60 && seconds % 60 === 0 ? 60 : 1,
  );
  const valid = seconds >= 20 && seconds <= 28800;
  return (
    <div className="break-entry">
      <span>Break duration</span>
      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
        <input
          type="number"
          aria-label={label}
          aria-invalid={!valid}
          min={20 / unit}
          max={28800 / unit}
          step="any"
          style={{ minWidth: 0, width: '44%' }}
          value={seconds ? Number((seconds / unit).toFixed(6)) : ''}
          onChange={(e) => onChange(Math.round(Number(e.target.value) * unit))}
        />
        <select
          style={{ minWidth: 0, width: '56%' }}
          aria-label="Break unit"
          value={unit}
          onChange={(e) => {
            const next = Number(e.target.value);
            setUnit(next);
            onChange(Math.round((seconds / unit) * next));
          }}
        >
          <option value={1}>Seconds</option>
          <option value={60}>Minutes</option>
          <option value={3600}>Hours</option>
        </select>
      </div>
      {!valid && <small role="alert">Enter 20 seconds to 8 hours.</small>}
    </div>
  );
}
