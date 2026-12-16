export const HEROES = [
  { id: 'sonic', name: 'Соник', accent: '#459cff' },
  { id: 'tails', name: 'Тейлз', accent: '#ffb34e' },
  { id: 'knuckles', name: 'Наклз', accent: '#ff6176' },
  { id: 'shadow', name: 'Шедоу', accent: '#f67d7f' },
  { id: 'amy', name: 'Эми Роуз', accent: '#ff8bcc' },
] as const;

export type HeroId = (typeof HEROES)[number]['id'];

export function drawGuestHero(
  ctx: CanvasRenderingContext2D,
  id: Exclude<HeroId, 'sonic'>,
  x: number,
  ground: number,
  jumpOffset: number,
  tick: number,
) {
  const scale = 2;
  const white = '#fff5e3', skin = '#f6bc89', ink = '#161c33';
  const step = jumpOffset < -6 ? 0 : Math.floor(tick * 12) % 2 * 2;
  const p = (color: string, a: number, b: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(a * scale, b * scale, w * scale, h * scale);
  };
  ctx.save();
  ctx.translate(Math.round(x), Math.round(ground + jumpOffset - 58));

  if (id === 'tails') {
    // Tall fox ears and two separated white-tipped tails.
    p('#b85b19', 0, 15, 11, 5); p('#e88c2a', 2, 14, 11, 4); p(white, 0, 14, 4, 4);
    p('#b85b19', 0, 21, 11, 4); p('#ffbb4e', 2, 20, 10, 4); p(white, 0, 22, 4, 3);
    p('#e98a2c', 8, 2, 4, 10); p('#ffbd50', 18, 0, 4, 10);
    p(white, 9, 4, 2, 4); p(white, 19, 3, 2, 4);
    p('#fba437', 7, 7, 16, 11); p('#ffc568', 12, 6, 9, 4);
    p(white, 6, 14, 4, 4); p(white, 13, 14, 12, 5);
    p('#fba437', 9, 18, 11, 7); p(white, 15, 19, 5, 5); p(white, 7, 21, 5, 4);
    p(white, 17, 9, 5, 7); p('#3d70ad', 20, 10, 2, 5); p(ink, 23, 14, 3, 2);
    p('#e3404c', 6 + step, 26, 10, 3); p('#e3404c', 14 - step, 27, 11, 3);
    p(white, 11 + step, 26, 5, 2); p(white, 20 - step, 27, 5, 2);
  } else if (id === 'knuckles') {
    // Long red quills, crescent chest mark, and blocky spiked glove.
    p('#9b1d38', 3, 9, 9, 11); p('#ba2741', 4, 13, 4, 9); p('#9b1d38', 9, 15, 4, 8);
    p('#eb4054', 6, 6, 16, 11); p('#ff6671', 10, 4, 9, 4);
    p('#e23652', 10, 17, 12, 8); p(white, 13, 18, 7, 2); p(white, 15, 20, 3, 1);
    p(skin, 15, 13, 10, 5); p(white, 16, 8, 6, 6); p('#6b52ad', 20, 10, 2, 4); p(ink, 23, 13, 3, 2);
    p(white, 4, 20, 7, 5); p('#cadbec', 2, 21, 3, 2); p(white, 3, 19, 3, 2);
    p('#3bb881', 6 + step, 25, 9, 2); p('#35a775', 14 - step, 26, 8, 2);
    p('#f24a41', 5 + step, 27, 11, 2); p('#f24a41', 13 - step, 28, 12, 2);
    p('#ffda50', 12 + step, 27, 4, 2); p('#ffda50', 21 - step, 28, 4, 2);
  } else if (id === 'shadow') {
    // Upturned quills, red stripes and gold hover-shoe cuffs.
    p('#24243a', 0, 2, 5, 5); p('#24243a', 3, 5, 10, 10); p('#25253b', 9, 1, 5, 10);
    p('#33344b', 8, 6, 15, 13); p('#24243a', 4, 14, 12, 5);
    p('#dd314d', 1, 3, 3, 2); p('#dc304a', 4, 6, 3, 3); p('#ed3b52', 10, 2, 2, 7);
    p(skin, 14, 14, 11, 4); p(white, 17, 9, 5, 5); p('#d73449', 20, 10, 2, 4); p(ink, 23, 14, 3, 2);
    p('#25253b', 9, 18, 12, 8); p(white, 13, 19, 7, 3); p(white, 15, 22, 3, 2);
    p(white, 5, 21, 6, 4); p('#ffd259', 10, 22, 2, 3);
    p('#f6cb59', 7 + step, 25, 5, 2); p('#f6cb59', 16 - step, 26, 4, 2);
    p(white, 5 + step, 27, 11, 2); p(white, 13 - step, 28, 12, 2);
    p('#e5324b', 12 + step, 27, 4, 2); p('#e5324b', 21 - step, 28, 4, 2);
  } else {
    // Pink bob, red headband and dress, tall boots.
    p('#ca4c88', 4, 8, 8, 10); p('#d95a97', 6, 13, 7, 6);
    p('#f378b9', 7, 5, 15, 12); p('#fb9fcd', 10, 3, 10, 6);
    p('#dc3850', 8, 5, 12, 2); p('#dc3850', 6, 6, 3, 5);
    p(skin, 14, 12, 11, 5); p(white, 17, 8, 5, 6); p('#2b906c', 20, 9, 2, 5); p(ink, 23, 13, 3, 2);
    p('#ed4771', 10, 17, 10, 6); p('#d93962', 7, 21, 15, 4); p('#ffe4ee', 7, 24, 15, 1);
    p(white, 4, 20, 6, 4); p('#ffcc57', 9, 20, 2, 3);
    p('#d62d53', 8 + step, 25, 6, 4); p('#d62d53', 15 - step, 26, 7, 4);
    p(white, 10 + step, 25, 2, 3); p(white, 18 - step, 26, 2, 3);
    p('#d62d53', 7 + step, 28, 9, 2); p('#d62d53', 14 - step, 29, 11, 1);
  }
  ctx.restore();
}
