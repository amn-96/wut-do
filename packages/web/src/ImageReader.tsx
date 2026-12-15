import type { GuideImage } from '@guide-shelf/core';
import { useState } from 'react';
import { Icon } from './Icon';
import { type Chrome, ReaderBar } from './ReaderBar';

/** Image guide (maps, charts). Fit to width by default; tap the image or the toggle for actual size, then pan by scrolling. */
export function ImageReader({ images, urls, chrome }: { images: GuideImage[]; urls: Map<string, string>; chrome: Chrome }) {
  const [fit, setFit] = useState(true);
  return (
    <div>
      <ReaderBar
        chrome={{ ...chrome, controls: null }}
        actions={<button className="icon-btn" onClick={() => setFit(!fit)} aria-label={fit ? 'Actual size' : 'Fit to width'}><Icon name={fit ? 'zoom_in' : 'fit_screen'} /></button>}
      />
      {!urls.size && <p className="note">Not saved offline, loading from the site.</p>}
      {images.map((img) => (
        <figure key={img.url} className={fit ? 'img-guide fit' : 'img-guide full'}>
          <div className="img-scroll"><img src={urls.get(img.url) ?? img.url} alt={img.title ?? ''} onClick={() => setFit(!fit)} /></div>
          {images.length > 1 && img.title && <figcaption>{img.title}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
