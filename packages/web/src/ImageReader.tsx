import type { GuideImage } from '@guide-shelf/core';
import { useState } from 'react';

/** Image guide (maps, charts). Fit to width by default; tap the image or the toggle for actual size, then pan by scrolling. */
export function ImageReader({ images, urls }: { images: GuideImage[]; urls: Map<string, string> }) {
  const [fit, setFit] = useState(true);
  return (
    <div>
      <div className="reader-bar">
        <label className="toggle"><input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /> fit width</label>
        {!urls.size && <small>not saved offline, loading from the site</small>}
      </div>
      {images.map((img) => (
        <figure key={img.url} className={fit ? 'img-guide fit' : 'img-guide full'}>
          <div className="img-scroll"><img src={urls.get(img.url) ?? img.url} alt={img.title ?? ''} onClick={() => setFit(!fit)} /></div>
          {images.length > 1 && img.title && <figcaption>{img.title}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
