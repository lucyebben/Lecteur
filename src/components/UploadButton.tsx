// "Add page" button. It's a <label> wrapped around a hidden file input — the standard trick for
// styling a file picker, since the browser's own file button can't be styled.
//
// accept="image/*" makes iOS offer "Take Photo" *and* "Photo Library". (The alternative, adding the
// `capture` attribute, would jump straight to the camera and hide the library option.)
import type { ChangeEvent } from 'react';
import { comingSoon } from '../utils/comingSoon';

export default function UploadButton() {
  function handleFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // reset, so choosing the same file again still triggers a change
    if (!file) return;
    comingSoon(`Saving "${file.name}"`, 2);
  }

  return (
    <label className="button primary">
      + Add page
      <input type="file" accept="image/*" onChange={handleFileChosen} hidden />
    </label>
  );
}
