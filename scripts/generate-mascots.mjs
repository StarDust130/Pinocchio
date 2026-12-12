import { mkdirSync, writeFileSync } from "node:fs";

const folder = new URL("../public/mascot/", import.meta.url);
mkdirSync(new URL("static/", folder), { recursive: true });

const line = "#38291f";
const pale = "#efb77d";
const wood = "#d79257";
const green = "#4e7152";
const rust = "#b74e3b";
const cream = "#f7e4ba";
const joint = '<circle r="2.4" fill="#eed3a6" stroke-width="1.4"/>';
const hand = `<path fill="${pale}" d="M-6-6c-3-2-5 1-3 5l4 6c4 4 12 1 13-4 1-3-1-7-3-7l-2 4-1-8c-2-3-4-1-4 1v5l-2-5c-2-2-4-1-3 2z"/>`;
const eyes = {
  smile: '<path fill="none" d="M94 66q3-5 6 0m15 0q3-5 6 0"/>',
  study:
    '<ellipse cx="98" cy="68" rx="2.2" ry="3"/><ellipse cx="118" cy="68" rx="2.2" ry="3"/>',
  normal:
    '<ellipse cx="98" cy="65" rx="2.3" ry="3.3"/><ellipse cx="118" cy="65" rx="2.3" ry="3.3"/>',
  surprise:
    '<ellipse cx="98" cy="65" rx="3" ry="4.5"/><ellipse cx="119" cy="65" rx="3" ry="4.5"/>',
};
const mouths = {
  smile:
    '<path fill="#8c4134" d="M101 86q9 3 17-2-4 13-12 9z"/><path d="m106 89 7-.5" stroke="#f3c695" stroke-width="1.3"/>',
  study: '<path fill="none" d="M104 88q6-2 12-1"/>',
  normal: '<path fill="none" d="M104 86q7 5 13-1"/>',
  surprise: '<ellipse cx="111" cy="89" rx="4.5" ry="5.5" fill="#8c4134"/>',
};

const torso = `
  <path fill="#765841" d="M90 147l-2 20 10 18 9-4-5-18 2-15zm24 0 2 19-3 15 10 5 6-19-2-21z"/>
  <path fill="${pale}" d="M91 166l7 17 8-4-5-16zm27-3-4 17 9 4 5-17z"/>
  <path fill="#654132" d="M99 178c-3 1-3 6-2 7-5-2-10 1-12 5q-1 5 7 5l18-1c5-2 1-11-2-14zm17 1c-4 2-5 7-4 12q2 4 9 4h16q8-3 2-7l-14-4-2-5z"/>
  <path fill="none" stroke="#c79265" stroke-width="1.4" d="m87 191 20-.8m8 1 23 1"/>
  <path fill="${wood}" d="M102 101l-1 14 15 1 2-15"/>
  <path fill="${green}" d="M94 108q-7 1-13 7l7 12-2 22q23 11 46-2l-4-20 7-12q-5-5-15-7-11 9-26 0z"/>
  <path fill="none" stroke="#87a17a" stroke-width="1.3" d="m89 143 11 3m21 1 7-3m-33-24-3 15m31-15 4 14"/>
  <path fill="${rust}" d="M97 105q8 5 23-1l3 8-11 6-10-2-8-4z"/>
  <path fill="${rust}" d="M113 114q3 9 17 10l-3-8-7-5z"/>
  <path fill="${cream}" stroke-width="1.2" d="M112 126a2 2 0 1 0 0 .1m0 9a2 2 0 1 0 0 .1m0 9a2 2 0 1 0 0 .1"/>
`;

function arm(path, x, y, rotation = 0, extra = "") {
  return `<path d="${path}" fill="none" stroke-width="12"/><path d="${path}" fill="none" stroke="${wood}" stroke-width="8"/><g transform="translate(${x} ${y}) rotate(${rotation})">${hand}${extra}</g>`;
}
const lowLeft = arm("M86 118Q77 128 78 144l1 4", 79, 150, 182);
const lowRight = arm("M130 118q10 8 12 24l1 6", 144, 150, 178);
const poses = {
  welcome: {
    face: "smile",
    box: "38 17 120 181",
    arms: `<g class="wave">${arm("M86 118Q70 117 63 100l-1-7", 62, 88, -13)}</g>${lowRight}`,
  },
  thinking: {
    face: "study",
    box: "62 17 91 181",
    arms: `${arm("M86 118l-11 19 17 4", 91, 141, 105)}${arm("M130 118l12 16-10 8", 131, 141, -85)}`,
    prop: `<g class="paper"><path fill="${cream}" d="m88 119 39-3 7 31-43 5z"/><path fill="none" stroke="#966a48" stroke-width="1.5" d="m96 129 23-2m-22 8 19-2m-18 8 24-3"/></g>`,
  },
  verified: {
    face: "smile",
    box: "44 17 121 181",
    arms: `<g class="cheer">${arm("M86 118Q72 110 66 94", 66, 90, -16)}${arm("M130 118q15-8 19-26", 150, 87, 20)}</g>`,
  },
  contradiction: {
    face: "surprise",
    box: "62 17 139 181",
    arms: lowLeft + lowRight,
    nose: true,
  },
  "missing-proof": {
    face: "study",
    box: "62 17 137 181",
    arms: lowLeft + arm("M130 118q16 4 26-10", 155, 105, 39),
    prop: `<g class="lens"><path d="m157 104 12-17" stroke-width="6"/><circle cx="176" cy="76" r="14" fill="#f0d8a5" fill-opacity=".82"/><path fill="none" stroke="#fff0cf" d="M167 76q1-7 7-8"/></g>`,
  },
  uncertain: {
    face: "study",
    box: "55 12 107 186",
    arms: arm("M86 118q-12 3-15-12l-1-15", 70, 87, 24) + lowRight,
    tilt: true,
  },
  empty: { face: "normal", box: "62 17 96 181", arms: lowLeft + lowRight },
  error: {
    face: "surprise",
    box: "47 9 123 189",
    arms:
      arm("M86 118q-11-3-19-15", 64, 99, -25) +
      arm("M130 118q12-2 20-16", 153, 98, 34),
    recoil: true,
  },
};

const animation = `
.wave{transform-origin:86px 118px;animation:wave 1.2s ease-in-out 2}
.cheer{transform-origin:110px 117px;animation:cheer .52s ease-in-out 3 alternate}
.paper{transform-origin:110px 142px;animation:look 1.2s ease-in-out 2 alternate}
.nose{transform-origin:118px 76px;animation:grow 1.3s ease-out both}
.lens{transform-origin:156px 104px;animation:look .85s ease-in-out 3 alternate}
.tilt{transform-origin:109px 100px;animation:look .9s ease-in-out 2 alternate}
.recoil{transform-origin:109px 103px;animation:recoil .6s ease-out}
.blink{transform-origin:108px 66px;animation:blink 2.8s ease-in-out 1}
@keyframes wave{0%,100%{transform:rotate(0)}25%,75%{transform:rotate(-12deg)}50%{transform:rotate(13deg)}}
@keyframes cheer{to{transform:rotate(-7deg) translateY(-2px)}}
@keyframes look{to{transform:rotate(7deg)}}
@keyframes grow{from{transform:scaleX(.34)}to{transform:scaleX(1)}}
@keyframes recoil{30%{transform:translateY(-5px) rotate(-4deg)}}
@keyframes blink{0%,90%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
`;

function head(pose, showNose = true) {
  const nose = pose.nose
    ? "M118 72q37-2 72 1 13 5 2 12l-74-4"
    : "M118 72q14-2 23 1 7 5 0 10l-23-2";
  return `<g class="${pose.tilt ? "tilt" : pose.recoil ? "recoil" : ""}">
    <path fill="${wood}" d="M80 71q-11-8-14 4 1 10 14 8l2-2m52-11q11-6 15 3-1 11-15 10"/>
    <path fill="${pale}" d="M80 56q2-21 25-24 25 0 30 20l2 24q-3 29-27 30-29-2-32-26z"/>
    <path fill="#c38451" d="M79 51q1-13 16-19l18-4 17 7-3 12-12 4 3-7-10 9 2-7-16 12-4-5-10 9z"/>
    <path fill="none" stroke="#b7794c" stroke-width="1.25" d="M83 68q-2 17 10 25m-7-12 4 5m38 3-4 7m-26 3 10 3m6-69 6 5"/>
    <g fill="${line}" class="blink">${eyes[pose.face]}</g>
    <path d="m93 59 7-2m15 .3 7 1.4" fill="none" stroke-width="1.65"/>
    <ellipse cx="91" cy="80" rx="5" ry="3" fill="#c6664e" opacity=".6" stroke="none"/>
    <ellipse cx="126" cy="85" rx="4" ry="2.5" fill="#c6664e" opacity=".5" stroke="none"/>
    ${showNose ? `<path${pose.nose ? ' class="nose"' : ""} fill="${wood}" d="${nose}"/>` : ""}
    ${mouths[pose.face]}
    <path fill="${green}" d="M78 48q-1-19 12-24 9-5 27-2l20 12-5 10q-18-4-38 5z"/>
    <path fill="#719071" d="M76 46q35-12 61-5l2 6q-30-3-60 6z"/>
    <path fill="${rust}" d="M105 37q-1-12 12-17 1 12-10 18z"/>
    <path fill="none" stroke="#e0aaa0" stroke-width="1.1" d="m107 34 7-10"/>
  </g>`;
}

function render(pose, animated, showNose = true) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${pose.box}">
    ${animated ? `<style>${animation}</style>` : ""}
    <g stroke="${line}" stroke-width="2.35" stroke-linejoin="round" stroke-linecap="round">
      ${torso}${pose.arms}${pose.prop ?? ""}${head(pose, showNose)}
      <g transform="translate(89 119)">${joint}</g>
      <g transform="translate(128 119)">${joint}</g>
    </g>
  </svg>\n`;
}

for (const [name, pose] of Object.entries(poses)) {
  for (const animated of [true, false]) {
    writeFileSync(
      new URL(`${animated ? "" : "static/"}${name}.svg`, folder),
      render(pose, animated),
    );
  }
}

writeFileSync(
  new URL("static/contradiction-base.svg", folder),
  render(poses.contradiction, false, false),
);
