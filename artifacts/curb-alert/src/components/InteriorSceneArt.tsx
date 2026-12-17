"use client";

import type { ReactNode } from "react";

type RoomStyle = "home" | "shop" | "warehouse" | "studio";

/** Original, lightweight illustrated room backdrops for the cutaway heists. */
export default function InteriorSceneArt({ scene }: { scene: string }) {
  const key = scene.toLowerCase();
  const kind: RoomStyle = /shop|store|market|deli|pawn|pharmacy/.test(key)
    ? "shop"
    : /warehouse|garage|factory|depot|storage/.test(key)
      ? "warehouse"
      : /office|studio|lab|bank/.test(key)
        ? "studio"
        : "home";
  const config = {
    home: { wall: "#647b77", dark: "#354e4d", floor: "#967a5a", warm: "#dfa968", window: "#95c0b5" },
    shop: { wall: "#738276", dark: "#424f48", floor: "#a08361", warm: "#e5bd73", window: "#9ac9bf" },
    warehouse: { wall: "#596c70", dark: "#33474b", floor: "#7a6e5d", warm: "#d69c59", window: "#a2c4be" },
    studio: { wall: "#737779", dark: "#414c50", floor: "#877a68", warm: "#dfb876", window: "#a6c8c6" },
  }[kind];
  const shelves: ReactNode[] = Array.from({ length: kind === "shop" ? 4 : 3 }, (_, i) => (
    <g key={`shelf-${i}`} transform={`translate(${90 + i * 180} 0)`}>
      <path d="M0 274h143v13H0zM7 143h130v9H7z" fill="#453d35" />
      <path d="M7 279h8v93H7zM128 279h8v93h-8z" fill="#57483b" />
      {[0, 1, 2].map((row) => (
        <g key={row} transform={`translate(0 ${164 + row * 39})`}>
          {[0, 1, 2, 3].map((item) => (
            <rect
              key={item}
              x={13 + item * 29}
              y={-18 + ((item + row + i) % 2) * 5}
              width={20}
              height={20 + ((i + item) % 3) * 5}
              rx={3}
              fill={["#bd7653", "#d6aa64", "#718b76", "#718492"][(i + item + row) % 4]}
              stroke="#302e29"
              strokeOpacity=".28"
              strokeWidth="2"
            />
          ))}
        </g>
      ))}
    </g>
  ));

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <style>{`
        @media (max-aspect-ratio: 3/4) {
          .interior-room-window { transform: translate(450px, 120px) scale(.8); }
          .interior-room-furnishing { transform: translate(-340px, 100px); }
          .interior-room-shop { transform: translate(440px, 200px) scale(.55, .8); }
        }
      `}</style>
      <svg
        className="absolute h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        role="presentation"
      >
        <defs>
          <linearGradient id="room-wall" x2="0" y2="1">
            <stop stopColor={config.wall} />
            <stop offset="1" stopColor={config.dark} />
          </linearGradient>
          <linearGradient id="room-floor" x2="0" y2="1">
            <stop stopColor={config.floor} />
            <stop offset="1" stopColor="#51483e" />
          </linearGradient>
          <linearGradient id="room-light" x2="0" y2="1">
            <stop stopColor="#f5d6a0" stopOpacity=".22" />
            <stop offset="1" stopColor="#f5d6a0" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="room-vignette">
            <stop offset=".38" stopColor="#101817" stopOpacity="0" />
            <stop offset="1" stopColor="#101817" stopOpacity=".52" />
          </radialGradient>
          <pattern id="wall-grain" width="44" height="44" patternUnits="userSpaceOnUse">
            <path d="M4 7h1m18 22h1M37 10h1M12 39h1" stroke="#f3e3c6" strokeOpacity=".12" strokeWidth="2" />
            <path d="M0 43 43 0" stroke="#152421" strokeOpacity=".045" />
          </pattern>
        </defs>
        <path fill="url(#room-wall)" d="M0 0h1440v610L0 698z" />
        <path fill="url(#wall-grain)" d="M0 0h1440v610L0 698z" />
        <path fill={config.dark} d="m0 684 720-103 720 103v32L720 611 0 716z" opacity=".58" />
        <path fill="url(#room-floor)" d="m0 698 720-104 720 104v202H0z" />
        <path d="m0 768 720-96 720 96M0 839l720-68 720 68M240 900l160-212m320 212 0-224m320 224L880 688m320 212-200-208" fill="none" stroke="#ead4b2" strokeOpacity=".14" strokeWidth="3" />
        <path d="m0 698 720-104 720 104" fill="none" stroke="#d9bd91" strokeOpacity=".65" strokeWidth="8" />
        <g className="interior-room-window">
        <path d="M117 92h365v242H117z" fill="#344b4a" stroke="#d8bd91" strokeWidth="13" />
        <path d="M135 110h329v205H135z" fill={config.window} />
        <path d="M298 110v205M135 211h329" stroke="#d8bd91" strokeWidth="12" />
        <path d="M150 123h142v83H150z" fill="#e4c98c" opacity=".25" />
        <path d="m135 315 329 0 164 229-528 30z" fill="url(#room-light)" />
        </g>
        <path d="M1010 0h14v388h-14zM0 388h1440" fill="none" stroke="#253a39" strokeOpacity=".45" strokeWidth="9" />
        <path d="M1048 79h270v11h-270zM1062 86h14v177h-14zM1290 86h14v177h-14z" fill="#403c34" />
        {kind === "shop" ? (
          <g className="interior-room-shop">{shelves}<path d="M0 586h1440v23H0z" fill="#52493c" opacity=".65" /></g>
        ) : kind === "warehouse" ? (
          <g className="interior-room-furnishing">
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i} transform={`translate(${760 + (i % 3) * 170} ${392 + Math.floor(i / 3) * 102})`}>
                <path d="M0 0h134l22 16v82H0z" fill={i % 2 ? "#99734e" : "#ad8053"} stroke="#433e36" strokeWidth="7" />
                <path d="M12 18h110M12 74h118M67 5v87" stroke="#d8b782" strokeOpacity=".48" strokeWidth="5" />
                <path d="m0 0 22 16h134" fill="none" stroke="#d9b988" strokeWidth="5" opacity=".65" />
              </g>
            ))}
            <path d="M970 55h320v185h-320z" fill="#283b3e" opacity=".7" />
            <path d="M990 74h280v135h-280z" fill="#91aaa2" opacity=".52" />
            <path d="M1128 74v135m-138-68h280" stroke="#344a4a" strokeWidth="11" />
          </g>
        ) : kind === "studio" ? (
          <g className="interior-room-furnishing">
            <path d="M870 325h422v20H870zM890 344h20v184h-20zm362 0h20v184h-20z" fill="#51483d" />
            <path d="M900 285h182v39H900zM1101 285h171v39h-171z" fill="#a07f59" />
            <path d="M951 280v-61h98v61M1152 280v-88h80v88" fill="#5f756d" stroke="#cdb286" strokeWidth="8" />
            <path d="M946 219h108v-23H946zM1147 192h91v-22h-91z" fill="#dfb76f" />
            <path d="M1080 400h110v77h-110z" fill="#4c5655" stroke="#d5b981" strokeWidth="6" />
            <path d="M1092 413h85v50h-85z" fill="#a3c3b8" />
          </g>
        ) : (
          <g className="interior-room-furnishing">
            <path d="M840 398h368v24H840zM860 420h24v155h-24zm327 0h24v155h-24z" fill="#4d443a" />
            <path d="M877 343h142v49H877zM1032 359h144v33h-144z" fill="#a5835d" />
            <path d="M910 337v-88h86v87m186 23v-94h84v94" fill="#556c66" stroke="#d4bc91" strokeWidth="8" />
            <path d="M1009 429h160v113h-160z" fill="#5c6258" stroke="#b59b73" strokeWidth="7" />
            <path d="M1022 445h134v80h-134z" fill="#777c68" />
            <path d="M1060 461h58v45h-58z" fill="#d0ad72" opacity=".8" />
            <path d="M850 581h400" stroke="#d9c6a5" strokeOpacity=".2" strokeWidth="5" />
          </g>
        )}
        <path d="M692 46h55v14h-55z" fill="#d8c49f" opacity=".65" />
        <path d="M720 60v32" stroke="#493f35" strokeWidth="5" />
        <path d="M665 89q55-48 110 0l15 34H650z" fill="#d9c198" />
        <ellipse cx="720" cy="127" rx="104" ry="19" fill={config.warm} opacity=".15" />
        <path fill="url(#room-vignette)" d="M0 0h1440v900H0z" />
      </svg>
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(23,35,33,.08),rgba(23,35,33,.04)_48%,rgba(19,24,23,.3))]" />
    </div>
  );
}
