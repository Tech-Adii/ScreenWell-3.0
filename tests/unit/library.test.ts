import { expect, it } from 'vitest';
import { storiesFor, storyLanguages } from '../../renderer/storyLibrary';
for (const language of Object.keys(storyLanguages) as (keyof typeof storyLanguages)[]) {
  it('has 150 distinct stories with localized narration in ' + language, () => {
    const all = storiesFor(language, 'any');
    expect(all).toHaveLength(150);
    expect(new Set(all.map((s) => s.id)).size).toBe(150);
    expect(new Set(all.map((s) => s.file)).size).toBe(150);
    for (const s of all)
      expect(s.paragraphs.join(' ')).toMatch(
        language === 'kn' ? /[ಀ-೿]/ : language === 'hi' ? /[ऀ-ॿ]/ : /[a-z]/,
      );
    for (const type of ['moral', 'krishna', 'epic', 'purana'] as const)
      expect(storiesFor(language, type)).toHaveLength(50);
    expect(storiesFor(language, 'panchatantra')).toHaveLength(20);
  });
}
