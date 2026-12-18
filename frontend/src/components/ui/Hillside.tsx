import { memo } from "react";

// An original landscape. The windows fade with the fraction of reachable lights on.
export const Hillside = memo(function Hillside({ lit }: { lit: number }) {
  const woods = (x: number, y: number, n: number, height: number, color: string) =>
    Array.from({ length: n }, (_, i) => (
      <use
        key={i}
        href="#fir"
        fill={color}
        transform={`translate(${x + i * 14} ${y + Math.sin(i * 0.6) * 6}) scale(${height * (1 + Math.sin(i * 34.9) * 0.42)})`}
      />
    ));
  return (
    <svg className="hills" viewBox="0 0 1100 240" preserveAspectRatio="xMaxYMid slice" aria-hidden>
      <defs>
        <linearGradient id="dusk" x2="0" y2="1">
          <stop stopColor="#444c76" />
          <stop offset=".4" stopColor="#aa8499" />
          <stop offset=".68" stopColor="#ffb586" />
          <stop offset="1" stopColor="#ffd09b" />
        </linearGradient>
        <linearGradient id="shade">
          <stop stopColor="#1d2137" />
          <stop offset=".33" stopColor="#232740" stopOpacity=".86" />
          <stop offset=".69" stopColor="#292846" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="halo">
          <stop stopColor="#ffda9d" stopOpacity=".8" />
          <stop offset="1" stopColor="#ffc381" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="warm" x2=".3" y2="1">
          <stop stopColor="#e99559" />
          <stop offset=".6" stopColor="#ffda8b" />
          <stop offset="1" stopColor="#ffb566" />
        </linearGradient>
        <path
          id="fir"
          d="M-1 0v-9l-20 3 11-13-7 2 10-14-7 2 9-14-5 2L0-72l10 31-5-2 9 14-7-2 10 14-7-2 11 13-20-3v9Z"
        />
        <pattern id="siding" width="5" height="6" patternUnits="userSpaceOnUse">
          <rect width="5" height="6" fill="#342c37" />
          <path d="M0 0v6" stroke="#55414a" strokeWidth="1.4" />
        </pattern>
        <g id="pane">
          <rect width="44" height="34" fill="#252636" />
          <rect
            width="44"
            height="34"
            fill="url(#warm)"
            opacity={0.08 + Math.sqrt(lit) * 0.92}
            style={{ transition: "opacity .7s" }}
          />
          <path d="M0 8H44M15 0v34M30 0v34" stroke="#352834" strokeWidth="2.5" />
        </g>
      </defs>
      <path fill="url(#dusk)" d="M0 0h1100v240H0z" />
      {Array.from({ length: 60 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 139) % 1100}
          cy={(i * 101) % 87}
          r={i % 5 === 0 ? 1.25 : 0.67}
          fill="#fff6d9"
          opacity={0.4 + (i % 6) / 10}
        />
      ))}
      <circle cx="691" cy="92" r="142" fill="url(#halo)" />
      <circle cx="691" cy="92" r="29" fill="#fff2ca" />
      <g fill="#ffdec9" opacity=".28">
        <path d="m560 100 115-5 89 4-57 3H577ZM875 51l123-3 48 3-167 2Zm-430 20 129-5 58 3-146 5Z" />
      </g>
      <path
        fill="#886985"
        d="M0 138 460 84l51 19 65-18 27 9 78 40 44-12 72-39 29-4 25-14 102 54 147-39v160H0Z"
      />
      <path
        fill="#685879"
        d="M0 101 390 46l81 28 49 26 40 7 70 35 52 9 89-31 94-25 61 12 74-35 51-13 49-30v211H0Z"
      />
      <path fill="#46425f" d="M0 146 483 97l103 53 59 20 77-4 96-24 118-6 164-63v167H0Z" />
      {woods(474, 188, 46, 0.44, "#3b3b55")}
      {woods(943, 136, 14, 0.82, "#32324b")}
      <path fill="#303049" d="M0 133 537 158l138 24 142-20 163-46 120 3v121H0Z" />
      {woods(535, 206, 15, 0.76, "#262a40")}
      <g transform="translate(727 74)">
        <path fill="url(#siding)" d="M0 124V70l56-25 48 10V26l44-20 40 23v45l60 10v44Z" />
        <path fill="#212130" d="M148 6l40 23v45l60 10v44h-60V74h-40zM56 45l48 10v68H56z" />
        <path
          fill="#181b2c"
          d="M-13 69 55 38l64 13-1 7-62-11-69 30Zm106-44L148 0l57 30v8L148 9 93 34Zm-40 43 97-12 111 26v8L150 66 53 77z"
        />
        <path
          d="M-11 77 55 47l48 9M94 34l54-25 52 27M53 78l97-12 110 24"
          fill="none"
          stroke="#bb7960"
          strokeWidth="2"
        />
        <use href="#pane" transform="translate(111 32) skewY(-7) scale(.72 .7)" />
        <use href="#pane" transform="translate(153 24) skewY(21) scale(.66 .78)" />
        <use href="#pane" transform="translate(8 78) skewY(-10) scale(.9 1.1)" />
        <use href="#pane" transform="translate(66 83) skewY(-5) scale(.76 1)" />
        <use href="#pane" transform="translate(105 79) skewY(-5) scale(.86 1.1)" />
        <use href="#pane" transform="translate(155 76) skewY(9) scale(1.5 1.18)" />
        <path d="M-8 117h265v7H-8zM223 83h5v36h-5zM241 84h5v35h-5z" fill="#181b2c" />
      </g>
      {woods(981, 204, 10, 1.85, "#181d30")}
      {woods(519, 224, 9, 1.62, "#1a2032")}
      <path fill="#171c2d" d="M0 184 510 165q130 55 265 29l76-2 111 6 138-38v80H0Z" />
      <path fill="#393043" d="M836 198h30l-26 11 17 6 45 25h-77l-16-21-13-10Z" />
      <path fill="url(#shade)" d="M0 0h1100v240H0z" />
    </svg>
  );
});
