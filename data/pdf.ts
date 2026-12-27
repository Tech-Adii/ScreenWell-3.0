import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { dayKey } from '../shared/defaults';
import { EventRecord, Settings } from '../shared/types';
import { dailySummary, weekSummary, weeklyInsight } from './insights';
export async function pdfReport(
  events: EventRecord[],
  settings: Settings,
  days: number,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  doc.setTitle(
    `ScreenWell ${days === 1 ? 'daily' : days === 7 ? 'weekly' : `${days}-day`} habit report`,
  );
  doc.setAuthor('ScreenWell');
  doc.setSubject('Local habit support. Not a health assessment.');
  const ink = rgb(0.12, 0.14, 0.24),
    muted = rgb(0.31, 0.34, 0.44),
    accent = rgb(0.31, 0.22, 0.68),
    teal = rgb(0.04, 0.4, 0.38),
    lavender = rgb(0.93, 0.91, 0.99),
    mint = rgb(0.88, 0.96, 0.94),
    soft = rgb(0.94, 0.95, 0.97);
  let page: PDFPage;
  let y = 0;
  const write = (text: string, x: number, size = 10, color = ink) =>
    page.drawText(text, { x, y, font, size, color });
  const newPage = () => {
    page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({ x: 0, y: 752, width: page.getWidth(), height: 90, color: ink });
    y = 798;
    write('ScreenWell', 44, 25, rgb(1, 1, 1));
    y = 773;
    write(
      days === 1
        ? 'Daily progress report'
        : days === 7
          ? 'Weekly progress report'
          : `${days}-day progress report`,
      44,
      11,
      lavender,
    );
    y = 725;
  };
  const line = (text: string, size = 10, color = ink) => {
    for (const row of wrap(text, font, size, 507)) {
      if (y < 65) newPage();
      write(row, 44, size, color);
      y -= size * 1.6;
    }
  };
  const heading = (text: string) => {
    if (y < 110) newPage();
    y -= 12;
    line(text, 14);
    y -= 4;
  };
  newPage();
  const now = Date.now();
  const rows = weekSummary(events, settings, now, days);
  const today = dailySummary(events, settings, dayKey(now));
  const displayDate = (day: string) =>
    new Date(day + 'T12:00:00').toLocaleDateString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  const startDate = displayDate(rows[0].day);
  const endDate = displayDate(rows.at(-1)!.day);
  line(settings.name.trim() || 'Your progress', 16);
  line(days === 1 ? endDate : `${startDate} – ${endDate}`, 10, muted);
  y -= 14;
  const total = (key: 'focusMinutes' | 'breaks' | 'water' | 'skipped') =>
    rows.reduce((sum, day) => sum + day[key], 0);
  const sums = [
    ['Study minutes', Math.round(total('focusMinutes'))],
    ['Breaks taken', total('breaks')],
    ['Glasses logged', total('water')],
    ['Breaks skipped', total('skipped')],
  ] as const;
  for (const [index, [label, value]] of sums.entries()) {
    const x = 44 + index * 128;
    page!.drawRectangle({
      x,
      y: y - 57,
      width: 123,
      height: 61,
      color: index % 2 ? mint : lavender,
    });
    y -= 23;
    write(String(value), x + 10, 21, index % 2 ? teal : accent);
    y -= 19;
    write(label, x + 10, 9, ink);
    y += 42;
  }
  y -= 76;
  heading('Activity by day');
  const cols = [55, 143, 207, 268, 346, 418, 495];
  const headers = ['Date', 'Study min', 'Breaks', 'Water', 'Blinks/min', 'Posture', 'Score'];
  const row = (values: string[], index: number, header = false) => {
    if (y < 86) {
      newPage();
      heading('Activity by day, continued');
      row(headers, 0, true);
    }
    if (header || index % 2 === 0) {
      page.drawRectangle({
        x: 44,
        y: y - 8,
        width: 507,
        height: 23,
        color: header ? lavender : soft,
      });
    }
    for (let i = 0; i < values.length; i++) write(values[i], cols[i], 9, header ? accent : ink);
    y -= 23;
  };
  row(headers, 0, true);
  rows.forEach((day, index) =>
    row(
      [
        day.day,
        day.focusMinutes.toLocaleString([], { maximumFractionDigits: 1 }),
        String(day.breaks),
        String(day.water),
        day.blink === null ? '—' : String(Math.round(day.blink)),
        day.posture === null ? '—' : String(Math.round(day.posture)),
        day.score === null ? '—' : String(day.score),
      ],
      index,
    ),
  );
  line('— = not observed or no activity. Camera estimates may be inaccurate.', 8, muted);
  if (days === 7) {
    heading('Period insight');
    line(weeklyInsight(events), 10, muted);
  }
  heading(`Today’s habit score: ${today.score ?? '—'} / 100`);
  line(
    'This is a project habit indicator, not a health measurement. Missing camera components are excluded and available weights are normalised.',
    9,
    muted,
  );
  y -= 6;
  for (const c of today.components)
    line(`${c.label} (weight ${c.weight}): ${c.explanation}`, 9, muted);
  heading('About the data');
  line(
    'Created on this device from saved activity and optional camera estimates. ScreenWell offers habit support.',
    9,
    muted,
  );
  for (const [i, p] of doc.getPages().entries()) {
    p.drawText(
      `CS238DL · Applied Design Thinking Lab · SDG 3     |     ${i + 1} / ${doc.getPageCount()}`,
      { x: 44, y: 32, font, size: 8, color: muted },
    );
  }
  return doc.save();
}
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.replace(/[\r\n]/g, ' ').split(' ')) {
    const proposed = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(proposed, size) > width && current) {
      lines.push(current);
      current = word;
    } else current = proposed;
  }
  if (current) lines.push(current);
  return lines;
}
