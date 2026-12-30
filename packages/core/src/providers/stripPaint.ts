/** Site colours the reader themes must win over: legacy attributes, and style declarations that paint (the border shorthands carry a colour). */
const COLOR_ATTRS = /^(bgcolor|color|text|link|vlink|alink|background|bordercolor)$/i;
const COLOR_DECL = /color|^background|^(border|outline)(-(top|right|bottom|left))?$|^(fill|stroke)$/i;

/** Leaves layout styles; drops site colours and inline handlers so the reader theme decides every colour. */
export function stripPaint(root: Element): void {
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) if (/^on/i.test(attr.name) || COLOR_ATTRS.test(attr.name)) el.removeAttribute(attr.name);
    const style = el.getAttribute('style');
    if (style === null) return;
    const layout = style.split(';').map((d) => d.trim()).filter((d) => d && !COLOR_DECL.test(d.split(':')[0]!)).join('; ');
    if (layout) el.setAttribute('style', layout); else el.removeAttribute('style');
  });
}
