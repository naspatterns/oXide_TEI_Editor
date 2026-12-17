/** Whether the File System Access API is available (Chrome/Edge 86+) */
export function hasFileSystemAccess(): boolean {
  return 'showOpenFilePicker' in window;
}

/** Whether the Directory Picker is available (Chrome/Edge 86+) */
export function hasDirectoryPicker(): boolean {
  return 'showDirectoryPicker' in window;
}
