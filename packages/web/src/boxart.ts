import { Capacitor } from '@capacitor/core';
import { type BoxArtEntry, FetchHttpClient, ProxyHttpClient, libretroArt } from '@wutdo/core';
import { createDeviceHttp } from './deviceHttp';
import { hosted } from './hubLink';

/** For art and data on public hosts; the web app goes through its hub. */
export const publicHttp = () => (Capacitor.isNativePlatform() ? createDeviceHttp() : hosted ? new ProxyHttpClient('') : new FetchHttpClient());

// A chunk per platform; vite.hub.config.ts keeps them out of the service worker's precache.
const indexes = import.meta.glob<BoxArtEntry[]>('./boxart-index/*.json', { import: 'default' });

export const libretroCoverArt = libretroArt((slug) => indexes[`./boxart-index/${slug}.json`]!(), publicHttp());
