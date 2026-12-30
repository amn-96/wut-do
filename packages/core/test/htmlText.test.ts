import { describe, expect, it } from 'vitest';
import { type ViewDoc, chunkGuide, chunkQuote, htmlToText } from '../src';

const icon = (alt: string) => `<img src="x.png" alt="${alt}">`;

describe('htmlToText tables', () => {
  it('keeps a row on one line with each value under its column, stacked and icon-only headers included', () => {
    const text = htmlToText(`<table><tbody><tr><th>Wild</th></tr><tr><td><table><tbody>
      <tr><th rowspan="2">Pokémon</th><th rowspan="2">Levels</th><th colspan="2">Rate</th></tr>
      <tr><th>${icon('Morning')}</th><th>${icon('Night')}</th></tr>
      <tr><td><table><tbody><tr><th>${icon('Zubat')}</th><td>Zubat</td></tr></tbody></table></td><td>3</td><td>0%</td><td>10%</td></tr>
      <tr><td>Starly</td><td>4-6</td><td colspan="2">25%</td></tr>
    </tbody></table></td></tr></tbody></table>`);
    expect(text).toBe('Wild\nPokémon: Zubat; Levels: 3; Rate Morning: 0%; Rate Night: 10%\nPokémon: Starly; Levels: 4-6; Rate: 25%');
  });

  it('repeats a cell that spans rows, and reads an icon only where there are no words', () => {
    const text = htmlToText(`<table><tbody><tr><th>Trainer</th><th>Pokémon</th><th>Held</th></tr>
      <tr><td rowspan="2">Darius</td><td>Geodude</td><td>${icon('Oran Berry')}</td></tr>
      <tr><td>Onix</td><td>&#160;</td></tr></tbody></table>`);
    expect(text).toBe('Trainer: Darius; Pokémon: Geodude; Held: Oran Berry\nTrainer: Darius; Pokémon: Onix');
  });

  it('reads a marked block as one line, and leaves prose as it was', () => {
    expect(htmlToText('<p>Before<br>after &amp; more</p><div data-line=""><div>Type:</div><div>Rock</div><div>Ability:</div><div>Sturdy</div></div>'))
      .toBe('Before\nafter & more\nType: Rock, Ability: Sturdy');
  });

  it('keeps a layout table with long cells on separate lines', () => {
    const long = 'Go north and talk to the guard twice before you try the gate again, then head back south. '.repeat(2).trim();
    expect(htmlToText(`<table><tbody><tr><td><p>${long}</p><p>Then rest.</p></td><td>Map</td></tr></tbody></table>`)).toBe(`${long}\nThen rest.\nMap`);
  });
});

it('sends a found table row to its own name, not to a column header or a repeated value', () => {
  const rows = ['Zubat', 'Starly', 'Bidoof'].map((name) => `<tr><td><a>${name}</a></td><td><a>Grass</a></td></tr>`).join('');
  const html = `<table><tr><th>Pokémon</th><th>Location</th></tr>${rows}</table>`;
  const doc: ViewDoc = { kind: 'html', html, baseUrl: '' };
  expect(chunkQuote(doc, chunkGuide(doc)[0]!, 'where is Starly')).toBe('Starly');
});
