import type { GuideImage } from '@game-guide-duo/core';
import { useState } from 'react';
import { type Chrome, ReaderBar } from './ReaderBar';

/** Image guide (maps, charts). Fit to width by default; tap the image for actual size, then pan by scrolling. */
export function ImageReader({ images, local, chrome }: { images: GuideImage[]; local: (url: string) => string | undefined; chrome: Chrome }) {
  const [fit, setFit] = useState(true);
  return (
    <div>
      <ReaderBar chrome={chrome} />
      {!images.some((img) => local(img.url)) && <p className="note">Not saved offline, loading from the site.</p>}
      {images.map((img) => (
        <figure key={img.url} className={fit ? 'img-guide fit' : 'img-guide full'}>
          <div className="img-scroll"><img src={local(img.url) ?? img.url} alt={img.title ?? ''} onClick={() => setFit(!fit)} /></div>
          {images.length > 1 && img.title && <figcaption>{img.title}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
