// "Add page" button. It's a <label> wrapped around a hidden file input — the standard trick for
// styling a file picker, since the browser's own file button can't be styled.
//
// accept="image/*" makes iOS offer "Take Photo" *and* "Photo Library". (The alternative, adding the
// `capture` attribute, would jump straight to the camera and hide the library option.)
// `multiple` lets you pick several pages from the photo library at once.
import { useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { addPageFromPhoto } from '../db/libraryActions';

export default function UploadButton() {
  const navigate = useNavigate();
  const [savingCount, setSavingCount] = useState(0);

  async function handleFilesChosen(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ''; // reset, so choosing the same file again still triggers a change
    if (files.length === 0) return;

    setSavingCount(files.length);
    const savedIds: string[] = [];
    const failures: string[] = [];

    // One at a time, rather than all at once: each photo briefly needs a lot of memory while it's
    // being resized, and doing several in parallel can crash a phone's browser tab.
    for (const file of files) {
      try {
        savedIds.push(await addPageFromPhoto(file));
      } catch (error) {
        failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
      setSavingCount((n) => n - 1);
    }

    if (failures.length > 0) window.alert(`Some photos couldn’t be added:\n\n${failures.join('\n')}`);
    // Picked one photo → open it straight away. Picked several → stay in the library to see them all.
    if (files.length === 1 && savedIds.length === 1) navigate(`/pages/${savedIds[0]}`);
  }

  const isSaving = savingCount > 0;
  return (
    <label className="button primary" aria-disabled={isSaving}>
      {isSaving ? `Saving… (${savingCount} left)` : '+ Add page'}
      <input type="file" accept="image/*" multiple onChange={handleFilesChosen} disabled={isSaving} hidden />
    </label>
  );
}
