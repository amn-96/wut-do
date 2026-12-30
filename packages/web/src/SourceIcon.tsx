import bulbapedia from './sources/bulbapedia.png';
import gamefaqs from './sources/gamefaqs.svg';
import neoseeker from './sources/neoseeker.png';
import pixelguides from './sources/pixelguides.svg';
import retroachievements from './sources/retroachievements.svg';
import steam from './sources/steam.svg';
import zeldadungeon from './sources/zeldadungeon.png';

const LOGOS: Record<string, string> = { bulbapedia, gamefaqs, neoseeker, pixelguides, retroachievements, steam, zeldadungeon };

/** A guide site's logo. `label` names it where no text beside it does. */
export const SourceIcon = ({ id, label = '' }: { id: string; label?: string }) => <img className={`source-icon ${id}`} src={LOGOS[id]} alt={label} title={label || undefined} draggable={false} />;
