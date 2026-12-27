import type { LibraryStory } from '../shared/types';
import catalog from '../shared/stories.json';
import audio from '../shared/story-audio.json';

export const storyLanguages = {
  en: 'English',
  hi: 'हिन्दी · Hindi',
  kn: 'ಕನ್ನಡ · Kannada',
} as const;
export type StoryLanguage = keyof typeof storyLanguages;

export const storyCategories = {
  any: 'Surprise me · any category',
  panchatantra: 'Panchatantra',
  moral: 'Moral stories',
  krishna: 'Krishna stories',
  epic: 'Mahabharata',
  purana: 'Puranas',
} as const;
export type StoryCategory = keyof typeof storyCategories;

type Narration = { file: string; seconds: number };
const recordings: Record<string, Record<StoryLanguage, Narration>> = audio;

export function storiesFor(language: StoryLanguage, category: StoryCategory): LibraryStory[] {
  return catalog
    .filter(
      ({ category: kind, id }) =>
        category === 'any' ||
        kind === category ||
        (category === 'moral' && kind === 'panchatantra') ||
        (category === 'krishna' && kind === 'krishnaEpic') ||
        (category === 'purana' && kind === 'krishna' && id.startsWith('tale-')) ||
        (category === 'epic' &&
          (kind === 'krishnaEpic' ||
            ['ocean-churning', 'matsya-fish', 'tale-55', 'tale-58', 'tale-61'].includes(id))),
    )
    .map((story) => ({
      id: story.id,
      category: story.category,
      source: story.source ?? '',
      ...story.translations[language],
      ...recordings[story.id][language],
    }));
}
