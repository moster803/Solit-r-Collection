/**
 * Court figures, style A "Klassisch modern" (own drawings): König (fk), Dame (fq), Bube (fj).
 *
 * Figure coordinates 0..100 × 0..100, figure centred on x = 50, crown top at y ≈ 2, chin at
 * y ≈ 49, shoulders at y ≈ 50. Each symbol is a half-figure (head, headdress, shoulders, robe,
 * held attribute). Colours: I = currentColor (suit ink), A = var(--court-accent),
 * F = var(--face); tints are currentColor with fill-opacity. Outlines are always ink.
 * The symbols are written into index.html at build time (sprite.ts, vite.config.ts).
 */
const I = 'currentColor';
const A = 'var(--court-accent)';
const F = 'var(--face)';
// Custom properties set on the <use> of the big-card picture (card-art.ts, COURT_CN_FIGURE): the body
// stretches sideways (broad shoulders) and the held attribute with its hand moves towards the head
// column, clear of the cartouche's concave corners. Without them (phones) both are 1 / 0.
const BW = 'transform:scaleX(var(--court-bw,1));transform-origin:50px 0';
const AX = 'transform:translateX(var(--court-ax,0px))';

const FACE_D = 'M39.6 34c0-8.4 4.4-13.4 10.4-13.4S60.4 25.6 60.4 34c0 9.2-4.4 15-10.4 15S39.6 43.2 39.6 34z';
const NECK = `<path d="M45.6 44h8.8v9h-8.8z" fill="${F}"/>`;

/** König: pointed crown with pearls, full beard, ermine collar, brass placket, orb sceptre. */
export const K = `
<symbol id="fk" viewBox="0 0 100 100" overflow="visible">
 <g stroke="${I}" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
  <g style="${BW}">
  <path d="M4 101C5 72 17 56 38 50h24c21 6 33 22 34 51z" fill="${I}"/>
  <path d="M12 101c1-12 4-21 9-28M88 101c-1-12-4-21-9-28" fill="none" stroke="${A}" stroke-width="1.2"/>
  <path d="M44.5 54h11l3 47h-17z" fill="${A}"/>
  <path d="M50 64.5l2.6 3.6-2.6 3.6-2.6-3.6zM50 77.5l2.6 3.6-2.6 3.6-2.6-3.6z" fill="${I}" stroke="none"/>
  </g>
  <path d="M37 30c-2 10-1 16 2 21h22c3-5 4-11 2-21z" fill="${I}"/>
  ${NECK}
  <path d="${FACE_D}" fill="${F}"/>
  <g style="${BW}">
  <path d="M24 57c8-6.4 16-9.6 26-9.6s18 3.2 26 9.6l-2.4 3.6c-7-4.2-14.6-6.2-23.6-6.2s-16.6 2-23.6 6.2z" fill="${F}"/>
  <path d="M29.7 53.8h1.4v3l-.7 1.2-.7-1.2zM38.9 50.2h1.4v3l-.7 1.2-.7-1.2zM59.7 50.2h1.4v3l-.7 1.2-.7-1.2zM68.9 53.8h1.4v3l-.7 1.2-.7-1.2z" fill="${I}" stroke="none"/>
  </g>
  <path d="M39.8 36.5c.6 10 4.4 17.5 10.2 20 5.8-2.5 9.6-10 10.2-20-1.8 4.6-5 6.6-10.2 6.6s-8.4-2-10.2-6.6z" fill="${I}"/>
  <path d="M44 43.6c2.2-1.8 4.4-1.6 6-.4 1.6-1.2 3.8-1.4 6 .4-2 1.4-4 1.6-6 .8-2 .8-4 .6-6-.8z" fill="${I}" stroke="${F}" stroke-width=".7"/>
  <path d="M47.6 47h4.8" stroke="${F}" stroke-width="1"/>
  <path d="M43.4 30.4q2.2-1.4 4.4 0M52.2 30.4q2.2-1.4 4.4 0M50 33.2v6l-1.6.6" fill="none" stroke-width="1.1"/>
  <circle cx="45.6" cy="33.8" r="1.15" fill="${I}" stroke="none"/><circle cx="54.4" cy="33.8" r="1.15" fill="${I}" stroke="none"/>
  <path d="M38.5 21c0-7 5-11 11.5-11s11.5 4 11.5 11z" fill="${I}" fill-opacity=".3"/>
  <path d="M37.6 22 35.4 8.6l7.4 6.6L50 5l7.2 10.2 7.4-6.6L62.4 22z" fill="${A}"/>
  <path d="M37 21.4h26v6.4H37z" fill="${A}"/>
  <path d="M50 22.6l2.2 2-2.2 2-2.2-2z" fill="${F}" stroke-width=".9"/>
  <circle cx="42.6" cy="24.6" r="1.2" fill="${I}" stroke="none"/><circle cx="57.4" cy="24.6" r="1.2" fill="${I}" stroke="none"/>
  <circle cx="35.4" cy="7.4" r="2" fill="${F}"/><circle cx="50" cy="3.6" r="2" fill="${F}"/><circle cx="64.6" cy="7.4" r="2" fill="${F}"/>
  <g style="${AX}">
  <path d="M69.6 98 72.8 27h3l-3.2 71z" fill="${A}"/>
  <path d="M71.4 30.6h5.8" fill="none"/>
  <circle cx="74.6" cy="22" r="4.6" fill="${A}"/>
  <path d="M70 22h9.2M74.6 17.4v9.2" fill="none" stroke-width="1"/>
  <path d="M74.6 8.6l1.1 3.4 2.6.6-2.6.8-1.1 3.6-1.1-3.6-2.6-.8 2.6-.6z" fill="${I}" stroke-width=".8"/>
  <path d="M62.6 71c1.6-4.4 4.4-7.2 7.8-8.4l4.6 2.4c-.8 3.8-3.6 6.8-7.4 8.2z" fill="${I}" stroke="${A}" stroke-width="1.2"/>
  <ellipse cx="72.6" cy="62.4" rx="4.2" ry="3.4" fill="${F}"/>
  </g>
 </g>
</symbol>`;

/** Dame: coronet with pearls, long hair falling over the shoulders, pale gown with brass puffs and stomacher, rose. */
export const Q = `
<symbol id="fq" viewBox="0 0 100 100" overflow="visible">
 <g stroke="${I}" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
  <path d="M37.4 24c-4 8-4.4 16-3.6 22h32.4c.8-6 .4-14-3.6-22z" fill="${I}"/>
  <g style="${BW}">
  <path d="M7 101c1-24 12-40 31-48l12 9 12-9c19 8 30 24 31 48z" fill="${F}"/>
  <path d="M7 101c1-24 12-40 31-48l12 9 12-9c19 8 30 24 31 48z" fill="${I}" fill-opacity=".3"/>
  <path d="M14.6 71c.8-7.6 5-13.6 12-17 5 1.6 8 5.4 8.8 11-7.4.6-14.4 2.6-20.8 6zM85.4 71c-.8-7.6-5-13.6-12-17-5 1.6-8 5.4-8.8 11 7.4.6 14.4 2.6 20.8 6z" fill="${A}" stroke-width="1.1"/>
  <path d="M43.4 65.6 50 62l6.6 3.6-2.4 35.4h-8.4z" fill="${A}"/>
  <path d="M50 69.4l2 2.6-2 2.6-2-2.6zM50 79l2 2.6-2 2.6-2-2.6z" fill="${I}" stroke="none"/>
  <path d="M45.8 44h8.4v4.4c3 1.6 6 3 8.2 4.6C58 59.6 54 62 50 62s-8-2.4-12.4-9c2.2-1.6 5.2-3 8.2-4.6z" fill="${F}"/>
  <path d="M37.6 53C42 59.6 46 62 50 62s8-2.4 12.4-9" fill="none" stroke="${A}" stroke-width="2.4"/>
  <path d="M45.2 48.2q4.8 4.6 9.6 0" fill="none" stroke="${A}" stroke-width="1.4"/>
  <circle cx="50" cy="52" r="1.6" fill="${A}" stroke-width=".9"/>
  </g>
  <path d="M40 34c0-8.2 4.2-13.2 10-13.2S60 25.8 60 34c0 9-4.2 14.6-10 14.6S40 43 40 34z" fill="${F}"/>
  <path d="M39.4 35c-1-9 3.6-15.2 10.6-15.2S61.6 26 60.6 35c-1.8-5.2-3.6-8-6.6-9.2-1.6 1.6-3.2 2.2-4 2.2s-2.4-.6-4-2.2c-3 1.2-4.8 4-6.6 9.2z" fill="${I}"/>
  <path d="M39.6 31c-2.6 9-2.8 17-6.4 23.4-1.4 2.6-3.6 4.6-6.4 6.4 4.4 1.4 9.4.6 12.4-2.6 3.2-3.6 3.6-10.6 1.8-17.8z" fill="${I}"/>
  <path d="M60.4 31c2.6 9 2.8 17 6.4 23.4 1.4 2.6 3.6 4.6 6.4 6.4-4.4 1.4-9.4.6-12.4-2.6-3.2-3.6-3.6-10.6-1.8-17.8z" fill="${I}"/>
  <path d="M43.6 31.8q2-1 4 0M52.4 31.8q2-1 4 0" fill="none" stroke-width=".9"/>
  <path d="M44 34.6q1.6-1.4 3.2 0M52.8 34.6q1.6-1.4 3.2 0" fill="none" stroke-width="1.2"/>
  <path d="M50 35.6v4.4h-1.2" fill="none" stroke-width=".9"/>
  <path d="M47.4 43.2q2.6 1.8 5.2 0-2.6-.8-5.2 0z" fill="${I}" stroke-width=".8"/>
  <path d="M39.6 20.8C38.8 15.6 41 13.4 43 13.2c.4 2.2 1 4 2 5.4.6-5.2 2.4-9 5-11.6 2.6 2.6 4.4 6.4 5 11.6 1-1.4 1.6-3.2 2-5.4 2 .2 4.2 2.4 3.4 7.6z" fill="${A}"/>
  <path d="M39 20.4c3.4-1.4 7-2 11-2s7.6.6 11 2l-.8 4c-3.2-1.2-6.6-1.8-10.2-1.8s-7 .6-10.2 1.8z" fill="${A}"/>
  <path d="M50 13l1.6 2.4L50 17.8l-1.6-2.4z" fill="${I}" stroke="none"/>
  <circle cx="43" cy="12.4" r="1.5" fill="${F}" stroke-width=".9"/><circle cx="50" cy="5.8" r="1.7" fill="${F}" stroke-width=".9"/><circle cx="57" cy="12.4" r="1.5" fill="${F}" stroke-width=".9"/>
  <circle cx="44.4" cy="21.6" r=".9" fill="${F}" stroke="none"/><circle cx="50" cy="21" r=".9" fill="${F}" stroke="none"/><circle cx="55.6" cy="21.6" r=".9" fill="${F}" stroke="none"/>
  <g style="${AX}">
  <path d="M65.6 72c1.6-9 3.6-18 7.2-25" fill="none" stroke-width="1.5"/>
  <path d="M68.4 55c3.6-4 7.6-5 10.4-4.6-1.6 3.6-5.4 6-10.4 4.6z" fill="${A}" stroke-width="1"/>
  <g fill="${A}"><circle cx="73" cy="35.2" r="4.3"/><circle cx="77.6" cy="38.5" r="4.3"/><circle cx="75.8" cy="43.9" r="4.3"/><circle cx="70.2" cy="43.9" r="4.3"/><circle cx="68.4" cy="38.5" r="4.3"/></g>
  <circle cx="73" cy="40.4" r="2.8" fill="${F}"/><circle cx="73" cy="40.4" r="1.1" fill="${I}" stroke="none"/>
  <path d="M61.2 73c.6-3.6 2.4-6 5-7l4.6 2c-.6 3.4-2.6 6-5.6 7.2z" fill="${A}" stroke-width="1"/>
  <ellipse cx="67.4" cy="66.2" rx="4" ry="3.3" fill="${F}"/>
  </g>
 </g>
</symbol>`;

/** Bube: brimmed cap with a plume, short hair, flat white collar, parti-coloured tunic, halberd. */
export const J = `
<symbol id="fj" viewBox="0 0 100 100" overflow="visible">
 <g stroke="${I}" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
  ${NECK}
  <g style="${BW}">
  <path d="M5 101c1-24 13-40 35-47h20c22 7 34 23 35 47z" fill="${I}"/>
  <path d="M50 54h10c22 7 34 23 35 47H50z" fill="${A}"/>
  <path d="M50 54v47" fill="none"/>
  <path d="M57 66l4 4-4 4-4-4zM57 80l4 4-4 4-4-4z" fill="${I}" stroke="none"/>
  <path d="M43 66l4 4-4 4-4-4zM43 80l4 4-4 4-4-4z" fill="${A}" stroke="none"/>
  <path d="M34 53.4c5 3 10 4.4 16 4.4s11-1.4 16-4.4l-1 4.8c-4.8 2.2-9.4 3-15 3s-10.2-.8-15-3z" fill="${F}"/>
  <path d="M35.4 55.6c4.4 2.4 9 3.6 14.6 3.6s10.2-1.2 14.6-3.6" fill="none"/>
  </g>
  <g style="${AX}">
  <path d="M77.2 101V28h3.2v73z" fill="${A}"/>
  <path d="M78.8 10.6l2.6 9.4h-5.2z" fill="${F}"/>
  <path d="M80.4 21.4c5.6 1.4 8.4 5.6 8 11.6-3-2-5.2-2.8-8-2.8z" fill="${F}"/>
  <path d="M77.2 23.2l-6 3.2 6 2.2z" fill="${I}"/>
  <path d="M76.4 20h4.8v2.8h-4.8z" fill="${I}"/>
  <path d="M75.8 37h6v3h-6z" fill="${A}"/>
  <path d="M70.4 72.4c1.6-4.8 3.6-7.6 6.6-9l3.6 2.6c-1 4.4-3.4 7.6-6.6 9z" fill="${I}" stroke="${A}" stroke-width="1.2"/>
  <ellipse cx="78.8" cy="64" rx="3.8" ry="3.4" fill="${F}"/>
  </g>
  <path d="M38.6 28c-1.6 6-1.2 11.4 1.2 15 1.8-.2 3-1.4 3.4-3.2l-.6-9.6h14.8l-.6 9.6c.4 1.8 1.6 3 3.4 3.2 2.4-3.6 2.8-9 1.2-15z" fill="${I}"/>
  <path d="M40.2 33.4c0-7.8 4.2-12.4 9.8-12.4s9.8 4.6 9.8 12.4c0 8.8-4.2 14.4-9.8 14.4S40.2 42.2 40.2 33.4z" fill="${F}"/>
  <path d="M40 33c.8-3.6 3.4-5.6 6.4-6.4l7 1.6c3 .6 5.6 2.4 6.6 5-.4-6-3-10-8-11.2-6.4-1.4-11.6 3-12 11z" fill="${I}"/>
  <path d="M43.8 31.4q1.8-1 3.6 0M52.6 31.4q1.8-1 3.6 0" fill="none" stroke-width=".9"/>
  <circle cx="45.6" cy="34.4" r="1.05" fill="${I}" stroke="none"/><circle cx="54.4" cy="34.4" r="1.05" fill="${I}" stroke="none"/>
  <path d="M50 35.2v4.2h-1.2M47.4 42.6q2.6 1.6 5.2 0" fill="none" stroke-width=".9"/>
  <path d="M32.4 26.4c-2-8 6-14.8 17.4-14.8 10.8 0 18.4 4.6 19.8 11.8-12-.2-25.2.8-37.2 3z" fill="${A}"/>
  <path d="M32 26.2c12-2.2 25.2-3.2 37.8-3l-.4 3.6c-12.2 0-25.2 1-37 3.2z" fill="${I}"/>
  <g transform="translate(0 1.5) rotate(8 45 16)">
  <path d="M46.6 15.6C44 9 39 4 30.6 1c1.2 6.6 5.6 11.8 12.6 16.6z" fill="${F}"/>
  <path d="M44.6 15.6C41 9.6 37 5 31.6 2" fill="none" stroke-width=".9"/>
  <path d="M36 4.6l-.4 3.6M40 8.4l-.6 3.2" fill="none" stroke-width=".8"/>
  </g>
  <circle cx="45" cy="16.8" r="2" fill="${I}" stroke="none"/>
 </g>
</symbol>`;
