// Gives a temporary URL for a Blob (like a stored photo) so an <img> can display it.
//
// A Blob is raw bytes in memory; <img src> needs a URL. URL.createObjectURL makes a short
// "blob:http://…" address pointing at those bytes. The catch: the browser keeps the bytes in memory
// for as long as that URL exists, so we must revoke it when the component goes away — otherwise
// every visit to a page would leak a full photo's worth of memory.
import { useEffect, useState } from 'react';

export function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl); // cleanup runs when the blob changes or the component unmounts
  }, [blob]);

  return blob ? url : undefined;
}
