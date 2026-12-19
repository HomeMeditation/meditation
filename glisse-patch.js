// Латка для Glisse 1.0.2 (MIT): лінза нижньої панелі рухається, як у «Мурмяу».
// Накладається під час збирання (сам пакет у node_modules не змінюємо).
// Якщо Glisse оновити і латка вже не підходить — збирання зупиниться з поясненням, а не тихо зламає панель.
//  1) пружина, якою лінза сідає на вкладку: 420 / 34 (як у «Мурмяу») замість 1024 / 58.9;
//     пружина, якою лінза йде за пальцем: 1400 / 75 (як у «Мурмяу») замість 2500 / 94;
//  2) на ходу лінза витягується вздовж руху й сплющується, як крапля (що швидше, то більше, до 30 %);
//     біля краю панелі тягнеться всередину;
//  3) лінза вміє трохи набухнути під пальцем: bar.__glisseSwell(true / false);
//  4) скло можна підняти й тримати піднятим без жесту (і під час зміни вкладки): bar.__glisseLift(true / false).
//  5) лінзу можна послати до вкладки ще до її вибору: bar.__glisseAim(номер); без номера — назад до вибраної.
//     Поки скло підняте, запізніла зміна вкладки від попереднього дотику лінзу назад не тягне.
// Усе це Glisse малює сам — рамка лінзи і скло завжди разом.

const FILE = /node_modules\/glisse\/dist\/index\.js$/;

const EDITS = [
  ['const REST = [\n\t1024,\n\t58.9,', 'const REST = [\n\t420,\n\t34,'],
  ['const DRAG = [\n\t2500,\n\t94,', 'const DRAG = [\n\t1400,\n\t75,'],
  [
`	const paint = () => {
		const { x, lift } = state;
		const sx = 1 + growX / width * lift;
		const sy = 1 + growY / height * lift;
		const transform = \`translateX(\${x}px) scale(\${sx}, \${sy})\`;`,
`	const drop = { x: 0, v: 0, t: 0, swell: 1, held: false, aim: -1 };
	const paint = () => {
		const { lift } = state;
		const now = performance.now(), dt = (now - drop.t) / 1000;
		if (dt > .004) { drop.v = dt < .1 ? (state.x - drop.x) / dt : 0; drop.x = state.x; drop.t = now; }
		const st = Math.abs(drop.v) < 20 || !slot ? 1 : 1 + Math.min(Math.abs(drop.v) / slot / 40, .3);
		const edge = clamp$1(state.x / (slot * (tabs.length - 1) || 1), 0, 1);
		const x = state.x + (.5 - edge) * width * (st - 1);
		const sx = (1 + growX / width * lift) * st * drop.swell;
		const sy = (1 + growY / height * lift) * (1 - (st - 1) * .45) * drop.swell;
		const transform = \`translateX(\${x}px) scale(\${sx}, \${sy})\`;`,
  ],
  [
`	const lift = createSpring(0, REST[2], REST[3], (value) => {
		state.lift = value;
		paint();
	});`,
`	const lift = createSpring(0, REST[2], REST[3], (value) => {
		state.lift = value;
		paint();
	});
	const swell = createSpring(1, 500, 30, (value) => {
		drop.swell = value;
		paint();
	});
	bar.__glisseSwell = (on) => swell.set(on ? 1.06 : 1);
	bar.__glisseAim = (i = -1) => {
		drop.aim = i;
		const to = i < 0 ? active : i;
		if (!gesture && to >= 0) x.set(to * slot);
	};
	bar.__glisseLift = (on) => {
		drop.held = on;
		if (on) {
			cancelAnimationFrame(settleFrame);
			settleFrame = 0;
			fit();
			bar.dataset.lifted = bar.dataset.refracting = lens.dataset.pressed = "";
		} else if (!gesture) {
			delete bar.dataset.lifted;
			delete lens.dataset.pressed;
		}
		lift.set(on || gesture ? 1 : 0);
	};`,
  ],
  ['if (show) move(active * slot, false, instant || !shown);', 'if (show) move((drop.held && drop.aim >= 0 ? drop.aim : active) * slot, false, instant || !shown);'],
  // поки скло тримаємо піднятим (__glisseLift), зміна вкладки його не опускає — лінза пливе піднятою
  ['lift.set(lifted ? 1 : 0, instant);', 'lift.set(lifted || drop.held ? 1 : 0, instant);'],
];

export default function glissePatch() {
  return {
    name: 'glisse-patch',
    enforce: 'pre',
    transform(code, id) {
      if (!FILE.test(id.split('?')[0])) return null;
      // Перемикач папок задає розмір вкладок через ці внутрішні змінні (styles.css, .folders)
      for (const v of ['--lg-tab-width:84px', '--lg-tab-height:32px']) if (!code.includes(v)) throw new Error(`У цій версії Glisse немає ${v}. Перевір .folders у styles.css.`);
      for (const [from, to] of EDITS) {
        const n = code.split(from).length - 1;
        if (n !== 1) throw new Error(`Латка Glisse не підходить до цієї версії пакета (знайдено ${n} місць для «${from.slice(0, 40)}…»). Див. glisse-patch.js.`);
        code = code.replace(from, () => to);
      }
      return { code, map: null };
    },
  };
}
