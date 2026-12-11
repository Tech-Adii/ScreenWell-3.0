import type { ReactNode } from 'react';

const skin = '#f0c8a8',
  skinDeep = '#dfae8a',
  skinStroke = '#c79b76',
  hair = '#4b3a2f';

function Eyes() {
  // One shared lid group: both eyes sit on the same centerline, so a single
  // scaleY blink squashes each eye around its own center.
  return (
    <g className="eye-guide lids-guide">
      {[112, 128].map((cx) => (
        <g key={cx}>
          <ellipse
            cx={cx}
            cy={50}
            rx={4.6}
            ry={3}
            fill="#ffffff"
            stroke="#9b7b63"
            strokeWidth={0.9}
          />
          <g className="pupil-guide">
            <circle cx={cx} cy={50} r={1.9} fill="#3a2f28" />
            <circle cx={cx - 0.6} cy={49.3} r={0.6} fill="#ffffff" />
          </g>
          <path
            d={`M${cx - 4.4} 49q4.4-3.4 8.8 0`}
            fill="none"
            stroke="#5d4633"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>
      ))}
    </g>
  );
}

function Hand({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={6.5} fill={skin} stroke={skinStroke} strokeWidth={1.2} />
      <path
        d={`M${cx - 3.5} ${cy + 1}q3.5 3 7 0M${cx - 3} ${cy - 3}q3 -2 6 0`}
        fill="none"
        stroke={skinStroke}
        strokeWidth={1.1}
        strokeLinecap="round"
      />
    </g>
  );
}

export default function ExerciseArt({
  motion,
  large = false,
}: {
  motion: string;
  large?: boolean;
}) {
  const raisedHands = motion === 'wrist' || motion === 'fingers';
  const restingArms = (
    <>
      <g className="arm-guide arm-left-guide">
        <path
          d="M98 86 84 112"
          fill="none"
          stroke="var(--art-leaf)"
          strokeWidth={12}
          strokeLinecap="round"
        />
        <path d="M84 112 92 130" fill="none" stroke={skin} strokeWidth={9} strokeLinecap="round" />
        <Hand cx={93} cy={133} />
      </g>
      <g className="arm-guide arm-right-guide">
        <path
          d="M142 86 156 112"
          fill="none"
          stroke="var(--art-leaf)"
          strokeWidth={12}
          strokeLinecap="round"
        />
        <path
          d="M156 112 148 130"
          fill="none"
          stroke={skin}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <Hand cx={147} cy={133} />
      </g>
    </>
  );
  const raisedArms = (
    <>
      <g className="arm-guide arm-left-guide">
        <path
          d="M98 86 86 114"
          fill="none"
          stroke="var(--art-leaf)"
          strokeWidth={12}
          strokeLinecap="round"
        />
        <path
          d="M86 114 102 107"
          fill="none"
          stroke={skin}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <g className="hand-guide hand-left-guide">
          <ellipse
            cx={107}
            cy={103}
            rx={7}
            ry={6}
            fill={skin}
            stroke={skinStroke}
            strokeWidth={1.2}
          />
          <g className="fingers-guide">
            {motion === 'fingers' ? (
              <path
                d="M102 99l-3-6m4 5-1-7m5 7 1-7m4 5 3-6"
                stroke={skin}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <path
                d="M103 98l-1-4m4 4 1-4m4 4 2-3"
                stroke={skin}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            )}
          </g>
        </g>
      </g>
      <g className="arm-guide arm-right-guide">
        <path
          d="M142 86 154 114"
          fill="none"
          stroke="var(--art-leaf)"
          strokeWidth={12}
          strokeLinecap="round"
        />
        <path
          d="M154 114 138 107"
          fill="none"
          stroke={skin}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <g className="hand-guide hand-right-guide">
          <ellipse
            cx={133}
            cy={103}
            rx={7}
            ry={6}
            fill={skin}
            stroke={skinStroke}
            strokeWidth={1.2}
          />
          <g className="fingers-guide">
            {motion === 'fingers' ? (
              <path
                d="M128 93l3 6m-4-5 1 7m-5-7-1 7m-4-5-3 6"
                stroke={skin}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <path
                d="M129 94l2 4m-4-4-1 4m-4-4-2 3"
                stroke={skin}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            )}
          </g>
        </g>
      </g>
    </>
  );
  const palmingUpperArms = (
    <>
      <path
        d="M98 86 82 82"
        fill="none"
        stroke="var(--art-leaf)"
        strokeWidth={12}
        strokeLinecap="round"
      />
      <path
        d="M142 86 158 82"
        fill="none"
        stroke="var(--art-leaf)"
        strokeWidth={12}
        strokeLinecap="round"
      />
    </>
  );
  const palmingHands = (
    <g className="palm-guide">
      <path
        d="M82 82Q80 56 98 47"
        fill="none"
        stroke={skin}
        strokeWidth={9}
        strokeLinecap="round"
      />
      <path
        d="M158 82Q160 56 142 47"
        fill="none"
        stroke={skin}
        strokeWidth={9}
        strokeLinecap="round"
      />
      <ellipse cx={106} cy={48} rx={10} ry={8} fill={skin} stroke={skinStroke} strokeWidth={1.4} />
      <ellipse cx={134} cy={48} rx={10} ry={8} fill={skin} stroke={skinStroke} strokeWidth={1.4} />
      <path
        d="M99 43q7-4 14 0M101 50q5-3 10 0M127 43q7-4 14 0M129 50q5-3 10 0"
        fill="none"
        stroke={skinStroke}
        strokeWidth={1.3}
        strokeLinecap="round"
      />
    </g>
  );
  const cueStroke = {
    fill: 'none',
    stroke: 'var(--secondary-ink)',
    strokeWidth: 2.4,
    strokeLinecap: 'round' as const,
  };
  const cues: Record<string, ReactNode> = {
    tilt: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M76 36q-9 14 0 28m0 0-6-8m6 8 0-10" />
        <path d="M164 36q9 14 0 28m0 0 6-8m-6 8 0-10" />
      </g>
    ),
    chin: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M166 40v20m-6-6 6-6 6 6" />
        <path d="M74 40v20m6-6-6-6-6 6" opacity={0.6} />
      </g>
    ),
    turn: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M96 18H78m6-6-6 6 6 6" />
        <path d="M144 18h18m-6-6 6 6-6 6" />
      </g>
    ),
    shrug: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M74 96V78m-6 7 6-7 6 7" />
        <path d="M166 96V78m6 7-6-7-6 7" />
      </g>
    ),
    roll: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M70 72a13 13 0 1 1-9 10" strokeDasharray="4 4" />
        <path d="M58 72l3 8 8-3" />
        <path d="M170 72a13 13 0 1 0 9 10" strokeDasharray="4 4" />
        <path d="M182 72l-3 8-8-3" />
      </g>
    ),
    open: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M66 122H48m7-6-7 6 7 6" />
        <path d="M174 122h18m-7-6 7 6-7 6" />
      </g>
    ),
    wrist: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M150 84a13 13 0 1 1-8 12" />
        <path d="M140 88l3 8 8-3" />
      </g>
    ),
    fingers: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M92 84a13 13 0 1 1-8 12" opacity={0.7} />
        <path d="M148 84a13 13 0 1 0 8 12" opacity={0.7} />
      </g>
    ),
    stand: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M186 130V74m-7 8 7-8 7 8" />
      </g>
    ),
    calf: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M186 130V84m-7 8 7-8 7 8" />
        <path d="M176 104h20" opacity={0.6} />
      </g>
    ),
    twist: (
      <g className="cue-guide" {...cueStroke}>
        <path d="M56 102h20m-7-6 7 6-7 6" />
        <path d="M184 102h-20m7-6-7 6 7 6" />
      </g>
    ),
    focus: (
      <g className="cue-guide">
        <g className="target-guide target-left-guide">
          <circle cx={64} cy={36} r={8} fill="none" stroke="var(--secondary-ink)" strokeWidth={2} strokeDasharray="3 3" />
          <circle cx={64} cy={36} r={2} fill="var(--secondary-ink)" />
        </g>
        <g className="target-guide target-right-guide">
          <circle cx={176} cy={36} r={8} fill="none" stroke="var(--secondary-ink)" strokeWidth={2} strokeDasharray="3 3" />
          <circle cx={176} cy={36} r={2} fill="var(--secondary-ink)" />
        </g>
      </g>
    ),
    eight: (
      <path
        className="cue-guide"
        d="M120 47c-14-16-38-16-38 0s24 16 38 0c14-16 38-16 38 0s-24 16-38 0Z"
        fill="none"
        stroke="var(--secondary-ink)"
        strokeWidth={2}
        strokeDasharray="2 5"
        strokeLinecap="round"
        opacity={0.55}
      />
    ),
  };
  return (
    <svg
      viewBox="0 0 240 180"
      className={`exercise-art motion-${motion} ${large ? 'large' : ''}`}
      role="img"
      aria-label={`${motion} movement illustration`}
    >
      <circle cx={120} cy={92} r={80} fill="var(--accent-soft)" opacity={0.45} />
      <ellipse cx={120} cy={169} rx={72} ry={7} fill="var(--secondary-soft)" opacity={0.7} />
      {/* Chair */}
      <g>
        <rect x={106} y={28} width={28} height={16} rx={8} fill="var(--accent-soft)" stroke="var(--line)" strokeWidth={2} />
        <rect x={80} y={54} width={80} height={70} rx={18} fill="var(--accent-soft)" stroke="var(--line)" strokeWidth={2} />
        <rect x={70} y={99} width={17} height={6} rx={3} fill="var(--accent-soft)" stroke="var(--line)" strokeWidth={1.6} />
        <rect x={153} y={99} width={17} height={6} rx={3} fill="var(--accent-soft)" stroke="var(--line)" strokeWidth={1.6} />
        <path d="M79 105v16M161 105v16" stroke="var(--line)" strokeWidth={5} strokeLinecap="round" />
        <rect x={74} y={121} width={92} height={10} rx={5} fill="var(--accent-soft)" stroke="var(--line)" strokeWidth={2} />
        <rect x={116} y={131} width={8} height={22} fill="var(--muted)" opacity={0.8} />
        <path
          d="M120 153 92 165M120 153 148 165M120 153v14"
          stroke="var(--muted)"
          strokeWidth={4.5}
          strokeLinecap="round"
          fill="none"
        />
        <circle cx={92} cy={166} r={3} fill="var(--muted)" />
        <circle cx={148} cy={166} r={3} fill="var(--muted)" />
        <circle cx={120} cy={168} r={3} fill="var(--muted)" />
      </g>
      <g className="person-guide">
        {/* Seated legs: thighs on the seat, shins down to flat shoes */}
        <g className="legs-guide" opacity={0.9}>
          <path d="M105 130 100 147" fill="none" stroke="var(--secondary)" strokeWidth={13} strokeLinecap="round" />
          <path d="M135 130 140 147" fill="none" stroke="var(--secondary)" strokeWidth={13} strokeLinecap="round" />
          <path d="M100 147 101 163" fill="none" stroke="var(--secondary)" strokeWidth={10} strokeLinecap="round" />
          <path d="M140 147 139 163" fill="none" stroke="var(--secondary)" strokeWidth={10} strokeLinecap="round" />
          <ellipse cx={100} cy={166} rx={10} ry={4.5} fill="#41475a" />
          <ellipse cx={140} cy={166} rx={10} ry={4.5} fill="#41475a" />
        </g>
        <g className="body-guide">
          <g className="torso-guide">
            {/* Torso in a shirt */}
            <g className="breath-guide">
              <path
                d="M95 86q3-11 16-13 4 5 9 5t9-5q13 2 16 13l3 42q1 8-8 8H100q-9 0-8-8Z"
                fill="var(--art-leaf)"
                stroke="var(--accent-ink)"
                strokeWidth={2.2}
              />
              <path
                d="M111 73q9 7 18 0"
                fill="none"
                stroke="var(--accent-ink)"
                strokeWidth={2}
                strokeLinecap="round"
              />
              <path
                d="M100 92q-2 20 0 38M140 92q2 20 0 38"
                fill="none"
                stroke="var(--accent-ink)"
                strokeWidth={1.4}
                opacity={0.3}
              />
            </g>
            {motion === 'palm' ? palmingUpperArms : raisedHands ? raisedArms : restingArms}
            {/* Head */}
            <g className="head-guide">
              <rect x={113} y={60} width={14} height={16} rx={4} fill={skinDeep} />
              <circle cx={99.5} cy={50} r={5} fill={skin} stroke={skinStroke} strokeWidth={1.2} />
              <circle cx={140.5} cy={50} r={5} fill={skin} stroke={skinStroke} strokeWidth={1.2} />
              <ellipse cx={120} cy={47} rx={21} ry={23} fill={skin} stroke={skinStroke} strokeWidth={1.6} />
              <path
                d="M98.5 46q0-23 21.5-23t21.5 23q-3-11-9-13-1 4-6 4-14 1-22-4-4 3-6 13Z"
                fill={hair}
              />
              <path
                d="M106 44q5-3 10-1M124 43q5-2 10 1"
                fill="none"
                stroke="#6b4f3a"
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Eyes />
              <path
                d="M120 52q2.5 5 .5 7.5-1.5 1.5-3.5 1"
                fill="none"
                stroke="#b98a68"
                strokeWidth={1.4}
                strokeLinecap="round"
              />
              <ellipse cx={106} cy={58} rx={3.5} ry={2} fill="#e89a7e" opacity={0.35} />
              <ellipse cx={134} cy={58} rx={3.5} ry={2} fill="#e89a7e" opacity={0.35} />
              <path
                d="M114 64q6 4 12 0"
                fill="none"
                stroke="#a96f57"
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </g>
            {motion === 'palm' && palmingHands}
          </g>
        </g>
      </g>
      {cues[motion] ?? null}
    </svg>
  );
}
