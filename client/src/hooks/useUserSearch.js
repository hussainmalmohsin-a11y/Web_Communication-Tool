import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Searches the user directory (FR-USR-05) as someone types.
// Waits until they stop typing for 300 ms, so we don't send a request on
// every key press. Shared by the Members tab and the new conversation form.
export function useUserSearch(query, enabled = true) {
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const text = query.trim();
    if (!enabled || !text) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    let stale = false; // set when a newer search starts, so old answers are ignored
    setSearching(true);
    const timer = setTimeout(() => {
      api(`/users?q=${encodeURIComponent(text)}`)
        .then((data) => {
          if (!stale) {
            setResults(data.users);
            setError('');
          }
        })
        .catch((err) => {
          if (!stale) setError(err.message);
        })
        .finally(() => {
          if (!stale) setSearching(false);
        });
    }, 300);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, enabled]);

  return { results, searching, error };
}
