import { contextBridge, ipcRenderer } from 'electron';

/**
 * Most między grą a procesem głównym – tylko wąskie API zapisów (bez dostępu do Node w grze).
 * Typ po stronie gry: src/data-access/FileSaveRepository.ts (DesktopBridge).
 */
contextBridge.exposeInMainWorld('polskaFarmaDesktop', {
  saves: {
    list: () => ipcRenderer.invoke('saves:list'),
    load: (slot: string) => ipcRenderer.invoke('saves:load', slot),
    save: (meta: unknown, state: unknown) => ipcRenderer.invoke('saves:save', meta, state),
    delete: (slot: string) => ipcRenderer.invoke('saves:delete', slot),
  },
  info: () => ipcRenderer.invoke('app:info'),
});
