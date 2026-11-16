// The photo of the page, with a see-through layer on top that draws a box over each OCR word.
//
// How the boxes stay lined up: the overlay is an <svg> stretched over the image, whose viewBox uses the
// photo's own pixel size. So a word box stored as "x=100..250, y=140..170 in photo pixels" lands on
// the right spot however big or small the photo is displayed — the browser does the scaling for us.
import type { OcrWord, Phrase, StrokeSegment } from '../types/models';
import styles from './PagePhoto.module.css';

interface PagePhotoProps {
  imageUrl: string | undefined; // undefined for a moment while the stored photo is being opened
  width: number;
  height: number;
  words: OcrWord[];
  phrases: Phrase[];
  selectedPhraseId: string | null;
  showAllBoxes: boolean; // also outline words that aren't part of any phrase
  strokes: StrokeSegment[]; // pencil strokes to draw (empty = none)
  zoomed: boolean;
  onWordTap: (wordId: string) => void;
}

const BOX_PADDING = 3; // make tap targets a little bigger than the word itself

/** Below this OCR confidence, "Show all word boxes" outlines the word as doubtful. */
export const LOW_CONFIDENCE = 0.6;

export default function PagePhoto(props: PagePhotoProps) {
  const { imageUrl, width, height, words, phrases, selectedPhraseId, showAllBoxes, strokes, zoomed, onWordTap } =
    props;

  // Look-up table: word id → the phrase it belongs to (if any).
  const phraseOfWord = new Map<string, Phrase>();
  phrases.forEach((phrase) => phrase.wordIds.forEach((id) => phraseOfWord.set(id, phrase)));

  return (
    <div className={styles.scroller}>
      <div className={zoomed ? `${styles.frame} ${styles.zoomed}` : styles.frame}>
        <img src={imageUrl} width={width} height={height} alt="Photographed page" className={styles.image} />
        <svg viewBox={`0 0 ${width} ${height}`} className={styles.overlay}>
          {words.map((word) => {
            const phrase = phraseOfWord.get(word.id);
            let className = styles.word;
            if (phrase) className += ' ' + (phrase.id === selectedPhraseId ? styles.selected : styles.marked);
            else if (showAllBoxes)
              className += ' ' + (word.confidence < LOW_CONFIDENCE ? styles.doubtful : styles.outlined);

            return (
              <rect
                key={word.id}
                x={word.bbox.x0 - BOX_PADDING}
                y={word.bbox.y0 - BOX_PADDING}
                width={word.bbox.x1 - word.bbox.x0 + BOX_PADDING * 2}
                height={word.bbox.y1 - word.bbox.y0 + BOX_PADDING * 2}
                rx={4}
                className={className}
                onClick={() => onWordTap(word.id)}
              >
                <title>{`${word.text} (${Math.round(word.confidence * 100)}% sure)`}</title>
              </rect>
            );
          })}
          {/* Pencil strokes on top, but not catching taps, so the words underneath stay tappable. */}
          {strokes.map((stroke, i) => (
            <line
              key={i}
              x1={stroke.x0}
              y1={stroke.y0}
              x2={stroke.x1}
              y2={stroke.y1}
              strokeWidth={Math.max(3, stroke.thickness + 2)}
              className={styles.stroke}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
