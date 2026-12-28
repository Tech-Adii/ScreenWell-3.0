import { contextBridge, ipcRenderer } from 'electron';
import type { ScreenWellAPI, Snapshot } from '../shared/types';
const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
const api: ScreenWellAPI = {
  platform:
    process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux'
      ? process.platform
      : 'other',
  songs: (open) => invoke('songs', open),
  storyDiscovery: {
    getConfig: () => invoke('story:config-get'),
    setConfig: (config) => invoke('story:config-set', config),
    search: (request) => invoke('story:search', request),
    cancelSearch: (requestId) => invoke('story:cancel-search', requestId),
    pinStory: (candidate) => invoke('story:pin', candidate),
    unpinStory: (storyId) => invoke('story:unpin', storyId),
    removeCached: (storyId) => invoke('story:cache-remove', storyId),
    clearCache: (includePinned) => invoke('story:cache-clear', includePinned),
    cacheStats: () => invoke('story:cache-stats'),
    listCached: () => invoke('story:cache-list'),
    history: (limit) => invoke('story:history-get', limit),
    saveHistory: (entry) => invoke('story:history-save', entry),
    clearHistory: () => invoke('story:history-clear'),
    fetchTranscript: (candidate) => invoke('story:transcript', candidate),
    telemetry: () => invoke('story:telemetry'),
    getSecretsStatus: () => invoke('story:secrets-status'),
    saveCredentials: (input) => invoke('story:credentials-save', input),
    clearCredentials: () => invoke('story:credentials-clear'),
    testLlm: () => invoke('story:llm-test'),
    openYoutube: (videoId) => invoke('story:open-youtube', videoId),
  },

  snapshot: () => invoke('snapshot'),
  speak: (text) => invoke('speak', text),
  onSpeak: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, text: string | null) => cb(text);
    ipcRenderer.on('speak', listener);
    return () => ipcRenderer.removeListener('speak', listener);
  },
  onReminderChime: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, tone: Snapshot['settings']['chime']) =>
      cb(tone);
    ipcRenderer.on('reminder-chime', listener);
    return () => ipcRenderer.removeListener('reminder-chime', listener);
  },
  checkNotifications: () => invoke('check-notifications'),
  plan: (action) => invoke('plan', action),
  deskChecklist: (action) => invoke('desk-checklist', action),
  startStudy: (config) => invoke('study-start', config),
  studyPreset: (action) => invoke('study-preset', action),
  studyAction: (action) => invoke('study-action', action),
  calibration: (update) => invoke('calibration', update),
  settings: (s) => invoke('settings', s),
  focus: (m) => invoke('focus', m),
  reminder: (a, expectedId, seconds) => invoke('reminder', a, expectedId, seconds),
  water: (glasses) => invoke('water', glasses),
  undoWater: (id) => invoke('undo-water', id),
  event: (t, v, d) => invoke('event', t, v, d),
  vision: (m) => invoke('vision', m),
  camera: (on) => invoke('camera', on),
  export: (f, d) => invoke('export', f, d),
  deleteData: () => invoke('delete-data'),
  feedback: (t) => invoke('feedback', t),
  suggest: (a) => invoke('suggest', a),
  activity: () => ipcRenderer.send('activity'),
  openMain: () => invoke('open-main'),
  onChange: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, s: Snapshot) => cb(s);
    ipcRenderer.on('changed', listener);
    return () => ipcRenderer.removeListener('changed', listener);
  },
  onMonitor: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      monitor: import('../shared/types').LiveMonitor,
    ) => cb(monitor);
    ipcRenderer.on('monitor', listener);
    return () => ipcRenderer.removeListener('monitor', listener);
  },
  onCameraOff: (cb) => {
    ipcRenderer.on('camera-off', cb);
    return () => ipcRenderer.removeListener('camera-off', cb);
  },
  onWindowActivity: (cb) => {
    let listening = true;
    const listener = (_e: Electron.IpcRendererEvent, active: boolean) => cb(active);
    ipcRenderer.on('window-activity', listener);
    void invoke('window-activity')
      .then((active) => {
        if (listening) cb(active);
      })
      .catch(() => {});
    return () => {
      listening = false;
      ipcRenderer.removeListener('window-activity', listener);
    };
  },
};
contextBridge.exposeInMainWorld('screenwell', api);
