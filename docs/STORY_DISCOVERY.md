# ScreenWell story discovery

Open Stories and choose English, Hindi or Kannada. Select a title to play a recording, or enter a query and press Discover. The 150 bundled stories and timed story breaks work offline.

## Choosing a search mode

- **Local** searches bundled stories and saved items on this computer, even if online access is enabled.
- **Online audio** searches Apple Podcasts, LibriVox, Internet Archive and Gutendex. The providers receive your search terms and network address. Their results, language coverage, rights and availability vary. YouTube requires a separate option and Data API key. It opens in your browser.
- **AI Smart Search** uses local rules to refine a search when cloud AI is off or unavailable. With cloud AI enabled and configured, the provider can receive your query, language, category and candidate details to refine terms and rank matches. It does not generate the stories. Provider fees and limits may apply.

## Enabling online features

Open **Stories → Discovery, history & cache → Engine & API keys**. Enable online search to search and stream. Enable cloud AI separately if desired. Choose Gemini or an OpenAI-compatible provider, supply your own key and use Test LLM. For a custom provider such as Groq enter its trusted HTTPS chat completions endpoint and model name. Clear old credentials before switching providers. Saving keys does not enable network access. Never include personal information in searches.

Keys use Electron safeStorage where available. Otherwise they remain in memory for this session. Desktop environment variables can supply credentials. Remove those separately. Camera images and study history are not inputs to online story queries.

## Playback and storage

Use the player for playback speed, volume, seeking and a sleep timer. Streaming sends a request to the audio host. Podcast episodes are streaming only. Pin eligible audio or text to keep it offline. Unpinned cache entries are removed after 30 days on launch or cache refresh, or earlier when over the size limit. Pinned items remain until removed. The history and cache tabs manage separate records. Delete everything also clears the app's stored keys and cached stories.

Automated tests use simulated provider responses. A successful provider connection depends on credentials, connectivity and current service availability.
