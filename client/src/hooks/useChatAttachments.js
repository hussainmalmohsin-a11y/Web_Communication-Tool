import { useState } from 'react';
import { api } from '../api.js';
import { quickCheck } from '../files.js';

const MAX_FILES = 5; // same limit the server checks

// Files picked in a chat composer (FR-FIL-01). Each one uploads to the
// workspace right away, so by the time Send is pressed only its id has to
// go with the message. Removing one before sending deletes the upload, so
// abandoned files don't pile up in the Files tab.
export function useChatAttachments(workspaceId) {
  // { key, filename, size, status: 'uploading' | 'ready' | 'error', id?, error? }
  const [items, setItems] = useState([]);

  const patch = (key, changes) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...changes } : it)));

  async function upload(key, file) {
    const form = new FormData();
    form.append('file', file);
    try {
      const data = await api(`/workspaces/${workspaceId}/files`, { method: 'POST', body: form });
      patch(key, { status: 'ready', id: data.file.id });
    } catch (err) {
      patch(key, { status: 'error', error: err.message });
    }
  }

  function add(fileList) {
    const live = items.filter((it) => it.status !== 'error').length;
    const room = MAX_FILES - live;
    const picked = [...fileList];

    const fresh = picked.map((file, i) => {
      const key = `${Date.now()}-${i}-${file.name}`;
      const problem = i >= room ? `A message can carry up to ${MAX_FILES} files.` : quickCheck(file);
      return {
        key,
        file,
        filename: file.name,
        size: file.size,
        status: problem ? 'error' : 'uploading',
        error: problem || undefined,
      };
    });
    setItems((list) => [...list, ...fresh.map(({ file: _file, ...rest }) => rest)]);
    fresh.filter((it) => it.status === 'uploading').forEach((it) => upload(it.key, it.file));
  }

  function remove(key) {
    const item = items.find((it) => it.key === key);
    setItems((list) => list.filter((it) => it.key !== key));
    // Not sent, so nobody needs it. If this fails the file just stays in the Files tab.
    if (item?.id) api(`/files/${item.id}`, { method: 'DELETE' }).catch(() => {});
  }

  // After sending: the files now belong to the message, so keep them.
  function clear() {
    setItems([]);
  }

  const ready = items.filter((it) => it.status === 'ready');
  return {
    items,
    add,
    remove,
    clear,
    ready,
    busy: items.some((it) => it.status === 'uploading'),
  };
}
